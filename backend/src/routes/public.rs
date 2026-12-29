use std::time::Duration;

use axum::{
    Json, Router,
    body::Body,
    extract::{Path, Query, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::Response,
    routing::{get, post},
};
use sa_token_plugin_axum::{SaTokenError, StpUtil, TokenValue};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use tokio::fs;
use tokio_util::io::ReaderStream;

use crate::auth::AdminUser;
use crate::error::{ApiResponse, AppError, AppResult};
use crate::models::{NavGroup, NavSite, software::SoftwareApp};
use crate::services::suggest_proxy::fetch_suggestions;
use crate::state::{AppState, PeerAddr, client_ip_from_req};

const SUGGEST_RATE_WINDOW: Duration = Duration::from_secs(60);
const SUGGEST_MAX_PER_MIN: usize = 60;
const ACTIVITY_RATE_WINDOW: Duration = Duration::from_secs(60);
const ACTIVITY_MAX_PER_MIN: usize = 60;
const VIEW_DEDUP_COOLDOWN: Duration = Duration::from_secs(300);
const BROKEN_DEDUP_COOLDOWN: Duration = Duration::from_secs(3600);

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/public/activity/{kind}/{target}", post(activity))
        .route("/api/admin/activity", get(activity_report))
        .route("/health", get(health))
        .route("/api/public/bootstrap", get(bootstrap))
        .route("/api/public/suggest", get(suggest))
        .route("/api/public/seo-meta", get(seo_meta))
        // Local dev fallback for Vite proxy (`/uploads/*` -> :3000); Nginx serves `/uploads/` in Docker.
        .route("/uploads/{category}/{filename}", get(serve_local_upload))
}

fn check_session_probe_result(res: Result<Option<i64>, SaTokenError>) -> AppResult<()> {
    match res {
        Ok(_)
        | Err(
            SaTokenError::TokenNotFound | SaTokenError::TokenExpired | SaTokenError::TokenInactive,
        ) => Ok(()),
        Err(e) => Err(AppError::Internal(format!("会话存储不可用: {e}"))),
    }
}

async fn health(State(state): State<AppState>) -> AppResult<Json<Value>> {
    sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(&state.pool)
        .await?;
    let probe_token = TokenValue::from("__nav_health_probe__");
    check_session_probe_result(StpUtil::get_token_timeout(&probe_token).await)?;
    Ok(Json(
        json!({ "status": "ok", "db": "up", "sessionStore": "up" }),
    ))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct BootstrapResponse {
    settings: Map<String, Value>,
    groups: Vec<NavGroup>,
    sites: Vec<NavSite>,
}

pub fn spawn_activity_retention_loop(pool: sqlx::PgPool) {
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(24 * 3600));
        loop {
            interval.tick().await;
            if let Err(err) =
                sqlx::query("DELETE FROM portal_activity WHERE day < CURRENT_DATE - 90")
                    .execute(&pool)
                    .await
            {
                tracing::warn!(error = %err, "failed to prune expired portal_activity rows");
            }
        }
    });
}

pub fn compute_etag(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let hex: String = digest.iter().take(12).map(|b| format!("{b:02x}")).collect();
    format!("W/\"{hex}\"")
}

fn strip_weak_etag(tag: &str) -> &str {
    tag.trim().strip_prefix("W/").unwrap_or_else(|| tag.trim())
}

pub fn etag_matches(req_headers: &HeaderMap, etag: &str) -> bool {
    let Some(raw) = req_headers
        .get(header::IF_NONE_MATCH)
        .and_then(|v| v.to_str().ok())
    else {
        return false;
    };
    let trimmed = raw.trim();
    if trimmed == "*" {
        return true;
    }
    let target = strip_weak_etag(etag);
    trimmed
        .split(',')
        .map(strip_weak_etag)
        .any(|candidate| candidate == target)
}

fn escape_html(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ if ch.is_control() => {}
            _ => out.push(ch),
        }
    }
    out
}

fn is_safe_public_asset(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.contains("..")
        || trimmed.contains('\\')
        || trimmed
            .chars()
            .any(|c| c.is_control() || matches!(c, '"' | '\'' | '<' | '>' | ' '))
    {
        return false;
    }
    trimmed.starts_with("/uploads/")
        || trimmed.starts_with("http://")
        || trimmed.starts_with("https://")
}

