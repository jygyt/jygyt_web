use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::path::Path;
use std::time::Duration;

use scraper::{Html, Selector};
use serde::Serialize;
use tokio::fs;
use url::Url;
use uuid::Uuid;

use crate::error::{AppError, AppResult};

const MAX_HTML_BYTES: usize = 2 * 1024 * 1024;
const MAX_ICON_BYTES: usize = 1024 * 1024;
const MAX_REDIRECTS: usize = 3;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchedMeta {
    pub title: String,
    pub description: String,
    pub icon_path: Option<String>,
}

pub fn validate_http_url(raw: &str, field_name: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed.chars().count() > 2048 {
        return Err(AppError::BadRequest(format!(
            "{field_name}长度不能超过 2048 个字符"
        )));
    }
    let parsed =
        Url::parse(trimmed).map_err(|_| AppError::BadRequest(format!("{field_name}格式不正确")))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(AppError::BadRequest(format!(
            "{field_name}仅支持 http 或 https 协议"
        )));
    }
    Ok(trimmed.to_string())
}

pub fn validate_optional_http_url(
    raw: Option<String>,
    field_name: &str,
) -> AppResult<Option<String>> {
    match raw {
        Some(v) => {
            let trimmed = v.trim();
            if trimmed.is_empty() {
                Ok(None)
            } else {
                Ok(Some(validate_http_url(trimmed, field_name)?))
            }
        }
        None => Ok(None),
    }
}

pub fn validate_media_or_http_url(raw: &str, field_name: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    if trimmed.chars().count() > 2048 {
        return Err(AppError::BadRequest(format!(
            "{field_name}长度不能超过 2048 个字符"
        )));
    }
    if trimmed.starts_with("/uploads/") || trimmed.starts_with("preset:") {
        if trimmed.contains("..")
            || trimmed.contains('\\')
            || trimmed
                .chars()
                .any(|c| c.is_control() || matches!(c, '"' | '\'' | '<' | '>' | ' '))
        {
            return Err(AppError::BadRequest(format!("{field_name}路径不合法")));
        }
        return Ok(trimmed.to_string());
    }
    validate_http_url(trimmed, field_name)
}

pub fn validate_tags_list(raw: &[String]) -> AppResult<Vec<String>> {
    let mut clean = Vec::new();
    for item in raw {
        let t = item.trim();
        if t.is_empty() {
            continue;
        }
        if t.chars().count() > 32 {
            return Err(AppError::BadRequest(
                "单个标签长度不能超过 32 个字符".into(),
            ));
        }
        if !clean.iter().any(|existing: &String| existing == t) {
            clean.push(t.to_string());
        }
    }
    if clean.len() > 20 {
        return Err(AppError::BadRequest("标签数量不能超过 20 个".into()));
    }
    Ok(clean)
}

/// Resolve effective `(icon_type, icon_value)` across partial updates and enforce URL safety
/// whenever the effective icon type is `"image"`.
pub fn resolve_and_validate_icon(
    req_type: Option<String>,
    req_val: Option<String>,
    cur_type: &str,
    cur_val: &str,
    label: &str,
) -> AppResult<(String, String)> {
    let final_type = req_type
        .map(|s| s.trim().to_string())
        .unwrap_or_else(|| cur_type.to_string());
    if !matches!(final_type.as_str(), "image" | "text" | "lucide") {
        return Err(AppError::BadRequest("无效的图标类型".into()));
    }

    let raw_val = req_val.unwrap_or_else(|| cur_val.to_string());
    let trimmed = raw_val.trim();

    let final_val = match final_type.as_str() {
        "image" => {
            if trimmed.is_empty() {
                String::new()
            } else {
                validate_media_or_http_url(trimmed, label)?
            }
        }
        "lucide" => {
            if trimmed.chars().count() > 128 {
                return Err(AppError::BadRequest(format!(
                    "{label}名称不能超过 128 个字符"
                )));
            }
            trimmed.to_string()
        }
        _ => {
            if trimmed.chars().count() > 32 {
                return Err(AppError::BadRequest(format!(
                    "{label}文字不能超过 32 个字符"
                )));
            }
            trimmed.to_string()
        }
    };

    Ok((final_type, final_val))
}

pub fn is_safe_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_safe_ipv4(v4),
        IpAddr::V6(v6) => is_safe_ipv6(v6),
    }
}

