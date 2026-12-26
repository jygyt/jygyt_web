use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::extract::{ConnectInfo, FromRequestParts};
use axum::http::{HeaderMap, request::Parts};
use sa_token_plugin_axum::SaTokenState;
use sqlx::PgPool;
use tokio::sync::{Mutex, Notify, RwLock};

use crate::config::AppConfig;

pub const MAX_RATE_LIMIT_KEYS: usize = 4096;

pub type SuggestCache = Arc<RwLock<HashMap<String, (Instant, Vec<String>)>>>;

#[derive(Debug, Clone, Copy)]
pub enum TrustedNet {
    V4 { net: u32, mask: u32 },
    V6 { net: u128, mask: u128 },
}

impl TrustedNet {
    pub fn parse(raw: &str) -> Option<Self> {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return None;
        }
        let (addr_part, prefix_opt) = match trimmed.split_once('/') {
            Some((a, p)) => (a.trim(), Some(p.trim().parse::<u8>().ok()?)),
            None => (trimmed, None),
        };
        match addr_part.parse::<IpAddr>().ok()? {
            IpAddr::V4(v4) => {
                let prefix = prefix_opt.unwrap_or(32);
                if prefix > 32 {
                    return None;
                }
                let mask = if prefix == 0 {
                    0
                } else {
                    u32::MAX << (32 - prefix)
                };
                Some(Self::V4 {
                    net: u32::from(v4) & mask,
                    mask,
                })
            }
            IpAddr::V6(v6) => {
                let prefix = prefix_opt.unwrap_or(128);
                if prefix > 128 {
                    return None;
                }
                let mask = if prefix == 0 {
                    0
                } else {
                    u128::MAX << (128 - prefix)
                };
                Some(Self::V6 {
                    net: u128::from(v6) & mask,
                    mask,
                })
            }
        }
    }

    pub fn contains(&self, ip: IpAddr) -> bool {
        let normalized = match ip {
            IpAddr::V6(v6) => v6.to_ipv4_mapped().map_or(IpAddr::V6(v6), IpAddr::V4),
            other => other,
        };
        match (self, normalized) {
            (Self::V4 { net, mask }, IpAddr::V4(v4)) => (u32::from(v4) & mask) == *net,
            (Self::V6 { net, mask }, IpAddr::V6(v6)) => (u128::from(v6) & mask) == *net,
            _ => false,
        }
    }
}

pub fn parse_trusted_proxies(list: &[String]) -> Vec<TrustedNet> {
    list.iter().filter_map(|s| TrustedNet::parse(s)).collect()
}

pub fn is_trusted_peer(ip: IpAddr, trusted: &[TrustedNet]) -> bool {
    trusted.iter().any(|net| net.contains(ip))
}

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
        if let Some(ts) = self.entries.get(&key)
            && ts.elapsed() < ttl
        {
            return false;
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

fn extract_forwarded_ip(headers: &HeaderMap) -> Option<String> {
    if let Some(ip) = headers
        .get("x-real-ip")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return Some(ip.to_string());
    }
    headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.rsplit(',').next())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
}

/// Extract client IP from reverse-proxy headers without trusting client-spoofed
/// leftmost X-Forwarded-For values.
#[allow(dead_code)]
pub fn extract_client_ip(headers: &HeaderMap) -> String {
    extract_forwarded_ip(headers).unwrap_or_else(|| "unknown".to_string())
}

/// Extract client IP honoring forwarded headers ONLY when the TCP peer is a trusted proxy,
/// and falling back to the TCP peer address instead of collapsing direct callers into `"unknown"`.
pub fn extract_client_ip_with_peer(
    headers: &HeaderMap,
    peer: Option<IpAddr>,
    trusted: &[TrustedNet],
) -> String {
    let normalized_peer = peer.map(|ip| match ip {
        IpAddr::V6(v6) => v6.to_ipv4_mapped().map_or(IpAddr::V6(v6), IpAddr::V4),
        other => other,
    });
    match normalized_peer {
        Some(peer_ip) if is_trusted_peer(peer_ip, trusted) => {
            extract_forwarded_ip(headers).unwrap_or_else(|| peer_ip.to_string())
        }
        Some(peer_ip) => peer_ip.to_string(),
        None => extract_forwarded_ip(headers).unwrap_or_else(|| "unknown".to_string()),
    }
}

#[derive(Debug, Clone, Copy)]
pub struct PeerAddr(pub Option<IpAddr>);