pub fn render_seo_head_html(
    title: &str,
    description: &str,
    keywords: Option<&str>,
    og_image: Option<&str>,
    favicon: Option<&str>,
) -> String {
    let safe_title = escape_html(title.trim());
    let mut html = format!(
        "<title>{safe_title}</title>\n<meta property=\"og:title\" content=\"{safe_title}\" />"
    );

    let desc_trimmed = description.trim();
    if !desc_trimmed.is_empty() {
        let safe_desc = escape_html(desc_trimmed);
        html.push_str(&format!(
            "\n<meta name=\"description\" content=\"{safe_desc}\" />\n<meta property=\"og:description\" content=\"{safe_desc}\" />"
        ));
    }

    if let Some(kw) = keywords.map(str::trim).filter(|s| !s.is_empty()) {
        let safe_kw = escape_html(kw);
        html.push_str(&format!(
            "\n<meta name=\"keywords\" content=\"{safe_kw}\" />"
        ));
    }

    if let Some(img) = og_image.map(str::trim).filter(|s| is_safe_public_asset(s)) {
        let safe_img = escape_html(img);
        html.push_str(&format!(
            "\n<meta property=\"og:image\" content=\"{safe_img}\" />"
        ));
    }

    if let Some(icon) = favicon.map(str::trim).filter(|s| is_safe_public_asset(s)) {
        let safe_icon = escape_html(icon);
        html.push_str(&format!("\n<link rel=\"icon\" href=\"{safe_icon}\" />"));
    }

    html
}

fn percent_decode_segment(seg: &str) -> String {
    let bytes = seg.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let (Some(hi), Some(lo)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            )
        {
            out.push(((hi << 4) | lo) as u8);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|e| String::from_utf8_lossy(e.as_bytes()).into_owned())
}

#[derive(Debug, Deserialize)]
struct SeoMetaQuery {
    path: Option<String>,
}

async fn seo_meta(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<SeoMetaQuery>,
) -> AppResult<Response> {
    let raw_uri = headers
        .get("x-original-uri")
        .and_then(|v| v.to_str().ok())
        .or(query.path.as_deref())
        .unwrap_or("/");
    let pathname = raw_uri.split('?').next().unwrap_or("/").trim();

    let profile: Value =
        sqlx::query_scalar("SELECT value FROM site_settings WHERE key = 'site_profile'")
            .fetch_optional(&state.pool)
            .await?
            .unwrap_or_else(|| json!({}));

    let site_title = profile
        .get("title")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("个人作品与资源导航站");
    let site_desc = profile
        .get("subtitle")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .or_else(|| {
            profile
                .get("intro")
                .and_then(Value::as_str)
                .filter(|s| !s.trim().is_empty())
        })
        .unwrap_or("");
    let keywords = profile.get("keywords").and_then(Value::as_str);
    let share_image = profile.get("shareImage").and_then(Value::as_str);
    let favicon = profile.get("favicon").and_then(Value::as_str);

    let html = if pathname.is_empty() || pathname == "/" || pathname == "/index.html" {
        render_seo_head_html(site_title, site_desc, keywords, share_image, favicon)
    } else if pathname == "/3d" || pathname == "/3d/" {
        let full_title = format!("3D 工作室 · {site_title}");
        render_seo_head_html(&full_title, site_desc, keywords, share_image, favicon)
    } else if pathname == "/software" || pathname == "/software/" {
        let full_title = format!("软件下载 · {site_title}");
        render_seo_head_html(&full_title, site_desc, keywords, share_image, favicon)
    } else if let Some(rest) = pathname.strip_prefix("/software/") {
        let seg = rest.trim_end_matches('/');
        if seg.is_empty() || seg.contains('/') {
            let not_found_title = format!("页面不存在 · {site_title}");
            render_seo_head_html(&not_found_title, site_desc, None, share_image, favicon)
        } else {
            let slug = percent_decode_segment(seg);
            let app_opt = sqlx::query_as::<_, SoftwareApp>(
                "SELECT a.* FROM software_apps a JOIN software_links l ON l.app_id = a.id
                 WHERE l.slug = $1 AND a.is_visible",
            )
            .bind(&slug)
            .fetch_optional(&state.pool)
            .await?;

            if let Some(app) = app_opt {
                let full_title = format!("{} · 软件下载 · {site_title}", app.name);
                let short_desc: String = if !app.summary.trim().is_empty() {
                    app.summary.clone()
                } else if !app.description.trim().is_empty() {
                    app.description.chars().take(160).collect()
                } else {
                    site_desc.to_string()
                };
                let app_og = app
                    .showcase
                    .get("screenshots")
                    .and_then(Value::as_array)
                    .and_then(|arr| {
                        arr.iter()
                            .filter_map(Value::as_str)
                            .find(|s| is_safe_public_asset(s))
                    })
                    .or_else(|| {
                        (app.icon_type == "image" && is_safe_public_asset(&app.icon_value))
                            .then_some(app.icon_value.as_str())
                    })
                    .or(share_image);
                render_seo_head_html(&full_title, &short_desc, keywords, app_og, favicon)
            } else {
                let missing_title = format!("软件不存在或已下架 · {site_title}");
                render_seo_head_html(&missing_title, site_desc, None, share_image, favicon)
            }
        }
    } else {
        let not_found_title = format!("页面不存在 · {site_title}");
        render_seo_head_html(&not_found_title, site_desc, None, share_image, favicon)
    };

    let mut res = Response::builder()
        .status(StatusCode::OK)
        .body(Body::from(html))
        .map_err(|e| AppError::Internal(e.to_string()))?;
    res.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("text/html; charset=utf-8"),
    );
    res.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    Ok(res)
}

