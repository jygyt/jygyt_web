use std::sync::Arc;

use argon2::{
    Argon2, PasswordHash, PasswordHasher, PasswordVerifier,
    password_hash::SaltString,
};
use rand_core::OsRng;
use sa_token_plugin_axum::{
    DatabaseStorage, MemoryStorage, PathAuthConfig, RedisStorage, SaStorage, SaTokenState,
    StpUtil,
};
use sqlx::PgPool;

use crate::config::AppConfig;
use crate::error::{AppError, AppResult};

pub const TOKEN_NAME: &str = "sa_token";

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
                tracing::warn!("SA_TOKEN_STORAGE=redis but REDIS_URL is empty, falling back to DatabaseStorage");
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
