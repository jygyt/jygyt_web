use axum::{
    Json, Router,
    extract::{Query, State},
    routing::get,
};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use crate::error::{ApiResponse, AppResult};
use crate::models::{NavGroup, NavSite};
use crate::models::software::SoftwareAppWithReleases;
use crate::routes::software::fetch_public_software_with_releases;
use crate::services::suggest_proxy::fetch_suggestions;
use crate::state::AppState;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/health", get(health))
        .route("/api/public/bootstrap", get(bootstrap))
        .route("/api/public/suggest", get(suggest))
}

async fn health(State(state): State<AppState>) -> AppResult<Json<Value>> {
    sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(&state.pool)
        .await?;
    Ok(Json(json!({ "status": "ok", "db": "up" })))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct BootstrapResponse {
    settings: Map<String, Value>,
    groups: Vec<NavGroup>,
    sites: Vec<NavSite>,
    software: Vec<SoftwareAppWithReleases>,
}

async fn bootstrap(State(state): State<AppState>) -> AppResult<Json<ApiResponse<BootstrapResponse>>> {
    let setting_rows: Vec<(String, Value)> =
        sqlx::query_as("SELECT key, value FROM site_settings ORDER BY key")
            .fetch_all(&state.pool)
            .await?;
    let mut settings = Map::new();
    for (k, v) in setting_rows {
        settings.insert(k, v);
    }

    let groups: Vec<NavGroup> = sqlx::query_as(
        "SELECT * FROM nav_groups WHERE is_visible = TRUE ORDER BY sort_order ASC, id ASC",
    )
    .fetch_all(&state.pool)
    .await?;

    let sites: Vec<NavSite> = sqlx::query_as(
        r#"
        SELECT s.*
        FROM nav_sites s
        INNER JOIN nav_groups g ON g.id = s.group_id
        WHERE s.is_visible = TRUE AND g.is_visible = TRUE
        ORDER BY s.group_id ASC, s.sort_order ASC, s.id ASC
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    let software = fetch_public_software_with_releases(&state.pool).await?;

    Ok(ApiResponse::ok(BootstrapResponse {
        settings,
        groups,
        sites,
        software,
    }))
}

#[derive(Debug, Deserialize)]
struct SuggestQuery {
    engine: Option<String>,
    q: Option<String>,
}

async fn suggest(
    State(state): State<AppState>,
    Query(params): Query<SuggestQuery>,
) -> AppResult<Json<ApiResponse<Vec<String>>>> {
    let engine = params.engine.unwrap_or_else(|| "bing".to_string());
    let q = params.q.unwrap_or_default();
    let list = fetch_suggestions(&state, &engine, &q).await;
    Ok(ApiResponse::ok(list))
}