async fn bootstrap(State(state): State<AppState>, req_headers: HeaderMap) -> AppResult<Response> {
    let setting_rows: Vec<(String, Value)> = sqlx::query_as(
        "SELECT key, value FROM site_settings WHERE key IN ('site_profile','default_theme','search_config','clock_config','studio_3d') ORDER BY key",
    )
    .fetch_all(&state.pool)
    .await?;
    let mut settings = Map::new();
    for (k, v) in setting_rows {
        settings.insert(k, v);
    }

    let groups: Vec<NavGroup> = sqlx::query_as(
        "SELECT * FROM nav_groups WHERE is_visible = TRUE ORDER BY sort_order ASC, id ASC",
    )
    .fetch_all(&state.pool)
    .await?;

    let mut sites: Vec<NavSite> = sqlx::query_as(
        r#"
        SELECT s.*
        FROM nav_sites s
        INNER JOIN nav_groups g ON g.id = s.group_id
        WHERE s.is_visible = TRUE AND g.is_visible = TRUE
        ORDER BY s.group_id ASC, s.sort_order ASC, s.id ASC
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    if settings
        .get("site_profile")
        .and_then(|v| v["publishIntranet"].as_bool())
        != Some(true)
    {
        for site in &mut sites {
            site.intranet_url = None;
        }
    }

    let envelope = ApiResponse {
        code: 0,
        message: "ok".to_string(),
        data: BootstrapResponse {
            settings,
            groups,
            sites,
        },
    };
    let body = serde_json::to_vec(&envelope).map_err(|e| AppError::Internal(e.to_string()))?;
    let etag = compute_etag(&body);

    if etag_matches(&req_headers, &etag) {
        let mut res = Response::builder()
            .status(StatusCode::NOT_MODIFIED)
            .body(Body::empty())
            .map_err(|e| AppError::Internal(e.to_string()))?;
        if let Ok(hv) = HeaderValue::from_str(&etag) {
            res.headers_mut().insert(header::ETAG, hv);
        }
        res.headers_mut()
            .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
        return Ok(res);
    }

    let mut res = Response::builder()
        .status(StatusCode::OK)
        .body(Body::from(body))
        .map_err(|e| AppError::Internal(e.to_string()))?;
    res.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json"),
    );
    if let Ok(hv) = HeaderValue::from_str(&etag) {
        res.headers_mut().insert(header::ETAG, hv);
    }
    res.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    Ok(res)
}

#[derive(Debug, Deserialize)]
struct SuggestQuery {
    engine: Option<String>,
    q: Option<String>,
}

