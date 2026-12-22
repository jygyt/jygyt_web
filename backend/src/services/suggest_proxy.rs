use std::time::{Duration, Instant};

use serde_json::Value;

use crate::state::AppState;

const CACHE_TTL: Duration = Duration::from_secs(600);

pub async fn fetch_suggestions(state: &AppState, engine: &str, query: &str) -> Vec<String> {
    let q = query.trim();
    if q.is_empty() || q.chars().count() > 64 {
        return Vec::new();
    }

    let cache_key = format!("{engine}:{q}");
    {
        let cache = state.suggest_cache.read().await;
        if let Some((ts, items)) = cache.get(&cache_key) {
            if ts.elapsed() < CACHE_TTL {
                return items.clone();
            }
        }
    }

    let items = match engine {
        "baidu" => fetch_baidu(&state.http_client, q).await,
        "google" => fetch_google(&state.http_client, q).await,
        _ => fetch_bing(&state.http_client, q).await,
    }
    .unwrap_or_default();

    {
        let mut cache = state.suggest_cache.write().await;
        if cache.len() > 500 {
            cache.retain(|_, (ts, _)| ts.elapsed() < CACHE_TTL);
        }
        cache.insert(cache_key, (Instant::now(), items.clone()));
    }

    items
}

async fn fetch_bing(client: &reqwest::Client, q: &str) -> Option<Vec<String>> {
    let resp = client
        .get("https://api.bing.com/osjson.aspx")
        .query(&[("query", q)])
        .send()
        .await
        .ok()?;
    let json: Value = resp.json().await.ok()?;
    let arr = json.get(1)?.as_array()?;
    Some(
        arr.iter()
            .filter_map(|v| v.as_str().map(ToString::to_string))
            .take(8)
            .collect(),
    )
}

async fn fetch_google(client: &reqwest::Client, q: &str) -> Option<Vec<String>> {
    let resp = client
        .get("https://suggestqueries.google.com/complete/search")
        .query(&[("client", "firefox"), ("q", q)])
        .send()
        .await
        .ok()?;
    let json: Value = resp.json().await.ok()?;
    let arr = json.get(1)?.as_array()?;
    Some(
        arr.iter()
            .filter_map(|v| v.as_str().map(ToString::to_string))
            .take(8)
            .collect(),
    )
}

async fn fetch_baidu(client: &reqwest::Client, q: &str) -> Option<Vec<String>> {
    let resp = client
        .get("https://suggestion.baidu.com/su")
        .query(&[("wd", q), ("action", "opensearch"), ("ie", "utf-8")])
        .send()
        .await
        .ok()?;
    let json: Value = resp.json().await.ok()?;
    let arr = json.get(1)?.as_array()?;
    Some(
        arr.iter()
            .filter_map(|v| v.as_str().map(ToString::to_string))
            .take(8)
            .collect(),
    )
}
