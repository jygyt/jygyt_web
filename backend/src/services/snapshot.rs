use chrono::Utc;
use serde_json::{Map, Value};
use sqlx::PgPool;

use crate::error::{AppError, AppResult};
use crate::models::{BackupPayload, NavGroup, NavSite, NavSnapshot, NavSnapshotSummary};

pub async fn build_backup_payload(pool: &PgPool) -> AppResult<BackupPayload> {
    let setting_rows: Vec<(String, Value)> =
        sqlx::query_as("SELECT key, value FROM site_settings ORDER BY key")
            .fetch_all(pool)
            .await?;
    let mut settings = Map::new();
    for (k, v) in setting_rows {
        settings.insert(k, v);
    }

    let groups: Vec<NavGroup> =
        sqlx::query_as("SELECT * FROM nav_groups ORDER BY sort_order ASC, id ASC")
            .fetch_all(pool)
            .await?;

    let sites: Vec<NavSite> =
        sqlx::query_as("SELECT * FROM nav_sites ORDER BY group_id ASC, sort_order ASC, id ASC")
            .fetch_all(pool)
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
    pool: &PgPool,
    operator_id: Option<i64>,
    summary: impl Into<String>,
) -> AppResult<()> {
    let payload = build_backup_payload(pool).await?;
    let payload_json =
        serde_json::to_value(&payload).map_err(|e| AppError::Internal(e.to_string()))?;

    sqlx::query("INSERT INTO nav_snapshots (summary, operator_id, payload) VALUES ($1, $2, $3)")
        .bind(summary.into())
        .bind(operator_id)
        .bind(payload_json)
        .execute(pool)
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
    .execute(pool)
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

pub async fn restore_from_payload(pool: &PgPool, payload: &BackupPayload) -> AppResult<()> {
    let mut tx = pool.begin().await?;

    sqlx::query("DELETE FROM nav_sites").execute(&mut *tx).await?;
    sqlx::query("DELETE FROM nav_groups").execute(&mut *tx).await?;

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

    // 重置 PostgreSQL 序列，避免后续插入主键冲突
    sqlx::query(
        "SELECT setval(pg_get_serial_sequence('nav_groups', 'id'), COALESCE((SELECT MAX(id) FROM nav_groups), 1), true)",
    )
    .execute(&mut *tx)
    .await?;
    sqlx::query(
        "SELECT setval(pg_get_serial_sequence('nav_sites', 'id'), COALESCE((SELECT MAX(id) FROM nav_sites), 1), true)",
    )
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;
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

    record_snapshot(pool, operator_id, format!("回滚前自动备份（目标 #{snapshot_id}）")).await?;
    restore_from_payload(pool, &payload).await?;
    Ok(())
}
