use std::collections::HashSet;

use chrono::Utc;
use serde_json::{Map, Value};
use sqlx::PgPool;

use crate::error::{AppError, AppResult};
use crate::models::{BackupPayload, NavGroup, NavSite, NavSnapshot, NavSnapshotSummary};
use crate::services::meta_fetcher::{
    resolve_and_validate_icon, validate_http_url, validate_media_or_http_url, validate_tags_list,
};

pub const ALLOWED_SETTINGS_KEYS: &[&str] = &[
    "site_profile",
    "default_theme",
    "clock_config",
    "search_config",
    "health_check",
    "studio_3d",
];

pub fn validate_settings_map(payload: &Map<String, Value>, allow_empty: bool) -> AppResult<()> {
    if !allow_empty && payload.is_empty() {
        return Err(AppError::BadRequest("设置内容不能为空".into()));
    }
    for (key, value) in payload {
        if !ALLOWED_SETTINGS_KEYS.contains(&key.as_str()) {
            return Err(AppError::BadRequest(format!("不支持的设置项: {key}")));
        }
        if !value.is_object() {
            return Err(AppError::BadRequest(format!(
                "设置项 {key} 必须为 JSON 对象"
            )));
        }
    }

    if let Some(profile) = payload.get("site_profile").and_then(Value::as_object) {
        for (field, label, max_chars) in [
            ("title", "网站标题", 128usize),
            ("subtitle", "副标题", 255),
            ("intro", "个人介绍", 4000),
            ("icp", "ICP 备案号", 128),
            ("email", "联系邮箱", 128),
            ("footerNote", "页脚备注", 255),
            ("keywords", "搜索关键词", 255),
            ("modules", "自定义模块顺序", 64),
        ] {
            if let Some(s) = profile.get(field).and_then(Value::as_str)
                && s.chars().count() > max_chars
            {
                return Err(AppError::BadRequest(format!(
                    "{label}长度不能超过 {max_chars} 个字符"
                )));
            }
        }

        if let Some(layout) = profile.get("layout").and_then(Value::as_str)
            && !matches!(layout, "navigation" | "portfolio" | "software" | "custom")
        {
            return Err(AppError::BadRequest("不支持的首页布局模式".into()));
        }
        if let Some(gh) = profile
            .get("github")
            .and_then(Value::as_str)
            .filter(|s| !s.trim().is_empty())
        {
            validate_http_url(gh, "GitHub 主页")?;
        }
        for (k, label) in [("favicon", "网站图标地址"), ("shareImage", "分享封面地址")]
        {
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
        if let Some(cols) = theme.get("columns").and_then(Value::as_i64)
            && !(4..=10).contains(&cols)
        {
            return Err(AppError::BadRequest("桌面默认列数需在 4 至 10 之间".into()));
        }
        if let Some(size) = theme.get("iconSize").and_then(Value::as_i64)
            && !(32..=128).contains(&size)
        {
            return Err(AppError::BadRequest(
                "图标尺寸需在 32 至 128 像素之间".into(),
            ));
        }
        if let Some(radius) = theme.get("iconRadius").and_then(Value::as_i64)
            && !(0..=64).contains(&radius)
        {
            return Err(AppError::BadRequest("图标圆角需在 0 至 64 像素之间".into()));
        }
        if let Some(blur) = theme.get("blur").and_then(Value::as_i64)
            && !(0..=40).contains(&blur)
        {
            return Err(AppError::BadRequest("壁纸模糊度需在 0 至 40 之间".into()));
        }
        if let Some(opacity) = theme.get("maskOpacity").and_then(Value::as_f64)
            && !(0.0..=0.95).contains(&opacity)
        {
            return Err(AppError::BadRequest("遮罩透明度需在 0 至 0.95 之间".into()));
        }
    }

    if let Some(hc) = payload.get("health_check").and_then(Value::as_object) {
        if let Some(interval) = hc.get("intervalSeconds").and_then(Value::as_i64)
            && !(60..=86_400).contains(&interval)
        {
            return Err(AppError::BadRequest(
                "探活间隔需在 60 至 86400 秒之间".into(),
            ));
        }
        if let Some(timeout) = hc.get("timeoutMs").and_then(Value::as_i64)
            && !(1000..=15_000).contains(&timeout)
        {
            return Err(AppError::BadRequest(
                "探活超时需在 1000 至 15000 毫秒之间".into(),
            ));
        }
    }

    if let Some(studio) = payload.get("studio_3d").and_then(Value::as_object) {
        if let Some(mode) = studio.get("defaultMode").and_then(Value::as_str)
            && !matches!(mode, "2d" | "3d")
        {
            return Err(AppError::BadRequest(
                "3D 工作室默认模式仅支持 2d 或 3d".into(),
            ));
        }
        if let Some(time_mode) = studio.get("timeMode").and_then(Value::as_str)
            && !matches!(time_mode, "auto" | "day" | "sunset" | "night")
        {
            return Err(AppError::BadRequest("不支持的 3D 昼夜光照模式".into()));
        }
        if let Some(weather) = studio.get("weather").and_then(Value::as_str)
            && !matches!(weather, "clear" | "rain" | "snow")
        {
            return Err(AppError::BadRequest("不支持的 3D 窗外天气类型".into()));
        }
        for (field, label, max_chars) in [
            ("tagline", "3D 工作室副标", 64usize),
            ("catName", "小猫昵称", 32usize),
        ] {
            if let Some(s) = studio.get(field).and_then(Value::as_str)
                && s.chars().count() > max_chars
            {
                return Err(AppError::BadRequest(format!(
                    "{label}长度不能超过 {max_chars} 个字符"
                )));
            }
        }
        for (field, label) in [
            ("enabled", "启用 3D 工作室"),
            ("enableAudio", "允许环境音效"),
            ("enableCat", "展示互动小猫"),
        ] {
            if let Some(v) = studio.get(field)
                && !v.is_boolean()
            {
                return Err(AppError::BadRequest(format!("{label} 必须为布尔值")));
            }
        }
    }

    Ok(())
}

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
    // Serialize navigation, settings, software, and media writers.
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

    let raw_summary = summary.into();
    let safe_summary: String = raw_summary.chars().take(120).collect();

    sqlx::query("INSERT INTO nav_snapshots (summary, operator_id, payload) VALUES ($1, $2, $3)")
        .bind(safe_summary)
        .bind(operator_id)
        .bind(payload_json)
        .execute(&mut *pool)
        .await?;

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

    validate_settings_map(&payload.settings, true)?;

    let mut group_ids = HashSet::new();
    for g in &payload.groups {
        let name_len = g.name.trim().chars().count();
        if name_len == 0 || name_len > 64 {
            return Err(AppError::BadRequest(
                "备份中的分类名称长度须在 1 至 64 个字符之间".into(),
            ));
        }
        if g.icon.chars().count() > 128 {
            return Err(AppError::BadRequest(
                "备份中的分类图标名称不能超过 128 个字符".into(),
            ));
        }
        if !group_ids.insert(g.id) {
            return Err(AppError::BadRequest(format!(
                "备份中存在重复的分类 ID: {}",
                g.id
            )));
        }
    }

    let mut site_ids = HashSet::new();
    for s in &payload.sites {
        if !site_ids.insert(s.id) {
            return Err(AppError::BadRequest(format!(
                "备份中存在重复的站点 ID: {}",
                s.id
            )));
        }
        if !group_ids.contains(&s.group_id) {
            return Err(AppError::BadRequest(format!(
                "站点「{}」引用的分类 ID ({}) 不存在",
                s.title, s.group_id
            )));
        }
        let title_len = s.title.trim().chars().count();
        if title_len == 0 || title_len > 128 {
            return Err(AppError::BadRequest(
                "备份中的站点标题长度须在 1 至 128 个字符之间".into(),
            ));
        }
        if s.description.chars().count() > 2000 {
            return Err(AppError::BadRequest(format!(
                "站点「{}」简介超过 2000 字符限制",
                s.title
            )));
        }
        if s.icon_bg.chars().count() > 32 {
            return Err(AppError::BadRequest(format!(
                "站点「{}」图标底色超过 32 字符限制",
                s.title
            )));
        }
        validate_http_url(&s.url, &format!("站点「{}」链接", s.title))?;
        if let Some(intra) = &s.intranet_url
            && !intra.trim().is_empty()
        {
            validate_http_url(intra, &format!("站点「{}」内网链接", s.title))?;
        }
        if let Some(repo) = &s.repo_url
            && !repo.trim().is_empty()
        {
            validate_http_url(repo, &format!("站点「{}」仓库链接", s.title))?;
        }
        resolve_and_validate_icon(
            Some(s.icon_type.clone()),
            Some(s.icon_value.clone()),
            &s.icon_type,
            &s.icon_value,
            &format!("站点「{}」图标", s.title),
        )?;
        let tag_arr = s
            .tags
            .as_array()
            .ok_or_else(|| AppError::BadRequest(format!("站点「{}」标签必须为数组", s.title)))?;
        let tag_strings: Vec<String> = tag_arr
            .iter()
            .map(|v| {
                v.as_str()
                    .map(ToString::to_string)
                    .ok_or_else(|| AppError::BadRequest(format!("站点「{}」标签格式无效", s.title)))
            })
            .collect::<AppResult<Vec<String>>>()?;
        validate_tags_list(&tag_strings)?;

        if !matches!(s.card_size.as_str(), "1x1" | "2x1" | "2x2") {
            return Err(AppError::BadRequest(format!(
                "站点「{}」卡片规格无效",
                s.title
            )));
        }
        if !matches!(s.open_mode.as_str(), "new_tab" | "current" | "iframe") {
            return Err(AppError::BadRequest(format!(
                "站点「{}」打开方式无效",
                s.title
            )));
        }
        if !matches!(s.health_status.as_str(), "up" | "down" | "unknown") {
            return Err(AppError::BadRequest(format!(
                "站点「{}」探活状态无效",
                s.title
            )));
        }
    }

    Ok(())
}

