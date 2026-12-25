use std::time::{Duration, Instant};

use serde_json::Value;

use crate::state::AppState;

const CACHE_TTL: Duration = Duration::from_secs(600);
const MAX_CACHE_ENTRIES: usize = 500;

pub fn normalize_suggest_engine(raw: &str) -> &'static str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "baidu" => "baidu",
        "google" => "google",
        _ => "bing",
    }
}

pub async fn fetch_suggestions(state: &AppState, engine: &str, query: &str) -> Vec<String> {
    let q = query.trim();
    if q.is_empty() || q.chars().count() > 64 {
        return Vec::new();
    }

    let norm_engine = normalize_suggest_engine(engine);
    let cache_key = format!("{norm_engine}:{q}");
    {
        let cache = state.suggest_cache.read().await;
        if let Some((ts, items)) = cache.get(&cache_key)
            && ts.elapsed() < CACHE_TTL
        {
            return items.clone();
        }
    }

    let fetched = match norm_engine {
        "baidu" => fetch_baidu(&state.http_client, q).await,
        "google" => fetch_google(&state.http_client, q).await,
        _ => fetch_bing(&state.http_client, q).await,
    };

    // Only cache successful upstream responses so transient timeouts do not poison cache for 10m.
    let Some(items) = fetched else {
        return Vec::new();
    };

    {
        let mut cache = state.suggest_cache.write().await;
        if cache.len() >= MAX_CACHE_ENTRIES {
            cache.retain(|_, (ts, _)| ts.elapsed() < CACHE_TTL);
            while cache.len() >= MAX_CACHE_ENTRIES {
                if let Some(oldest_key) = cache
                    .iter()
                    .min_by_key(|(_, (ts, _))| *ts)
                    .map(|(k, _)| k.clone())
                {
                    cache.remove(&oldest_key);
                } else {
                    break;
                }
            }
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
    if !resp.status().is_success() {
        return None;
    }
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
    if !resp.status().is_success() {
        return None;
    }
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
    if !resp.status().is_success() {
        return None;
    }
    let json: Value = resp.json().await.ok()?;
    let arr = json.get(1)?.as_array()?;
    Some(
        arr.iter()
            .filter_map(|v| v.as_str().map(ToString::to_string))
            .take(8)
            .collect(),
    )
}

#[cfg(test)]
mod tests {
    use super::normalize_suggest_engine;

    #[test]
    fn normalizes_unknown_suggest_engines_to_bing_to_prevent_cache_pollution() {
        assert_eq!(normalize_suggest_engine("google"), "google");
        assert_eq!(normalize_suggest_engine("BAIDU"), "baidu");
        assert_eq!(normalize_suggest_engine("bing"), "bing");
        assert_eq!(normalize_suggest_engine("random-attacker-key-99"), "bing");
    }
}
