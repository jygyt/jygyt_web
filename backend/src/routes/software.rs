use std::collections::HashMap;

use axum::{
    Json, Router,
    body::Body,
    extract::{DefaultBodyLimit, Multipart, Path, State},
    http::{HeaderValue, Method, StatusCode, header},
    response::{IntoResponse, Redirect, Response},
    routing::{delete, get, post, put},
};
use serde_json::{Value, json};
use tokio::fs;
use tokio_util::io::ReaderStream;
use url::Url;

use crate::auth::AdminUser;
use crate::error::{ApiResponse, AppError, AppResult};
use crate::routes::public::compute_etag;
use crate::models::software::{
    CreateExternalReleaseRequest, SoftwareApp, SoftwareAppWithReleases, SoftwareRelease,
    UpdateReleaseRequest, UpsertSoftwareAppRequest,
};
use crate::services::meta_fetcher::{validate_media_or_http_url, validate_optional_http_url};
use crate::services::software::{
    MAX_RELEASE_UPLOAD_BYTES, encode_rfc5987_filename, remove_release_file_if_local,
    sanitize_display_filename, sanitize_slug, stream_save_release_field, validate_platform,
};
use crate::state::AppState;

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
        .route("/api/admin/downloads/{id}", get(test_download))
        .route("/api/public/software", get(list_public_software))
        .route("/api/public/downloads/{release_id}", get(download_release))
        .route(
            "/api/admin/software",
            get(list_admin_software).post(create_software_app),
        )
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

    let clean = json!({
        "screenshots": clean_shots,
        "requirements": obj.get("requirements").and_then(Value::as_str).unwrap_or("").trim(),
        "instructions": obj.get("instructions").and_then(Value::as_str).unwrap_or("").trim(),
        "faq": obj.get("faq").and_then(Value::as_str).unwrap_or("").trim(),
    });
    Ok(Some(clean))
}

async fn list_public_software(
    State(state): State<AppState>,
    req_headers: axum::http::HeaderMap,
) -> AppResult<Response> {
    let apps = sqlx::query_as::<_, SoftwareApp>(
        "SELECT * FROM software_apps WHERE is_visible ORDER BY is_featured DESC, sort_order, id DESC",
    )
    .fetch_all(&state.pool)
    .await?;
    let releases = sqlx::query_as::<_, SoftwareRelease>(
        "SELECT DISTINCT ON (r.app_id, r.platform, r.arch) r.*
         FROM software_releases r JOIN software_apps a ON a.id = r.app_id
         WHERE r.is_visible AND a.is_visible
         ORDER BY r.app_id, r.platform, r.arch, r.is_latest DESC, r.created_at DESC, r.id DESC",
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
    let etag = compute_etag(&body);

    if req_headers
        .get(header::IF_NONE_MATCH)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.trim() == etag)
    {
        let mut res = Response::builder()
            .status(StatusCode::NOT_MODIFIED)
            .body(Body::empty())
            .map_err(|e| AppError::Internal(e.to_string()))?;
        if let Ok(hv) = HeaderValue::from_str(&etag) {
            res.headers_mut().insert(header::ETAG, hv);
        }
        res.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("no-cache"),
        );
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
    res.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-cache"),
    );
    Ok(res)
}

async fn software_detail(
    State(state): State<AppState>,
    Path(slug): Path<String>,
) -> AppResult<Json<ApiResponse<Value>>> {
    let app = sqlx::query_as::<_, SoftwareApp>(
        "SELECT a.* FROM software_apps a JOIN software_links l ON l.app_id = a.id
         WHERE l.slug = $1 AND a.is_visible",
    )
    .bind(slug)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("软件不存在或已下架".into()))?;
    let releases = sqlx::query_as::<_, SoftwareRelease>(
        "SELECT * FROM software_releases WHERE app_id = $1 AND is_visible
         ORDER BY is_latest DESC, created_at DESC, id DESC",
    )
    .bind(app.id)
    .fetch_all(&state.pool)
    .await?;
    Ok(ApiResponse::ok(public_app(SoftwareAppWithReleases {
        app,
        releases,
    })))
}

async fn test_download(
    State(state): State<AppState>,
    _admin: AdminUser,
    Path(id): Path<i64>,
) -> AppResult<Response> {
    let release = sqlx::query_as("SELECT * FROM software_releases WHERE id = $1")
        .bind(id)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::NotFound("版本不存在".into()))?;
    download_response(&state, &release).await
}

