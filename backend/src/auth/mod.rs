use std::sync::{Arc, OnceLock};
use std::time::Duration;

use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier, password_hash::SaltString};
use axum::extract::FromRequestParts;
use axum::http::{HeaderMap, header, request::Parts};
use rand_core::{OsRng, RngCore};
use sa_token_plugin_axum::{
    DatabaseStorage, LoginIdExtractor, MemoryStorage, PathAuthConfig, RedisStorage, SaStorage,
    SaTokenState, StpUtil,
};
use sha2::{Digest, Sha256};
use sqlx::PgPool;

use crate::config::AppConfig;
use crate::error::{AppError, AppResult};
use crate::models::SysUser;
use crate::state::{AppState, BoundedRateLimiter, PeerAddr, client_ip_from_req};

pub const TOKEN_NAME: &str = "sa_token";
pub const PUBLISH_TOKEN_PREFIX: &str = "jyg_pub_";
pub const MIN_PASSWORD_CHARS: usize = 8;
pub const MAX_PASSWORD_CHARS: usize = 128;
pub const PUBLISH_AUTH_WINDOW: Duration = Duration::from_secs(15 * 60);
pub const PUBLISH_AUTH_MAX_FAILED: usize = 20;

pub fn check_publish_auth_limit(
    limiter: &mut BoundedRateLimiter,
    client_ip: &str,
) -> AppResult<()> {
    if limiter.is_limited(client_ip, PUBLISH_AUTH_WINDOW, PUBLISH_AUTH_MAX_FAILED) {
        return Err(AppError::TooManyRequests(
            "发布令牌鉴权失败次数过多，请 15 分钟后再试".into(),
        ));
    }
    Ok(())
}

pub fn record_publish_auth_failure(limiter: &mut BoundedRateLimiter, client_ip: &str) {
    limiter.record(client_ip.to_string(), PUBLISH_AUTH_WINDOW);
}

pub fn clear_publish_auth_failures(limiter: &mut BoundedRateLimiter, client_ip: &str) {
    limiter.clear(client_ip);
}

static DUMMY_HASH: OnceLock<String> = OnceLock::new();

pub fn validate_new_password(plain: &str) -> AppResult<()> {
    let len = plain.chars().count();
    if len < MIN_PASSWORD_CHARS {
        return Err(AppError::BadRequest(format!(
            "新密码长度至少为 {MIN_PASSWORD_CHARS} 个字符"
        )));
    }
    if len > MAX_PASSWORD_CHARS {
        return Err(AppError::BadRequest(format!(
            "密码长度不能超过 {MAX_PASSWORD_CHARS} 个字符"
        )));
    }
    Ok(())
}

pub fn hash_password(plain: &str) -> AppResult<String> {
    let salt = SaltString::generate(&mut OsRng);
    let argon2 = Argon2::default();
    argon2
        .hash_password(plain.as_bytes(), &salt)
        .map(|h| h.to_string())
        .map_err(|e| AppError::Internal(format!("密码哈希生成失败: {e}")))
}

pub async fn hash_password_async(plain: String) -> AppResult<String> {
    tokio::task::spawn_blocking(move || hash_password(&plain))
        .await
        .map_err(|e| AppError::Internal(format!("密码哈希任务异常: {e}")))?
}

pub fn verify_password(plain: &str, hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(plain.as_bytes(), &parsed)
        .is_ok()
}

pub async fn verify_password_async(plain: String, hash: String) -> AppResult<bool> {
    tokio::task::spawn_blocking(move || verify_password(&plain, &hash))
        .await
        .map_err(|e| AppError::Internal(format!("密码校验任务异常: {e}")))
}

/// Run an Argon2id verification against a dummy hash when an account is missing
/// so login latency does not leak whether a username exists.
pub async fn dummy_verify_password_async(plain: String) {
    let _ = tokio::task::spawn_blocking(move || {
        let hash = DUMMY_HASH.get_or_init(|| {
            hash_password("nav-portal-dummy-password-for-timing-equalization").unwrap_or_else(|_| {
                "$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
                    .to_string()
            })
        });
        let _ = verify_password(&plain, hash);
    })
    .await;
}

/// Stable non-secret identifier for a session token so raw tokens are never sent back in session lists.
pub fn session_id_for_token(token: &str) -> String {
    let digest = Sha256::digest(token.as_bytes());
    digest.iter().take(16).map(|b| format!("{b:02x}")).collect()
}