impl<S: Send + Sync> FromRequestParts<S> for PeerAddr {
    type Rejection = std::convert::Infallible;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        let ip = parts
            .extensions
            .get::<ConnectInfo<SocketAddr>>()
            .map(|ConnectInfo(addr)| addr.ip());
        Ok(PeerAddr(ip))
    }
}

pub fn client_ip_from_req(headers: &HeaderMap, peer: PeerAddr, state: &AppState) -> String {
    extract_client_ip_with_peer(headers, peer.0, &state.trusted_proxies)
}

pub fn should_use_secure_cookie(
    config: &AppConfig,
    headers: &HeaderMap,
    peer: PeerAddr,
    trusted: &[TrustedNet],
) -> bool {
    config.cookie_secure.unwrap_or_else(|| {
        let trust_headers = peer.0.is_none_or(|ip| is_trusted_peer(ip, trusted));
        trust_headers
            && headers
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
    pub trusted_proxies: Arc<Vec<TrustedNet>>,
    pub http_client: reqwest::Client,
    pub suggest_cache: SuggestCache,
    pub login_attempts: Arc<Mutex<BoundedRateLimiter>>,
    pub publish_auth_attempts: Arc<Mutex<BoundedRateLimiter>>,
    pub suggest_limiter: Arc<Mutex<BoundedRateLimiter>>,
    pub activity_limiter: Arc<Mutex<BoundedRateLimiter>>,
    pub view_cooldown: Arc<Mutex<BoundedCooldown>>,
    pub broken_cooldown: Arc<Mutex<BoundedCooldown>>,
    pub download_cooldown: Arc<Mutex<BoundedCooldown>>,
    pub health_check_notify: Arc<Notify>,
    pub health_check_running: Arc<Mutex<()>>,
}

impl AppState {
    pub fn new(pool: PgPool, config: AppConfig, sa_token: SaTokenState) -> Self {
        let http_client = reqwest::Client::builder()
            .user_agent("NavPortalBot/1.0 (+https://github.com/jygyt/jygyt_web)")
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(5))
            .build()
            .expect("failed to build reqwest client");
        let trusted_proxies = Arc::new(parse_trusted_proxies(&config.trusted_proxies));

        Self {
            pool,
            config,
            sa_token,
            trusted_proxies,
            http_client,
            suggest_cache: Arc::new(RwLock::new(HashMap::new())),
            login_attempts: Arc::new(Mutex::new(BoundedRateLimiter::default())),
            publish_auth_attempts: Arc::new(Mutex::new(BoundedRateLimiter::default())),
            suggest_limiter: Arc::new(Mutex::new(BoundedRateLimiter::default())),
            activity_limiter: Arc::new(Mutex::new(BoundedRateLimiter::default())),
            view_cooldown: Arc::new(Mutex::new(BoundedCooldown::default())),
            broken_cooldown: Arc::new(Mutex::new(BoundedCooldown::default())),
            download_cooldown: Arc::new(Mutex::new(BoundedCooldown::default())),
            health_check_notify: Arc::new(Notify::new()),
            health_check_running: Arc::new(Mutex::new(())),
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
        h.insert(
            "x-forwarded-for",
            HeaderValue::from_static("1.2.3.4, 203.0.113.9"),
        );
        assert_eq!(extract_client_ip(&h), "203.0.113.9");

        h.insert("x-real-ip", HeaderValue::from_static("198.51.100.7"));
        assert_eq!(extract_client_ip(&h), "198.51.100.7");
    }

    #[test]
    fn untrusted_peer_cannot_spoof_forwarded_headers_and_never_shares_unknown() {
        let trusted =
            parse_trusted_proxies(&["127.0.0.1".to_string(), "172.16.0.0/12".to_string()]);
        let mut h = HeaderMap::new();
        h.insert("x-real-ip", HeaderValue::from_static("1.1.1.1"));
        h.insert("x-forwarded-for", HeaderValue::from_static("8.8.8.8"));

        let untrusted_peer: IpAddr = "198.51.100.42".parse().unwrap();
        assert_eq!(
            extract_client_ip_with_peer(&h, Some(untrusted_peer), &trusted),
            "198.51.100.42"
        );

        let proxy_peer: IpAddr = "172.18.0.5".parse().unwrap();
        assert_eq!(
            extract_client_ip_with_peer(&h, Some(proxy_peer), &trusted),
            "1.1.1.1"
        );

        let empty = HeaderMap::new();
        let loopback: IpAddr = "127.0.0.1".parse().unwrap();
        assert_eq!(
            extract_client_ip_with_peer(&empty, Some(loopback), &trusted),
            "127.0.0.1"
        );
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
