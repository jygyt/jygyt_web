use std::path::Path;

use sha2::{Digest, Sha256};
use tokio::fs;
use tokio::io::AsyncWriteExt;
use uuid::Uuid;

use crate::error::{AppError, AppResult};

pub const MAX_RELEASE_UPLOAD_BYTES: u64 = 512 * 1024 * 1024;

const ALLOWED_EXTENSIONS: &[&str] = &[
    "exe", "msi", "zip", "7z", "rar", "tar", "gz", "tgz", "xz", "bz2", "dmg", "pkg", "appimage",
    "deb", "rpm", "apk", "ipa", "jar", "bin", "pdf", "txt",
];

struct PendingFile(Option<std::path::PathBuf>);

impl Drop for PendingFile {
    fn drop(&mut self) {
        if let Some(path) = self.0.take() {
            if let Ok(handle) = tokio::runtime::Handle::try_current() {
                handle.spawn_blocking(move || {
                    if let Err(e) = std::fs::remove_file(&path) {
                        tracing::warn!(?path, "清理未发布的安装包失败: {e}");
                    }
                });
            } else if let Err(e) = std::fs::remove_file(&path) {
                tracing::warn!(?path, "清理未发布的安装包失败: {e}");
            }
        }
    }
}

impl SavedReleaseFile {
    pub fn disk_path(&self) -> Option<&Path> {
        self.pending.0.as_deref()
    }

    pub fn keep(&mut self) {
        self.pending.0 = None;
    }
}

pub struct SavedReleaseFile {
    pending: PendingFile,
    pub file_path: String,
    pub display_name: String,
    pub file_size: i64,
    pub sha256: String,
}

pub fn sanitize_slug(raw: &str) -> String {
    let cleaned: String = raw
        .trim()
        .to_lowercase()
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('-').to_string();
    if trimmed.is_empty() {
        format!("app-{}", &Uuid::new_v4().to_string()[..8])
    } else {
        trimmed.chars().take(60).collect()
    }
}

pub fn validate_explicit_slug(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim().to_lowercase();
    if trimmed.is_empty() || trimmed.len() > 64 {
        return Err(AppError::BadRequest(
            "软件标识长度须在 1 至 64 个字符之间".into(),
        ));
    }
    if trimmed.starts_with('-')
        || trimmed.ends_with('-')
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
        || !trimmed.chars().any(|c| c.is_ascii_alphanumeric())
    {
        return Err(AppError::BadRequest(
            "软件标识仅支持英文字母、数字、连字符和下划线".into(),
        ));
    }
    Ok(trimmed)
}

pub fn sanitize_display_filename(raw: &str) -> String {
    let base = raw
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("package.bin")
        .trim();
    let clean: String = base
        .chars()
        .filter(|c| !c.is_control() && !matches!(c, '"' | '\'' | ';' | '<' | '>' | '|'))
        .collect();
    if clean.is_empty() || clean.starts_with('.') {
        "package.bin".to_string()
    } else {
        clean.chars().take(200).collect()
    }
}

pub fn validate_release_extension(file_name: &str) -> AppResult<String> {
    let lower = file_name.to_lowercase();
    if lower.ends_with(".tar.gz") {
        return Ok("tar.gz".to_string());
    }
    if lower.ends_with(".tar.xz") {
        return Ok("tar.xz".to_string());
    }
    let ext = lower
        .rsplit('.')
        .next()
        .filter(|_| lower.contains('.'))
        .unwrap_or("");
    if ALLOWED_EXTENSIONS.contains(&ext) {
        Ok(ext.to_string())
    } else {
        Err(AppError::BadRequest(format!(
            "不支持的安装包格式 (.{ext})，允许 exe/msi/zip/7z/tar.gz/dmg/deb/rpm/AppImage/apk 等"
        )))
    }
}

pub fn validate_platform(platform: &str) -> AppResult<&str> {
    match platform {
        "windows" | "macos" | "linux" | "android" | "ios" | "all" => Ok(platform),
        _ => Err(AppError::BadRequest("无效的目标平台".into())),
    }
}

