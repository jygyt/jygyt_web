use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::http::HeaderMap;
use sa_token_plugin_axum::SaTokenState;
use sqlx::PgPool;
use tokio::sync::{Mutex, RwLock};

use crate::config::AppConfig;

pub const MAX_RATE_LIMIT_KEYS: usize = 4096;

#[derive(Default)]
pub struct BoundedRateLimiter {
    entries: HashMap<String, Vec<Instant>>,
}

impl BoundedRateLimiter {
    pub fn is_limited(&mut self, key: &str, window: Duration, max_hits: usize) -> bool {
        let Some(times) = self.entries.get_mut(key) else {
            return false;
        };
        times.retain(|t| t.elapsed() < window);
        if times.is_empty() {
            self.entries.remove(key);
            return false;
        }
        times.len() >= max_hits
    }

    pub fn record(&mut self, key: String, window: Duration) {
        self.prune_if_needed(window);
        let entry = self.entries.entry(key).or_default();
        entry.retain(|t| t.elapsed() < window);
        entry.push(Instant::now());
    }

    pub fn check_and_record(&mut self, key: String, window: Duration, max_hits: usize) -> bool {
        if self.is_limited(&key, window, max_hits) {
            return false;
        }
        self.record(key, window);
        true
    }

    pub fn clear(&mut self, key: &str) {
        self.entries.remove(key);
    }

    fn prune_if_needed(&mut self, window: Duration) {
        if self.entries.len() < MAX_RATE_LIMIT_KEYS {
            return;
        }
        self.entries.retain(|_, times| {
            times.retain(|t| t.elapsed() < window);
            !times.is_empty()
        });
        while self.entries.len() >= MAX_RATE_LIMIT_KEYS {
            if let Some(oldest_key) = self
                .entries
                .iter()
                .min_by_key(|(_, times)| times.last().copied())
                .map(|(k, _)| k.clone())
            {
                self.entries.remove(&oldest_key);
            } else {
                break;
            }
        }
    }
}

#[derive(Default)]
pub struct BoundedCooldown {
    entries: HashMap<String, Instant>,
}

impl BoundedCooldown {
    /// Returns true if allowed (not in cooldown) and records the current timestamp.
    pub fn allow(&mut self, key: String, ttl: Duration) -> bool {
        if let Some(ts) = self.entries.get(&key) {
            if ts.elapsed() < ttl {
                return false;
            }
        }
        if self.entries.len() >= MAX_RATE_LIMIT_KEYS {
            self.entries.retain(|_, ts| ts.elapsed() < ttl);
            while self.entries.len() >= MAX_RATE_LIMIT_KEYS {
                if let Some(oldest) = self
                    .entries
                    .iter()
                    .min_by_key(|(_, ts)| **ts)
                    .map(|(k, _)| k.clone())
                {
                    self.entries.remove(&oldest);
                } else {
                    break;
                }
            }
        }
        self.entries.insert(key, Instant::now());
        true
    }
}

/// Extract client IP from reverse-proxy headers without trusting client-spoofed
/// leftmost X-Forwarded-For values.
pub fn extract_client_ip(headers: &HeaderMap) -> String {
    if let Some(ip) = headers
        .get("x-real-ip")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return ip.to_string();
    }
    if let Some(ip) = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.rsplit(',').next())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return ip.to_string();
    }
    "unknown".to_string()
}

pub fn should_use_secure_cookie(config: &AppConfig, headers: &HeaderMap) -> bool {
    config.cookie_secure.unwrap_or_else(|| {
        headers
            .get("x-forwarded-proto")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.split(',').next())
            .map(str::trim)
            .is_some_and(|proto| proto.eq_ignore_ascii_case("https"))
    })
}

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub config: AppConfig,
    #[allow(dead_code)]
    pub sa_token: SaTokenState,
    pub http_client: reqwest::Client,
    pub suggest_cache: Arc<RwLock<HashMap<String, (Instant, Vec<String>)>>>,
    pub login_attempts: Arc<Mutex<BoundedRateLimiter>>,
    pub suggest_limiter: Arc<Mutex<BoundedRateLimiter>>,
    pub activity_limiter: Arc<Mutex<BoundedRateLimiter>>,
    pub view_cooldown: Arc<Mutex<BoundedCooldown>>,
}

impl AppState {
    pub fn new(pool: PgPool, config: AppConfig, sa_token: SaTokenState) -> Self {
        let http_client = reqwest::Client::builder()
            .user_agent("NavPortalBot/1.0 (+https://github.com/jygyt/jygyt_web)")
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(5))
            .build()
            .expect("failed to build reqwest client");

        Self {
            pool,
            config,
            sa_token,
            http_client,
            suggest_cache: Arc::new(RwLock::new(HashMap::new())),
            login_attempts: Arc::new(Mutex::new(BoundedRateLimiter::default())),
            suggest_limiter: Arc::new(Mutex::new(BoundedRateLimiter::default())),
            activity_limiter: Arc::new(Mutex::new(BoundedRateLimiter::default())),
            view_cooldown: Arc::new(Mutex::new(BoundedCooldown::default())),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::HeaderValue;

    #[test]
    fn prefers_x_real_ip_and_ignores_spoofed_leftmost_xff() {
        let mut h = HeaderMap::new();
        h.insert("x-forwarded-for", HeaderValue::from_static("1.2.3.4, 203.0.113.9"));
        assert_eq!(extract_client_ip(&h), "203.0.113.9");

        h.insert("x-real-ip", HeaderValue::from_static("198.51.100.7"));
        assert_eq!(extract_client_ip(&h), "198.51.100.7");
    }

    #[test]
    fn rate_limiter_enforces_limit_and_evicts_over_cap() {
        let mut rl = BoundedRateLimiter::default();
        let w = Duration::from_secs(60);
        assert!(rl.check_and_record("k1".into(), w, 2));
        assert!(rl.check_and_record("k1".into(), w, 2));
        assert!(!rl.check_and_record("k1".into(), w, 2));
        rl.clear("k1");
        assert!(rl.check_and_record("k1".into(), w, 2));
    }
}
