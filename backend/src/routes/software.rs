use std::collections::HashMap;
use std::io::SeekFrom;
use std::time::Duration;

use axum::{
    Json, Router,
    body::Body,
    extract::{DefaultBodyLimit, Multipart, Path, Query, State},
    http::{HeaderMap, HeaderValue, Method, StatusCode, header},
    response::{IntoResponse, Redirect, Response},
    routing::{delete, get, post, put},
};
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::fs;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio_util::io::ReaderStream;
use url::Url;

use crate::auth::AdminUser;
use crate::error::{ApiResponse, AppError, AppResult};
use crate::models::software::{
    CreateExternalReleaseRequest, PromoteReleaseRequest, SoftwareApp, SoftwareAppWithReleases,
    SoftwareRelease, UpdateReleaseRequest, UpsertSoftwareAppRequest,
};
use crate::routes::public::{compute_etag, etag_matches};
use crate::services::apk_parser::parse_apk_file;
use crate::services::meta_fetcher::{
    resolve_and_validate_icon, validate_media_or_http_url, validate_optional_http_url,
    validate_tags_list,
};
use crate::services::snapshot::begin_change;
use crate::services::software::{
    MAX_RELEASE_UPLOAD_BYTES, encode_rfc5987_filename, remove_release_file_if_local,
    sanitize_display_filename, sanitize_slug, stream_save_release_field, validate_explicit_slug,
    validate_platform,
};
use crate::services::update_check::{
    parse_arch_list, select_update, strip_v_prefix, validate_channel,
    validate_external_update_policy, validate_optional_package_name, validate_version_code,
};
use crate::state::{AppState, PeerAddr, client_ip_from_req};

const DOWNLOAD_DEDUP_COOLDOWN: Duration = Duration::from_secs(10);

