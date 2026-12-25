use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::FromRow;

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct SoftwareApp {
    pub id: i64,
    pub slug: String,
    pub name: String,
    pub package_name: Option<String>,
    pub summary: String,
    pub showcase: Value,
    pub description: String,
    pub icon_type: String,
    pub icon_value: String,
    pub icon_bg: String,
    pub homepage_url: Option<String>,
    pub repo_url: Option<String>,
    pub tags: Value,
    pub total_downloads: i64,
    pub sort_order: i32,
    pub is_featured: bool,
    pub is_visible: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct SoftwareRelease {
    pub id: i64,
    pub app_id: i64,
    pub version: String,
    pub version_code: Option<i32>,
    pub channel: String,
    pub platform: String,
    pub arch: String,
    pub source_type: String,
    pub file_path: String,
    pub file_name: String,
    pub file_size: i64,
    pub sha256: String,
    pub changelog: String,
    pub download_count: i64,
    pub is_latest: bool,
    pub update_enabled: bool,
    pub force_update: bool,
    pub min_supported_code: Option<i32>,
    pub is_visible: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SoftwareAppWithReleases {
    #[serde(flatten)]
    pub app: SoftwareApp,
    pub releases: Vec<SoftwareRelease>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertSoftwareAppRequest {
    pub slug: Option<String>,
    pub name: String,
    pub package_name: Option<String>,
    pub summary: Option<String>,
    pub showcase: Option<Value>,
    pub description: Option<String>,
    pub icon_type: Option<String>,
    pub icon_value: Option<String>,
    pub icon_bg: Option<String>,
    pub homepage_url: Option<String>,
    pub repo_url: Option<String>,
    pub tags: Option<Vec<String>>,
    pub sort_order: Option<i32>,
    pub is_featured: Option<bool>,
    pub is_visible: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateExternalReleaseRequest {
    pub version: String,
    pub version_code: Option<i32>,
    pub channel: Option<String>,
    pub platform: Option<String>,
    pub arch: Option<String>,
    pub external_url: String,
    pub file_name: Option<String>,
    pub file_size: Option<i64>,
    pub sha256: Option<String>,
    pub changelog: Option<String>,
    pub is_latest: Option<bool>,
    pub update_enabled: Option<bool>,
    pub force_update: Option<bool>,
    pub min_supported_code: Option<i32>,
    pub is_visible: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateReleaseRequest {
    pub version: Option<String>,
    pub version_code: Option<i32>,
    pub channel: Option<String>,
    pub platform: Option<String>,
    pub arch: Option<String>,
    pub changelog: Option<String>,
    pub is_latest: Option<bool>,
    pub update_enabled: Option<bool>,
    pub force_update: Option<bool>,
    pub min_supported_code: Option<i32>,
    pub clear_min_supported_code: Option<bool>,
    pub is_visible: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckUpdateResponse {
    pub has_update: bool,
    pub force_update: bool,
    pub channel: String,
    pub latest_version: Option<String>,
    pub version_code: Option<i32>,
    pub min_supported_code: Option<i32>,
    pub platform: Option<String>,
    pub arch: Option<String>,
    pub release_id: Option<i64>,
    pub file_name: Option<String>,
    pub file_size: Option<i64>,
    pub sha256: Option<String>,
    pub changelog: Option<String>,
    pub download_path: Option<String>,
    pub published_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PromoteReleaseRequest {
    pub update_enabled: Option<bool>,
    pub force_update: Option<bool>,
    pub min_supported_code: Option<i32>,
    pub clear_min_supported_code: Option<bool>,
}

#[derive(Debug, Clone, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct PublishTokenInfo {
    pub id: i64,
    pub name: String,
    pub app_id: Option<i64>,
    pub app_name: Option<String>,
    pub token_prefix: String,
    pub last_used_at: Option<DateTime<Utc>>,
    pub expires_at: Option<DateTime<Utc>>,
    pub is_revoked: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatePublishTokenRequest {
    pub name: String,
    pub app_id: Option<i64>,
    pub expires_in_days: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatePublishTokenResponse {
    #[serde(flatten)]
    pub info: PublishTokenInfo,
    pub token: String,
}
