use std::cmp::Reverse;
use std::collections::HashSet;
use std::path::Path;

use chrono::{DateTime, Utc};
use serde::Serialize;
use sqlx::PgPool;
use tokio::fs;
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::services::meta_fetcher::detect_safe_image_ext;
use crate::services::snapshot::begin_change;

const MAX_ICON_UPLOAD: usize = 1024 * 1024;
const MAX_WALLPAPER_UPLOAD: usize = 8 * 1024 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaFileItem {
    pub path: String,
    pub filename: String,
    pub category: String,
    pub size_bytes: u64,
    pub in_use: bool,
    pub can_batch_cleanup: bool,
    pub modified_at: Option<DateTime<Utc>>,
}

pub async fn save_uploaded_media(
    upload_dir: &Path,
    category: &str,
    content_type: &str,
    bytes: &[u8],
) -> AppResult<String> {
    let (subdir, max_size) = match category {
        "wallpaper" => ("wallpapers", MAX_WALLPAPER_UPLOAD),
        "screenshot" => ("screenshots", MAX_WALLPAPER_UPLOAD),
        _ => ("icons", MAX_ICON_UPLOAD),
    };

    if bytes.is_empty() {
        return Err(AppError::BadRequest("上传文件不能为空".into()));
    }
    if bytes.len() > max_size {
        return Err(AppError::BadRequest(format!(
            "文件超出体积限制（上限 {} MB）",
            max_size / 1024 / 1024
        )));
    }

    let ext = detect_safe_image_ext(bytes, content_type).ok_or_else(|| {
        AppError::BadRequest("仅支持 PNG、JPG、WebP、GIF、ICO、SVG 图片格式".into())
    })?;

    let dir = upload_dir.join(subdir);
    fs::create_dir_all(&dir)
        .await
        .map_err(|e| AppError::Internal(format!("创建上传目录失败: {e}")))?;

    let filename = format!("{}.{}", Uuid::new_v4(), ext);
    let dest = dir.join(&filename);
    fs::write(&dest, bytes)
        .await
        .map_err(|e| AppError::Internal(format!("写入文件失败: {e}")))?;

    Ok(format!("/uploads/{subdir}/{filename}"))
}

pub async fn list_media_files(pool: &PgPool, upload_dir: &Path) -> AppResult<Vec<MediaFileItem>> {
    let referenced = collect_referenced_paths(pool).await?;
    let mut items = Vec::new();

    for subdir in ["icons", "wallpapers", "screenshots", "releases"] {
        let dir = upload_dir.join(subdir);
        let Ok(mut rd) = fs::read_dir(&dir).await else {
            continue;
        };

        while let Ok(Some(entry)) = rd.next_entry().await {
            let file_name = entry.file_name().to_string_lossy().to_string();
            if file_name.starts_with('.') {
                continue;
            }
            let Ok(meta) = entry.metadata().await else {
                continue;
            };
            if !meta.is_file() {
                continue;
            }
            let path = format!("/uploads/{subdir}/{file_name}");
            let modified_at = meta.modified().ok().map(DateTime::<Utc>::from);
            let in_use = referenced.contains(&path);
            let old = meta
                .modified()
                .ok()
                .and_then(|t| t.elapsed().ok())
                .is_some_and(|age| age.as_secs() >= 86400);
            items.push(MediaFileItem {
                in_use,
                can_batch_cleanup: !in_use && old,
                path,
                filename: file_name,
                category: subdir.to_string(),
                size_bytes: meta.len(),
                modified_at,
            });
        }
    }

    items.sort_by_key(|a| Reverse(a.modified_at));
    Ok(items)
}

