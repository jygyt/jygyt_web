use std::env;
use std::path::PathBuf;

#[derive(Debug, Clone)]
pub struct AppConfig {
    pub bind_addr: String,
    pub database_url: String,
    pub redis_url: Option<String>,
    pub sa_token_storage: String,
    pub sa_token_timeout_secs: i64,
    pub admin_username: String,
    pub admin_password: String,
    pub upload_dir: PathBuf,
    pub enable_health_check: bool,
    pub health_check_interval_secs: u64,
    pub nginx_accel_redirect: bool,
    pub cookie_secure: Option<bool>,
    pub cors_allowed_origins: Vec<String>,
}

impl AppConfig {
    pub fn from_env() -> Self {
        let bind_addr = env::var("BIND_ADDR").unwrap_or_else(|_| "0.0.0.0:3000".to_string());
        let database_url = env::var("DATABASE_URL").unwrap_or_else(|_| {
            "postgres://nav_user:nav_dev_pg_password_2026@127.0.0.1:5432/nav_portal".to_string()
        });
        let redis_url = env::var("REDIS_URL").ok().filter(|v| !v.trim().is_empty());
        let sa_token_storage = env::var("SA_TOKEN_STORAGE")
            .unwrap_or_else(|_| "redis".to_string())
            .to_lowercase();
        let sa_token_timeout_secs = env::var("SA_TOKEN_TIMEOUT_SECS")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(604_800);
        let admin_username = env::var("ADMIN_USERNAME").unwrap_or_else(|_| "admin".to_string());
        let admin_password = env::var("ADMIN_PASSWORD").unwrap_or_else(|_| "Admin@2026!".to_string());
        let upload_dir =
            PathBuf::from(env::var("UPLOAD_DIR").unwrap_or_else(|_| "./data/uploads".to_string()));
        let enable_health_check = env::var("ENABLE_HEALTH_CHECK")
            .map(|v| matches!(v.to_lowercase().as_str(), "1" | "true" | "yes"))
            .unwrap_or(false);
        let health_check_interval_secs = env::var("HEALTH_CHECK_INTERVAL_SECS")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(300);
        let nginx_accel_redirect = env::var("NGINX_ACCEL_REDIRECT")
            .map(|v| matches!(v.to_lowercase().as_str(), "1" | "true" | "yes"))
            .unwrap_or(false);
        let cookie_secure = env::var("COOKIE_SECURE")
            .ok()
            .filter(|v| !v.trim().is_empty())
            .map(|v| matches!(v.to_lowercase().as_str(), "1" | "true" | "yes"));
        let cors_allowed_origins = env::var("CORS_ALLOWED_ORIGINS")
            .unwrap_or_default()
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .collect();

        Self {
            bind_addr,
            database_url,
            redis_url,
            sa_token_storage,
            sa_token_timeout_secs,
            admin_username,
            admin_password,
            upload_dir,
            enable_health_check,
            health_check_interval_secs,
            nginx_accel_redirect,
            cookie_secure,
            cors_allowed_origins,
        }
    }
}