pub async fn restore_from_payload(
    tx: &mut sqlx::PgConnection,
    payload: &BackupPayload,
) -> AppResult<()> {
    validate_backup_payload(payload)?;

    sqlx::query("DELETE FROM nav_sites")
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM nav_groups")
        .execute(&mut *tx)
        .await?;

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
        .bind(g.name.trim())
        .bind(g.icon.trim())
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
        .bind(s.title.trim())
        .bind(&s.description)
        .bind(s.url.trim())
        .bind(&s.intranet_url)
        .bind(&s.repo_url)
        .bind(&s.icon_type)
        .bind(&s.icon_value)
        .bind(s.icon_bg.trim())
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

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn minimal_payload() -> BackupPayload {
        BackupPayload {
            version: 1,
            exported_at: Utc::now(),
            settings: Map::new(),
            groups: vec![NavGroup {
                id: 1,
                name: "作品".into(),
                icon: "Sparkles".into(),
                sort_order: 0,
                is_visible: true,
                created_at: Utc::now(),
                updated_at: Utc::now(),
            }],
            sites: vec![],
        }
    }

    #[test]
    fn backup_validation_rejects_unknown_setting_keys_and_overlong_fields() {
        let mut bad_key = minimal_payload();
        bad_key.settings.insert("evil_key".into(), json!({}));
        assert!(validate_backup_payload(&bad_key).is_err());

        let mut bad_cols = minimal_payload();
        bad_cols
            .settings
            .insert("default_theme".into(), json!({ "columns": 99 }));
        assert!(validate_backup_payload(&bad_cols).is_err());

        let mut overlong_group = minimal_payload();
        overlong_group.groups[0].name = "分".repeat(65);
        assert!(validate_backup_payload(&overlong_group).is_err());

        let mut valid_studio = minimal_payload();
        valid_studio.settings.insert(
            "studio_3d".into(),
            json!({
                "enabled": true,
                "defaultMode": "3d",
                "timeMode": "sunset",
                "weather": "snow",
                "enableAudio": true,
                "enableCat": true,
                "tagline": "PERSONAL STUDIO",
                "catName": "橘子"
            }),
        );
        assert!(validate_backup_payload(&valid_studio).is_ok());

        let mut bad_studio = minimal_payload();
        bad_studio
            .settings
            .insert("studio_3d".into(), json!({ "weather": "tornado" }));
        assert!(validate_backup_payload(&bad_studio).is_err());
    }
}