pub struct UploadDefaults {
    pub default_channel: String,
    pub default_update_enabled_for_beta: bool,
    pub default_update_enabled_for_stable: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CheckUpdateQuery {
    platform: String,
    version_code: i32,
    arch: Option<String>,
    channel: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReorderSoftwareRequest {
    ids: Vec<i64>,
}

pub fn routes() -> Router<AppState> {
    let upload_route = Router::new()
        .route(
            "/api/admin/software/{app_id}/releases/upload",
            post(upload_release),
        )
        .layer(DefaultBodyLimit::max(
            MAX_RELEASE_UPLOAD_BYTES as usize + 1024 * 1024,
        ));

    Router::new()
        .route("/api/public/software/{slug}", get(software_detail))
        .route(
            "/api/public/software/{slug}/check-update",
            get(check_update),
        )
        .route("/api/admin/downloads/{id}", get(test_download))
        .route("/api/public/software", get(list_public_software))
        .route("/api/public/downloads/{release_id}", get(download_release))
        .route(
            "/api/admin/software",
            get(list_admin_software).post(create_software_app),
        )
        .route("/api/admin/software/reorder", put(reorder_software_apps))
        .route(
            "/api/admin/software/{id}",
            put(update_software_app).delete(delete_software_app),
        )
        .route("/api/admin/software/{id}/links", get(list_software_links))
        .route(
            "/api/admin/software/{id}/links/{slug}",
            delete(delete_software_link),
        )
        .route(
            "/api/admin/software/{app_id}/releases/external",
            post(create_external_release),
        )
        .route(
            "/api/admin/software/releases/{release_id}",
            put(update_release).delete(delete_release),
        )
        .route(
            "/api/admin/software/releases/{release_id}/promote",
            post(promote_release),
        )
        .merge(upload_route)
}

fn attach_releases(
    apps: Vec<SoftwareApp>,
    releases: Vec<SoftwareRelease>,
) -> Vec<SoftwareAppWithReleases> {
    let mut map: HashMap<i64, Vec<SoftwareRelease>> = HashMap::new();
    for r in releases {
        map.entry(r.app_id).or_default().push(r);
    }
    apps.into_iter()
        .map(|app| {
            let rels = map.remove(&app.id).unwrap_or_default();
            SoftwareAppWithReleases {
                app,
                releases: rels,
            }
        })
        .collect()
}

fn public_app(item: SoftwareAppWithReleases) -> Value {
    let mut result = json!(item);
    for release in result["releases"].as_array_mut().unwrap() {
        release.as_object_mut().unwrap().remove("filePath");
    }
    result
}

fn validate_showcase(raw: Option<Value>) -> AppResult<Option<Value>> {
    let Some(val) = raw else {
        return Ok(None);
    };
    let Some(obj) = val.as_object() else {
        return Err(AppError::BadRequest("展示配置格式不正确".into()));
    };

    let mut clean_shots = Vec::new();
    if let Some(shots) = obj.get("screenshots") {
        let arr = shots
            .as_array()
            .ok_or_else(|| AppError::BadRequest("截图列表格式不正确".into()))?;
        if arr.len() > 20 {
            return Err(AppError::BadRequest("截图数量不能超过 20 张".into()));
        }
        for item in arr {
            let raw_url = item
                .as_str()
                .ok_or_else(|| AppError::BadRequest("截图地址必须为字符串".into()))?;
            if !raw_url.trim().is_empty() {
                clean_shots.push(validate_media_or_http_url(raw_url, "软件截图地址")?);
            }
        }
    }

    let requirements = obj
        .get("requirements")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim();
    let instructions = obj
        .get("instructions")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim();
    let faq = obj.get("faq").and_then(Value::as_str).unwrap_or("").trim();
    for (text, label) in [
        (requirements, "系统要求"),
        (instructions, "使用说明"),
        (faq, "常见问题"),
    ] {
        if text.chars().count() > 10_000 {
            return Err(AppError::BadRequest(format!(
                "{label}长度不能超过 10000 个字符"
            )));
        }
    }

    let clean = json!({
        "screenshots": clean_shots,
        "requirements": requirements,
        "instructions": instructions,
        "faq": faq,
    });
    Ok(Some(clean))
}

fn build_etag_json_response(req_headers: &HeaderMap, body: Vec<u8>) -> AppResult<Response> {
    let etag = compute_etag(&body);

    if etag_matches(req_headers, &etag) {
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

async fn list_public_software(
    State(state): State<AppState>,
    req_headers: HeaderMap,
) -> AppResult<Response> {
    let apps = sqlx::query_as::<_, SoftwareApp>(
        "SELECT * FROM software_apps WHERE is_visible ORDER BY is_featured DESC, sort_order, id DESC",
    )
    .fetch_all(&state.pool)
    .await?;
    let releases = sqlx::query_as::<_, SoftwareRelease>(
        "SELECT DISTINCT ON (r.app_id, r.platform, LOWER(r.arch)) r.*
         FROM software_releases r JOIN software_apps a ON a.id = r.app_id
         WHERE r.is_visible AND a.is_visible AND r.channel = 'stable'
         ORDER BY r.app_id, r.platform, LOWER(r.arch), r.is_latest DESC, r.created_at DESC, r.id DESC",
    )
    .fetch_all(&state.pool)
    .await?;
    let list: Vec<Value> = attach_releases(apps, releases)
        .into_iter()
        .map(|item| {
            let mut value = public_app(item);
            value["description"] = json!("");
            value["showcase"] = json!({});
            for r in value["releases"].as_array_mut().unwrap() {
                r["changelog"] = json!("");
                r["sha256"] = json!("");
            }
            value
        })
        .collect();

    let envelope = ApiResponse {
        code: 0,
        message: "ok".to_string(),
        data: list,
    };
    let body = serde_json::to_vec(&envelope).map_err(|e| AppError::Internal(e.to_string()))?;
    build_etag_json_response(&req_headers, body)
}

async fn software_detail(
    State(state): State<AppState>,
    req_headers: HeaderMap,
    Path(slug): Path<String>,
) -> AppResult<Response> {
    let app = sqlx::query_as::<_, SoftwareApp>(
        "SELECT a.* FROM software_apps a JOIN software_links l ON l.app_id = a.id
         WHERE l.slug = $1 AND a.is_visible",
    )
    .bind(slug)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("软件不存在或已下架".into()))?;
    let releases = sqlx::query_as::<_, SoftwareRelease>(
        "SELECT * FROM software_releases WHERE app_id = $1 AND is_visible AND channel = 'stable'
         ORDER BY is_latest DESC, created_at DESC, id DESC",
    )
    .bind(app.id)
    .fetch_all(&state.pool)
    .await?;
    let envelope = ApiResponse {
        code: 0,
        message: "ok".to_string(),
        data: public_app(SoftwareAppWithReleases { app, releases }),
    };
    let body = serde_json::to_vec(&envelope).map_err(|e| AppError::Internal(e.to_string()))?;
    build_etag_json_response(&req_headers, body)
}

async fn check_update(
    State(state): State<AppState>,
    req_headers: HeaderMap,
    Path(slug): Path<String>,
    Query(query): Query<CheckUpdateQuery>,
) -> AppResult<Response> {
    let platform = query.platform.trim().to_lowercase();
    validate_platform(&platform)?;
    if query.version_code <= 0 {
        return Err(AppError::BadRequest("versionCode 必须为大于 0 的整数".into()));
    }
    let channel_raw = query
        .channel
        .as_deref()
        .unwrap_or("stable")
        .trim()
        .to_lowercase();
    let channel = validate_channel(&channel_raw)?;
    let requested_arches = parse_arch_list(query.arch.as_deref());

    let (app_id,): (i64,) = sqlx::query_as(
        "SELECT a.id FROM software_apps a JOIN software_links l ON l.app_id = a.id
         WHERE l.slug = $1 AND a.is_visible",
    )
    .bind(slug)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("软件不存在或已下架".into()))?;

    let candidates = sqlx::query_as::<_, SoftwareRelease>(
        "SELECT * FROM software_releases
         WHERE app_id = $1 AND is_visible = TRUE AND update_enabled = TRUE
           AND (platform = $2 OR platform = 'all')
           AND ($3 OR channel = 'stable')
           AND version_code IS NOT NULL AND version_code > 0
         ORDER BY version_code DESC, created_at DESC, id DESC",
    )
    .bind(app_id)
    .bind(&platform)
    .bind(channel == "beta")
    .fetch_all(&state.pool)
    .await?;

    let result = select_update(
        &candidates,
        &platform,
        &requested_arches,
        query.version_code,
        channel,
    );
    let envelope = ApiResponse {
        code: 0,
        message: "ok".to_string(),
        data: result,
    };
    let body = serde_json::to_vec(&envelope).map_err(|e| AppError::Internal(e.to_string()))?;
    build_etag_json_response(&req_headers, body)
}

async fn test_download(
    headers: HeaderMap,
    State(state): State<AppState>,
    _admin: AdminUser,
    Path(id): Path<i64>,
) -> AppResult<Response> {
    let release = sqlx::query_as("SELECT * FROM software_releases WHERE id = $1")
        .bind(id)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::NotFound("版本不存在".into()))?;
    download_response(&state, &release, &headers).await
}

fn should_count_download(method: &Method, headers: &HeaderMap) -> bool {
    if *method != Method::GET {
        return false;
    }
    let Some(range) = headers.get(header::RANGE).and_then(|h| h.to_str().ok()) else {
        return true;
    };
    let trimmed = range.trim();
    // Ignore continuation chunks and 1-byte probe ranges like `bytes=0-0`.
    trimmed.starts_with("bytes=0-") && trimmed != "bytes=0-0"
}

pub fn parse_single_byte_range(range_header: &str, total_len: u64) -> Option<(u64, u64)> {
    if total_len == 0 {
        return None;
    }
    let spec = range_header.trim().strip_prefix("bytes=")?;
    if spec.contains(',') {
        return None;
    }
    let (start_part, end_part) = spec.split_once('-')?;
    let start_part = start_part.trim();
    let end_part = end_part.trim();

    if start_part.is_empty() {
        let suffix_len: u64 = end_part.parse().ok()?;
        if suffix_len == 0 {
            return None;
        }
        let start = total_len.saturating_sub(suffix_len);
        return Some((start, total_len - 1));
    }

    let start: u64 = start_part.parse().ok()?;
    if start >= total_len {
        return None;
    }

    if end_part.is_empty() {
        return Some((start, total_len - 1));
    }

    let raw_end: u64 = end_part.parse().ok()?;
    if raw_end < start {
        return None;
    }
    Some((start, raw_end.min(total_len - 1)))
}

async fn download_release(
    method: Method,
    peer: PeerAddr,
    headers: HeaderMap,
    State(state): State<AppState>,
    Path(release_id): Path<i64>,
) -> AppResult<Response> {
    let release: SoftwareRelease = sqlx::query_as(
        r#"
        SELECT r.*
        FROM software_releases r
        INNER JOIN software_apps a ON a.id = r.app_id
        WHERE r.id = $1 AND r.is_visible = TRUE AND a.is_visible = TRUE
        "#,
    )
    .bind(release_id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("安装包不存在或已下架".into()))?;

    let response = download_response(&state, &release, &headers).await?;

    if response.status() != StatusCode::RANGE_NOT_SATISFIABLE
        && should_count_download(&method, &headers)
    {
        let client_ip = client_ip_from_req(&headers, peer, &state);
        let should_increment = {
            let mut cd = state.download_cooldown.lock().await;
            cd.allow(
                format!("{client_ip}:{}", release.id),
                DOWNLOAD_DEDUP_COOLDOWN,
            )
        };

        if should_increment {
            let updated: Option<(i64,)> = sqlx::query_as(
                r#"
                WITH rel AS (
                    UPDATE software_releases r
                    SET download_count = r.download_count + 1
                    FROM software_apps a
                    WHERE r.id = $1
                      AND r.is_visible = TRUE
                      AND a.id = r.app_id
                      AND a.is_visible = TRUE
                    RETURNING r.app_id
                )
                UPDATE software_apps a
                SET total_downloads = a.total_downloads + 1
                FROM rel
                WHERE a.id = rel.app_id
                RETURNING a.id
                "#,
            )
            .bind(release.id)
            .fetch_optional(&state.pool)
            .await?;

            if updated.is_none() {
                return Err(AppError::NotFound("安装包不存在或已下架".into()));
            }
        }
    }
    Ok(response)
}

async fn download_response(
    state: &AppState,
    release: &SoftwareRelease,
    req_headers: &HeaderMap,
) -> AppResult<Response> {
    if release.source_type == "external" {
        return Ok(Redirect::temporary(&release.file_path).into_response());
    }

    let stored_name = release
        .file_path
        .strip_prefix("/uploads/releases/")
        .ok_or_else(|| AppError::NotFound("安装包文件丢失".into()))?;
    if stored_name.contains('/') || stored_name.contains('\\') || stored_name.contains("..") {
        return Err(AppError::NotFound("安装包文件丢失".into()));
    }

    let disk_path = state.config.upload_dir.join("releases").join(stored_name);
    let meta = fs::metadata(&disk_path)
        .await
        .map_err(|_| AppError::NotFound("安装包文件在磁盘上不存在".into()))?;
    if !meta.is_file() {
        return Err(AppError::NotFound("安装包文件在磁盘上不存在".into()));
    }

    let safe_ascii = release
        .file_name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect::<String>();
    let encoded_utf8 = encode_rfc5987_filename(&release.file_name);
    let disposition =
        format!("attachment; filename=\"{safe_ascii}\"; filename*=UTF-8''{encoded_utf8}");

    let total_len = meta.len();

    let mut res = if state.config.nginx_accel_redirect {
        let mut r = Response::builder()
            .status(StatusCode::OK)
            .body(Body::empty())
            .map_err(|e| AppError::Internal(e.to_string()))?;
        if let Ok(hv) = HeaderValue::from_str(&format!("/internal-releases/{stored_name}")) {
            r.headers_mut().insert("X-Accel-Redirect", hv);
        }
        r
    } else if let Some(range_raw) = req_headers.get(header::RANGE).and_then(|v| v.to_str().ok()) {
        if let Some((start, end)) = parse_single_byte_range(range_raw, total_len) {
            let mut file = fs::File::open(&disk_path)
                .await
                .map_err(|_| AppError::NotFound("无法读取安装包文件".into()))?;
            file.seek(SeekFrom::Start(start))
                .await
                .map_err(|e| AppError::Internal(format!("定位安装包字节偏移失败: {e}")))?;
            let part_len = end - start + 1;
            let mut r = Response::builder()
                .status(StatusCode::PARTIAL_CONTENT)
                .body(Body::from_stream(ReaderStream::new(file.take(part_len))))
                .map_err(|e| AppError::Internal(e.to_string()))?;
            r.headers_mut()
                .insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
            if let Ok(hv) = HeaderValue::from_str(&part_len.to_string()) {
                r.headers_mut().insert(header::CONTENT_LENGTH, hv);
            }
            if let Ok(hv) = HeaderValue::from_str(&format!("bytes {start}-{end}/{total_len}")) {
                r.headers_mut().insert(header::CONTENT_RANGE, hv);
            }
            r
        } else {
            let mut r = Response::builder()
                .status(StatusCode::RANGE_NOT_SATISFIABLE)
                .body(Body::empty())
                .map_err(|e| AppError::Internal(e.to_string()))?;
            r.headers_mut()
                .insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
            if let Ok(hv) = HeaderValue::from_str(&format!("bytes */{total_len}")) {
                r.headers_mut().insert(header::CONTENT_RANGE, hv);
            }
            return Ok(r);
        }
    } else {
        let file = fs::File::open(&disk_path)
            .await
            .map_err(|_| AppError::NotFound("无法读取安装包文件".into()))?;
        let mut r = Response::builder()
            .status(StatusCode::OK)
            .body(Body::from_stream(ReaderStream::new(file)))
            .map_err(|e| AppError::Internal(e.to_string()))?;
        r.headers_mut()
            .insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
        if let Ok(hv) = HeaderValue::from_str(&total_len.to_string()) {
            r.headers_mut().insert(header::CONTENT_LENGTH, hv);
        }
        r
    };

    if let Ok(hv) = HeaderValue::from_str(&disposition) {
        res.headers_mut().insert(header::CONTENT_DISPOSITION, hv);
    }
    res.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/octet-stream"),
    );
    res.headers_mut().insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    Ok(res)
}