fn should_count_download(method: &Method, headers: &axum::http::HeaderMap) -> bool {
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

async fn download_release(
    method: Method,
    headers: axum::http::HeaderMap,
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

    let response = download_response(&state, &release).await?;

    if should_count_download(&method, &headers) {
        // Check parent visibility inside the CTE itself so both increments commit or neither runs.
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
    Ok(response)
}

async fn download_response(state: &AppState, release: &SoftwareRelease) -> AppResult<Response> {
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
    let disposition = format!(
        "attachment; filename=\"{}\"; filename*=UTF-8''{}",
        safe_ascii, encoded_utf8
    );

    let mut res = if state.config.nginx_accel_redirect {
        // 生产 Docker 环境通过 Nginx X-Accel-Redirect 实现零拷贝与断点续传下载
        let mut r = Response::builder()
            .status(StatusCode::OK)
            .body(Body::empty())
            .map_err(|e| AppError::Internal(e.to_string()))?;
        if let Ok(hv) = HeaderValue::from_str(&format!("/internal-releases/{stored_name}")) {
            r.headers_mut().insert("X-Accel-Redirect", hv);
        }
        r
    } else {
        // 本地开发无 Nginx 环境直接流式传输文件，避免下出 0 字节空文件
        let file = fs::File::open(&disk_path)
            .await
            .map_err(|_| AppError::NotFound("无法读取安装包文件".into()))?;
        let mut r = Response::builder()
            .status(StatusCode::OK)
            .body(Body::from_stream(ReaderStream::new(file)))
            .map_err(|e| AppError::Internal(e.to_string()))?;
        if let Ok(hv) = HeaderValue::from_str(&meta.len().to_string()) {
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
    let current: Option<(String,)> =
        sqlx::query_as("SELECT slug FROM software_apps WHERE id = $1")
            .bind(id)
            .fetch_optional(&state.pool)
            .await?;
    let Some((active_slug,)) = current else {
        return Err(AppError::NotFound("软件不存在".into()));
    };
    if active_slug == slug {
        return Err(AppError::BadRequest("不能删除当前正在使用的软件标识".into()));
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
        return Err(AppError::BadRequest("软件名称长度应为 1 至 128 个字符".into()));
    }
    if req
        .summary
        .as_deref()
        .is_some_and(|s| s.trim().chars().count() > 255)
    {
        return Err(AppError::BadRequest("一句话亮点不能超过 255 个字符".into()));
    }
    if req
        .icon_bg
        .as_deref()
        .is_some_and(|bg| bg.trim().chars().count() > 32)
    {
        return Err(AppError::BadRequest("图标底色长度不能超过 32 个字符".into()));
    }
    Ok(name.to_string())
}

async fn create_software_app(
    State(state): State<AppState>,
    _admin: AdminUser,
    Json(req): Json<UpsertSoftwareAppRequest>,
) -> AppResult<Json<ApiResponse<SoftwareApp>>> {
    let name = validate_app_text_fields(&req)?;

    if let Some(itype) = &req.icon_type {
        if !matches!(itype.as_str(), "image" | "text" | "lucide") {
            return Err(AppError::BadRequest("无效的图标类型".into()));
        }
    }
    let icon_type = req.icon_type.unwrap_or_else(|| "lucide".to_string());
    let icon_value = match (&icon_type, req.icon_value) {
        (t, Some(v)) if t == "image" && !v.trim().is_empty() => {
            validate_media_or_http_url(&v, "软件图标地址")?
        }
        (_, Some(v)) => v.trim().to_string(),
        (_, None) => "Package".to_string(),
    };

    let homepage = validate_optional_http_url(req.homepage_url, "官网链接")?;
    let repo = validate_optional_http_url(req.repo_url, "源码仓库")?;
    let showcase = validate_showcase(req.showcase)?.unwrap_or_else(|| json!({}));

    let slug = sanitize_slug(
        req.slug
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(&name),
    );
    let tags_json =
        serde_json::to_value(req.tags.unwrap_or_default()).unwrap_or_else(|_| json!([]));

    let next_order = match req.sort_order {
        Some(v) => v,
        None => {
            let (max_ord,): (Option<i32>,) =
                sqlx::query_as("SELECT MAX(sort_order) FROM software_apps")
                    .fetch_one(&state.pool)
                    .await?;
            max_ord.map(|v| v + 1).unwrap_or(0)
        }
    };

    let app: SoftwareApp = sqlx::query_as(
        r#"
        INSERT INTO software_apps (
            slug, name, summary, description, icon_type, icon_value, icon_bg,
            homepage_url, repo_url, tags, sort_order, is_featured, is_visible, showcase
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
        RETURNING *
        "#,
    )
    .bind(&slug)
    .bind(name)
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
    .fetch_one(&state.pool)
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

    Ok(ApiResponse::ok(app))
}

async fn update_software_app(
    State(state): State<AppState>,
    _admin: AdminUser,
    Path(id): Path<i64>,
    Json(req): Json<UpsertSoftwareAppRequest>,
) -> AppResult<Json<ApiResponse<SoftwareApp>>> {
    let name = validate_app_text_fields(&req)?;

    if let Some(itype) = &req.icon_type {
        if !matches!(itype.as_str(), "image" | "text" | "lucide") {
            return Err(AppError::BadRequest("无效的图标类型".into()));
        }
    }
    let icon_value = match (&req.icon_type, req.icon_value) {
        (Some(t), Some(v)) if t == "image" && !v.trim().is_empty() => {
            Some(validate_media_or_http_url(&v, "软件图标地址")?)
        }
        (_, Some(v)) => Some(v.trim().to_string()),
        (_, None) => None,
    };

    let homepage = validate_optional_http_url(req.homepage_url, "官网链接")?;
    let repo = validate_optional_http_url(req.repo_url, "源码仓库")?;
    let showcase = validate_showcase(req.showcase)?;

    let tags_json =
        serde_json::to_value(req.tags.unwrap_or_default()).unwrap_or_else(|_| json!([]));
    let slug_opt = req
        .slug
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .map(sanitize_slug);

    let app: SoftwareApp = sqlx::query_as(
        r#"
        UPDATE software_apps
        SET slug = COALESCE($1, slug),
            name = $2,
            summary = $3,
            description = $4,
            icon_type = COALESCE($5, icon_type),
            icon_value = COALESCE($6, icon_value),
            icon_bg = COALESCE($7, icon_bg),
            homepage_url = $8,
            repo_url = $9,
            tags = $10,
            sort_order = COALESCE($11, sort_order),
            is_featured = COALESCE($12, is_featured),
            is_visible = COALESCE($13, is_visible),
            showcase = COALESCE($15, showcase)
        WHERE id = $14
        RETURNING *
        "#,
    )
    .bind(slug_opt)
    .bind(name)
    .bind(req.summary.unwrap_or_default().trim())
    .bind(req.description.unwrap_or_default().trim())
    .bind(req.icon_type)
    .bind(icon_value)
    .bind(req.icon_bg)
    .bind(homepage)
    .bind(repo)
    .bind(tags_json)
    .bind(req.sort_order)
    .bind(req.is_featured)
    .bind(req.is_visible)
    .bind(id)
    .bind(showcase)
    .fetch_optional(&state.pool)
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

async fn lock_app(
    pool: &sqlx::PgPool,
    app_id: i64,
) -> AppResult<sqlx::Transaction<'_, sqlx::Postgres>> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT id FROM software_apps WHERE id = $1 FOR UPDATE")
        .bind(app_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| AppError::NotFound("目标软件不存在".into()))?;
    Ok(tx)
}

/// Ensure at most one latest release per `(app_id, platform, arch)` and promote a fallback if needed.
async fn ensure_latest_for_slot(
    tx: &mut sqlx::PgConnection,
    app_id: i64,
    platform: &str,
    arch: &str,
    promoted_id: Option<i64>,
) -> AppResult<()> {
    if let Some(id) = promoted_id {
        sqlx::query(
            "UPDATE software_releases SET is_latest = FALSE
             WHERE app_id = $1 AND platform = $2 AND LOWER(arch) = LOWER($3) AND id <> $4 AND is_latest",
        )
        .bind(app_id)
        .bind(platform)
        .bind(arch)
        .bind(id)
        .execute(&mut *tx)
        .await?;
        return Ok(());
    }

    let has_visible_latest: Option<(i64,)> = sqlx::query_as(
        "SELECT id FROM software_releases
         WHERE app_id = $1 AND platform = $2 AND LOWER(arch) = LOWER($3) AND is_visible = TRUE AND is_latest = TRUE
         LIMIT 1",
    )
    .bind(app_id)
    .bind(platform)
    .bind(arch)
    .fetch_optional(&mut *tx)
    .await?;

    if has_visible_latest.is_none() {
        sqlx::query(
            r#"
            UPDATE software_releases
            SET is_latest = TRUE
            WHERE id = (
                SELECT id FROM software_releases
                WHERE app_id = $1 AND platform = $2 AND LOWER(arch) = LOWER($3) AND is_visible = TRUE
                ORDER BY created_at DESC, id DESC
                LIMIT 1
            )
            "#,
        )
        .bind(app_id)
        .bind(platform)
        .bind(arch)
        .execute(&mut *tx)
        .await?;
    }

    Ok(())
}

// Callers hold the parent row lock so concurrent publications serialize per app.
async fn commit_release(
    mut tx: sqlx::Transaction<'_, sqlx::Postgres>,
    release: &SoftwareRelease,
) -> AppResult<()> {
    if release.is_latest && release.is_visible {
        ensure_latest_for_slot(
            &mut *tx,
            release.app_id,
            &release.platform,
            &release.arch,
            Some(release.id),
        )
        .await?;
    } else {
        ensure_latest_for_slot(
            &mut *tx,
            release.app_id,
            &release.platform,
            &release.arch,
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
        return Err(AppError::BadRequest("SHA-256 必须为 64 位十六进制字符串".into()));
    }
    Ok(trimmed)
}

async fn upload_release(
    State(state): State<AppState>,
    _admin: AdminUser,
    Path(app_id): Path<i64>,
    mut multipart: Multipart,
) -> AppResult<Json<ApiResponse<SoftwareRelease>>> {
    let exists: Option<(i64,)> = sqlx::query_as("SELECT id FROM software_apps WHERE id = $1")
        .bind(app_id)
        .fetch_optional(&state.pool)
        .await?;
    if exists.is_none() {
        return Err(AppError::NotFound("目标软件不存在".into()));
    }

    let mut version = String::new();
    let mut platform = "windows".to_string();
    let mut arch = "x64".to_string();
    let mut changelog = String::new();
    let mut is_latest = true;
    let mut saw_version = false;
    let mut saved_file = None;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::BadRequest(format!("解析上传表单失败: {e}")))?
    {
        let name = field.name().unwrap_or("").to_string();
        match name.as_str() {
            "version" => {
                saw_version = true;
                version = field.text().await.unwrap_or_default().trim().to_string();
                validate_version(&version)?;
            }
            "platform" => {
                let p = field.text().await.unwrap_or_default().trim().to_lowercase();
                if !p.is_empty() {
                    validate_platform(&p)?;
                    platform = p;
                }
            }
            "arch" => {
                let a = field.text().await.unwrap_or_default().trim().to_string();
                if !a.is_empty() {
                    validate_arch(&a)?;
                    arch = a;
                }
            }
            "changelog" => {
                changelog = field.text().await.unwrap_or_default().trim().to_string();
            }
            "isLatest" => {
                let v = field.text().await.unwrap_or_default().to_lowercase();
                is_latest = matches!(v.as_str(), "1" | "true" | "yes");
            }
            "file" => {
                if saved_file.is_some() {
                    return Err(AppError::BadRequest("每次只能上传一个安装包".into()));
                }
                if saw_version {
                    validate_version(&version)?;
                }
                validate_platform(&platform)?;
                validate_arch(&arch)?;
                saved_file = Some(stream_save_release_field(&state.config.upload_dir, field).await?);
            }
            _ => {}
        }
    }

    let mut saved =
        saved_file.ok_or_else(|| AppError::BadRequest("请选择要上传的安装包文件".into()))?;
    let version = validate_version(&version)?;
    validate_platform(&platform)?;
    validate_arch(&arch)?;

    let mut tx = lock_app(&state.pool, app_id).await?;

    let release: SoftwareRelease = sqlx::query_as(
        r#"
        INSERT INTO software_releases (
            app_id, version, platform, arch, source_type,
            file_path, file_name, file_size, sha256, changelog, is_latest, is_visible
        ) VALUES ($1,$2,$3,$4,'local',$5,$6,$7,$8,$9,$10,TRUE)
        RETURNING *
        "#,
    )
    .bind(app_id)
    .bind(version)
    .bind(&platform)
    .bind(&arch)
    .bind(&saved.file_path)
    .bind(&saved.display_name)
    .bind(saved.file_size)
    .bind(&saved.sha256)
    .bind(&changelog)
    .bind(is_latest)
    .fetch_one(&mut *tx)
    .await?;
    commit_release(tx, &release).await?;

    saved.keep();
    Ok(ApiResponse::ok(release))
}

async fn create_external_release(
    State(state): State<AppState>,
    _admin: AdminUser,
    Path(app_id): Path<i64>,
    Json(req): Json<CreateExternalReleaseRequest>,
) -> AppResult<Json<ApiResponse<SoftwareRelease>>> {
    let exists: Option<(i64,)> = sqlx::query_as("SELECT id FROM software_apps WHERE id = $1")
        .bind(app_id)
        .fetch_optional(&state.pool)
        .await?;
    if exists.is_none() {
        return Err(AppError::NotFound("目标软件不存在".into()));
    }

    let version = validate_version(&req.version)?;
    let parsed_url = Url::parse(req.external_url.trim())
        .map_err(|_| AppError::BadRequest("外部下载链接格式不正确".into()))?;
    if !matches!(parsed_url.scheme(), "http" | "https") {
        return Err(AppError::BadRequest("外部下载链接仅支持 http/https".into()));
    }

    let platform = req
        .platform
        .unwrap_or_else(|| "windows".to_string())
        .to_lowercase();
    validate_platform(&platform)?;
    let arch = req.arch.unwrap_or_else(|| "x64".to_string());
    validate_arch(&arch)?;
    let file_size = req.file_size.unwrap_or(0);
    if file_size < 0 {
        return Err(AppError::BadRequest("文件大小不能为负数".into()));
    }
    let sha256 = validate_optional_sha256(req.sha256)?;
    let is_latest = req.is_latest.unwrap_or(true);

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

    let release: SoftwareRelease = sqlx::query_as(
        r#"
        INSERT INTO software_releases (
            app_id, version, platform, arch, source_type,
            file_path, file_name, file_size, sha256, changelog, is_latest, is_visible
        ) VALUES ($1,$2,$3,$4,'external',$5,$6,$7,$8,$9,$10,$11)
        RETURNING *
        "#,
    )
    .bind(app_id)
    .bind(version)
    .bind(&platform)
    .bind(&arch)
    .bind(parsed_url.as_str())
    .bind(&file_name)
    .bind(file_size)
    .bind(&sha256)
    .bind(req.changelog.unwrap_or_default().trim())
    .bind(is_latest)
    .bind(req.is_visible.unwrap_or(true))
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
    if let Some(p) = &req.platform {
        validate_platform(p)?;
    }
    if let Some(a) = &req.arch {
        validate_arch(a)?;
    }

    let version = req.version.as_deref().map(validate_version).transpose()?;
    let previous: SoftwareRelease =
        sqlx::query_as("SELECT * FROM software_releases WHERE id = $1")
            .bind(release_id)
            .fetch_optional(&state.pool)
            .await?
            .ok_or_else(|| AppError::NotFound("版本记录不存在".into()))?;
    let mut tx = lock_app(&state.pool, previous.app_id).await?;
    let release: SoftwareRelease = sqlx::query_as(
        r#"
        UPDATE software_releases
        SET version = COALESCE($1, version),
            platform = COALESCE($2, platform),
            arch = COALESCE($3, arch),
            changelog = COALESCE($4, changelog),
            is_latest = COALESCE($5, is_latest),
            is_visible = COALESCE($6, is_visible)
        WHERE id = $7
        RETURNING *
        "#,
    )
    .bind(version)
    .bind(req.platform)
    .bind(req.arch)
    .bind(req.changelog.map(|s| s.trim().to_string()))
    .bind(req.is_latest)
    .bind(req.is_visible)
    .bind(release_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("版本记录不存在".into()))?;

    // If slot changed, ensure old slot still has a latest release.
    if previous.platform != release.platform
        || !previous.arch.eq_ignore_ascii_case(&release.arch)
    {
        ensure_latest_for_slot(
            &mut *tx,
            previous.app_id,
            &previous.platform,
            &previous.arch,
            None,
        )
        .await?;
    }

    commit_release(tx, &release).await?;
    Ok(ApiResponse::ok(release))
}

async fn delete_release(
    State(state): State<AppState>,
    _admin: AdminUser,
    Path(release_id): Path<i64>,
) -> AppResult<Json<ApiResponse<bool>>> {
    let release: SoftwareRelease =
        sqlx::query_as("SELECT * FROM software_releases WHERE id = $1")
            .bind(release_id)
            .fetch_optional(&state.pool)
            .await?
            .ok_or_else(|| AppError::NotFound("版本记录不存在".into()))?;

    let mut tx = lock_app(&state.pool, release.app_id).await?;

    sqlx::query("DELETE FROM software_releases WHERE id = $1")
        .bind(release_id)
        .execute(&mut *tx)
        .await?;

    if release.is_latest {
        ensure_latest_for_slot(
            &mut *tx,
            release.app_id,
            &release.platform,
            &release.arch,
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
    use super::{should_count_download, validate_version};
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
}
