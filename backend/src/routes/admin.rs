use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Multipart, Path, Query, State},
    routing::{delete, get, post, put},
};
use sa_token_plugin_axum::{SaTokenExtractor, StpUtil, TokenValue};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use crate::auth::{AdminUser, session_id_for_token};
use crate::error::{ApiResponse, AppError, AppResult};
use crate::models::{
    AdminGroupItem, BackupPayload, BatchSitesRequest, CreateGroupRequest, NavGroup, NavSite,
    NavSnapshotSummary, ReorderGroupsRequest, ReorderSitesRequest, UpdateGroupRequest,
    UpsertSiteRequest,
};
use crate::services::health_check::run_health_check_once;
use crate::services::meta_fetcher::{
    FetchedMeta, fetch_site_meta, validate_http_url, validate_media_or_http_url,
    validate_optional_http_url,
};
use crate::services::snapshot::{
    begin_change, build_backup_payload, list_snapshots, record_snapshot, restore_from_payload,
    restore_snapshot_by_id,
};
use crate::services::upload::{
    MediaFileItem, cleanup_orphan_media, delete_media_file, list_media_files, save_uploaded_media,
};
use crate::state::AppState;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/admin/dashboard/stats", get(dashboard_stats))
        .route("/api/admin/groups", get(list_groups).post(create_group))
        .route(
            "/api/admin/groups/{id}",
            put(update_group).delete(delete_group),
        )
        .route("/api/admin/groups/reorder", put(reorder_groups))
        .route("/api/admin/sites", get(list_sites).post(create_site))
        .route(
            "/api/admin/sites/{id}",
            put(update_site).delete(delete_site),
        )
        .route("/api/admin/sites/batch", post(batch_sites))
        .route("/api/admin/sites/reorder", put(reorder_sites))
        .route("/api/admin/fetch-meta", post(fetch_meta))
        .route("/api/admin/upload", post(upload_media))
        .route("/api/admin/media", get(get_media).delete(remove_media))
        .route("/api/admin/media/cleanup", post(cleanup_media))
        .route("/api/admin/settings", get(get_settings).put(update_settings))
        .route("/api/admin/snapshots", get(get_snapshots))
        .route("/api/admin/snapshots/{id}/restore", post(restore_snapshot))
        .route("/api/admin/backup/export", get(export_backup))
        .route("/api/admin/backup/import", post(import_backup))
        .route("/api/admin/health-check/run", post(trigger_health_check))
        .route("/api/admin/sessions", get(list_sessions))
        .route("/api/admin/sessions/{token}", delete(kick_session))
        .layer(DefaultBodyLimit::max(10 * 1024 * 1024))
}