async fn list_admin_software(
    State(state): State<AppState>,
    _admin: AdminUser,
) -> AppResult<Json<ApiResponse<Vec<SoftwareAppWithReleases>>>> {
    let apps: Vec<SoftwareApp> =
        sqlx::query_as("SELECT * FROM software_apps ORDER BY sort_order ASC, id DESC")
            .fetch_all(&state.pool)
            .await?;

    let releases: Vec<SoftwareRelease> = sqlx::query_as(
        "SELECT * FROM software_releases ORDER BY is_latest DESC, created_at DESC, id DESC",
    )
    .fetch_all(&state.pool)
    .await?;

    Ok(ApiResponse::ok(attach_releases(apps, releases)))
}

async fn reorder_software_apps(
    State(state): State<AppState>,
    _admin: AdminUser,
    Json(req): Json<ReorderSoftwareRequest>,
) -> AppResult<Json<ApiResponse<bool>>> {
    if req.ids.is_empty() {
        return Ok(ApiResponse::ok(true));
    }
    let mut tx = begin_change(&state.pool).await?;
    for (idx, id) in req.ids.iter().enumerate() {
        sqlx::query("UPDATE software_apps SET sort_order = $1 WHERE id = $2")
            .bind(idx as i32)
            .bind(id)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(ApiResponse::ok(true))
}

async fn list_software_links(
    State(state): State<AppState>,
    _admin: AdminUser,
    Path(id): Path<i64>,
) -> AppResult<Json<ApiResponse<Vec<String>>>> {
    let rows: Vec<(String,)> =
        sqlx::query_as("SELECT slug FROM software_links WHERE app_id = $1 ORDER BY slug ASC")
            .bind(id)
            .fetch_all(&state.pool)
            .await?;
    Ok(ApiResponse::ok(rows.into_iter().map(|(s,)| s).collect()))
}

async fn delete_software_link(
    State(state): State<AppState>,
    _admin: AdminUser,
    Path((id, slug)): Path<(i64, String)>,
) -> AppResult<Json<ApiResponse<bool>>> {
    let current: Option<(String,)> = sqlx::query_as("SELECT slug FROM software_apps WHERE id = $1")
        .bind(id)
        .fetch_optional(&state.pool)
        .await?;
    let Some((active_slug,)) = current else {
        return Err(AppError::NotFound("软件不存在".into()));
    };
    if active_slug == slug {
        return Err(AppError::BadRequest(
            "不能删除当前正在使用的软件标识".into(),
        ));
    }

    let affected = sqlx::query("DELETE FROM software_links WHERE app_id = $1 AND slug = $2")
        .bind(id)
        .bind(&slug)
        .execute(&state.pool)
        .await?
        .rows_affected();

    if affected == 0 {
        return Err(AppError::NotFound("历史链接不存在".into()));
    }
    Ok(ApiResponse::ok(true))
}

fn validate_app_text_fields(req: &UpsertSoftwareAppRequest) -> AppResult<String> {
    let name = req.name.trim();
    if name.is_empty() || name.chars().count() > 128 {
        return Err(AppError::BadRequest(
            "软件名称长度应为 1 至 128 个字符".into(),
        ));
    }
    if req
        .summary
        .as_deref()
        .is_some_and(|s| s.trim().chars().count() > 255)
    {
        return Err(AppError::BadRequest("一句话亮点不能超过 255 个字符".into()));
    }
    if req
        .description
        .as_deref()
        .is_some_and(|d| d.trim().chars().count() > 20_000)
    {
        return Err(AppError::BadRequest(
            "详细介绍长度不能超过 20000 个字符".into(),
        ));
    }
    if req
        .icon_bg
        .as_deref()
        .is_some_and(|bg| bg.trim().chars().count() > 32)
    {
        return Err(AppError::BadRequest(
            "图标底色长度不能超过 32 个字符".into(),
        ));
    }
    Ok(name.to_string())
}

async fn create_software_app(
    State(state): State<AppState>,
    _admin: AdminUser,
    Json(req): Json<UpsertSoftwareAppRequest>,
) -> AppResult<Json<ApiResponse<SoftwareApp>>> {
    let name = validate_app_text_fields(&req)?;
    let (icon_type, icon_value) = resolve_and_validate_icon(
        req.icon_type,
        req.icon_value,
        "lucide",
        "Package",
        "软件图标",
    )?;

    let homepage = validate_optional_http_url(req.homepage_url, "官网链接")?;
    let repo = validate_optional_http_url(req.repo_url, "源码仓库")?;
    let package_name = validate_optional_package_name(req.package_name)?;
    let showcase = validate_showcase(req.showcase)?.unwrap_or_else(|| json!({}));

    let slug = match req.slug.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(explicit) => validate_explicit_slug(explicit)?,
        None => sanitize_slug(&name),
    };
    let clean_tags = match &req.tags {
        Some(t) => validate_tags_list(t)?,
        None => Vec::new(),
    };
    let tags_json = serde_json::to_value(clean_tags).unwrap_or_else(|_| json!([]));

    let mut tx = begin_change(&state.pool).await?;
    let next_order = match req.sort_order {
        Some(v) => v,
        None => {
            let (max_ord,): (Option<i32>,) =
                sqlx::query_as("SELECT MAX(sort_order) FROM software_apps")
                    .fetch_one(&mut *tx)
                    .await?;
            max_ord.map(|v| v + 1).unwrap_or(0)
        }
    };

    let app: SoftwareApp = sqlx::query_as(
        r#"
        INSERT INTO software_apps (
            slug, name, package_name, summary, description, icon_type, icon_value, icon_bg,
            homepage_url, repo_url, tags, sort_order, is_featured, is_visible, showcase
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
        RETURNING *
        "#,
    )
    .bind(&slug)
    .bind(name)
    .bind(package_name)
    .bind(req.summary.unwrap_or_default().trim())
    .bind(req.description.unwrap_or_default().trim())
    .bind(&icon_type)
    .bind(&icon_value)
    .bind(req.icon_bg.unwrap_or_else(|| "#059669".to_string()))
    .bind(homepage)
    .bind(repo)
    .bind(tags_json)
    .bind(next_order)
    .bind(req.is_featured.unwrap_or(false))
    .bind(req.is_visible.unwrap_or(true))
    .bind(showcase)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| {
        if e.as_database_error()
            .is_some_and(|db| db.is_unique_violation())
        {
            AppError::BadRequest("软件标识（slug）或历史链接已被占用，请换一个".into())
        } else {
            AppError::Database(e)
        }
    })?;

    tx.commit().await?;
    Ok(ApiResponse::ok(app))
}

