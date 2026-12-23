use std::sync::{Arc, OnceLock};

use argon2::{
    Argon2, PasswordHash, PasswordHasher, PasswordVerifier,
    password_hash::SaltString,
};
use axum::extract::FromRequestParts;
use axum::http::request::Parts;
use rand_core::OsRng;
use sa_token_plugin_axum::{
    DatabaseStorage, LoginIdExtractor, MemoryStorage, PathAuthConfig, RedisStorage, SaStorage,
    SaTokenState, StpUtil,
};
use sha2::{Digest, Sha256};
use sqlx::PgPool;

use crate::config::AppConfig;
use crate::error::{AppError, AppResult};
use crate::models::SysUser;
use crate::state::AppState;

pub const TOKEN_NAME: &str = "sa_token";

static DUMMY_HASH: OnceLock<String> = OnceLock::new();

pub fn hash_password(plain: &str) -> AppResult<String> {
    let salt = SaltString::generate(&mut OsRng);
    let argon2 = Argon2::default();
    argon2
        .hash_password(plain.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| AppError::Internal(format!("密码哈希生成失败: {e}")))
}

pub fn verify_password(plain: &str, hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(plain.as_bytes(), &parsed)
        .is_ok()
}

/// Run an Argon2id verification against a dummy hash when an account is missing
/// so login latency does not leak whether a username exists.
pub fn dummy_verify_password(plain: &str) {
    let hash = DUMMY_HASH.get_or_init(|| {
        hash_password("nav-portal-dummy-password-for-timing-equalization")
            .unwrap_or_else(|_| "$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA".to_string())
    });
    let _ = verify_password(plain, hash);
}

/// Stable non-secret identifier for a session token so raw tokens are never sent back in session lists.
pub fn session_id_for_token(token: &str) -> String {
    let digest = Sha256::digest(token.as_bytes());
    digest.iter().take(16).map(|b| format!("{b:02x}")).collect()
}

pub fn user_has_admin_role(user: &SysUser) -> bool {
    user.roles
        .as_array()
        .is_some_and(|arr| arr.iter().any(|v| v.as_str() == Some("admin")))
}

/// Extractor that verifies the caller is authenticated, enabled, and holds the `admin` role.
#[derive(Debug, Clone)]
pub struct AdminUser(pub SysUser);

impl FromRequestParts<AppState> for AdminUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let LoginIdExtractor(login_id) = LoginIdExtractor::from_request_parts(parts, state)
            .await
            .map_err(|_| AppError::Unauthorized("未登录或登录已过期".into()))?;

        let uid: i64 = login_id
            .parse()
            .map_err(|_| AppError::Unauthorized("无效会话".into()))?;

        let user: SysUser =
            sqlx::query_as("SELECT * FROM sys_users WHERE id = $1 AND is_enabled = TRUE")
                .bind(uid)
                .fetch_optional(&state.pool)
                .await?
                .ok_or_else(|| AppError::Unauthorized("账户不存在或已禁用".into()))?;

        if !user_has_admin_role(&user) {
            return Err(AppError::Forbidden("当前账号缺少管理员权限".into()));
        }

        Ok(AdminUser(user))
    }
}

pub async fn init_sa_token(config: &AppConfig, pool: &PgPool) -> Result<SaTokenState, String> {
    let storage: Arc<dyn SaStorage> = match config.sa_token_storage.as_str() {
        "redis" => {
            if let Some(redis_url) = &config.redis_url {
                tracing::info!("initializing sa-token with RedisStorage");
                let redis = RedisStorage::connect(redis_url)
                    .await
                    .map_err(|e| format!("failed to connect RedisStorage: {e}"))?;
                Arc::new(redis)
            } else {
                tracing::warn!(
                    "SA_TOKEN_STORAGE=redis but REDIS_URL is empty, falling back to DatabaseStorage"
                );
                let db_storage = DatabaseStorage::from_pool(pool.clone());
                db_storage
                    .migrate()
                    .await
                    .map_err(|e| format!("failed to migrate DatabaseStorage: {e}"))?;
                Arc::new(db_storage)
            }
        }
        "database" => {
            tracing::info!("initializing sa-token with PostgreSQL DatabaseStorage");
            let db_storage = DatabaseStorage::from_pool(pool.clone());
            db_storage
                .migrate()
                .await
                .map_err(|e| format!("failed to migrate DatabaseStorage: {e}"))?;
            Arc::new(db_storage)
        }
        _ => {
            tracing::info!("initializing sa-token with MemoryStorage");
            Arc::new(MemoryStorage::new())
        }
    };

    let state = SaTokenState::builder()
        .storage(storage)
        .token_name(TOKEN_NAME)
        .timeout(config.sa_token_timeout_secs)
        .auto_renew(true)
        .is_read_header(true)
        .is_read_cookie(true)
        .build();

    let _ = StpUtil::try_init_manager((*state.manager).clone());
    Ok(state)
}

pub fn build_path_auth_config() -> PathAuthConfig {
    PathAuthConfig::new()
        .include(vec![
            "/api/admin/**".into(),
            "/api/auth/me".into(),
            "/api/auth/logout".into(),
            "/api/auth/password".into(),
        ])
        .exclude(vec![
            "/health".into(),
            "/api/public/**".into(),
            "/api/auth/login".into(),
        ])
}