fn is_safe_ipv4(v4: Ipv4Addr) -> bool {
    let octets = v4.octets();
    let is_cgnat = octets[0] == 100 && (octets[1] & 0b1100_0000) == 64;
    let is_bench = octets[0] == 198 && (octets[1] == 18 || octets[1] == 19);
    !(v4.is_private()
        || v4.is_loopback()
        || v4.is_link_local()
        || v4.is_broadcast()
        || v4.is_documentation()
        || v4.is_unspecified()
        || v4.is_multicast()
        || is_cgnat
        || is_bench)
}

fn is_safe_ipv6(v6: Ipv6Addr) -> bool {
    if let Some(v4) = v6.to_ipv4_mapped() {
        return is_safe_ipv4(v4);
    }
    let seg0 = v6.segments()[0];
    let is_unique_local = (seg0 & 0xfe00) == 0xfc00;
    let is_link_local = (seg0 & 0xffc0) == 0xfe80;
    !(v6.is_loopback()
        || v6.is_unspecified()
        || v6.is_multicast()
        || is_unique_local
        || is_link_local)
}

/// Validate a URL for SSRF safety and return its resolved safe SocketAddrs so
/// callers can pin the connection target and avoid DNS rebinding (TOCTOU).
pub async fn validate_public_url(raw: &str) -> AppResult<(Url, Vec<SocketAddr>)> {
    let parsed =
        Url::parse(raw.trim()).map_err(|_| AppError::BadRequest("网址格式不正确".into()))?;
    match parsed.scheme() {
        "http" | "https" => {}
        _ => return Err(AppError::BadRequest("仅支持 http 或 https 协议".into())),
    }

    let host = parsed
        .host_str()
        .ok_or_else(|| AppError::BadRequest("缺少有效主机名".into()))?;

    let lower = host.to_lowercase();
    if lower == "localhost" || lower.ends_with(".localhost") || lower.ends_with(".local") {
        return Err(AppError::BadRequest("禁止抓取本地或内网地址".into()));
    }

    let port = parsed.port_or_known_default().unwrap_or(80);
    if let Ok(ip) = host.parse::<IpAddr>() {
        if !is_safe_ip(ip) {
            return Err(AppError::BadRequest("禁止抓取内网或保留网段 IP".into()));
        }
        return Ok((parsed, vec![SocketAddr::new(ip, port)]));
    }

    let addrs = tokio::net::lookup_host((host, port))
        .await
        .map_err(|_| AppError::BadRequest("目标域名解析失败".into()))?;

    let mut safe_addrs = Vec::new();
    for sock in addrs {
        if !is_safe_ip(sock.ip()) {
            return Err(AppError::BadRequest(
                "目标域名解析到内网 IP，已拒绝抓取".into(),
            ));
        }
        safe_addrs.push(sock);
    }

    if safe_addrs.is_empty() {
        return Err(AppError::BadRequest("未解析到有效公网地址".into()));
    }

    Ok((parsed, safe_addrs))
}

pub fn build_pinned_client(
    url: &Url,
    addrs: &[SocketAddr],
    timeout: Duration,
) -> AppResult<reqwest::Client> {
    let mut builder = reqwest::Client::builder()
        .user_agent("NavPortalBot/1.0 (+https://github.com/jygyt/jygyt_web)")
        .redirect(reqwest::redirect::Policy::none())
        .timeout(timeout);

    if let Some(host) = url.host_str()
        && host.parse::<IpAddr>().is_err()
        && !addrs.is_empty()
    {
        builder = builder.resolve_to_addrs(host, addrs);
    }

    builder
        .build()
        .map_err(|e| AppError::Internal(format!("构建安全请求客户端失败: {e}")))
}

