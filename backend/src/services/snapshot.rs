use std::collections::HashSet;

use chrono::Utc;
use serde_json::{Map, Value};
use sqlx::PgPool;

use crate::error::{AppError, AppResult};
use crate::models::{BackupPayload, NavGroup, NavSite, NavSnapshot, NavSnapshotSummary};
use crate::services::meta_fetcher::{validate_http_url, validate_media_or_http_url};

pub async fn build_backup_payload(pool: &PgPool) -> AppResult<BackupPayload> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    let payload = read_payload(&mut tx).await?;
    tx.commit().await?;
    Ok(payload)
}

pub async fn begin_change(pool: &PgPool) -> AppResult<sqlx::Transaction<'_, sqlx::Postgres>> {
    let mut tx = pool.begin().await?;
    // Serialize navigation writers before capturing a consistent snapshot.
    sqlx::query("SELECT pg_advisory_xact_lock(7713101)")
        .execute(&mut *tx)
        .await?;
    Ok(tx)
}

async fn read_payload(pool: &mut sqlx::PgConnection) -> AppResult<BackupPayload> {
    let setting_rows: Vec<(String, Value)> =
        sqlx::query_as("SELECT key, value FROM site_settings ORDER BY key")
            .fetch_all(&mut *pool)
            .await?;
    let mut settings = Map::new();
    for (k, v) in setting_rows {
        settings.insert(k, v);
    }

    let groups: Vec<NavGroup> =
        sqlx::query_as("SELECT * FROM nav_groups ORDER BY sort_order ASC, id ASC")
            .fetch_all(&mut *pool)
            .await?;

    let sites: Vec<NavSite> =
        sqlx::query_as("SELECT * FROM nav_sites ORDER BY group_id ASC, sort_order ASC, id ASC")
            .fetch_all(&mut *pool)
            .await?;

    Ok(BackupPayload {
        version: 1,
        exported_at: Utc::now(),
        settings,
        groups,
        sites,
    })
}

pub async fn record_snapshot(
    pool: &mut sqlx::PgConnection,
    operator_id: Option<i64>,
    summary: impl Into<String>,
) -> AppResult<()> {
    let payload = read_payload(&mut *pool).await?;
    let payload_json =
        serde_json::to_value(&payload).map_err(|e| AppError::Internal(e.to_string()))?;

    // Clamp summary to fit nav_snapshots.summary VARCHAR(128) cleanly even for long site titles.
    let raw_summary = summary.into();
    let safe_summary: String = raw_summary.chars().take(120).collect();

    sqlx::query("INSERT INTO nav_snapshots (summary, operator_id, payload) VALUES ($1, $2, $3)")
        .bind(safe_summary)
        .bind(operator_id)
        .bind(payload_json)
        .execute(&mut *pool)
        .await?;

    // 仅保留最近 10 条快照
    sqlx::query(
        r#"
        DELETE FROM nav_snapshots
        WHERE id NOT IN (
            SELECT id FROM nav_snapshots ORDER BY created_at DESC, id DESC LIMIT 10
        )
        "#,
    )
    .execute(&mut *pool)
    .await?;

    Ok(())
}

pub async fn list_snapshots(pool: &PgPool) -> AppResult<Vec<NavSnapshotSummary>> {
    let rows: Vec<NavSnapshot> =
        sqlx::query_as("SELECT * FROM nav_snapshots ORDER BY created_at DESC, id DESC LIMIT 10")
            .fetch_all(pool)
            .await?;

    let list = rows
        .into_iter()
        .map(|row| {
            let group_count = row
                .payload
                .get("groups")
                .and_then(|v| v.as_array())
                .map(|a| a.len())
                .unwrap_or(0);
            let site_count = row
                .payload
                .get("sites")
                .and_then(|v| v.as_array())
                .map(|a| a.len())
                .unwrap_or(0);
            NavSnapshotSummary {
                id: row.id,
                summary: row.summary,
                operator_id: row.operator_id,
                group_count,
                site_count,
                created_at: row.created_at,
            }
        })
        .collect();

    Ok(list)
}

