use std::collections::HashMap;
use std::sync::Arc;
use std::time::Instant;

use sa_token_plugin_axum::SaTokenState;
use sqlx::PgPool;
use tokio::sync::{Mutex, RwLock};

use crate::config::AppConfig;

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub config: AppConfig,
    #[allow(dead_code)]
    pub sa_token: SaTokenState,
    pub http_client: reqwest::Client,
    pub suggest_cache: Arc<RwLock<HashMap<String, (Instant, Vec<String>)>>>,
    pub login_attempts: Arc<Mutex<HashMap<String, Vec<Instant>>>>,
}

impl AppState {
    pub fn new(pool: PgPool, config: AppConfig, sa_token: SaTokenState) -> Self {
        let http_client = reqwest::Client::builder()
            .user_agent("NavPortalBot/1.0 (+https://github.com/jygyt/jygyt_web)")
            .redirect(reqwest::redirect::Policy::none())
            .timeout(std::time::Duration::from_secs(5))
            .build()
            .expect("failed to build reqwest client");

        Self {
            pool,
            config,
            sa_token,
            http_client,
            suggest_cache: Arc::new(RwLock::new(HashMap::new())),
            login_attempts: Arc::new(Mutex::new(HashMap::new())),
        }
    }
}
