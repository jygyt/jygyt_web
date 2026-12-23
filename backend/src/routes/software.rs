use std::collections::HashMap;

use axum::{
    Json, Router,
    body::Body,
    extract::{DefaultBodyLimit, Multipart, Path, State},
    http::{Method, HeaderValue, StatusCode, header},
    response::{IntoResponse, Redirect, Response},
    routing::{get, post, put},
};
use serde_json::json;
use url::Url;

use crate::error::{ApiResponse, AppError, AppResult};
use crate::models::software::{
    CreateExternalReleaseRequest, SoftwareApp, SoftwareAppWithReleases, SoftwareRelease,
    UpdateReleaseRequest, UpsertSoftwareAppRequest,
};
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
        .layer(DefaultBodyLimit::max(MAX_RELEASE_UPLOAD_BYTES as usize + 1024 * 1024));

    Router::new()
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

pub async fn fetch_public_software_with_releases(
    pool: &sqlx::PgPool,
) -> AppResult<Vec<SoftwareAppWithReleases>> {
    let apps: Vec<SoftwareApp> = sqlx::query_as(
        "SELECT * FROM software_apps WHERE is_visible = TRUE ORDER BY is_featured DESC, sort_order ASC, id DESC",
    )
    .fetch_all(pool)
    .await?;

    let releases: Vec<SoftwareRelease> = sqlx::query_as(
        r#"
        SELECT r.*
        FROM software_releases r
        INNER JOIN software_apps a ON a.id = r.app_id
        WHERE r.is_visible = TRUE AND a.is_visible = TRUE
        ORDER BY r.is_latest DESC, r.created_at DESC, r.id DESC
        "#,
    )
    .fetch_all(pool)
    .await?;

    Ok(attach_releases(apps, releases))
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

async fn list_public_software(
    State(state): State<AppState>,
) -> AppResult<Json<ApiResponse<Vec<SoftwareAppWithReleases>>>> {
    let list = fetch_public_software_with_releases(&state.pool).await?;
    Ok(ApiResponse::ok(list))
}

async fn download_release(
    method: Method,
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
    if method == Method::GET {
        let mut tx = lock_app(&state.pool, release.app_id).await?;
        sqlx::query(
            "UPDATE software_releases SET download_count = download_count + 1
             WHERE id = $1 AND is_visible RETURNING id",
        )
        .bind(release.id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| AppError::NotFound("安装包不存在或已下架".into()))?;
        sqlx::query(
            "UPDATE software_apps SET total_downloads = total_downloads + 1
             WHERE id = $1 AND is_visible RETURNING id",
        )
        .bind(release.app_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| AppError::NotFound("软件不存在或已下架".into()))?;
        tx.commit().await?;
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

    let disk_path = state.config.upload_dir.join("releases").join(stored_name);
    if !tokio::fs::metadata(&disk_path).await.is_ok_and(|m| m.is_file()) {
        return Err(AppError::NotFound("安装包文件在磁盘上不存在".into()));
    }

    let safe_ascii = release
        .file_name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') { c } else { '_' })
        .collect::<String>();
    let encoded_utf8 = encode_rfc5987_filename(&release.file_name);
    let disposition = format!(
        "attachment; filename=\"{}\"; filename*=UTF-8''{}",
        safe_ascii, encoded_utf8
    );

    // 通过 Nginx X-Accel-Redirect 实现零拷贝大文件与断点续传下载
    let mut res = Response::builder()
        .status(StatusCode::OK)
        .body(Body::empty())
        .map_err(|e| AppError::Internal(e.to_string()))?;

    if let Ok(hv) = HeaderValue::from_str(&format!("/internal-releases/{stored_name}")) {
        res.headers_mut().insert("X-Accel-Redirect", hv);
    }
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
) -> AppResult<Json<ApiResponse<Vec<SoftwareAppWithReleases>>>> {
    let apps: Vec<SoftwareApp> = sqlx::query_as(
        "SELECT * FROM software_apps ORDER BY sort_order ASC, id DESC",
    )
    .fetch_all(&state.pool)
    .await?;

    let releases: Vec<SoftwareRelease> = sqlx::query_as(
        "SELECT * FROM software_releases ORDER BY is_latest DESC, created_at DESC, id DESC",
    )
    .fetch_all(&state.pool)
    .await?;

    Ok(ApiResponse::ok(attach_releases(apps, releases)))
}

async fn create_software_app(
    State(state): State<AppState>,
    Json(req): Json<UpsertSoftwareAppRequest>,
) -> AppResult<Json<ApiResponse<SoftwareApp>>> {
    let name = req.name.trim();
    if name.is_empty() {
        return Err(AppError::BadRequest("软件名称不能为空".into()));
    }

    let slug = sanitize_slug(req.slug.as_deref().filter(|s| !s.trim().is_empty()).unwrap_or(name));
    let tags_json = serde_json::to_value(req.tags.unwrap_or_default()).unwrap_or_else(|_| json!([]));
    let homepage = req.homepage_url.and_then(|s| {
        let t = s.trim().to_string();
        if t.is_empty() { None } else { Some(t) }
    });
    let repo = req.repo_url.and_then(|s| {
        let t = s.trim().to_string();
        if t.is_empty() { None } else { Some(t) }
    });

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
            homepage_url, repo_url, tags, sort_order, is_featured, is_visible
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
        RETURNING *
        "#,
    )
    .bind(&slug)
    .bind(name)
    .bind(req.summary.unwrap_or_default().trim())
    .bind(req.description.unwrap_or_default().trim())
    .bind(req.icon_type.unwrap_or_else(|| "lucide".to_string()))
    .bind(req.icon_value.unwrap_or_else(|| "Package".to_string()))
    .bind(req.icon_bg.unwrap_or_else(|| "#059669".to_string()))
    .bind(homepage)
    .bind(repo)
    .bind(tags_json)
    .bind(next_order)
    .bind(req.is_featured.unwrap_or(false))
    .bind(req.is_visible.unwrap_or(true))
    .fetch_one(&state.pool)
    .await
    .map_err(|e| {
        if e.to_string().contains("unique") {
            AppError::BadRequest("软件标识（slug）已存在，请换一个".into())
        } else {
            AppError::Database(e)
        }
    })?;

    Ok(ApiResponse::ok(app))
}

async fn update_software_app(
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(req): Json<UpsertSoftwareAppRequest>,
) -> AppResult<Json<ApiResponse<SoftwareApp>>> {
    let name = req.name.trim();
    if name.is_empty() {
        return Err(AppError::BadRequest("软件名称不能为空".into()));
    }

    let tags_json = serde_json::to_value(req.tags.unwrap_or_default()).unwrap_or_else(|_| json!([]));
    let homepage = req.homepage_url.and_then(|s| {
        let t = s.trim().to_string();
        if t.is_empty() { None } else { Some(t) }
    });
    let repo = req.repo_url.and_then(|s| {
        let t = s.trim().to_string();
        if t.is_empty() { None } else { Some(t) }
    });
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
            is_visible = COALESCE($13, is_visible)
        WHERE id = $14
        RETURNING *
        "#,
    )
    .bind(slug_opt)
    .bind(name)
    .bind(req.summary.unwrap_or_default().trim())
    .bind(req.description.unwrap_or_default().trim())
    .bind(req.icon_type)
    .bind(req.icon_value)
    .bind(req.icon_bg)
    .bind(homepage)
    .bind(repo)
    .bind(tags_json)
    .bind(req.sort_order)
    .bind(req.is_featured)
    .bind(req.is_visible)
    .bind(id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("软件不存在".into()))?;

    Ok(ApiResponse::ok(app))
}