async fn suggest(
    State(state): State<AppState>,
    peer: PeerAddr,
    headers: HeaderMap,
    Query(params): Query<SuggestQuery>,
) -> AppResult<Json<ApiResponse<Vec<String>>>> {
    let ip = client_ip_from_req(&headers, peer, &state);
    {
        let mut limiter = state.suggest_limiter.lock().await;
        if !limiter.check_and_record(ip, SUGGEST_RATE_WINDOW, SUGGEST_MAX_PER_MIN) {
            return Err(AppError::TooManyRequests(
                "搜索联想请求过于频繁，请稍后再试".into(),
            ));
        }
    }

    let engine = params.engine.unwrap_or_else(|| "bing".to_string());
    let q = params.q.unwrap_or_default();
    let list = fetch_suggestions(&state, &engine, &q).await;
    Ok(ApiResponse::ok(list))
}

async fn activity(
    State(state): State<AppState>,
    peer: PeerAddr,
    headers: HeaderMap,
    Path((kind, target)): Path<(String, i64)>,
) -> AppResult<Json<ApiResponse<bool>>> {
    if !matches!(kind.as_str(), "view" | "open" | "broken") {
        return Ok(ApiResponse::ok(false));
    }

    let ip = client_ip_from_req(&headers, peer, &state);
    {
        let mut limiter = state.activity_limiter.lock().await;
        if !limiter.check_and_record(ip.clone(), ACTIVITY_RATE_WINDOW, ACTIVITY_MAX_PER_MIN) {
            return Ok(ApiResponse::ok(false));
        }
    }

    if kind == "view" {
        let mut cooldown = state.view_cooldown.lock().await;
        if !cooldown.allow(format!("view:{ip}"), VIEW_DEDUP_COOLDOWN) {
            return Ok(ApiResponse::ok(false));
        }
    } else if kind == "broken" {
        let mut cooldown = state.broken_cooldown.lock().await;
        if !cooldown.allow(format!("broken:{ip}:{target}"), BROKEN_DEDUP_COOLDOWN) {
            return Ok(ApiResponse::ok(false));
        }
    }

    sqlx::query(
        r#"
        INSERT INTO portal_activity (kind, target)
        SELECT $1::text, $2::bigint
        WHERE ($1 = 'view' AND $2 = 0)
           OR ($1 <> 'view' AND EXISTS (
                SELECT 1 FROM nav_sites s
                JOIN nav_groups g ON s.group_id = g.id
                WHERE s.id = $2 AND g.is_visible AND s.is_visible
           ))
        ON CONFLICT (day, kind, target) DO UPDATE SET hits = portal_activity.hits + 1
        "#,
    )
    .bind(kind)
    .bind(target)
    .execute(&state.pool)
    .await?;
    Ok(ApiResponse::ok(true))
}

async fn activity_report(
    State(state): State<AppState>,
    _admin: AdminUser,
) -> AppResult<Json<ApiResponse<Value>>> {
    let report = sqlx::query_scalar::<_, Value>(
        r#"
        SELECT jsonb_build_object(
            'views', ARRAY(
                SELECT COALESCE(a.hits, 0)
                FROM generate_series(6, 0, -1) d
                LEFT JOIN portal_activity a
                    ON a.day = CURRENT_DATE - d AND a.kind = 'view' AND a.target = 0
                ORDER BY d DESC
            ),
            'sites', ARRAY(
                SELECT jsonb_build_object('title', title, 'kind', kind, 'hits', hits)
                FROM (
                    SELECT s.title, a.kind, SUM(a.hits) AS hits,
                           ROW_NUMBER() OVER (PARTITION BY a.kind ORDER BY SUM(a.hits) DESC, s.id ASC) AS rn
                    FROM portal_activity a
                    JOIN nav_sites s ON s.id = a.target
                    WHERE a.day >= CURRENT_DATE - 6 AND a.kind IN ('open', 'broken')
                    GROUP BY s.id, s.title, a.kind
                ) ranked
                WHERE rn <= 5
                ORDER BY kind, hits DESC
            ),
            'downloads', ARRAY(
                SELECT jsonb_build_object('title', name, 'hits', total_downloads)
                FROM software_apps
                ORDER BY total_downloads DESC, id DESC
                LIMIT 5
            )
        )
        "#,
    )
    .fetch_one(&state.pool)
    .await?;
    Ok(ApiResponse::ok(report))
}

