use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::path::Path;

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

pub async fn validate_public_url(raw: &str) -> AppResult<Url> {
    let parsed = Url::parse(raw.trim()).map_err(|_| AppError::BadRequest("网址格式不正确".into()))?;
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

    if let Ok(ip) = host.parse::<IpAddr>() {
        if !is_safe_ip(ip) {
            return Err(AppError::BadRequest("禁止抓取内网或保留网段 IP".into()));
        }
        return Ok(parsed);
    }

    let port = parsed.port_or_known_default().unwrap_or(80);
    let addrs = tokio::net::lookup_host((host, port))
        .await
        .map_err(|_| AppError::BadRequest("目标域名解析失败".into()))?;

    let mut resolved_any = false;
    for sock in addrs {
        resolved_any = true;
        if !is_safe_ip(sock.ip()) {
            return Err(AppError::BadRequest("目标域名解析到内网 IP，已拒绝抓取".into()));
        }
    }

    if !resolved_any {
        return Err(AppError::BadRequest("未解析到有效公网地址".into()));
    }

    Ok(parsed)
}

pub async fn safe_get_bytes(
    client: &reqwest::Client,
    raw_url: &str,
    max_bytes: usize,
) -> AppResult<(Url, String, Vec<u8>)> {
    let mut current = validate_public_url(raw_url).await?;

    for _ in 0..=MAX_REDIRECTS {
        let resp = client
            .get(current.clone())
            .send()
            .await
            .map_err(|e| AppError::BadRequest(format!("请求目标站点失败: {e}")))?;

        if resp.status().is_redirection() {
            if let Some(loc) = resp.headers().get(reqwest::header::LOCATION) {
                let loc_str = loc
                    .to_str()
                    .map_err(|_| AppError::BadRequest("无效的重定向地址".into()))?;
                let next = current
                    .join(loc_str)
                    .map_err(|_| AppError::BadRequest("无法解析重定向地址".into()))?;
                current = validate_public_url(next.as_str()).await?;
                continue;
            }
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

        if let Some(len) = resp.content_length() {
            if len as usize > max_bytes {
                return Err(AppError::BadRequest("目标响应体积超出安全限制".into()));
            }
        }

        let bytes = resp
            .bytes()
            .await
            .map_err(|e| AppError::BadRequest(format!("读取响应体失败: {e}")))?;

        if bytes.len() > max_bytes {
            return Err(AppError::BadRequest("目标响应体积超出安全限制".into()));
        }

        return Ok((current, content_type, bytes.to_vec()));
    }

    Err(AppError::BadRequest("重定向次数超出限制".into()))
}

pub async fn fetch_site_meta(
    client: &reqwest::Client,
    upload_dir: &Path,
    raw_url: &str,
) -> AppResult<FetchedMeta> {
    let (final_url, _ct, html_bytes) = safe_get_bytes(client, raw_url, MAX_HTML_BYTES).await?;
    let html_str = String::from_utf8_lossy(&html_bytes).to_string();

    let (title, description, icon_candidates) = {
        let doc = Html::parse_document(&html_str);

        let title = Selector::parse("title")
            .ok()
            .and_then(|sel| doc.select(&sel).next())
            .map(|el| el.text().collect::<String>().trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| final_url.host_str().unwrap_or("未命名站点").to_string());

        let description = Selector::parse(r#"meta[name="description"], meta[property="og:description"]"#)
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
                if rel.contains("icon") {
                    if let Some(href) = el.value().attr("href") {
                        if let Ok(resolved) = final_url.join(href.trim()) {
                            if rel.contains("apple-touch-icon") {
                                candidates.insert(0, resolved.to_string());
                            } else {
                                candidates.push(resolved.to_string());
                            }
                        }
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
        if let Ok((_u, ct, data)) = safe_get_bytes(client, &icon_url, MAX_ICON_BYTES).await {
            if let Some(ext) = detect_safe_image_ext(&data, &ct) {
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
    }

    Ok(FetchedMeta {
        title: title.chars().take(120).collect(),
        description: description.chars().take(300).collect(),
        icon_path: saved_icon,
    })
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

    // SVG 无二进制魔数，做文本特征校验
    if content_type.contains("svg") || bytes.len() < 256 * 1024 {
        if let Ok(text) = std::str::from_utf8(bytes) {
            let trimmed = text.trim_start();
            if (trimmed.starts_with("<svg") || trimmed.starts_with("<?xml"))
                && trimmed.contains("<svg")
                && !trimmed.to_lowercase().contains("<script")
            {
                return Some("svg");
            }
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
    fn svg_script_is_rejected() {
        let safe_svg = b"<svg xmlns='http://www.w3.org/2000/svg'><circle r='4'/></svg>";
        let xss_svg = b"<svg><script>alert(1)</script></svg>";
        assert_eq!(detect_safe_image_ext(safe_svg, "image/svg+xml"), Some("svg"));
        assert_eq!(detect_safe_image_ext(xss_svg, "image/svg+xml"), None);
    }
}