async fn delete_software_app(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> AppResult<Json<ApiResponse<bool>>> {
    let releases: Vec<SoftwareRelease> =
        sqlx::query_as("SELECT * FROM software_releases WHERE app_id = $1")
            .bind(id)
            .fetch_all(&state.pool)
            .await?;

    let rows = sqlx::query("DELETE FROM software_apps WHERE id = $1")
        .bind(id)
        .execute(&state.pool)
        .await?
        .rows_affected();

    if rows == 0 {
        return Err(AppError::NotFound("软件不存在".into()));
    }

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

async fn lock_app(pool: &sqlx::PgPool, app_id: i64) -> AppResult<sqlx::Transaction<'_, sqlx::Postgres>> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT id FROM software_apps WHERE id = $1 FOR UPDATE")
        .bind(app_id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| AppError::NotFound("目标软件不存在".into()))?;
    Ok(tx)
}

// Callers hold the parent row lock so concurrent publications serialize per app.
async fn commit_release(
    mut tx: sqlx::Transaction<'_, sqlx::Postgres>,
    release: &SoftwareRelease,
) -> AppResult<()> {
    if release.is_latest {
        sqlx::query(
            "UPDATE software_releases SET is_latest = FALSE
             WHERE app_id = $1 AND platform = $2 AND id <> $3 AND is_latest",
        )
        .bind(release.app_id)
        .bind(&release.platform)
        .bind(release.id)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(())
}

async fn upload_release(
    State(state): State<AppState>,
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
    let mut saved_file = None;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::BadRequest(format!("解析上传表单失败: {e}")))?
    {
        let name = field.name().unwrap_or("").to_string();
        match name.as_str() {
            "version" => {
                version = field.text().await.unwrap_or_default().trim().to_string();
            }
            "platform" => {
                let p = field.text().await.unwrap_or_default().trim().to_lowercase();
                if !p.is_empty() {
                    platform = p;
                }
            }
            "arch" => {
                let a = field.text().await.unwrap_or_default().trim().to_string();
                if !a.is_empty() {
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
                saved_file = Some(stream_save_release_field(&state.config.upload_dir, field).await?);
            }
            _ => {}
        }
    }

    let mut saved = saved_file.ok_or_else(|| AppError::BadRequest("请选择要上传的安装包文件".into()))?;
    let version = validate_version(&version)?;
    validate_platform(&platform)?;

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

    let platform = req.platform.unwrap_or_else(|| "windows".to_string()).to_lowercase();
    validate_platform(&platform)?;
    let arch = req.arch.unwrap_or_else(|| "x64".to_string());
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
    .bind(req.file_size.unwrap_or(0))
    .bind(req.sha256.unwrap_or_default().trim())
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
    Path(release_id): Path<i64>,
    Json(req): Json<UpdateReleaseRequest>,
) -> AppResult<Json<ApiResponse<SoftwareRelease>>> {
    if let Some(p) = &req.platform {
        validate_platform(p)?;
    }

    let version = req.version.as_deref().map(validate_version).transpose()?;
    let app_id = sqlx::query_scalar("SELECT app_id FROM software_releases WHERE id = $1")
        .bind(release_id)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::NotFound("版本记录不存在".into()))?;
    let mut tx = lock_app(&state.pool, app_id).await?;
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

    commit_release(tx, &release).await?;
    Ok(ApiResponse::ok(release))
}

async fn delete_release(
    State(state): State<AppState>,
    Path(release_id): Path<i64>,
) -> AppResult<Json<ApiResponse<bool>>> {
    let release: SoftwareRelease = sqlx::query_as("SELECT * FROM software_releases WHERE id = $1")
        .bind(release_id)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::NotFound("版本记录不存在".into()))?;

    sqlx::query("DELETE FROM software_releases WHERE id = $1")
        .bind(release_id)
        .execute(&state.pool)
        .await?;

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
    use super::validate_version;

    #[test]
    fn version_matches_database_character_limit() {
        assert_eq!(validate_version(" v1 ").unwrap(), "v1");
        assert!(validate_version("  ").is_err());
        assert!(validate_version(&"测".repeat(64)).is_ok());
        assert!(validate_version(&"测".repeat(65)).is_err());
    }
}