pub async fn stream_save_release_field(
    upload_dir: &Path,
    mut field: axum::extract::multipart::Field<'_>,
) -> AppResult<SavedReleaseFile> {
    let raw_name = field.file_name().unwrap_or("package.bin").to_string();
    let display_name = sanitize_display_filename(&raw_name);
    let ext = validate_release_extension(&display_name)?;

    let releases_dir = upload_dir.join("releases");
    fs::create_dir_all(&releases_dir)
        .await
        .map_err(|e| AppError::Internal(format!("创建发布目录失败: {e}")))?;

    let stored_name = format!("{}.{}", Uuid::new_v4(), ext);
    let dest_path = releases_dir.join(&stored_name);

    let mut file = fs::File::create_new(&dest_path)
        .await
        .map_err(|e| AppError::Internal(format!("创建安装包文件失败: {e}")))?;

    let pending = PendingFile(Some(dest_path));
    let mut hasher = Sha256::new();
    let mut total: u64 = 0;

    loop {
        match field.chunk().await {
            Ok(Some(chunk)) => {
                total += chunk.len() as u64;
                if total > MAX_RELEASE_UPLOAD_BYTES {
                    return Err(AppError::BadRequest("安装包体积超过 512MB 上限".into()));
                }
                hasher.update(&chunk);
                if let Err(e) = file.write_all(&chunk).await {
                    return Err(AppError::Internal(format!("写入安装包失败: {e}")));
                }
            }
            Ok(None) => break,
            Err(e) => {
                return Err(AppError::BadRequest(format!("读取上传流失败: {e}")));
            }
        }
    }

    if total == 0 {
        return Err(AppError::BadRequest("上传的安装包不能为空文件".into()));
    }

    file.flush()
        .await
        .map_err(|e| AppError::Internal(format!("落盘刷新失败: {e}")))?;

    let digest = hasher.finalize();
    let sha256 = digest
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();

    Ok(SavedReleaseFile {
        pending,
        file_path: format!("/uploads/releases/{stored_name}"),
        display_name,
        file_size: total as i64,
        sha256,
    })
}

pub async fn remove_release_file_if_local(upload_dir: &Path, source_type: &str, file_path: &str) {
    if source_type != "local" {
        return;
    }
    if let Some(filename) = file_path.strip_prefix("/uploads/releases/")
        && !filename.contains('/')
        && !filename.contains('\\')
        && !filename.contains("..")
    {
        let full = upload_dir.join("releases").join(filename);
        let _ = fs::remove_file(full).await;
    }
}

pub fn encode_rfc5987_filename(name: &str) -> String {
    let mut out = String::new();
    for b in name.as_bytes() {
        let ch = *b as char;
        if ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.' | '~') {
            out.push(ch);
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cleans_up_only_unpublished_files() {
        let path = std::env::temp_dir().join(Uuid::new_v4().to_string());
        std::fs::write(&path, b"partial").unwrap();
        drop(PendingFile(Some(path.clone())));
        assert!(!path.exists());

        std::fs::write(&path, b"complete").unwrap();
        let mut saved = SavedReleaseFile {
            pending: PendingFile(Some(path.clone())),
            file_path: String::new(),
            display_name: String::new(),
            file_size: 8,
            sha256: String::new(),
        };
        saved.keep();
        drop(saved);
        assert_eq!(std::fs::read(&path).unwrap(), b"complete");
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn validates_allowed_software_extensions() {
        assert_eq!(
            validate_release_extension("MyApp-Setup.exe").unwrap(),
            "exe"
        );
        assert_eq!(
            validate_release_extension("tool-linux.tar.gz").unwrap(),
            "tar.gz"
        );
        assert_eq!(
            validate_release_extension("app.AppImage").unwrap(),
            "appimage"
        );
        assert!(validate_release_extension("evil.php").is_err());
        assert!(validate_release_extension("script.html").is_err());
    }

    #[test]
    fn sanitizes_slug_and_filename() {
        assert_eq!(sanitize_slug("My Tool v1"), "my-tool-v1");
        assert_eq!(sanitize_display_filename("../../bad/tool.zip"), "tool.zip");
    }

    #[test]
    fn explicit_slug_rejects_non_ascii_instead_of_random_uuid() {
        assert_eq!(validate_explicit_slug("My-App_2").unwrap(), "my-app_2");
        assert!(validate_explicit_slug("纯中文标识").is_err());
        assert!(validate_explicit_slug("!!!").is_err());
    }
}
