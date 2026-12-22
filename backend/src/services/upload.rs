use std::collections::HashSet;
use std::path::Path;

use chrono::{DateTime, Utc};
use serde::Serialize;
use sqlx::PgPool;
use tokio::fs;
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::services::meta_fetcher::detect_safe_image_ext;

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

    let ext = detect_safe_image_ext(bytes, content_type)
        .ok_or_else(|| AppError::BadRequest("仅支持 PNG、JPG、WebP、ICO、SVG 图片格式".into()))?;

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

    for subdir in ["icons", "wallpapers"] {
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
            items.push(MediaFileItem {
                in_use: referenced.contains(&path),
                path,
                filename: file_name,
                category: subdir.to_string(),
                size_bytes: meta.len(),
                modified_at,
            });
        }
    }

    items.sort_by(|a, b| b.modified_at.cmp(&a.modified_at));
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

    let referenced = collect_referenced_paths(pool).await?;
    if referenced.contains(trimmed) {
        return Err(AppError::BadRequest("该素材正在被站点或壁纸使用，无法删除".into()));
    }

    let full = upload_dir.join(subdir).join(filename);
    if fs::try_exists(&full).await.unwrap_or(false) {
        fs::remove_file(&full)
            .await
            .map_err(|e| AppError::Internal(format!("删除文件失败: {e}")))?;
    }
    Ok(())
}

pub async fn cleanup_orphan_media(pool: &PgPool, upload_dir: &Path) -> AppResult<usize> {
    let all = list_media_files(pool, upload_dir).await?;
    let mut removed = 0usize;
    for item in all {
        if !item.in_use {
            let full = upload_dir.join(&item.category).join(&item.filename);
            if fs::remove_file(&full).await.is_ok() {
                removed += 1;
            }
        }
    }
    Ok(removed)
}

async fn collect_referenced_paths(pool: &PgPool) -> AppResult<HashSet<String>> {
    let mut set = HashSet::new();

    let icon_rows: Vec<(String,)> =
        sqlx::query_as("SELECT icon_value FROM nav_sites WHERE icon_type = 'image' AND icon_value LIKE '/uploads/%'")
            .fetch_all(pool)
            .await?;
    for (v,) in icon_rows {
        set.insert(v);
    }

    let settings_rows: Vec<(serde_json::Value,)> =
        sqlx::query_as("SELECT value FROM site_settings WHERE key = 'default_theme'")
            .fetch_all(pool)
            .await?;
    for (val,) in settings_rows {
        if let Some(wp) = val.get("wallpaperUrl").and_then(|v| v.as_str()) {
            if wp.starts_with("/uploads/") {
                set.insert(wp.to_string());
            }
        }
    }

    Ok(set)
}
