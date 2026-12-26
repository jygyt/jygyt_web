use std::env;
use std::path::PathBuf;

#[derive(Debug, Clone)]
pub struct AppConfig {
    pub bind_addr: String,
    pub database_url: String,
    pub db_max_connections: u32,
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
    pub trusted_proxies: Vec<String>,
}

/// Percent-encode userinfo components (username/password) for postgres:// and redis:// URLs
/// so strong passwords containing `@`, `#`, `/`, `?`, `%`, or `:` never break URL parsing.
pub fn encode_userinfo_component(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for b in raw.as_bytes() {
        let ch = *b as char;
        if ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.' | '~') {
            out.push(ch);
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}

fn build_database_url_from_env() -> String {
    if let Ok(url) = env::var("DATABASE_URL") {
        let trimmed = url.trim();
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    let host = env::var("POSTGRES_HOST").unwrap_or_else(|_| "127.0.0.1".to_string());
    let port = env::var("POSTGRES_PORT").unwrap_or_else(|_| "5432".to_string());
    let db = env::var("POSTGRES_DB").unwrap_or_else(|_| "nav_portal".to_string());
    let user = env::var("POSTGRES_USER").unwrap_or_else(|_| "nav_user".to_string());
    let password =
        env::var("POSTGRES_PASSWORD").unwrap_or_else(|_| "nav_dev_pg_password_2026".to_string());
    format!(
        "postgres://{}:{}@{}:{}/{}",
        encode_userinfo_component(&user),
        encode_userinfo_component(&password),
        host,
        port,
        db
    )
}

fn build_redis_url_from_env() -> Option<String> {
    if let Ok(url) = env::var("REDIS_URL") {
        let trimmed = url.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    let host = env::var("REDIS_HOST")
        .ok()
        .filter(|v| !v.trim().is_empty())?;
    let port = env::var("REDIS_PORT").unwrap_or_else(|_| "6379".to_string());
    let db = env::var("REDIS_DB").unwrap_or_else(|_| "0".to_string());
    let password = env::var("REDIS_PASSWORD").unwrap_or_default();
    if password.is_empty() {
        Some(format!("redis://{host}:{port}/{db}"))
    } else {
        Some(format!(
            "redis://:{}@{}:{}/{}",
            encode_userinfo_component(&password),
            host,
            port,
            db
        ))
    }
}

pub fn parse_db_max_connections(raw: Option<&str>) -> u32 {
    raw.and_then(|v| v.trim().parse::<u32>().ok())
        .map(|n| n.clamp(1, 100))
        .unwrap_or(10)
}

impl AppConfig {
    pub fn from_env() -> Self {
        let bind_addr = env::var("BIND_ADDR").unwrap_or_else(|_| "0.0.0.0:3000".to_string());
        let database_url = build_database_url_from_env();
        let db_max_connections =
            parse_db_max_connections(env::var("DB_MAX_CONNECTIONS").ok().as_deref());
        let redis_url = build_redis_url_from_env();
        let sa_token_storage = env::var("SA_TOKEN_STORAGE")
            .unwrap_or_else(|_| "redis".to_string())
            .to_lowercase();
        let sa_token_timeout_secs = env::var("SA_TOKEN_TIMEOUT_SECS")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(604_800);
        let admin_username = env::var("ADMIN_USERNAME").unwrap_or_else(|_| "admin".to_string());
        let admin_password =
            env::var("ADMIN_PASSWORD").unwrap_or_else(|_| "Admin@2026!".to_string());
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
        let trusted_proxies = env::var("TRUSTED_PROXIES")
            .unwrap_or_else(|_| "127.0.0.1,::1".to_string())
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .collect();

        Self {
            bind_addr,
            database_url,
            db_max_connections,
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
            trusted_proxies,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{encode_userinfo_component, parse_db_max_connections};

    #[test]
    fn percent_encodes_special_password_characters() {
        assert_eq!(
            encode_userinfo_component("P@ss#w/o?r%d:1!"),
            "P%40ss%23w%2Fo%3Fr%25d%3A1%21"
        );
        assert_eq!(
            encode_userinfo_component("safe_Pass-1.2~"),
            "safe_Pass-1.2~"
        );
    }

    #[test]
    fn db_max_connections_parses_defaults_and_clamps_bounds() {
        assert_eq!(parse_db_max_connections(None), 10);
        assert_eq!(parse_db_max_connections(Some("")), 10);
        assert_eq!(parse_db_max_connections(Some("invalid")), 10);
        assert_eq!(parse_db_max_connections(Some("0")), 1);
        assert_eq!(parse_db_max_connections(Some("25")), 25);
        assert_eq!(parse_db_max_connections(Some("500")), 100);
    }
}