async fn update_software_app(
    State(state): State<AppState>,
    _admin: AdminUser,
    Path(id): Path<i64>,
    Json(req): Json<UpsertSoftwareAppRequest>,
) -> AppResult<Json<ApiResponse<SoftwareApp>>> {
    let name = validate_app_text_fields(&req)?;
    let homepage = validate_optional_http_url(req.homepage_url, "官网链接")?;
    let repo = validate_optional_http_url(req.repo_url, "源码仓库")?;
    let package_name = validate_optional_package_name(req.package_name)?;
    let showcase = validate_showcase(req.showcase)?;
    let slug_opt = req
        .slug
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(validate_explicit_slug)
        .transpose()?;

    let mut tx = begin_change(&state.pool).await?;
    let existing: SoftwareApp =
        sqlx::query_as("SELECT * FROM software_apps WHERE id = $1 FOR UPDATE")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or_else(|| AppError::NotFound("软件不存在".into()))?;

    let (icon_type, icon_value) = resolve_and_validate_icon(
        req.icon_type,
        req.icon_value,
        &existing.icon_type,
        &existing.icon_value,
        "软件图标",
    )?;
    let tags_json = match req.tags {
        Some(t) => serde_json::to_value(validate_tags_list(&t)?).unwrap_or_else(|_| json!([])),
        None => existing.tags,
    };
    let summary = req
        .summary
        .map(|s| s.trim().to_string())
        .unwrap_or(existing.summary);
    let description = req
        .description
        .map(|d| d.trim().to_string())
        .unwrap_or(existing.description);

    let app: SoftwareApp = sqlx::query_as(
        r#"
        UPDATE software_apps
        SET slug = COALESCE($1, slug),
            name = $2,
            summary = $3,
            description = $4,
            icon_type = $5,
            icon_value = $6,
            icon_bg = COALESCE($7, icon_bg),
            homepage_url = $8,
            repo_url = $9,
            tags = $10,
            sort_order = COALESCE($11, sort_order),
            is_featured = COALESCE($12, is_featured),
            is_visible = COALESCE($13, is_visible),
            showcase = COALESCE($15, showcase),
            package_name = $16
        WHERE id = $14
        RETURNING *
        "#,
    )
    .bind(slug_opt)
    .bind(name)
    .bind(summary)
    .bind(description)
    .bind(icon_type)
    .bind(icon_value)
    .bind(req.icon_bg.map(|s| s.trim().to_string()))
    .bind(homepage)
    .bind(repo)
    .bind(tags_json)
    .bind(req.sort_order)
    .bind(req.is_featured)
    .bind(req.is_visible)
    .bind(id)
    .bind(showcase)
    .bind(package_name)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| {
        if e.as_database_error()
            .is_some_and(|db| db.is_unique_violation())
        {
            AppError::BadRequest("该标识或历史链接已被其他软件使用".into())
        } else {
            AppError::Database(e)
        }
    })?
    .ok_or_else(|| AppError::NotFound("软件不存在".into()))?;

    tx.commit().await?;
    Ok(ApiResponse::ok(app))
}

async fn delete_software_app(
    State(state): State<AppState>,
    _admin: AdminUser,
    Path(id): Path<i64>,
) -> AppResult<Json<ApiResponse<bool>>> {
    let mut tx = lock_app(&state.pool, id).await?;
    let releases: Vec<SoftwareRelease> =
        sqlx::query_as("SELECT * FROM software_releases WHERE app_id = $1")
            .bind(id)
            .fetch_all(&mut *tx)
            .await?;

    let rows = sqlx::query("DELETE FROM software_apps WHERE id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?
        .rows_affected();

    if rows == 0 {
        return Err(AppError::NotFound("软件不存在".into()));
    }

    tx.commit().await?;

    for r in releases {
        remove_release_file_if_local(&state.config.upload_dir, &r.source_type, &r.file_path).await;
    }

    Ok(ApiResponse::ok(true))
}

fn validate_version(raw: &str) -> AppResult<&str> {
    let version = raw.trim();
    if version.is_empty() || version.chars().count() > 64 {
        return Err(AppError::BadRequest("版本号长度应为 1 至 64 个字符".into()));
    }
    Ok(version)
}

fn validate_changelog(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed.chars().count() > 10_000 {
        return Err(AppError::BadRequest(
            "更新日志长度不能超过 10000 个字符".into(),
        ));
    }
    Ok(trimmed.to_string())
}

async fn lock_app_row(
    pool: &sqlx::PgPool,
    app_id: i64,
) -> AppResult<(sqlx::Transaction<'_, sqlx::Postgres>, Option<String>)> {
    let mut tx = begin_change(pool).await?;
    let row: (Option<String>,) =
        sqlx::query_as("SELECT package_name FROM software_apps WHERE id = $1 FOR UPDATE")
            .bind(app_id)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or_else(|| AppError::NotFound("目标软件不存在".into()))?;
    Ok((tx, row.0))
}

async fn lock_app(
    pool: &sqlx::PgPool,
    app_id: i64,
) -> AppResult<sqlx::Transaction<'_, sqlx::Postgres>> {
    let (tx, _) = lock_app_row(pool, app_id).await?;
    Ok(tx)
}

