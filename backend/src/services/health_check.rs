use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;
use std::time::{Duration, Instant};

use chrono::Utc;
use serde_json::Value;
use tokio::sync::Semaphore;
use url::Url;

use crate::error::AppResult;
use crate::services::meta_fetcher::{build_pinned_client, validate_public_url};
use crate::state::AppState;

const MAX_PROBE_REDIRECTS: usize = 3;

#[derive(Debug, Clone)]
struct HealthCheckConfig {
    enabled: bool,
    interval_secs: u64,
    timeout_ms: u64,
}

async fn load_health_check_config(state: &AppState) -> HealthCheckConfig {
    let row: Option<(Value,)> =
        sqlx::query_as("SELECT value FROM site_settings WHERE key = 'health_check'")
            .fetch_optional(&state.pool)
            .await
            .ok()
            .flatten();

    if let Some((val,)) = row {
        let enabled = val
            .get("enabled")
            .and_then(Value::as_bool)
            .unwrap_or(state.config.enable_health_check);
        let interval_secs = val
            .get("intervalSeconds")
            .and_then(Value::as_u64)
            .unwrap_or(state.config.health_check_interval_secs)
            .max(60);
        let timeout_ms = val
            .get("timeoutMs")
            .and_then(Value::as_u64)
            .unwrap_or(4000)
            .clamp(1000, 15_000);
        return HealthCheckConfig {
            enabled,
            interval_secs,
            timeout_ms,
        };
    }

    HealthCheckConfig {
        enabled: state.config.enable_health_check,
        interval_secs: state.config.health_check_interval_secs.max(60),
        timeout_ms: 4000,
    }
}

pub fn spawn_health_check_loop(state: AppState) {
    tokio::spawn(async move {
        tokio::select! {
            _ = tokio::time::sleep(Duration::from_secs(30)) => {}
            _ = state.health_check_notify.notified() => {}
        }
        loop {
            let cfg = load_health_check_config(&state).await;
            if cfg.enabled
                && let Ok(_guard) = state.health_check_running.try_lock()
                && let Err(err) = run_health_check_once_with_timeout(&state, cfg.timeout_ms).await
            {
                tracing::warn!(error = %err, "scheduled health check failed");
            }
            tokio::select! {
                _ = tokio::time::sleep(Duration::from_secs(cfg.interval_secs.max(60))) => {}
                _ = state.health_check_notify.notified() => {}
            }
        }
    });
}

pub async fn run_health_check_once(state: &AppState) -> AppResult<usize> {
    let cfg = load_health_check_config(state).await;
    run_health_check_once_with_timeout(state, cfg.timeout_ms).await
}

async fn run_health_check_once_with_timeout(state: &AppState, timeout_ms: u64) -> AppResult<usize> {
    let targets: Vec<(i64, String)> = sqlx::query_as(
        r#"
        SELECT s.id, s.url
        FROM nav_sites s
        INNER JOIN nav_groups g ON g.id = s.group_id
        WHERE s.enable_health_check = TRUE
          AND s.is_visible = TRUE
          AND g.is_visible = TRUE
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    let sem = Arc::new(Semaphore::new(5));
    let mut handles = Vec::with_capacity(targets.len());
    let timeout = Duration::from_millis(timeout_ms.clamp(1000, 15_000));

    for (site_id, url) in targets {
        let permit = sem.clone().acquire_owned().await.unwrap();
        let pool = state.pool.clone();
        let shared_client = state.http_client.clone();

        handles.push(tokio::spawn(async move {
            let _permit = permit;
            let (status, latency) = probe_single(&shared_client, &url, timeout).await;
            let _ = sqlx::query(
                "UPDATE nav_sites SET health_status = $1, latency_ms = $2, last_checked_at = $3 WHERE id = $4",
            )
            .bind(status)
            .bind(latency)
            .bind(Utc::now())
            .bind(site_id)
            .execute(&pool)
            .await;
        }));
    }

    let count = handles.len();
    for h in handles {
        let _ = h.await;
    }

    Ok(count)
}

fn is_healthy_status(status: reqwest::StatusCode) -> bool {
    status.is_success() || status == reqwest::StatusCode::UNAUTHORIZED
}

async fn send_pinned_probe(
    shared_client: &reqwest::Client,
    initial_url: &Url,
    initial_addrs: &[SocketAddr],
    timeout: Duration,
    use_get: bool,
) -> Option<(reqwest::StatusCode, i32)> {
    let mut current = initial_url.clone();
    let mut addrs = initial_addrs.to_vec();
    let start = Instant::now();

    for _ in 0..=MAX_PROBE_REDIRECTS {
        let is_ip_literal = current
            .host_str()
            .is_some_and(|h| h.parse::<IpAddr>().is_ok());
        let owned_client;
        let client = if is_ip_literal {
            shared_client
        } else {
            owned_client = build_pinned_client(&current, &addrs, timeout).ok()?;
            &owned_client
        };

        let req = if use_get {
            client.get(current.clone()).timeout(timeout)
        } else {
            client.head(current.clone()).timeout(timeout)
        };
        let resp = req.send().await.ok()?;

        if resp.status().is_redirection()
            && let Some(loc) = resp.headers().get(reqwest::header::LOCATION)
        {
            let loc_str = loc.to_str().ok()?;
            let next = current.join(loc_str).ok()?;
            let (next_url, next_addrs) = validate_public_url(next.as_str()).await.ok()?;
            current = next_url;
            addrs = next_addrs;
            continue;
        }

        return Some((resp.status(), start.elapsed().as_millis() as i32));
    }

    None
}

async fn probe_single(
    shared_client: &reqwest::Client,
    raw_url: &str,
    timeout: Duration,
) -> (&'static str, Option<i32>) {
    let Ok((validated_url, addrs)) = validate_public_url(raw_url).await else {
        return ("unknown", None);
    };

    if let Some((status, ms)) =
        send_pinned_probe(shared_client, &validated_url, &addrs, timeout, false).await
        && is_healthy_status(status)
    {
        return ("up", Some(ms));
    }

    // 部分站点不支持 HEAD（返回 405/403 或连接重置），复用同一解析结果降级尝试一次 GET
    match send_pinned_probe(shared_client, &validated_url, &addrs, timeout, true).await {
        Some((status, ms)) if is_healthy_status(status) => ("up", Some(ms)),
        _ => ("down", None),
    }
}

#[cfg(test)]
mod tests {
    use super::is_healthy_status;
    use reqwest::StatusCode;

    #[test]
    fn health_status_rejects_404_and_5xx() {
        assert!(is_healthy_status(StatusCode::OK));
        assert!(is_healthy_status(StatusCode::NO_CONTENT));
        assert!(is_healthy_status(StatusCode::UNAUTHORIZED));
        assert!(!is_healthy_status(StatusCode::NOT_FOUND));
        assert!(!is_healthy_status(StatusCode::FORBIDDEN));
        assert!(!is_healthy_status(StatusCode::INTERNAL_SERVER_ERROR));
    }
}