pub async fn safe_get_bytes(raw_url: &str, max_bytes: usize) -> AppResult<(Url, String, Vec<u8>)> {
    let (mut current, mut addrs) = validate_public_url(raw_url).await?;

    for _ in 0..=MAX_REDIRECTS {
        let client = build_pinned_client(&current, &addrs, Duration::from_secs(5))?;
        let mut resp = client
            .get(current.clone())
            .send()
            .await
            .map_err(|e| AppError::BadRequest(format!("请求目标站点失败: {e}")))?;

        if resp.status().is_redirection()
            && let Some(loc) = resp.headers().get(reqwest::header::LOCATION)
        {
            let loc_str = loc
                .to_str()
                .map_err(|_| AppError::BadRequest("无效的重定向地址".into()))?;
            let next = current
                .join(loc_str)
                .map_err(|_| AppError::BadRequest("无法解析重定向地址".into()))?;
            let (validated_url, validated_addrs) = validate_public_url(next.as_str()).await?;
            current = validated_url;
            addrs = validated_addrs;
            continue;
        }

        if !resp.status().is_success() {
            return Err(AppError::BadRequest(format!(
                "目标站点返回状态码 {}",
                resp.status()
            )));
        }

        let content_type = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_lowercase();

        if let Some(len) = resp.content_length()
            && len as usize > max_bytes
        {
            return Err(AppError::BadRequest("目标响应体积超出安全限制".into()));
        }

        let mut buf = Vec::with_capacity(
            resp.content_length()
                .map(|l| (l as usize).min(max_bytes))
                .unwrap_or(16 * 1024),
        );
        while let Some(chunk) = resp
            .chunk()
            .await
            .map_err(|e| AppError::BadRequest(format!("读取响应体失败: {e}")))?
        {
            if buf.len().saturating_add(chunk.len()) > max_bytes {
                return Err(AppError::BadRequest("目标响应体积超出安全限制".into()));
            }
            buf.extend_from_slice(&chunk);
        }

        return Ok((current, content_type, buf));
    }

    Err(AppError::BadRequest("重定向次数超出限制".into()))
}

pub async fn fetch_site_meta(upload_dir: &Path, raw_url: &str) -> AppResult<FetchedMeta> {
    let (final_url, _ct, html_bytes) = safe_get_bytes(raw_url, MAX_HTML_BYTES).await?;
    let html_str = String::from_utf8_lossy(&html_bytes).to_string();

    let (title, description, icon_candidates) = {
        let doc = Html::parse_document(&html_str);

        let title = Selector::parse("title")
            .ok()
            .and_then(|sel| doc.select(&sel).next())
            .map(|el| el.text().collect::<String>().trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| final_url.host_str().unwrap_or("未命名站点").to_string());

        let description =
            Selector::parse(r#"meta[name="description"], meta[property="og:description"]"#)
                .ok()
                .and_then(|sel| {
                    doc.select(&sel)
                        .filter_map(|el| el.value().attr("content"))
                        .map(str::trim)
                        .find(|s| !s.is_empty())
                        .map(ToString::to_string)
                })
                .unwrap_or_default();

        let mut candidates: Vec<String> = Vec::new();
        if let Ok(sel) = Selector::parse("link[rel]") {
            for el in doc.select(&sel) {
                let rel = el.value().attr("rel").unwrap_or("").to_lowercase();
                if rel.contains("icon")
                    && let Some(href) = el.value().attr("href")
                    && let Ok(resolved) = final_url.join(href.trim())
                {
                    if rel.contains("apple-touch-icon") {
                        candidates.insert(0, resolved.to_string());
                    } else {
                        candidates.push(resolved.to_string());
                    }
                }
            }
        }
        if let Ok(default_ico) = final_url.join("/favicon.ico") {
            candidates.push(default_ico.to_string());
        }
        (title, description, candidates)
    };

    let mut saved_icon = None;
    for icon_url in icon_candidates.into_iter().take(4) {
        if let Ok((_u, ct, data)) = safe_get_bytes(&icon_url, MAX_ICON_BYTES).await
            && let Some(ext) = detect_safe_image_ext(&data, &ct)
        {
            let dir = upload_dir.join("icons");
            if fs::create_dir_all(&dir).await.is_ok() {
                let filename = format!("{}.{}", Uuid::new_v4(), ext);
                let dest = dir.join(&filename);
                if fs::write(&dest, &data).await.is_ok() {
                    saved_icon = Some(format!("/uploads/icons/{filename}"));
                    break;
                }
            }
        }
    }

    Ok(FetchedMeta {
        title: title.chars().take(120).collect(),
        description: description.chars().take(300).collect(),
        icon_path: saved_icon,
    })
}

fn has_svg_event_handler(lower: &str) -> bool {
    let bytes = lower.as_bytes();
    for i in 0..bytes.len().saturating_sub(4) {
        let prev_is_boundary = i == 0
            || bytes[i - 1].is_ascii_whitespace()
            || bytes[i - 1] == b'/'
            || bytes[i - 1] == b'<';
        if prev_is_boundary && bytes[i] == b'o' && bytes[i + 1] == b'n' {
            let mut j = i + 2;
            while j < bytes.len() && bytes[j].is_ascii_alphabetic() {
                j += 1;
            }
            if j > i + 2 {
                while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                    j += 1;
                }
                if j < bytes.len() && bytes[j] == b'=' {
                    return true;
                }
            }
        }
    }
    false
}