async fn check_duplicate_version_code(
    tx: &mut sqlx::PgConnection,
    app_id: i64,
    platform: &str,
    arch: &str,
    channel: &str,
    version_code: i32,
    exclude_id: Option<i64>,
) -> AppResult<()> {
    let dup: Option<(i64,)> = sqlx::query_as(
        "SELECT id FROM software_releases
         WHERE app_id = $1 AND platform = $2 AND LOWER(arch) = LOWER($3)
           AND channel = $4 AND version_code = $5 AND is_visible = TRUE
           AND ($6::bigint IS NULL OR id <> $6)
         LIMIT 1",
    )
    .bind(app_id)
    .bind(platform)
    .bind(arch)
    .bind(channel)
    .bind(version_code)
    .bind(exclude_id)
    .fetch_optional(&mut *tx)
    .await?;

    if dup.is_some() {
        return Err(AppError::BadRequest(format!(
            "该通道（{channel}）的 {platform}/{arch} 槽位已存在可见的 versionCode={version_code} 版本"
        )));
    }
    Ok(())
}

/// Ensure at most one latest release per `(app_id, platform, arch, channel)` and promote a fallback if needed.
async fn ensure_latest_for_slot(
    tx: &mut sqlx::PgConnection,
    app_id: i64,
    platform: &str,
    arch: &str,
    channel: &str,
    promoted_id: Option<i64>,
) -> AppResult<()> {
    if let Some(id) = promoted_id {
        sqlx::query(
            "UPDATE software_releases SET is_latest = FALSE
             WHERE app_id = $1 AND platform = $2 AND LOWER(arch) = LOWER($3)
               AND channel = $4 AND id <> $5 AND is_latest",
        )
        .bind(app_id)
        .bind(platform)
        .bind(arch)
        .bind(channel)
        .bind(id)
        .execute(&mut *tx)
        .await?;
        return Ok(());
    }

    let has_visible_latest: Option<(i64,)> = sqlx::query_as(
        "SELECT id FROM software_releases
         WHERE app_id = $1 AND platform = $2 AND LOWER(arch) = LOWER($3)
           AND channel = $4 AND is_visible = TRUE AND is_latest = TRUE
         LIMIT 1",
    )
    .bind(app_id)
    .bind(platform)
    .bind(arch)
    .bind(channel)
    .fetch_optional(&mut *tx)
    .await?;

    if has_visible_latest.is_none() {
        sqlx::query(
            r#"
            UPDATE software_releases
            SET is_latest = TRUE
            WHERE id = (
                SELECT id FROM software_releases
                WHERE app_id = $1 AND platform = $2 AND LOWER(arch) = LOWER($3)
                  AND channel = $4 AND is_visible = TRUE
                ORDER BY created_at DESC, id DESC
                LIMIT 1
            )
            "#,
        )
        .bind(app_id)
        .bind(platform)
        .bind(arch)
        .bind(channel)
        .execute(&mut *tx)
        .await?;
    }

    Ok(())
}

async fn commit_release(
    mut tx: sqlx::Transaction<'_, sqlx::Postgres>,
    release: &SoftwareRelease,
) -> AppResult<()> {
    if release.is_latest && release.is_visible {
        ensure_latest_for_slot(
            &mut tx,
            release.app_id,
            &release.platform,
            &release.arch,
            &release.channel,
            Some(release.id),
        )
        .await?;
    } else {
        ensure_latest_for_slot(
            &mut tx,
            release.app_id,
            &release.platform,
            &release.arch,
            &release.channel,
            None,
        )
        .await?;
    }
    tx.commit().await?;
    Ok(())
}

fn validate_arch(raw: &str) -> AppResult<&str> {
    let arch = raw.trim();
    if arch.is_empty() || arch.chars().count() > 32 {
        return Err(AppError::BadRequest("架构长度应为 1 至 32 个字符".into()));
    }
    Ok(arch)
}

fn validate_optional_sha256(raw: Option<String>) -> AppResult<String> {
    let Some(val) = raw else {
        return Ok(String::new());
    };
    let trimmed = val.trim().to_lowercase();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    if trimmed.len() != 64 || !trimmed.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(AppError::BadRequest(
            "SHA-256 必须为 64 位十六进制字符串".into(),
        ));
    }
    Ok(trimmed)
}

fn parse_optional_bool_field(raw: &str) -> Option<bool> {
    let norm = raw.trim().to_ascii_lowercase();
    if norm.is_empty() {
        None
    } else {
        Some(matches!(norm.as_str(), "1" | "true" | "yes"))
    }
}

fn parse_optional_i32_field(raw: &str, label: &str) -> AppResult<Option<i32>> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let parsed = trimmed
        .parse::<i32>()
        .map_err(|_| AppError::BadRequest(format!("{label} 必须为整数")))?;
    validate_version_code(Some(parsed), label)
}