/// Lowercase 64-character SHA-256 hex digest for a publish token.
pub fn hash_publish_token(raw: &str) -> String {
    let digest = Sha256::digest(raw.as_bytes());
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

/// Generate a high-entropy publish token returning `(plaintext, prefix, sha256_hex)`.
pub fn generate_publish_token() -> (String, String, String) {
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    let hex: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    let plaintext = format!("{PUBLISH_TOKEN_PREFIX}{hex}");
    let prefix = plaintext[..12].to_string();
    let token_hash = hash_publish_token(&plaintext);
    (plaintext, prefix, token_hash)
}

/// Parse an `Authorization: Bearer <token>` header case-insensitively and reject malformed values.
pub fn extract_bearer_token(headers: &HeaderMap) -> Option<&str> {
    let raw = headers.get(header::AUTHORIZATION)?.to_str().ok()?.trim();
    let (scheme, rest) = raw.split_once(' ')?;
    if !scheme.eq_ignore_ascii_case("bearer") {
        return None;
    }
    let token = rest.trim();
    if token.is_empty() || token.chars().any(char::is_whitespace) {
        return None;
    }
    Some(token)
}

/// Extractor authenticating CI/script publish endpoints via a SHA-256-hashed bearer token.
#[derive(Debug, Clone)]
pub struct PublishTokenAuth {
    pub token_id: i64,
    pub app_id: Option<i64>,
    pub name: String,
}

impl FromRequestParts<AppState> for PublishTokenAuth {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let Ok(peer) = PeerAddr::from_request_parts(parts, state).await;
        let client_ip = client_ip_from_req(&parts.headers, peer, state);

        {
            let mut attempts = state.publish_auth_attempts.lock().await;
            check_publish_auth_limit(&mut attempts, &client_ip)?;
        }

        let Some(raw_token) = extract_bearer_token(&parts.headers) else {
            let mut attempts = state.publish_auth_attempts.lock().await;
            record_publish_auth_failure(&mut attempts, &client_ip);
            return Err(AppError::Unauthorized("缺少或无效的发布令牌".into()));
        };
        let token_hash = hash_publish_token(raw_token);

        let row_opt: Option<(i64, Option<i64>, String)> = sqlx::query_as(
            "SELECT id, app_id, name FROM publish_tokens
             WHERE token_hash = $1
               AND is_revoked = FALSE
               AND (expires_at IS NULL OR expires_at > NOW())",
        )
        .bind(&token_hash)
        .fetch_optional(&state.pool)
        .await?;

        let Some(row) = row_opt else {
            let mut attempts = state.publish_auth_attempts.lock().await;
            record_publish_auth_failure(&mut attempts, &client_ip);
            return Err(AppError::Unauthorized(
                "发布令牌无效、已过期或已吊销".into(),
            ));
        };

        {
            let mut attempts = state.publish_auth_attempts.lock().await;
            clear_publish_auth_failures(&mut attempts, &client_ip);
        }

        if let Err(err) =
            sqlx::query("UPDATE publish_tokens SET last_used_at = NOW() WHERE id = $1")
                .bind(row.0)
                .execute(&state.pool)
                .await
        {
            tracing::warn!(token_id = row.0, error = %err, "failed to update publish token last_used_at");
        }

        Ok(Self {
            token_id: row.0,
            app_id: row.1,
            name: row.2,
        })
    }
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
        let LoginIdExtractor(login_id) =
            LoginIdExtractor::from_request_parts(parts, state)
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
            "/api/publish/**".into(),
        ])
}

#[cfg(test)]
mod tests {
    use super::{
        PUBLISH_AUTH_MAX_FAILED, build_path_auth_config, check_publish_auth_limit,
        clear_publish_auth_failures, extract_bearer_token, generate_publish_token,
        hash_publish_token, record_publish_auth_failure, validate_new_password,
    };
    use crate::error::AppError;
    use crate::state::BoundedRateLimiter;
    use axum::http::{HeaderMap, HeaderValue, header};

    #[test]
    fn password_bounds_count_characters_and_cap_max_length() {
        assert!(validate_new_password("短密码").is_err());
        assert!(validate_new_password("short12").is_err());
        assert!(validate_new_password("ValidPass123!").is_ok());
        assert!(validate_new_password(&"a".repeat(129)).is_err());
    }

    #[test]
    fn generates_high_entropy_publish_token_and_hashes_consistently() {
        let (t1, p1, h1) = generate_publish_token();
        let (t2, _p2, h2) = generate_publish_token();
        assert!(t1.starts_with("jyg_pub_"));
        assert_eq!(t1.len(), 72);
        assert_eq!(p1, t1[..12]);
        assert_eq!(h1.len(), 64);
        assert!(
            h1.bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
        );
        assert_eq!(h1, hash_publish_token(&t1));
        assert_ne!(t1, t2);
        assert_ne!(h1, h2);
    }

    #[test]
    fn extracts_bearer_token_case_insensitively_and_rejects_malformed() {
        let cases = [
            (Some("Bearer jyg_pub_abc123"), Some("jyg_pub_abc123")),
            (Some("bearer   jyg_pub_abc123  "), Some("jyg_pub_abc123")),
            (Some("BEARER token_xyz"), Some("token_xyz")),
            (Some("Basic dXNlcjpwYXNz"), None),
            (Some("Bearer "), None),
            (Some("Bearer"), None),
            (Some("Bearer abc def"), None),
            (Some("Bearer abc\tdef"), None),
            (Some("Bearerabc"), None),
            (None, None),
        ];

        for (raw, expected) in cases {
            let mut headers = HeaderMap::new();
            if let Some(value) = raw {
                headers.insert(header::AUTHORIZATION, HeaderValue::from_str(value).unwrap());
            }
            assert_eq!(extract_bearer_token(&headers), expected, "input: {raw:?}");
        }
    }

    #[test]
    fn path_auth_excludes_publish_prefix() {
        let cfg = build_path_auth_config();
        assert!(!cfg.check("/api/publish/software/jiapu/releases"));
        assert!(!cfg.check("/api/publish/anything"));
        assert!(cfg.check("/api/admin/publish-tokens"));
    }

    #[test]
    fn publish_auth_rate_limit_blocks_after_threshold_and_clears_on_success() {
        let mut limiter = BoundedRateLimiter::default();
        let ip = "203.0.113.10";
        for _ in 0..PUBLISH_AUTH_MAX_FAILED {
            assert!(check_publish_auth_limit(&mut limiter, ip).is_ok());
            record_publish_auth_failure(&mut limiter, ip);
        }
        assert!(matches!(
            check_publish_auth_limit(&mut limiter, ip),
            Err(AppError::TooManyRequests(_))
        ));
        clear_publish_auth_failures(&mut limiter, ip);
        assert!(check_publish_auth_limit(&mut limiter, ip).is_ok());
    }
}
