use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Multipart, Path, State},
    routing::{delete, get, post},
};
use chrono::{DateTime, Duration, Utc};
use sqlx::FromRow;

use crate::auth::{AdminUser, PublishTokenAuth, generate_publish_token};
use crate::error::{ApiResponse, AppError, AppResult};
use crate::models::software::{
    CreatePublishTokenRequest, CreatePublishTokenResponse, PublishTokenInfo, SoftwareRelease,
};
use crate::routes::software::{UploadDefaults, ingest_uploaded_release};
use crate::services::software::MAX_RELEASE_UPLOAD_BYTES;
use crate::state::AppState;

#[derive(FromRow)]
struct PublishTokenRow {
    id: i64,
    name: String,
    app_id: Option<i64>,
    token_prefix: String,
    last_used_at: Option<DateTime<Utc>>,
    expires_at: Option<DateTime<Utc>>,
    is_revoked: bool,
    created_at: DateTime<Utc>,
}

pub fn routes() -> Router<AppState> {
    let publish_route = Router::new()
        .route(
            "/api/publish/software/{slug}/releases",
            post(publish_release),
        )
        .layer(DefaultBodyLimit::max(
            MAX_RELEASE_UPLOAD_BYTES as usize + 1024 * 1024,
        ));

    Router::new()
        .route(
            "/api/admin/publish-tokens",
            get(list_publish_tokens).post(create_publish_token),
        )
        .route(
            "/api/admin/publish-tokens/{id}",
            delete(revoke_publish_token),
        )
        .merge(publish_route)
}

pub fn check_token_scope(token_app_id: Option<i64>, target_app_id: i64) -> AppResult<()> {
    match token_app_id {
        None => Ok(()),
        Some(allowed) if allowed == target_app_id => Ok(()),
        Some(_) => Err(AppError::Forbidden("当前发布令牌无权发布该应用".into())),
    }
}

pub fn publish_upload_defaults() -> UploadDefaults {
    UploadDefaults {
        default_channel: "beta".to_string(),
        default_update_enabled_for_beta: true,
        default_update_enabled_for_stable: false,
    }
}

async fn list_publish_tokens(
    State(state): State<AppState>,
    _admin: AdminUser,
) -> AppResult<Json<ApiResponse<Vec<PublishTokenInfo>>>> {
    let tokens: Vec<PublishTokenInfo> = sqlx::query_as(
        r#"
        SELECT t.id, t.name, t.app_id, a.name AS app_name, t.token_prefix,
               t.last_used_at, t.expires_at, t.is_revoked, t.created_at
        FROM publish_tokens t
        LEFT JOIN software_apps a ON a.id = t.app_id
        ORDER BY t.is_revoked ASC, t.created_at DESC, t.id DESC
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    Ok(ApiResponse::ok(tokens))
}

async fn create_publish_token(
    State(state): State<AppState>,
    admin: AdminUser,
    Json(req): Json<CreatePublishTokenRequest>,
) -> AppResult<Json<ApiResponse<CreatePublishTokenResponse>>> {
    let name = req.name.trim();
    let name_len = name.chars().count();
    if name_len == 0 || name_len > 64 {
        return Err(AppError::BadRequest(
            "令牌名称长度应为 1 至 64 个字符".into(),
        ));
    }

    let app_name = match req.app_id {
        Some(app_id) => {
            let row: (String,) = sqlx::query_as("SELECT name FROM software_apps WHERE id = $1")
                .bind(app_id)
                .fetch_optional(&state.pool)
                .await?
                .ok_or_else(|| AppError::NotFound("目标软件不存在".into()))?;
            Some(row.0)
        }
        None => None,
    };

    let expires_at = match req.expires_in_days {
        Some(days) => {
            if !(1..=3650).contains(&days) {
                return Err(AppError::BadRequest(
                    "有效期天数必须在 1 至 3650 之间".into(),
                ));
            }
            Some(Utc::now() + Duration::days(days))
        }
        None => None,
    };

    let (plaintext, prefix, token_hash) = generate_publish_token();

    let row: PublishTokenRow = sqlx::query_as(
        r#"
        INSERT INTO publish_tokens (
            name, app_id, token_prefix, token_hash, created_by, expires_at
        ) VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING id, name, app_id, token_prefix, last_used_at, expires_at, is_revoked, created_at
        "#,
    )
    .bind(name)
    .bind(req.app_id)
    .bind(&prefix)
    .bind(&token_hash)
    .bind(Some(admin.0.id))
    .bind(expires_at)
    .fetch_one(&state.pool)
    .await?;

    tracing::info!(
        admin_id = admin.0.id,
        token_id = row.id,
        app_id = ?row.app_id,
        token_prefix = %row.token_prefix,
        "created publish token"
    );

    let info = PublishTokenInfo {
        id: row.id,
        name: row.name,
        app_id: row.app_id,
        app_name,
        token_prefix: row.token_prefix,
        last_used_at: row.last_used_at,
        expires_at: row.expires_at,
        is_revoked: row.is_revoked,
        created_at: row.created_at,
    };

    Ok(ApiResponse::ok(CreatePublishTokenResponse {
        info,
        token: plaintext,
    }))
}

async fn revoke_publish_token(
    State(state): State<AppState>,
    admin: AdminUser,
    Path(id): Path<i64>,
) -> AppResult<Json<ApiResponse<bool>>> {
    let affected = sqlx::query("UPDATE publish_tokens SET is_revoked = TRUE WHERE id = $1")
        .bind(id)
        .execute(&state.pool)
        .await?
        .rows_affected();

    if affected == 0 {
        return Err(AppError::NotFound("发布令牌不存在".into()));
    }

    tracing::info!(
        admin_id = admin.0.id,
        token_id = id,
        "revoked publish token"
    );

    Ok(ApiResponse::ok(true))
}

async fn publish_release(
    State(state): State<AppState>,
    token: PublishTokenAuth,
    Path(slug): Path<String>,
    multipart: Multipart,
) -> AppResult<Json<ApiResponse<SoftwareRelease>>> {
    let (app_id,): (i64,) = sqlx::query_as(
        "SELECT a.id FROM software_apps a JOIN software_links l ON l.app_id = a.id WHERE l.slug = $1",
    )
    .bind(&slug)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("目标软件不存在".into()))?;

    check_token_scope(token.app_id, app_id)?;

    let release =
        ingest_uploaded_release(&state, app_id, multipart, publish_upload_defaults()).await?;

    tracing::info!(
        token_id = token.token_id,
        token_name = %token.name,
        app_id,
        slug = %slug,
        release_id = release.id,
        version = %release.version,
        channel = %release.channel,
        "release published via publish token"
    );

    Ok(ApiResponse::ok(release))
}

#[cfg(test)]
mod tests {
    use super::{check_token_scope, publish_upload_defaults};
    use crate::error::AppError;

    #[test]
    fn default_update_enabled_is_true_for_beta_and_false_for_stable() {
        let defaults = publish_upload_defaults();
        assert_eq!(defaults.default_channel, "beta");
        assert!(defaults.default_update_enabled_for_beta);
        assert!(!defaults.default_update_enabled_for_stable);
    }

    #[test]
    fn enforces_token_app_scope() {
        assert!(check_token_scope(None, 42).is_ok());
        assert!(check_token_scope(Some(42), 42).is_ok());
        assert!(matches!(
            check_token_scope(Some(7), 42),
            Err(AppError::Forbidden(_))
        ));
    }
}