pub async fn ingest_uploaded_release(
    state: &AppState,
    app_id: i64,
    mut multipart: Multipart,
    defaults: UploadDefaults,
) -> AppResult<SoftwareRelease> {
    let exists: Option<(i64,)> = sqlx::query_as("SELECT id FROM software_apps WHERE id = $1")
        .bind(app_id)
        .fetch_optional(&state.pool)
        .await?;
    if exists.is_none() {
        return Err(AppError::NotFound("目标软件不存在".into()));
    }

    let mut version: Option<String> = None;
    let mut version_code: Option<i32> = None;
    let mut platform: Option<String> = None;
    let mut arch: Option<String> = None;
    let mut channel: Option<String> = None;
    let mut changelog = String::new();
    let mut is_latest = true;
    let mut is_visible = true;
    let mut update_enabled: Option<bool> = None;
    let mut force_update = false;
    let mut min_supported_code: Option<i32> = None;
    let mut saved_file = None;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::BadRequest(format!("解析上传表单失败: {e}")))?
    {
        let name = field.name().unwrap_or("").to_string();
        match name.as_str() {
            "version" => {
                let raw = field
                    .text()
                    .await
                    .map_err(|e| AppError::BadRequest(format!("读取版本号失败: {e}")))?;
                let trimmed = raw.trim();
                if !trimmed.is_empty() {
                    validate_version(trimmed)?;
                    version = Some(trimmed.to_string());
                }
            }
            "versionCode" => {
                let raw = field
                    .text()
                    .await
                    .map_err(|e| AppError::BadRequest(format!("读取 versionCode 失败: {e}")))?;
                if let Some(code) = parse_optional_i32_field(&raw, "versionCode")? {
                    version_code = Some(code);
                }
            }
            "platform" => {
                let p = field
                    .text()
                    .await
                    .map_err(|e| AppError::BadRequest(format!("读取目标平台失败: {e}")))?
                    .trim()
                    .to_lowercase();
                if !p.is_empty() {
                    validate_platform(&p)?;
                    platform = Some(p);
                }
            }
            "arch" => {
                let a = field
                    .text()
                    .await
                    .map_err(|e| AppError::BadRequest(format!("读取架构失败: {e}")))?
                    .trim()
                    .to_string();
                if !a.is_empty() {
                    validate_arch(&a)?;
                    arch = Some(a);
                }
            }
            "channel" => {
                let c = field
                    .text()
                    .await
                    .map_err(|e| AppError::BadRequest(format!("读取发布通道失败: {e}")))?
                    .trim()
                    .to_lowercase();
                if !c.is_empty() {
                    validate_channel(&c)?;
                    channel = Some(c);
                }
            }
            "changelog" => {
                let raw = field
                    .text()
                    .await
                    .map_err(|e| AppError::BadRequest(format!("读取更新日志失败: {e}")))?;
                changelog = validate_changelog(&raw)?;
            }
            "isLatest" => {
                let raw = field
                    .text()
                    .await
                    .map_err(|e| AppError::BadRequest(format!("读取 isLatest 失败: {e}")))?;
                if let Some(v) = parse_optional_bool_field(&raw) {
                    is_latest = v;
                }
            }
            "isVisible" => {
                let raw = field
                    .text()
                    .await
                    .map_err(|e| AppError::BadRequest(format!("读取 isVisible 失败: {e}")))?;
                if let Some(v) = parse_optional_bool_field(&raw) {
                    is_visible = v;
                }
            }
            "updateEnabled" => {
                let raw = field
                    .text()
                    .await
                    .map_err(|e| AppError::BadRequest(format!("读取 updateEnabled 失败: {e}")))?;
                if let Some(v) = parse_optional_bool_field(&raw) {
                    update_enabled = Some(v);
                }
            }
            "forceUpdate" => {
                let raw = field
                    .text()
                    .await
                    .map_err(|e| AppError::BadRequest(format!("读取 forceUpdate 失败: {e}")))?;
                if let Some(v) = parse_optional_bool_field(&raw) {
                    force_update = v;
                }
            }
            "minSupportedCode" => {
                let raw = field
                    .text()
                    .await
                    .map_err(|e| AppError::BadRequest(format!("读取 minSupportedCode 失败: {e}")))?;
                if let Some(code) = parse_optional_i32_field(&raw, "minSupportedCode")? {
                    min_supported_code = Some(code);
                }
            }
            "file" => {
                if saved_file.is_some() {
                    return Err(AppError::BadRequest("每次只能上传一个安装包".into()));
                }
                saved_file =
                    Some(stream_save_release_field(&state.config.upload_dir, field).await?);
            }
            _ => {}
        }
    }

    let mut saved =
        saved_file.ok_or_else(|| AppError::BadRequest("请选择要上传的安装包文件".into()))?;

    let (resolved_version, resolved_version_code, resolved_platform, resolved_arch, apk_pkg) =
        if saved.display_name.to_ascii_lowercase().ends_with(".apk") {
            let disk_path = saved
                .disk_path()
                .ok_or_else(|| AppError::Internal("安装包临时路径缺失".into()))?
                .to_path_buf();
            let apk = tokio::task::spawn_blocking(move || parse_apk_file(&disk_path))
                .await
                .map_err(|e| AppError::Internal(format!("APK 解析任务异常: {e}")))??;

            let ver = match version {
                Some(v) => {
                    if strip_v_prefix(&v) != strip_v_prefix(&apk.version_name) {
                        return Err(AppError::BadRequest(format!(
                            "填写的版本号（{v}）与 APK 清单 versionName（{}）不一致",
                            apk.version_name
                        )));
                    }
                    v
                }
                None => validate_version(&apk.version_name)?.to_string(),
            };
            let code = match version_code {
                Some(c) => {
                    if c != apk.version_code {
                        return Err(AppError::BadRequest(format!(
                            "填写的 versionCode（{c}）与 APK 清单 versionCode（{}）不一致",
                            apk.version_code
                        )));
                    }
                    Some(c)
                }
                None => Some(apk.version_code),
            };
            let plat = platform.unwrap_or_else(|| "android".to_string());
            let ar = match arch {
                Some(a) if !a.eq_ignore_ascii_case("auto") => {
                    let norm = crate::services::update_check::normalize_arch(&a);
                    if norm != "universal"
                        && norm != "any"
                        && !apk.abis.is_empty()
                        && !apk
                            .abis
                            .iter()
                            .any(|abi| crate::services::update_check::normalize_arch(abi) == norm)
                    {
                        return Err(AppError::BadRequest(format!(
                            "指定的架构（{a}）与 APK 实际包含的 ABI（{}）不匹配",
                            apk.abis.join(", ")
                        )));
                    }
                    a
                }
                _ => apk.detected_arch,
            };
            (ver, code, plat, ar, Some(apk.package_name))
        } else {
            let ver = version
                .ok_or_else(|| AppError::BadRequest("版本号长度应为 1 至 64 个字符".into()))?;
            let plat = platform.unwrap_or_else(|| "windows".to_string());
            let ar = match arch {
                Some(a) if !a.eq_ignore_ascii_case("auto") => a,
                _ => "x64".to_string(),
            };
            (ver, version_code, plat, ar, None)
        };

    let version = validate_version(&resolved_version)?.to_string();
    let version_code = validate_version_code(resolved_version_code, "versionCode")?;
    let min_supported_code = validate_version_code(min_supported_code, "minSupportedCode")?;
    validate_platform(&resolved_platform)?;
    let arch = validate_arch(&resolved_arch)?.to_string();
    let channel_raw = channel.unwrap_or_else(|| defaults.default_channel.trim().to_lowercase());
    let channel = validate_channel(&channel_raw)?.to_string();
    let update_enabled = update_enabled.unwrap_or(if channel == "beta" {
        defaults.default_update_enabled_for_beta
    } else {
        defaults.default_update_enabled_for_stable
    });
    let changelog = validate_changelog(&changelog)?;

    let (mut tx, app_package_name) = lock_app_row(&state.pool, app_id).await?;
    if let (Some(expected), Some(actual)) = (
        app_package_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty()),
        apk_pkg.as_deref(),
    ) && expected != actual
    {
        return Err(AppError::BadRequest(format!(
            "APK 包名（{actual}）与软件绑定的包名（{expected}）不一致"
        )));
    }

    if is_visible
        && let Some(code) = version_code
    {
        check_duplicate_version_code(
            &mut tx,
            app_id,
            &resolved_platform,
            &arch,
            &channel,
            code,
            None,
        )
        .await?;
    }

    let release: SoftwareRelease = sqlx::query_as(
        r#"
        INSERT INTO software_releases (
            app_id, version, version_code, channel, platform, arch, source_type,
            file_path, file_name, file_size, sha256, changelog,
            is_latest, update_enabled, force_update, min_supported_code, is_visible
        ) VALUES ($1,$2,$3,$4,$5,$6,'local',$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
        RETURNING *
        "#,
    )
    .bind(app_id)
    .bind(&version)
    .bind(version_code)
    .bind(&channel)
    .bind(&resolved_platform)
    .bind(&arch)
    .bind(&saved.file_path)
    .bind(&saved.display_name)
    .bind(saved.file_size)
    .bind(&saved.sha256)
    .bind(&changelog)
    .bind(is_latest)
    .bind(update_enabled)
    .bind(force_update)
    .bind(min_supported_code)
    .bind(is_visible)
    .fetch_one(&mut *tx)
    .await?;
    commit_release(tx, &release).await?;

    saved.keep();
    Ok(release)
}

async fn upload_release(
    State(state): State<AppState>,
    _admin: AdminUser,
    Path(app_id): Path<i64>,
    multipart: Multipart,
) -> AppResult<Json<ApiResponse<SoftwareRelease>>> {
    let release = ingest_uploaded_release(
        &state,
        app_id,
        multipart,
        UploadDefaults {
            default_channel: "stable".to_string(),
            default_update_enabled_for_beta: true,
            default_update_enabled_for_stable: true,
        },
    )
    .await?;
    Ok(ApiResponse::ok(release))
}

