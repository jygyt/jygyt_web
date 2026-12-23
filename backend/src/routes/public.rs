use std::time::Duration;

use axum::{
    Json, Router,
    body::Body,
    extract::{Path, Query, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use tokio::fs;
use tokio_util::io::ReaderStream;

use crate::auth::AdminUser;
use crate::error::{ApiResponse, AppError, AppResult};
use crate::models::{NavGroup, NavSite};
use crate::services::suggest_proxy::fetch_suggestions;
use crate::state::{AppState, extract_client_ip};

const SUGGEST_RATE_WINDOW: Duration = Duration::from_secs(60);
const SUGGEST_MAX_PER_MIN: usize = 60;
const ACTIVITY_RATE_WINDOW: Duration = Duration::from_secs(60);
const ACTIVITY_MAX_PER_MIN: usize = 60;
const VIEW_DEDUP_COOLDOWN: Duration = Duration::from_secs(300);

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/public/activity/{kind}/{target}", post(activity))
        .route("/api/admin/activity", get(activity_report))
        .route("/health", get(health))
        .route("/api/public/bootstrap", get(bootstrap))
        .route("/api/public/suggest", get(suggest))
        // Local dev fallback for Vite proxy (`/uploads/*` -> :3000); Nginx serves `/uploads/` in Docker.
        .route("/uploads/{category}/{filename}", get(serve_local_upload))
}

async fn health(State(state): State<AppState>) -> AppResult<Json<Value>> {
    sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(&state.pool)
        .await?;
    Ok(Json(json!({ "status": "ok", "db": "up" })))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct BootstrapResponse {
    settings: Map<String, Value>,
    groups: Vec<NavGroup>,
    sites: Vec<NavSite>,
}

async fn bootstrap(State(state): State<AppState>) -> AppResult<impl IntoResponse> {
    let setting_rows: Vec<(String, Value)> = sqlx::query_as(
        "SELECT key, value FROM site_settings WHERE key IN ('site_profile','default_theme','search_config','clock_config') ORDER BY key",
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

    let mut resp_headers = HeaderMap::new();
    resp_headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=15"),
    );

    Ok((
        resp_headers,
        ApiResponse::ok(BootstrapResponse {
            settings,
            groups,
            sites,
        }),
    ))
}

#[derive(Debug, Deserialize)]
struct SuggestQuery {
    engine: Option<String>,
    q: Option<String>,
}

async fn suggest(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(params): Query<SuggestQuery>,
) -> AppResult<Json<ApiResponse<Vec<String>>>> {
    let ip = extract_client_ip(&headers);
    {
        let mut limiter = state.suggest_limiter.lock().await;
        if !limiter.check_and_record(ip, SUGGEST_RATE_WINDOW, SUGGEST_MAX_PER_MIN) {
            return Err(AppError::TooManyRequests("搜索联想请求过于频繁，请稍后再试".into()));
        }
    }

    let engine = params.engine.unwrap_or_else(|| "bing".to_string());
    let q = params.q.unwrap_or_default();
    let list = fetch_suggestions(&state, &engine, &q).await;
    Ok(ApiResponse::ok(list))
}

async fn activity(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((kind, target)): Path<(String, i64)>,
) -> AppResult<Json<ApiResponse<bool>>> {
    if !matches!(kind.as_str(), "view" | "open" | "broken") {
        return Ok(ApiResponse::ok(false));
    }

    let ip = extract_client_ip(&headers);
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
        let mut cooldown = state.view_cooldown.lock().await;
        if !cooldown.allow(format!("broken:{ip}:{target}"), Duration::from_secs(3600)) {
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
    if !matches!(category.as_str(), "icons" | "wallpapers") {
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