pub fn detect_safe_image_ext(bytes: &[u8], content_type: &str) -> Option<&'static str> {
    if let Some(kind) = infer::get(bytes) {
        return match kind.extension() {
            "png" => Some("png"),
            "jpg" => Some("jpg"),
            "webp" => Some("webp"),
            "ico" => Some("ico"),
            "gif" => Some("gif"),
            _ => None,
        };
    }

    // SVG 无二进制魔数，做文本与主动内容安全校验
    if (content_type.contains("svg") || bytes.len() < 256 * 1024)
        && let Ok(text) = std::str::from_utf8(bytes)
    {
        let trimmed = text.trim_start();
        let lower = trimmed.to_lowercase();
        let dangerous = lower.contains("<script")
            || lower.contains("javascript:")
            || lower.contains("vbscript:")
            || lower.contains("<foreignobject")
            || lower.contains("<iframe")
            || lower.contains("<object")
            || lower.contains("<embed")
            || lower.contains("data:text/html")
            || has_svg_event_handler(&lower);
        if (trimmed.starts_with("<svg") || trimmed.starts_with("<?xml"))
            && lower.contains("<svg")
            && !dangerous
        {
            return Some("svg");
        }
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_private_and_loopback_ips() {
        assert!(!is_safe_ip("127.0.0.1".parse().unwrap()));
        assert!(!is_safe_ip("10.0.0.1".parse().unwrap()));
        assert!(!is_safe_ip("172.16.0.1".parse().unwrap()));
        assert!(!is_safe_ip("192.168.1.1".parse().unwrap()));
        assert!(!is_safe_ip("169.254.169.254".parse().unwrap()));
        assert!(!is_safe_ip("::1".parse().unwrap()));
        assert!(!is_safe_ip("::ffff:127.0.0.1".parse().unwrap()));
        assert!(is_safe_ip("1.1.1.1".parse().unwrap()));
        assert!(is_safe_ip("8.8.8.8".parse().unwrap()));
    }

    #[test]
    fn svg_active_content_is_rejected() {
        let safe_svg = b"<svg xmlns='http://www.w3.org/2000/svg'><circle r='4'/></svg>";
        let xss_script = b"<svg><script>alert(1)</script></svg>";
        let xss_onload = b"<svg onload='alert(1)'><circle r='4'/></svg>";
        let xss_href = b"<svg><a href='javascript:alert(1)'>x</a></svg>";
        let xss_foreign = b"<svg><foreignObject><body></body></foreignObject></svg>";
        assert_eq!(
            detect_safe_image_ext(safe_svg, "image/svg+xml"),
            Some("svg")
        );
        assert_eq!(detect_safe_image_ext(xss_script, "image/svg+xml"), None);
        assert_eq!(detect_safe_image_ext(xss_onload, "image/svg+xml"), None);
        assert_eq!(detect_safe_image_ext(xss_href, "image/svg+xml"), None);
        assert_eq!(detect_safe_image_ext(xss_foreign, "image/svg+xml"), None);
    }

    #[test]
    fn validates_http_and_media_urls() {
        assert!(validate_http_url("https://example.com/a", "链接").is_ok());
        assert!(validate_http_url("javascript:alert(1)", "链接").is_err());
        assert!(validate_media_or_http_url("/uploads/icons/a.png", "图标").is_ok());
        assert!(validate_media_or_http_url("/uploads/screenshots/a.png", "截图").is_ok());
        assert!(validate_media_or_http_url("preset:dune", "壁纸").is_ok());
        assert!(validate_media_or_http_url("/uploads/../etc/passwd", "图标").is_err());
        assert!(validate_media_or_http_url("javascript:alert(1)", "图标").is_err());
    }
}