async fn create_external_release(
    State(state): State<AppState>,
    _admin: AdminUser,
    Path(app_id): Path<i64>,
    Json(req): Json<CreateExternalReleaseRequest>,
) -> AppResult<Json<ApiResponse<SoftwareRelease>>> {
    let version = validate_version(&req.version)?;
    let version_code = validate_version_code(req.version_code, "versionCode")?;
    let min_supported_code = validate_version_code(req.min_supported_code, "minSupportedCode")?;
    let channel_raw = req
        .channel
        .unwrap_or_else(|| "stable".to_string())
        .trim()
        .to_lowercase();
    let channel = validate_channel(&channel_raw)?;
    let parsed_url = Url::parse(req.external_url.trim())
        .map_err(|_| AppError::BadRequest("外部下载链接格式不正确".into()))?;
    if !matches!(parsed_url.scheme(), "http" | "https") {
        return Err(AppError::BadRequest("外部下载链接仅支持 http/https".into()));
    }

    let platform = req
        .platform
        .unwrap_or_else(|| "windows".to_string())
        .trim()
        .to_lowercase();
    validate_platform(&platform)?;
    let raw_arch = req.arch.unwrap_or_else(|| "x64".to_string());
    let arch = validate_arch(&raw_arch)?.to_string();
    let file_size = req.file_size.unwrap_or(0);
    if file_size < 0 {
        return Err(AppError::BadRequest("文件大小不能为负数".into()));
    }
    let sha256 = validate_optional_sha256(req.sha256)?;
    let changelog = validate_changelog(req.changelog.as_deref().unwrap_or(""))?;
    let is_latest = req.is_latest.unwrap_or(true);
    let update_enabled = req.update_enabled.unwrap_or(false);
    let force_update = req.force_update.unwrap_or(false);
    let is_visible = req.is_visible.unwrap_or(true);

    validate_external_update_policy(parsed_url.as_str(), &sha256, version_code, update_enabled)?;

    let fallback_name = parsed_url
        .path_segments()
        .and_then(|mut segs| segs.next_back())
        .filter(|s| !s.is_empty())
        .unwrap_or("download-package");
    let file_name = sanitize_display_filename(
        req.file_name
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(fallback_name),
    );

    let mut tx = lock_app(&state.pool, app_id).await?;
    if is_visible
        && let Some(code) = version_code
    {
        check_duplicate_version_code(&mut tx, app_id, &platform, &arch, channel, code, None)
            .await?;
    }

    let release: SoftwareRelease = sqlx::query_as(
        r#"
        INSERT INTO software_releases (
            app_id, version, version_code, channel, platform, arch, source_type,
            file_path, file_name, file_size, sha256, changelog,
            is_latest, update_enabled, force_update, min_supported_code, is_visible
        ) VALUES ($1,$2,$3,$4,$5,$6,'external',$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
        RETURNING *
        "#,
    )
    .bind(app_id)
    .bind(version)
    .bind(version_code)
    .bind(channel)
    .bind(&platform)
    .bind(&arch)
    .bind(parsed_url.as_str())
    .bind(&file_name)
    .bind(file_size)
    .bind(&sha256)
    .bind(&changelog)
    .bind(is_latest)
    .bind(update_enabled)
    .bind(force_update)
    .bind(min_supported_code)
    .bind(is_visible)
    .fetch_one(&mut *tx)
    .await?;
    commit_release(tx, &release).await?;

    Ok(ApiResponse::ok(release))
}

async fn update_release(
    State(state): State<AppState>,
    _admin: AdminUser,
    Path(release_id): Path<i64>,
    Json(req): Json<UpdateReleaseRequest>,
) -> AppResult<Json<ApiResponse<SoftwareRelease>>> {
    let clean_platform = match req.platform {
        Some(p) => {
            let norm = p.trim().to_lowercase();
            validate_platform(&norm)?;
            Some(norm)
        }
        None => None,
    };
    let clean_arch = match req.arch {
        Some(a) => Some(validate_arch(&a)?.to_string()),
        None => None,
    };
    let clean_channel = match req.channel {
        Some(c) => {
            let norm = c.trim().to_lowercase();
            validate_channel(&norm)?;
            Some(norm)
        }
        None => None,
    };
    let clean_version_code = validate_version_code(req.version_code, "versionCode")?;
    let clean_min_supported_code =
        validate_version_code(req.min_supported_code, "minSupportedCode")?;
    let clean_changelog = req
        .changelog
        .as_deref()
        .map(validate_changelog)
        .transpose()?;
    let version = req.version.as_deref().map(validate_version).transpose()?;

    let mut tx = begin_change(&state.pool).await?;
    let previous: SoftwareRelease = sqlx::query_as(
        r#"
        SELECT r.*
        FROM software_releases r
        INNER JOIN software_apps a ON a.id = r.app_id
        WHERE r.id = $1
        FOR UPDATE OF a, r
        "#,
    )
    .bind(release_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("版本记录不存在".into()))?;

    let eff_platform = clean_platform.as_deref().unwrap_or(&previous.platform);
    let eff_arch = clean_arch.as_deref().unwrap_or(&previous.arch);
    let eff_channel = clean_channel.as_deref().unwrap_or(&previous.channel);
    let eff_version_code = clean_version_code.or(previous.version_code);
    let eff_update_enabled = req.update_enabled.unwrap_or(previous.update_enabled);
    let eff_is_visible = req.is_visible.unwrap_or(previous.is_visible);
    let eff_min_supported_code = if req.clear_min_supported_code.unwrap_or(false) {
        None
    } else {
        clean_min_supported_code.or(previous.min_supported_code)
    };

    if previous.source_type == "external" {
        validate_external_update_policy(
            &previous.file_path,
            &previous.sha256,
            eff_version_code,
            eff_update_enabled,
        )?;
    }

    if eff_is_visible
        && let Some(code) = eff_version_code
    {
        check_duplicate_version_code(
            &mut tx,
            previous.app_id,
            eff_platform,
            eff_arch,
            eff_channel,
            code,
            Some(release_id),
        )
        .await?;
    }

    let release: SoftwareRelease = sqlx::query_as(
        r#"
        UPDATE software_releases
        SET version = COALESCE($1, version),
            version_code = $2,
            channel = COALESCE($3, channel),
            platform = COALESCE($4, platform),
            arch = COALESCE($5, arch),
            changelog = COALESCE($6, changelog),
            is_latest = COALESCE($7, is_latest),
            update_enabled = COALESCE($8, update_enabled),
            force_update = COALESCE($9, force_update),
            min_supported_code = $10,
            is_visible = COALESCE($11, is_visible)
        WHERE id = $12
        RETURNING *
        "#,
    )
    .bind(version)
    .bind(eff_version_code)
    .bind(clean_channel)
    .bind(clean_platform)
    .bind(clean_arch)
    .bind(clean_changelog)
    .bind(req.is_latest)
    .bind(req.update_enabled)
    .bind(req.force_update)
    .bind(eff_min_supported_code)
    .bind(req.is_visible)
    .bind(release_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("版本记录不存在".into()))?;

    if previous.platform != release.platform
        || !previous.arch.eq_ignore_ascii_case(&release.arch)
        || previous.channel != release.channel
    {
        ensure_latest_for_slot(
            &mut tx,
            previous.app_id,
            &previous.platform,
            &previous.arch,
            &previous.channel,
            None,
        )
        .await?;
    }

    commit_release(tx, &release).await?;
    Ok(ApiResponse::ok(release))
}

async fn promote_release(
    State(state): State<AppState>,
    _admin: AdminUser,
    Path(release_id): Path<i64>,
    body: Option<Json<PromoteReleaseRequest>>,
) -> AppResult<Json<ApiResponse<SoftwareRelease>>> {
    let req = body.map(|Json(v)| v).unwrap_or_default();
    let clean_min_supported_code =
        validate_version_code(req.min_supported_code, "minSupportedCode")?;

    let mut tx = begin_change(&state.pool).await?;
    let previous: SoftwareRelease = sqlx::query_as(
        r#"
        SELECT r.*
        FROM software_releases r
        INNER JOIN software_apps a ON a.id = r.app_id
        WHERE r.id = $1
        FOR UPDATE OF a, r
        "#,
    )
    .bind(release_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("版本记录不存在".into()))?;

    if previous.channel != "beta" {
        return Err(AppError::BadRequest(
            "仅支持将 beta 通道版本晋升为 stable".into(),
        ));
    }

    let eff_update_enabled = req.update_enabled.unwrap_or(true);
    let eff_force_update = req.force_update.unwrap_or(previous.force_update);
    let eff_min_supported_code = if req.clear_min_supported_code.unwrap_or(false) {
        None
    } else {
        clean_min_supported_code.or(previous.min_supported_code)
    };

    if previous.source_type == "external" {
        validate_external_update_policy(
            &previous.file_path,
            &previous.sha256,
            previous.version_code,
            eff_update_enabled,
        )?;
    }

    if let Some(code) = previous.version_code {
        check_duplicate_version_code(
            &mut tx,
            previous.app_id,
            &previous.platform,
            &previous.arch,
            "stable",
            code,
            Some(release_id),
        )
        .await?;
    }

    let release: SoftwareRelease = sqlx::query_as(
        r#"
        UPDATE software_releases
        SET channel = 'stable',
            is_latest = TRUE,
            is_visible = TRUE,
            update_enabled = $1,
            force_update = $2,
            min_supported_code = $3
        WHERE id = $4
        RETURNING *
        "#,
    )
    .bind(eff_update_enabled)
    .bind(eff_force_update)
    .bind(eff_min_supported_code)
    .bind(release_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("版本记录不存在".into()))?;

    ensure_latest_for_slot(
        &mut tx,
        previous.app_id,
        &previous.platform,
        &previous.arch,
        "beta",
        None,
    )
    .await?;

    commit_release(tx, &release).await?;
    Ok(ApiResponse::ok(release))
}

async fn delete_release(
    State(state): State<AppState>,
    _admin: AdminUser,
    Path(release_id): Path<i64>,
) -> AppResult<Json<ApiResponse<bool>>> {
    let mut tx = begin_change(&state.pool).await?;
    let app_id_opt: Option<(i64,)> = sqlx::query_as(
        r#"
        SELECT a.id
        FROM software_releases r
        INNER JOIN software_apps a ON a.id = r.app_id
        WHERE r.id = $1
        FOR UPDATE OF a
        "#,
    )
    .bind(release_id)
    .fetch_optional(&mut *tx)
    .await?;
    if app_id_opt.is_none() {
        return Err(AppError::NotFound("版本记录不存在".into()));
    }

    let release: SoftwareRelease =
        sqlx::query_as("DELETE FROM software_releases WHERE id = $1 RETURNING *")
            .bind(release_id)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or_else(|| AppError::NotFound("版本记录不存在".into()))?;

    if release.is_latest {
        ensure_latest_for_slot(
            &mut tx,
            release.app_id,
            &release.platform,
            &release.arch,
            &release.channel,
            None,
        )
        .await?;
    }

    tx.commit().await?;

    remove_release_file_if_local(
        &state.config.upload_dir,
        &release.source_type,
        &release.file_path,
    )
    .await;

    Ok(ApiResponse::ok(true))
}

#[cfg(test)]
mod tests {
    use super::{
        parse_single_byte_range, resolve_and_validate_icon, should_count_download, validate_version,
    };
    use axum::http::{HeaderMap, HeaderValue, Method, header};

    #[test]
    fn version_matches_database_character_limit() {
        assert_eq!(validate_version(" v1 ").unwrap(), "v1");
        assert!(validate_version("  ").is_err());
        assert!(validate_version(&"测".repeat(64)).is_ok());
        assert!(validate_version(&"测".repeat(65)).is_err());
    }

    #[test]
    fn skips_head_continuation_and_zero_byte_probe_ranges() {
        let empty = HeaderMap::new();
        assert!(should_count_download(&Method::GET, &empty));
        assert!(!should_count_download(&Method::HEAD, &empty));

        let mut probe = HeaderMap::new();
        probe.insert(header::RANGE, HeaderValue::from_static("bytes=0-0"));
        assert!(!should_count_download(&Method::GET, &probe));

        let mut cont = HeaderMap::new();
        cont.insert(header::RANGE, HeaderValue::from_static("bytes=1024-"));
        assert!(!should_count_download(&Method::GET, &cont));

        let mut full_from_zero = HeaderMap::new();
        full_from_zero.insert(header::RANGE, HeaderValue::from_static("bytes=0-"));
        assert!(should_count_download(&Method::GET, &full_from_zero));
    }

    #[test]
    fn parses_valid_byte_ranges_and_rejects_invalid_ones() {
        assert_eq!(parse_single_byte_range("bytes=0-99", 500), Some((0, 99)));
        assert_eq!(parse_single_byte_range("bytes=100-", 500), Some((100, 499)));
        assert_eq!(parse_single_byte_range("bytes=0-9999", 500), Some((0, 499)));
        assert_eq!(parse_single_byte_range("bytes=-100", 500), Some((400, 499)));
        assert_eq!(parse_single_byte_range("bytes=500-600", 500), None);
        assert_eq!(parse_single_byte_range("bytes=200-100", 500), None);
        assert_eq!(parse_single_byte_range("bytes=0-10, 20-30", 500), None);
    }

    #[test]
    fn icon_validation_catches_omitted_icon_type_on_existing_image() {
        assert!(
            resolve_and_validate_icon(
                None,
                Some("javascript:alert(1)".into()),
                "image",
                "/uploads/icons/old.png",
                "图标"
            )
            .is_err()
        );
        assert!(
            resolve_and_validate_icon(
                Some("image".into()),
                None,
                "text",
                "javascript:alert(1)",
                "图标"
            )
            .is_err()
        );
        let (t, v) = resolve_and_validate_icon(
            None,
            Some("/uploads/icons/new.png".into()),
            "image",
            "/uploads/icons/old.png",
            "图标",
        )
        .unwrap();
        assert_eq!(t, "image");
        assert_eq!(v, "/uploads/icons/new.png");
    }

    #[test]
    fn check_update_query_deserializes_camel_case_fields() {
        let q: super::CheckUpdateQuery = serde_json::from_str(
            r#"{"platform":"android","versionCode":42,"arch":"arm64-v8a,armeabi-v7a","channel":"beta"}"#,
        )
        .unwrap();
        assert_eq!(q.platform, "android");
        assert_eq!(q.version_code, 42);
        assert_eq!(q.arch.as_deref(), Some("arm64-v8a,armeabi-v7a"));
        assert_eq!(q.channel.as_deref(), Some("beta"));
    }
}
