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
    pub platform: Option<String>,
    pub arch: Option<String>,
    pub external_url: String,
    pub file_name: Option<String>,
    pub file_size: Option<i64>,
    pub sha256: Option<String>,
    pub changelog: Option<String>,
    pub is_latest: Option<bool>,
    pub is_visible: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateReleaseRequest {
    pub version: Option<String>,
    pub platform: Option<String>,
    pub arch: Option<String>,
    pub changelog: Option<String>,
    pub is_latest: Option<bool>,
    pub is_visible: Option<bool>,
}