async fn serve_local_upload(
    State(state): State<AppState>,
    Path((category, filename)): Path<(String, String)>,
) -> AppResult<Response> {
    if category == "releases" {
        return Err(AppError::Forbidden("禁止直接访问安装包目录".into()));
    }
    if !matches!(category.as_str(), "icons" | "wallpapers" | "screenshots") {
        return Err(AppError::NotFound("文件不存在".into()));
    }
    if filename.is_empty()
        || filename.contains('/')
        || filename.contains('\\')
        || filename.contains("..")
        || filename.starts_with('.')
    {
        return Err(AppError::BadRequest("非法文件名".into()));
    }

    let full = state.config.upload_dir.join(&category).join(&filename);
    let meta = fs::metadata(&full)
        .await
        .map_err(|_| AppError::NotFound("文件不存在".into()))?;
    if !meta.is_file() {
        return Err(AppError::NotFound("文件不存在".into()));
    }

    let file = fs::File::open(&full)
        .await
        .map_err(|_| AppError::NotFound("无法打开文件".into()))?;
    let stream = ReaderStream::new(file);

    let lower = filename.to_lowercase();
    let content_type = if lower.ends_with(".svg") {
        "image/svg+xml"
    } else if lower.ends_with(".png") {
        "image/png"
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        "image/jpeg"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else if lower.ends_with(".gif") {
        "image/gif"
    } else if lower.ends_with(".ico") {
        "image/x-icon"
    } else {
        "application/octet-stream"
    };

    let mut res = Response::builder()
        .status(StatusCode::OK)
        .body(Body::from_stream(stream))
        .map_err(|e| AppError::Internal(e.to_string()))?;

    res.headers_mut()
        .insert(header::CONTENT_TYPE, HeaderValue::from_static(content_type));
    res.headers_mut().insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    res.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=86400"),
    );
    if content_type == "image/svg+xml" {
        res.headers_mut().insert(
            header::CONTENT_SECURITY_POLICY,
            HeaderValue::from_static("default-src 'none'; sandbox"),
        );
    }
    Ok(res)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn etag_matches_multi_value_lists_and_wildcard() {
        let mut h = HeaderMap::new();
        h.insert(
            header::IF_NONE_MATCH,
            HeaderValue::from_static("W/\"old123\", W/\"abc456\", \"other\""),
        );
        assert!(etag_matches(&h, "W/\"abc456\""));
        assert!(!etag_matches(&h, "W/\"missing\""));

        let mut wild = HeaderMap::new();
        wild.insert(header::IF_NONE_MATCH, HeaderValue::from_static("*"));
        assert!(etag_matches(&wild, "W/\"anything\""));
    }

    #[test]
    fn seo_head_html_escapes_special_chars_and_rejects_unsafe_asset_urls() {
        let html = render_seo_head_html(
            "工具 <script>alert(1)</script>",
            "简介 \"引号\" & 符号",
            Some("Rust, 导航"),
            Some("javascript:alert(1)"),
            Some("/uploads/icons/logo.png"),
        );
        assert!(html.contains("<title>工具 &lt;script&gt;alert(1)&lt;/script&gt;</title>"));
        assert!(html.contains("content=\"简介 &quot;引号&quot; &amp; 符号\""));
        assert!(!html.contains("javascript:alert"));
        assert!(html.contains("href=\"/uploads/icons/logo.png\""));
    }

    #[test]
    fn percent_decode_segment_preserves_ampersand_plus_and_utf8() {
        assert_eq!(
            percent_decode_segment("tool%20%E5%B7%A5%E5%85%B7&beta+1"),
            "tool 工具&beta+1"
        );
    }

    #[test]
    fn session_probe_treats_missing_probe_token_as_healthy_and_storage_errors_as_unhealthy() {
        assert!(check_session_probe_result(Ok(Some(60))).is_ok());
        assert!(check_session_probe_result(Ok(None)).is_ok());
        assert!(check_session_probe_result(Err(SaTokenError::TokenNotFound)).is_ok());
        assert!(check_session_probe_result(Err(SaTokenError::TokenExpired)).is_ok());
        assert!(check_session_probe_result(Err(SaTokenError::TokenInactive)).is_ok());
        assert!(
            check_session_probe_result(Err(SaTokenError::StorageError("redis down".into())))
                .is_err()
        );
        assert!(check_session_probe_result(Err(SaTokenError::NotInitialized)).is_err());
    }
}