pub async fn delete_media_file(
    pool: &PgPool,
    upload_dir: &Path,
    target_path: &str,
) -> AppResult<()> {
    let trimmed = target_path.trim();
    let (subdir, filename) = if let Some(name) = trimmed.strip_prefix("/uploads/icons/") {
        ("icons", name)
    } else if let Some(name) = trimmed.strip_prefix("/uploads/wallpapers/") {
        ("wallpapers", name)
    } else if let Some(name) = trimmed.strip_prefix("/uploads/screenshots/") {
        ("screenshots", name)
    } else if let Some(name) = trimmed.strip_prefix("/uploads/releases/") {
        ("releases", name)
    } else {
        return Err(AppError::BadRequest("无效的素材路径".into()));
    };

    if filename.is_empty()
        || filename.contains('/')
        || filename.contains('\\')
        || filename.contains("..")
        || filename.starts_with('.')
    {
        return Err(AppError::BadRequest("非法文件名".into()));
    }

    // Serialize against concurrent navigation, settings, and software writes.
    let mut tx = begin_change(pool).await?;
    let referenced = collect_referenced_paths_conn(&mut tx).await?;
    if referenced.contains(trimmed) {
        return Err(AppError::BadRequest(
            "该素材正在被站点、软件或历史快照引用，无法删除".into(),
        ));
    }

    let full = upload_dir.join(subdir).join(filename);
    if subdir == "releases" && !old_enough(&full).await {
        return Err(AppError::BadRequest(
            "仅可清理超过 24 小时的未引用安装包".into(),
        ));
    }
    if fs::try_exists(&full).await.unwrap_or(false) {
        fs::remove_file(&full)
            .await
            .map_err(|e| AppError::Internal(format!("删除文件失败: {e}")))?;
    }
    tx.commit().await?;
    Ok(())
}

async fn old_enough(path: &Path) -> bool {
    fs::metadata(path)
        .await
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.elapsed().ok())
        .is_some_and(|age| age.as_secs() >= 86400)
}

pub async fn cleanup_orphan_media(pool: &PgPool, upload_dir: &Path) -> AppResult<usize> {
    let all = list_media_files(pool, upload_dir).await?;
    let mut removed = 0usize;
    for item in all {
        if item.can_batch_cleanup
            && delete_media_file(pool, upload_dir, &item.path)
                .await
                .is_ok()
        {
            removed += 1;
        }
    }
    Ok(removed)
}

async fn collect_referenced_paths(pool: &PgPool) -> AppResult<HashSet<String>> {
    let mut conn = pool.acquire().await?;
    collect_referenced_paths_conn(&mut conn).await
}

async fn collect_referenced_paths_conn(
    conn: &mut sqlx::PgConnection,
) -> AppResult<HashSet<String>> {
    let mut set = HashSet::new();

    let icon_rows: Vec<(String,)> = sqlx::query_as(
        r#"
        SELECT icon_value FROM nav_sites WHERE icon_type = 'image' AND icon_value LIKE '/uploads/%'
        UNION
        SELECT icon_value FROM software_apps WHERE icon_type = 'image' AND icon_value LIKE '/uploads/%'
        UNION
        SELECT file_path FROM software_releases WHERE source_type = 'local' AND file_path LIKE '/uploads/%'
        UNION
        SELECT elem FROM software_apps, jsonb_array_elements_text(showcase->'screenshots') AS elem
          WHERE jsonb_typeof(showcase->'screenshots') = 'array' AND elem LIKE '/uploads/%'
        UNION
        SELECT s->>'iconValue' FROM nav_snapshots, jsonb_array_elements(payload->'sites') AS s
          WHERE s->>'iconType' = 'image' AND s->>'iconValue' LIKE '/uploads/%'
        UNION
        SELECT payload#>>'{settings,default_theme,wallpaperUrl}' FROM nav_snapshots
          WHERE payload#>>'{settings,default_theme,wallpaperUrl}' LIKE '/uploads/%'
        UNION
        SELECT payload#>>'{settings,site_profile,favicon}' FROM nav_snapshots
          WHERE payload#>>'{settings,site_profile,favicon}' LIKE '/uploads/%'
        UNION
        SELECT payload#>>'{settings,site_profile,shareImage}' FROM nav_snapshots
          WHERE payload#>>'{settings,site_profile,shareImage}' LIKE '/uploads/%'
        "#,
    )
    .fetch_all(&mut *conn)
    .await?;
    for (v,) in icon_rows {
        set.insert(v);
    }

    let settings_rows: Vec<(serde_json::Value,)> = sqlx::query_as(
        "SELECT value FROM site_settings WHERE key IN ('default_theme', 'site_profile')",
    )
    .fetch_all(&mut *conn)
    .await?;
    for (val,) in settings_rows {
        for key in ["favicon", "shareImage", "wallpaperUrl"] {
            if let Some(url) = val.get(key).and_then(|v| v.as_str())
                && url.starts_with("/uploads/")
            {
                set.insert(url.to_string());
            }
        }
    }

    Ok(set)
}