pub fn validate_backup_payload(payload: &BackupPayload) -> AppResult<()> {
    if payload.version != 1 {
        return Err(AppError::BadRequest("不支持的备份文件版本".into()));
    }

    let mut group_ids = HashSet::new();
    for g in &payload.groups {
        if g.name.trim().is_empty() {
            return Err(AppError::BadRequest("备份中存在空名称分类".into()));
        }
        if !group_ids.insert(g.id) {
            return Err(AppError::BadRequest(format!("备份中存在重复的分类 ID: {}", g.id)));
        }
    }

    let mut site_ids = HashSet::new();
    for s in &payload.sites {
        if !site_ids.insert(s.id) {
            return Err(AppError::BadRequest(format!("备份中存在重复的站点 ID: {}", s.id)));
        }
        if !group_ids.contains(&s.group_id) {
            return Err(AppError::BadRequest(format!(
                "站点「{}」引用的分类 ID ({}) 不存在",
                s.title, s.group_id
            )));
        }
        if s.title.trim().is_empty() {
            return Err(AppError::BadRequest("备份中存在空标题站点".into()));
        }
        validate_http_url(&s.url, &format!("站点「{}」链接", s.title))?;
        if let Some(intra) = &s.intranet_url {
            if !intra.trim().is_empty() {
                validate_http_url(intra, &format!("站点「{}」内网链接", s.title))?;
            }
        }
        if let Some(repo) = &s.repo_url {
            if !repo.trim().is_empty() {
                validate_http_url(repo, &format!("站点「{}」仓库链接", s.title))?;
            }
        }
        if !matches!(s.icon_type.as_str(), "image" | "text" | "lucide") {
            return Err(AppError::BadRequest(format!("站点「{}」图标类型无效", s.title)));
        }
        if s.icon_type == "image" && !s.icon_value.trim().is_empty() {
            validate_media_or_http_url(&s.icon_value, &format!("站点「{}」图标地址", s.title))?;
        }
        if !matches!(s.card_size.as_str(), "1x1" | "2x1" | "2x2") {
            return Err(AppError::BadRequest(format!("站点「{}」卡片规格无效", s.title)));
        }
        if !matches!(s.open_mode.as_str(), "new_tab" | "current" | "iframe") {
            return Err(AppError::BadRequest(format!("站点「{}」打开方式无效", s.title)));
        }
        if !matches!(s.health_status.as_str(), "up" | "down" | "unknown") {
            return Err(AppError::BadRequest(format!("站点「{}」探活状态无效", s.title)));
        }
    }

    if let Some(profile) = payload.settings.get("site_profile").and_then(Value::as_object) {
        if let Some(gh) = profile.get("github").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
            validate_http_url(gh, "GitHub 主页")?;
        }
        for (k, label) in [("favicon", "网站图标地址"), ("shareImage", "分享封面地址")] {
            if let Some(u) = profile.get(k).and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
                validate_media_or_http_url(u, label)?;
            }
        }
    }
    if let Some(theme) = payload.settings.get("default_theme").and_then(Value::as_object) {
        if let Some(wp) = theme.get("wallpaperUrl").and_then(Value::as_str).filter(|s| !s.trim().is_empty()) {
            validate_media_or_http_url(wp, "默认壁纸地址")?;
        }
    }

    Ok(())
}

pub async fn restore_from_payload(
    tx: &mut sqlx::PgConnection,
    payload: &BackupPayload,
) -> AppResult<()> {
    validate_backup_payload(payload)?;

    sqlx::query("DELETE FROM nav_sites").execute(&mut *tx).await?;
    sqlx::query("DELETE FROM nav_groups").execute(&mut *tx).await?;

    if !payload.settings.is_empty() {
        let keys: Vec<String> = payload.settings.keys().cloned().collect();
        sqlx::query("DELETE FROM site_settings WHERE NOT (key = ANY($1))")
            .bind(&keys)
            .execute(&mut *tx)
            .await?;
    }

    for (key, value) in &payload.settings {
        sqlx::query(
            "INSERT INTO site_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
        )
        .bind(key)
        .bind(value)
        .execute(&mut *tx)
        .await?;
    }

    for g in &payload.groups {
        sqlx::query(
            "INSERT INTO nav_groups (id, name, icon, sort_order, is_visible) VALUES ($1, $2, $3, $4, $5)",
        )
        .bind(g.id)
        .bind(&g.name)
        .bind(&g.icon)
        .bind(g.sort_order)
        .bind(g.is_visible)
        .execute(&mut *tx)
        .await?;
    }

    for s in &payload.sites {
        sqlx::query(
            r#"
            INSERT INTO nav_sites (
                id, group_id, title, description, url, intranet_url, repo_url,
                icon_type, icon_value, icon_bg, card_size, open_mode,
                tags, is_featured, enable_health_check, health_status,
                latency_ms, last_checked_at, sort_order, is_visible
            ) VALUES (
                $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20
            )
            "#,
        )
        .bind(s.id)
        .bind(s.group_id)
        .bind(&s.title)
        .bind(&s.description)
        .bind(&s.url)
        .bind(&s.intranet_url)
        .bind(&s.repo_url)
        .bind(&s.icon_type)
        .bind(&s.icon_value)
        .bind(&s.icon_bg)
        .bind(&s.card_size)
        .bind(&s.open_mode)
        .bind(&s.tags)
        .bind(s.is_featured)
        .bind(s.enable_health_check)
        .bind(&s.health_status)
        .bind(s.latency_ms)
        .bind(s.last_checked_at)
        .bind(s.sort_order)
        .bind(s.is_visible)
        .execute(&mut *tx)
        .await?;
    }

    // 重置 PostgreSQL 序列，表空时置 is_called=false 避免跳过 ID 1
    sqlx::query(
        r#"
        SELECT setval(
            pg_get_serial_sequence('nav_groups', 'id'),
            COALESCE((SELECT MAX(id) FROM nav_groups), 1),
            (SELECT MAX(id) IS NOT NULL FROM nav_groups)
        )
        "#,
    )
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        r#"
        SELECT setval(
            pg_get_serial_sequence('nav_sites', 'id'),
            COALESCE((SELECT MAX(id) FROM nav_sites), 1),
            (SELECT MAX(id) IS NOT NULL FROM nav_sites)
        )
        "#,
    )
    .execute(&mut *tx)
    .await?;

    Ok(())
}

pub async fn restore_snapshot_by_id(
    pool: &PgPool,
    snapshot_id: i64,
    operator_id: Option<i64>,
) -> AppResult<()> {
    let snap: NavSnapshot = sqlx::query_as("SELECT * FROM nav_snapshots WHERE id = $1")
        .bind(snapshot_id)
        .fetch_optional(pool)
        .await?
        .ok_or_else(|| AppError::NotFound("快照不存在".into()))?;

    let payload: BackupPayload = serde_json::from_value(snap.payload)
        .map_err(|e| AppError::Internal(format!("快照数据格式损坏: {e}")))?;

    let mut tx = begin_change(pool).await?;
    record_snapshot(
        &mut tx,
        operator_id,
        format!("回滚前自动备份（目标 #{snapshot_id}）"),
    )
    .await?;
    restore_from_payload(&mut tx, &payload).await?;
    tx.commit().await?;
    Ok(())
}
