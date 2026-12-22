use std::sync::Arc;
use std::time::{Duration, Instant};

use chrono::Utc;
use tokio::sync::Semaphore;

use crate::error::AppResult;
use crate::services::meta_fetcher::validate_public_url;
use crate::state::AppState;

pub fn spawn_health_check_loop(state: AppState) {
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(
            state.config.health_check_interval_secs.max(60),
        ));
        // 首次启动先延迟一个周期，避免阻塞冷启动
        interval.tick().await;
        loop {
            interval.tick().await;
            if let Err(err) = run_health_check_once(&state).await {
                tracing::warn!(error = %err, "scheduled health check failed");
            }
        }
    });
}

pub async fn run_health_check_once(state: &AppState) -> AppResult<usize> {
    let targets: Vec<(i64, String)> = sqlx::query_as(
        "SELECT id, url FROM nav_sites WHERE enable_health_check = TRUE AND is_visible = TRUE",
    )
    .fetch_all(&state.pool)
    .await?;

    let sem = Arc::new(Semaphore::new(5));
    let mut handles = Vec::with_capacity(targets.len());

    for (site_id, url) in targets {
        let permit = sem.clone().acquire_owned().await.unwrap();
        let client = state.http_client.clone();
        let pool = state.pool.clone();

        handles.push(tokio::spawn(async move {
            let _permit = permit;
            let (status, latency) = probe_single(&client, &url).await;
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

async fn probe_single(client: &reqwest::Client, raw_url: &str) -> (&'static str, Option<i32>) {
    if validate_public_url(raw_url).await.is_err() {
        return ("unknown", None);
    }

    let start = Instant::now();
    let res = client
        .head(raw_url)
        .timeout(Duration::from_secs(4))
        .send()
        .await;

    match res {
        Ok(r) if r.status().as_u16() < 500 => ("up", Some(start.elapsed().as_millis() as i32)),
        _ => {
            // 部分站点不支持 HEAD，降级尝试一次 GET
            let start2 = Instant::now();
            match client
                .get(raw_url)
                .timeout(Duration::from_secs(4))
                .send()
                .await
            {
                Ok(r) if r.status().as_u16() < 500 => {
                    ("up", Some(start2.elapsed().as_millis() as i32))
                }
                _ => ("down", None),
            }
        }
    }
}