fn map_site_fk_error(err: sqlx::Error) -> AppError {
    if err
        .as_database_error()
        .is_some_and(|db| db.code().as_deref() == Some("23503"))
    {
        AppError::BadRequest("所属分类不存在，请先创建或选择有效分类".into())
    } else {
        AppError::Database(err)
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DashboardStats {
    total_sites: i64,
    visible_sites: i64,
    featured_sites: i64,
    total_groups: i64,
    total_software: i64,
    health_up: i64,
    health_down: i64,
    health_unknown: i64,
    unhealthy_sites: Vec<NavSite>,
    recent_snapshots: Vec<NavSnapshotSummary>,
}

async fn dashboard_stats(
    State(state): State<AppState>,
    _admin: AdminUser,
) -> AppResult<Json<ApiResponse<DashboardStats>>> {
    let (total_sites, visible_sites, featured_sites, health_up, health_down, health_unknown): (
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
    ) = sqlx::query_as(
        r#"
        SELECT
            COUNT(*),
            COUNT(*) FILTER (WHERE is_visible = TRUE),
            COUNT(*) FILTER (WHERE is_featured = TRUE),
            COUNT(*) FILTER (WHERE is_visible = TRUE AND enable_health_check = TRUE AND health_status = 'up'),
            COUNT(*) FILTER (WHERE is_visible = TRUE AND enable_health_check = TRUE AND health_status = 'down'),
            COUNT(*) FILTER (WHERE is_visible = TRUE AND enable_health_check = TRUE AND health_status = 'unknown')
        FROM nav_sites
        "#,
    )
    .fetch_one(&state.pool)
    .await?;

    let (total_groups,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM nav_groups")
        .fetch_one(&state.pool)
        .await?;

    let (total_software,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM software_apps")
        .fetch_one(&state.pool)
        .await?;

    let unhealthy_sites: Vec<NavSite> = sqlx::query_as(
        r#"
        SELECT * FROM nav_sites
        WHERE is_visible = TRUE AND enable_health_check = TRUE AND health_status = 'down'
        ORDER BY last_checked_at DESC NULLS LAST
        LIMIT 10
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    let recent_snapshots = list_snapshots(&state.pool).await?;

    Ok(ApiResponse::ok(DashboardStats {
        total_sites,
        visible_sites,
        featured_sites,
        total_groups,
        total_software,
        health_up,
        health_down,
        health_unknown,
        unhealthy_sites,
        recent_snapshots: recent_snapshots.into_iter().take(5).collect(),
    }))
}

async fn list_groups(
    State(state): State<AppState>,
    _admin: AdminUser,
) -> AppResult<Json<ApiResponse<Vec<AdminGroupItem>>>> {
    let groups: Vec<NavGroup> =
        sqlx::query_as("SELECT * FROM nav_groups ORDER BY sort_order ASC, id ASC")
            .fetch_all(&state.pool)
            .await?;

    let counts: Vec<(i64, i64)> =
        sqlx::query_as("SELECT group_id, COUNT(*) FROM nav_sites GROUP BY group_id")
            .fetch_all(&state.pool)
            .await?;
    let count_map: std::collections::HashMap<i64, i64> = counts.into_iter().collect();

    let items = groups
        .into_iter()
        .map(|g| {
            let site_count = *count_map.get(&g.id).unwrap_or(&0);
            AdminGroupItem {
                group: g,
                site_count,
            }
        })
        .collect();

    Ok(ApiResponse::ok(items))
}

async fn create_group(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    Json(req): Json<CreateGroupRequest>,
) -> AppResult<Json<ApiResponse<NavGroup>>> {
    let mut tx = begin_change(&state.pool).await?;
    let name = req.name.trim();
    if name.is_empty() || name.chars().count() > 64 {
        return Err(AppError::BadRequest("分类名称长度应为 1 至 64 个字符".into()));
    }
    let icon = req.icon.unwrap_or_else(|| "Folder".to_string());
    if icon.chars().count() > 128 {
        return Err(AppError::BadRequest("分类图标名称不能超过 128 个字符".into()));
    }

    let next_order = match req.sort_order {
        Some(v) => v,
        None => {
            let (max_ord,): (Option<i32>,) =
                sqlx::query_as("SELECT MAX(sort_order) FROM nav_groups")
                    .fetch_one(&mut *tx)
                    .await?;
            max_ord.map(|v| v + 1).unwrap_or(0)
        }
    };

    let group: NavGroup = sqlx::query_as(
        "INSERT INTO nav_groups (name, icon, sort_order, is_visible) VALUES ($1, $2, $3, $4) RETURNING *",
    )
    .bind(name)
    .bind(&icon)
    .bind(next_order)
    .bind(req.is_visible.unwrap_or(true))
    .fetch_one(&mut *tx)
    .await?;

    record_snapshot(
        &mut *tx,
        Some(admin.id),
        format!("变更后：新增分类「{}」", group.name),
    )
    .await?;

    tx.commit().await?;
    Ok(ApiResponse::ok(group))
}

async fn update_group(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    Path(id): Path<i64>,
    Json(req): Json<UpdateGroupRequest>,
) -> AppResult<Json<ApiResponse<NavGroup>>> {
    let mut tx = begin_change(&state.pool).await?;
    let name = req.name.trim();
    if name.is_empty() || name.chars().count() > 64 {
        return Err(AppError::BadRequest("分类名称长度应为 1 至 64 个字符".into()));
    }
    if req.icon.as_deref().is_some_and(|i| i.chars().count() > 128) {
        return Err(AppError::BadRequest("分类图标名称不能超过 128 个字符".into()));
    }

    let group: NavGroup = sqlx::query_as(
        r#"
        UPDATE nav_groups
        SET name = $1,
            icon = COALESCE($2, icon),
            sort_order = COALESCE($3, sort_order),
            is_visible = COALESCE($4, is_visible)
        WHERE id = $5
        RETURNING *
        "#,
    )
    .bind(name)
    .bind(req.icon)
    .bind(req.sort_order)
    .bind(req.is_visible)
    .bind(id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("分类不存在".into()))?;

    record_snapshot(
        &mut *tx,
        Some(admin.id),
        format!("变更后：更新分类「{}」", group.name),
    )
    .await?;

    tx.commit().await?;
    Ok(ApiResponse::ok(group))
}

async fn delete_group(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    Path(id): Path<i64>,
) -> AppResult<Json<ApiResponse<bool>>> {
    let mut tx = begin_change(&state.pool).await?;
    let existed: Option<(String,)> = sqlx::query_as("SELECT name FROM nav_groups WHERE id = $1")
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?;

    let Some((name,)) = existed else {
        return Err(AppError::NotFound("分类不存在".into()));
    };

    record_snapshot(
        &mut *tx,
        Some(admin.id),
        format!("删除前备份：删除分类「{name}」"),
    )
    .await?;

    sqlx::query("DELETE FROM nav_groups WHERE id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok(ApiResponse::ok(true))
}

async fn reorder_groups(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    Json(req): Json<ReorderGroupsRequest>,
) -> AppResult<Json<ApiResponse<bool>>> {
    let mut tx = begin_change(&state.pool).await?;
    for (idx, gid) in req.ids.iter().enumerate() {
        sqlx::query("UPDATE nav_groups SET sort_order = $1 WHERE id = $2")
            .bind(idx as i32)
            .bind(gid)
            .execute(&mut *tx)
            .await?;
    }

    record_snapshot(&mut *tx, Some(admin.id), "变更后：调整分类排序").await?;
    tx.commit().await?;
    Ok(ApiResponse::ok(true))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SiteListQuery {
    group_id: Option<i64>,
    q: Option<String>,
}

async fn list_sites(
    State(state): State<AppState>,
    _admin: AdminUser,
    Query(query): Query<SiteListQuery>,
) -> AppResult<Json<ApiResponse<Vec<NavSite>>>> {
    let rows: Vec<NavSite> = if let Some(gid) = query.group_id {
        sqlx::query_as(
            "SELECT * FROM nav_sites WHERE group_id = $1 ORDER BY sort_order ASC, id ASC",
        )
        .bind(gid)
        .fetch_all(&state.pool)
        .await?
    } else {
        sqlx::query_as("SELECT * FROM nav_sites ORDER BY group_id ASC, sort_order ASC, id ASC")
            .fetch_all(&state.pool)
            .await?
    };

    let filtered = match query
        .q
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty())
    {
        Some(kw) => rows
            .into_iter()
            .filter(|s| {
                s.title.to_lowercase().contains(&kw)
                    || s.description.to_lowercase().contains(&kw)
                    || s.url.to_lowercase().contains(&kw)
                    || s.tags.to_string().to_lowercase().contains(&kw)
            })
            .collect(),
        None => rows,
    };

    Ok(ApiResponse::ok(filtered))
}

fn validate_site_fields(
    req: &UpsertSiteRequest,
) -> AppResult<(String, Option<String>, Option<String>, Option<String>)> {
    let title = req.title.trim();
    if title.is_empty() || title.chars().count() > 128 {
        return Err(AppError::BadRequest("站点标题长度应为 1 至 128 个字符".into()));
    }
    if req
        .description
        .as_deref()
        .is_some_and(|d| d.trim().chars().count() > 2000)
    {
        return Err(AppError::BadRequest("站点简介不能超过 2000 个字符".into()));
    }
    if req
        .icon_bg
        .as_deref()
        .is_some_and(|bg| bg.trim().chars().count() > 32)
    {
        return Err(AppError::BadRequest("图标底色长度不能超过 32 个字符".into()));
    }
    let clean_url = validate_http_url(&req.url, "站点链接")?;
    let intranet = validate_optional_http_url(req.intranet_url.clone(), "内网地址")?;
    let repo = validate_optional_http_url(req.repo_url.clone(), "源码仓库")?;

    if let Some(size) = &req.card_size {
        if !matches!(size.as_str(), "1x1" | "2x1" | "2x2") {
            return Err(AppError::BadRequest("无效的卡片规格".into()));
        }
    }
    if let Some(mode) = &req.open_mode {
        if !matches!(mode.as_str(), "new_tab" | "current" | "iframe") {
            return Err(AppError::BadRequest("无效的打开方式".into()));
        }
    }
    if let Some(itype) = &req.icon_type {
        if !matches!(itype.as_str(), "image" | "text" | "lucide") {
            return Err(AppError::BadRequest("无效的图标类型".into()));
        }
    }

    let clean_icon_value = match (&req.icon_type, &req.icon_value) {
        (Some(itype), Some(val)) if itype == "image" && !val.trim().is_empty() => {
            Some(validate_media_or_http_url(val, "图标地址")?)
        }
        (_, Some(val)) => Some(val.trim().to_string()),
        (_, None) => None,
    };

    Ok((clean_url, intranet, repo, clean_icon_value))
}

async fn create_site(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    Json(req): Json<UpsertSiteRequest>,
) -> AppResult<Json<ApiResponse<NavSite>>> {
    let mut tx = begin_change(&state.pool).await?;
    let (clean_url, intranet, repo, clean_icon_value) = validate_site_fields(&req)?;

    let next_order = match req.sort_order {
        Some(v) => v,
        None => {
            let (max_ord,): (Option<i32>,) =
                sqlx::query_as("SELECT MAX(sort_order) FROM nav_sites WHERE group_id = $1")
                    .bind(req.group_id)
                    .fetch_one(&mut *tx)
                    .await?;
            max_ord.map(|v| v + 1).unwrap_or(0)
        }
    };

    let tags_json =
        serde_json::to_value(req.tags.unwrap_or_default()).unwrap_or_else(|_| json!([]));

    let site: NavSite = sqlx::query_as(
        r#"
        INSERT INTO nav_sites (
            group_id, title, description, url, intranet_url, repo_url,
            icon_type, icon_value, icon_bg, card_size, open_mode,
            tags, is_featured, enable_health_check, sort_order, is_visible
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
        RETURNING *
        "#,
    )
    .bind(req.group_id)
    .bind(req.title.trim())
    .bind(req.description.unwrap_or_default().trim())
    .bind(&clean_url)
    .bind(intranet)
    .bind(repo)
    .bind(req.icon_type.unwrap_or_else(|| "text".to_string()))
    .bind(clean_icon_value.unwrap_or_default())
    .bind(req.icon_bg.unwrap_or_default().trim())
    .bind(req.card_size.unwrap_or_else(|| "1x1".to_string()))
    .bind(req.open_mode.unwrap_or_else(|| "new_tab".to_string()))
    .bind(tags_json)
    .bind(req.is_featured.unwrap_or(false))
    .bind(req.enable_health_check.unwrap_or(false))
    .bind(next_order)
    .bind(req.is_visible.unwrap_or(true))
    .fetch_one(&mut *tx)
    .await
    .map_err(map_site_fk_error)?;

    record_snapshot(
        &mut *tx,
        Some(admin.id),
        format!("变更后：新增站点「{}」", site.title),
    )
    .await?;

    tx.commit().await?;
    Ok(ApiResponse::ok(site))
}

async fn update_site(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    Path(id): Path<i64>,
    Json(req): Json<UpsertSiteRequest>,
) -> AppResult<Json<ApiResponse<NavSite>>> {
    let mut tx = begin_change(&state.pool).await?;
    let (clean_url, intranet, repo, clean_icon_value) = validate_site_fields(&req)?;

    let existing: NavSite = sqlx::query_as("SELECT * FROM nav_sites WHERE id = $1")
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?
        .ok_or_else(|| AppError::NotFound("站点不存在".into()))?;

    let tags_json =
        serde_json::to_value(req.tags.unwrap_or_default()).unwrap_or_else(|_| json!([]));

    let next_enable_hc = req.enable_health_check.unwrap_or(existing.enable_health_check);
    let next_visible = req.is_visible.unwrap_or(existing.is_visible);
    let reset_health = existing.url != clean_url || !next_enable_hc || !next_visible;

    let site: NavSite = sqlx::query_as(
        r#"
        UPDATE nav_sites
        SET group_id = $1,
            title = $2,
            description = $3,
            url = $4,
            intranet_url = $5,
            repo_url = $6,
            icon_type = COALESCE($7, icon_type),
            icon_value = COALESCE($8, icon_value),
            icon_bg = COALESCE($9, icon_bg),
            card_size = COALESCE($10, card_size),
            open_mode = COALESCE($11, open_mode),
            tags = $12,
            is_featured = COALESCE($13, is_featured),
            enable_health_check = COALESCE($14, enable_health_check),
            sort_order = COALESCE($15, sort_order),
            is_visible = COALESCE($16, is_visible),
            health_status = CASE WHEN $17 THEN 'unknown' ELSE health_status END,
            latency_ms = CASE WHEN $17 THEN NULL ELSE latency_ms END,
            last_checked_at = CASE WHEN $17 THEN NULL ELSE last_checked_at END
        WHERE id = $18
        RETURNING *
        "#,
    )
    .bind(req.group_id)
    .bind(req.title.trim())
    .bind(req.description.unwrap_or_default().trim())
    .bind(&clean_url)
    .bind(intranet)
    .bind(repo)
    .bind(req.icon_type)
    .bind(clean_icon_value)
    .bind(req.icon_bg.map(|s| s.trim().to_string()))
    .bind(req.card_size)
    .bind(req.open_mode)
    .bind(tags_json)
    .bind(req.is_featured)
    .bind(req.enable_health_check)
    .bind(req.sort_order)
    .bind(req.is_visible)
    .bind(reset_health)
    .bind(id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(map_site_fk_error)?
    .ok_or_else(|| AppError::NotFound("站点不存在".into()))?;

    record_snapshot(
        &mut *tx,
        Some(admin.id),
        format!("变更后：更新站点「{}」", site.title),
    )
    .await?;

    tx.commit().await?;
    Ok(ApiResponse::ok(site))
}

async fn delete_site(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    Path(id): Path<i64>,
) -> AppResult<Json<ApiResponse<bool>>> {
    let mut tx = begin_change(&state.pool).await?;
    let existed: Option<(String,)> = sqlx::query_as("SELECT title FROM nav_sites WHERE id = $1")
        .bind(id)
        .fetch_optional(&mut *tx)
        .await?;

    let Some((title,)) = existed else {
        return Err(AppError::NotFound("站点不存在".into()));
    };

    record_snapshot(
        &mut *tx,
        Some(admin.id),
        format!("删除前备份：删除站点「{title}」"),
    )
    .await?;

    sqlx::query("DELETE FROM nav_sites WHERE id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok(ApiResponse::ok(true))
}

async fn batch_sites(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    Json(req): Json<BatchSitesRequest>,
) -> AppResult<Json<ApiResponse<u64>>> {
    let mut tx = begin_change(&state.pool).await?;
    if req.ids.is_empty() {
        return Err(AppError::BadRequest("请先选择至少一个站点".into()));
    }

    record_snapshot(
        &mut *tx,
        Some(admin.id),
        format!("批量操作前备份（{}，{} 项）", req.action, req.ids.len()),
    )
    .await?;

    let affected = match req.action.as_str() {
        "show" => {
            sqlx::query("UPDATE nav_sites SET is_visible = TRUE WHERE id = ANY($1)")
                .bind(&req.ids)
                .execute(&mut *tx)
                .await?
                .rows_affected()
        }
        "hide" => {
            sqlx::query(
                "UPDATE nav_sites SET is_visible = FALSE, health_status = 'unknown', latency_ms = NULL, last_checked_at = NULL WHERE id = ANY($1)",
            )
            .bind(&req.ids)
            .execute(&mut *tx)
            .await?
            .rows_affected()
        }
        "delete" => {
            sqlx::query("DELETE FROM nav_sites WHERE id = ANY($1)")
                .bind(&req.ids)
                .execute(&mut *tx)
                .await?
                .rows_affected()
        }
        "move" => {
            let target = req
                .target_group_id
                .ok_or_else(|| AppError::BadRequest("缺少目标分类 ID".into()))?;
            sqlx::query("UPDATE nav_sites SET group_id = $1 WHERE id = ANY($2)")
                .bind(target)
                .bind(&req.ids)
                .execute(&mut *tx)
                .await
                .map_err(map_site_fk_error)?
                .rows_affected()
        }
        _ => return Err(AppError::BadRequest("不支持的批量操作".into())),
    };

    tx.commit().await?;
    Ok(ApiResponse::ok(affected))
}

async fn reorder_sites(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    Json(req): Json<ReorderSitesRequest>,
) -> AppResult<Json<ApiResponse<bool>>> {
    let mut tx = begin_change(&state.pool).await?;
    for item in &req.items {
        sqlx::query("UPDATE nav_sites SET group_id = $1, sort_order = $2 WHERE id = $3")
            .bind(item.group_id)
            .bind(item.sort_order)
            .bind(item.id)
            .execute(&mut *tx)
            .await
            .map_err(map_site_fk_error)?;
    }

    record_snapshot(&mut *tx, Some(admin.id), "变更后：调整站点拖拽排序").await?;
    tx.commit().await?;
    Ok(ApiResponse::ok(true))
}

#[derive(Debug, Deserialize)]
struct FetchMetaRequest {
    url: String,
}

async fn fetch_meta(
    State(state): State<AppState>,
    _admin: AdminUser,
    Json(req): Json<FetchMetaRequest>,
) -> AppResult<Json<ApiResponse<FetchedMeta>>> {
    let meta = fetch_site_meta(&state.config.upload_dir, &req.url).await?;
    Ok(ApiResponse::ok(meta))
}

#[derive(Debug, Serialize)]
struct UploadResponse {
    path: String,
}

async fn upload_media(
    State(state): State<AppState>,
    _admin: AdminUser,
    mut multipart: Multipart,
) -> AppResult<Json<ApiResponse<UploadResponse>>> {
    let mut category = "icon".to_string();
    let mut file_bytes: Option<Vec<u8>> = None;
    let mut content_type = String::new();

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::BadRequest(format!("解析上传表单失败: {e}")))?
    {
        let name = field.name().unwrap_or("").to_string();
        if name == "type" {
            if let Ok(text) = field.text().await {
                category = text;
            }
        } else if name == "file" {
            content_type = field.content_type().unwrap_or("").to_lowercase();
            let data = field
                .bytes()
                .await
                .map_err(|e| AppError::BadRequest(format!("读取上传文件失败: {e}")))?;
            file_bytes = Some(data.to_vec());
        }
    }

    let bytes = file_bytes.ok_or_else(|| AppError::BadRequest("缺少 file 文件字段".into()))?;
    let path =
        save_uploaded_media(&state.config.upload_dir, &category, &content_type, &bytes).await?;
    Ok(ApiResponse::ok(UploadResponse { path }))
}

async fn get_media(
    State(state): State<AppState>,
    _admin: AdminUser,
) -> AppResult<Json<ApiResponse<Vec<MediaFileItem>>>> {
    let list = list_media_files(&state.pool, &state.config.upload_dir).await?;
    Ok(ApiResponse::ok(list))
}

#[derive(Debug, Deserialize)]
struct DeleteMediaQuery {
    path: String,
}

async fn remove_media(
    State(state): State<AppState>,
    _admin: AdminUser,
    Query(q): Query<DeleteMediaQuery>,
) -> AppResult<Json<ApiResponse<bool>>> {
    delete_media_file(&state.pool, &state.config.upload_dir, &q.path).await?;
    Ok(ApiResponse::ok(true))
}

async fn cleanup_media(
    State(state): State<AppState>,
    _admin: AdminUser,
) -> AppResult<Json<ApiResponse<usize>>> {
    let count = cleanup_orphan_media(&state.pool, &state.config.upload_dir).await?;
    Ok(ApiResponse::ok(count))
}

async fn get_settings(
    State(state): State<AppState>,
    _admin: AdminUser,
) -> AppResult<Json<ApiResponse<Map<String, Value>>>> {
    let rows: Vec<(String, Value)> =
        sqlx::query_as("SELECT key, value FROM site_settings ORDER BY key")
            .fetch_all(&state.pool)
            .await?;
    let mut map = Map::new();
    for (k, v) in rows {
        map.insert(k, v);
    }
    Ok(ApiResponse::ok(map))
}

const ALLOWED_SETTINGS_KEYS: &[&str] = &[
    "site_profile",
    "default_theme",
    "clock_config",
    "search_config",
    "health_check",
];

fn validate_settings_payload(payload: &Map<String, Value>) -> AppResult<()> {
    if payload.is_empty() {
        return Err(AppError::BadRequest("设置内容不能为空".into()));
    }
    for (key, value) in payload {
        if !ALLOWED_SETTINGS_KEYS.contains(&key.as_str()) {
            return Err(AppError::BadRequest(format!("不支持的设置项: {key}")));
        }
        if !value.is_object() {
            return Err(AppError::BadRequest(format!("设置项 {key} 必须为 JSON 对象")));
        }
    }

    if let Some(profile) = payload.get("site_profile").and_then(Value::as_object) {
        if let Some(layout) = profile.get("layout").and_then(Value::as_str) {
            if !matches!(layout, "navigation" | "portfolio" | "software" | "custom") {
                return Err(AppError::BadRequest("不支持的首页布局模式".into()));
            }
        }
        if let Some(gh) = profile
            .get("github")
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
        {
            validate_http_url(gh, "GitHub 主页")?;
        }
        for (k, label) in [("favicon", "网站图标地址"), ("shareImage", "分享封面地址")] {
            if let Some(u) = profile
                .get(k)
                .and_then(Value::as_str)
                .filter(|s| !s.trim().is_empty())
            {
                validate_media_or_http_url(u, label)?;
            }
        }
    }

    if let Some(theme) = payload.get("default_theme").and_then(Value::as_object) {
        if let Some(wp) = theme
            .get("wallpaperUrl")
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
        {
            validate_media_or_http_url(wp, "默认壁纸地址")?;
        }
        if let Some(cols) = theme.get("columns").and_then(Value::as_i64) {
            if !(4..=10).contains(&cols) {
                return Err(AppError::BadRequest("桌面默认列数需在 4 至 10 之间".into()));
            }
        }
        if let Some(size) = theme.get("iconSize").and_then(Value::as_i64) {
            if !(32..=128).contains(&size) {
                return Err(AppError::BadRequest("图标尺寸需在 32 至 128 像素之间".into()));
            }
        }
        if let Some(radius) = theme.get("iconRadius").and_then(Value::as_i64) {
            if !(0..=64).contains(&radius) {
                return Err(AppError::BadRequest("图标圆角需在 0 至 64 像素之间".into()));
            }
        }
        if let Some(blur) = theme.get("blur").and_then(Value::as_i64) {
            if !(0..=40).contains(&blur) {
                return Err(AppError::BadRequest("壁纸模糊度需在 0 至 40 之间".into()));
            }
        }
        if let Some(opacity) = theme.get("maskOpacity").and_then(Value::as_f64) {
            if !(0.0..=0.95).contains(&opacity) {
                return Err(AppError::BadRequest("遮罩透明度需在 0 至 0.95 之间".into()));
            }
        }
    }

    if let Some(hc) = payload.get("health_check").and_then(Value::as_object) {
        if let Some(interval) = hc.get("intervalSeconds").and_then(Value::as_i64) {
            if !(60..=86_400).contains(&interval) {
                return Err(AppError::BadRequest("探活间隔需在 60 至 86400 秒之间".into()));
            }
        }
        if let Some(timeout) = hc.get("timeoutMs").and_then(Value::as_i64) {
            if !(1000..=15_000).contains(&timeout) {
                return Err(AppError::BadRequest("探活超时需在 1000 至 15000 毫秒之间".into()));
            }
        }
    }

    Ok(())
}

async fn update_settings(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    Json(payload): Json<Map<String, Value>>,
) -> AppResult<Json<ApiResponse<bool>>> {
    validate_settings_payload(&payload)?;

    let mut tx = begin_change(&state.pool).await?;
    for (key, value) in payload {
        sqlx::query(
            "INSERT INTO site_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
        )
        .bind(key)
        .bind(value)
        .execute(&mut *tx)
        .await?;
    }

    record_snapshot(&mut *tx, Some(admin.id), "变更后：更新站点全局设置").await?;
    tx.commit().await?;
    Ok(ApiResponse::ok(true))
}

async fn get_snapshots(
    State(state): State<AppState>,
    _admin: AdminUser,
) -> AppResult<Json<ApiResponse<Vec<NavSnapshotSummary>>>> {
    let list = list_snapshots(&state.pool).await?;
    Ok(ApiResponse::ok(list))
}

async fn restore_snapshot(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    Path(id): Path<i64>,
) -> AppResult<Json<ApiResponse<bool>>> {
    restore_snapshot_by_id(&state.pool, id, Some(admin.id)).await?;
    Ok(ApiResponse::ok(true))
}

async fn export_backup(
    State(state): State<AppState>,
    _admin: AdminUser,
) -> AppResult<Json<ApiResponse<BackupPayload>>> {
    let payload = build_backup_payload(&state.pool).await?;
    Ok(ApiResponse::ok(payload))
}

async fn import_backup(
    State(state): State<AppState>,
    AdminUser(admin): AdminUser,
    Json(payload): Json<BackupPayload>,
) -> AppResult<Json<ApiResponse<bool>>> {
    let mut tx = begin_change(&state.pool).await?;
    record_snapshot(&mut *tx, Some(admin.id), "导入前备份：导入 JSON 配置").await?;
    restore_from_payload(&mut *tx, &payload).await?;
    tx.commit().await?;
    Ok(ApiResponse::ok(true))
}

async fn trigger_health_check(
    State(state): State<AppState>,
    _admin: AdminUser,
) -> AppResult<Json<ApiResponse<usize>>> {
    let checked = run_health_check_once(&state).await?;
    Ok(ApiResponse::ok(checked))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SessionInfo {
    session_id: String,
    token_masked: String,
    is_current: bool,
    timeout_secs: i64,
}

async fn list_sessions(
    AdminUser(admin): AdminUser,
    SaTokenExtractor(current_token): SaTokenExtractor,
) -> AppResult<Json<ApiResponse<Vec<SessionInfo>>>> {
    let login_id = admin.id.to_string();
    let tokens = StpUtil::get_token_value_list_by_login_id(&login_id, None)
        .await
        .unwrap_or_default();

    let mut list = Vec::new();
    for t in tokens {
        let tv = TokenValue::from(t.clone());
        let timeout = StpUtil::get_token_timeout(&tv)
            .await
            .ok()
            .flatten()
            .unwrap_or(-1);
        let masked = if t.len() > 12 {
            format!("{}...{}", &t[..6], &t[t.len() - 4..])
        } else {
            "***".to_string()
        };
        list.push(SessionInfo {
            is_current: t == current_token.as_str(),
            session_id: session_id_for_token(&t),
            token_masked: masked,
            timeout_secs: timeout,
        });
    }

    Ok(ApiResponse::ok(list))
}

async fn kick_session(
    AdminUser(admin): AdminUser,
    Path(session_id): Path<String>,
) -> AppResult<Json<ApiResponse<bool>>> {
    let login_id = admin.id.to_string();
    let tokens = StpUtil::get_token_value_list_by_login_id(&login_id, None)
        .await
        .unwrap_or_default();

    let target = tokens
        .into_iter()
        .find(|t| session_id_for_token(t) == session_id)
        .ok_or_else(|| AppError::NotFound("会话不存在或无权操作".into()))?;

    let tv = TokenValue::from(target);
    StpUtil::logout_by_token(&tv)
        .await
        .map_err(|e| AppError::Internal(format!("下线会话失败: {e}")))?;
    Ok(ApiResponse::ok(true))
}
