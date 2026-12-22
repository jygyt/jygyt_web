pub mod software;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::FromRow;

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct SysUser {
    pub id: i64,
    pub username: String,
    #[serde(skip_serializing)]
    pub password_hash: String,
    pub nickname: String,
    pub roles: Value,
    pub is_enabled: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserProfile {
    pub id: i64,
    pub username: String,
    pub nickname: String,
    pub roles: Vec<String>,
}

impl From<&SysUser> for UserProfile {
    fn from(u: &SysUser) -> Self {
        let roles = u
            .roles
            .as_array()
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str().map(ToString::to_string))
                    .collect()
            })
            .unwrap_or_else(|| vec!["admin".to_string()]);
        Self {
            id: u.id,
            username: u.username.clone(),
            nickname: u.nickname.clone(),
            roles,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct NavGroup {
    pub id: i64,
    pub name: String,
    pub icon: String,
    pub sort_order: i32,
    pub is_visible: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminGroupItem {
    #[serde(flatten)]
    pub group: NavGroup,
    pub site_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct NavSite {
    pub id: i64,
    pub group_id: i64,
    pub title: String,
    pub description: String,
    pub url: String,
    pub intranet_url: Option<String>,
    pub repo_url: Option<String>,
    pub icon_type: String,
    pub icon_value: String,
    pub icon_bg: String,
    pub card_size: String,
    pub open_mode: String,
    pub tags: Value,
    pub is_featured: bool,
    pub enable_health_check: bool,
    pub health_status: String,
    pub latency_ms: Option<i32>,
    pub last_checked_at: Option<DateTime<Utc>>,
    pub sort_order: i32,
    pub is_visible: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct NavSnapshot {
    pub id: i64,
    pub summary: String,
    pub operator_id: Option<i64>,
    pub payload: Value,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NavSnapshotSummary {
    pub id: i64,
    pub summary: String,
    pub operator_id: Option<i64>,
    pub group_count: usize,
    pub site_count: usize,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupPayload {
    pub version: u32,
    pub exported_at: DateTime<Utc>,
    pub settings: serde_json::Map<String, Value>,
    pub groups: Vec<NavGroup>,
    pub sites: Vec<NavSite>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateGroupRequest {
    pub name: String,
    pub icon: Option<String>,
    pub sort_order: Option<i32>,
    pub is_visible: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateGroupRequest {
    pub name: String,
    pub icon: Option<String>,
    pub sort_order: Option<i32>,
    pub is_visible: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReorderGroupsRequest {
    pub ids: Vec<i64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertSiteRequest {
    pub group_id: i64,
    pub title: String,
    pub description: Option<String>,
    pub url: String,
    pub intranet_url: Option<String>,
    pub repo_url: Option<String>,
    pub icon_type: Option<String>,
    pub icon_value: Option<String>,
    pub icon_bg: Option<String>,
    pub card_size: Option<String>,
    pub open_mode: Option<String>,
    pub tags: Option<Vec<String>>,
    pub is_featured: Option<bool>,
    pub enable_health_check: Option<bool>,
    pub sort_order: Option<i32>,
    pub is_visible: Option<bool>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReorderSiteItem {
    pub id: i64,
    pub group_id: i64,
    pub sort_order: i32,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReorderSitesRequest {
    pub items: Vec<ReorderSiteItem>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchSitesRequest {
    pub ids: Vec<i64>,
    pub action: String, // show | hide | delete | move
    pub target_group_id: Option<i64>,
}
