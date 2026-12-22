mod auth;
mod config;
mod db;
mod error;
mod models;
mod routes;
mod services;
mod state;

use std::time::Duration;

use sa_token_plugin_axum::SaTokenLayer;
use sqlx::postgres::PgPoolOptions;
use tower_http::{
    compression::CompressionLayer,
    cors::{Any, CorsLayer},
    trace::TraceLayer,
};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

use crate::auth::{build_path_auth_config, init_sa_token};
use crate::config::AppConfig;
use crate::db::seed::run_migrations_and_seed;
use crate::services::health_check::spawn_health_check_loop;
use crate::state::AppState;

#[tokio::main]
async fn main() {
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "info,nav_backend=debug,tower_http=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let config = AppConfig::from_env();

    tokio::fs::create_dir_all(config.upload_dir.join("icons"))
        .await
        .expect("failed to create icons upload dir");
    tokio::fs::create_dir_all(config.upload_dir.join("wallpapers"))
        .await
        .expect("failed to create wallpapers upload dir");
    tokio::fs::create_dir_all(config.upload_dir.join("releases"))
        .await
        .expect("failed to create releases upload dir");

    let pool = PgPoolOptions::new()
        .max_connections(10)
        .acquire_timeout(Duration::from_secs(10))
        .connect(&config.database_url)
        .await
        .expect("failed to connect PostgreSQL");

    run_migrations_and_seed(&pool, &config)
        .await
        .expect("failed to run migrations and seed");

    let sa_token_state = init_sa_token(&config, &pool)
        .await
        .expect("failed to initialize sa-token");

    let app_state = AppState::new(pool, config.clone(), sa_token_state.clone());

    if config.enable_health_check {
        spawn_health_check_loop(app_state.clone());
    }

    let path_auth = build_path_auth_config();

    let app = routes::api_router()
        .layer(SaTokenLayer::with_path_auth(sa_token_state, path_auth))
        .layer(CompressionLayer::new())
        .layer(TraceLayer::new_for_http())
        .layer(
            CorsLayer::new()
                .allow_origin(Any)
                .allow_methods(Any)
                .allow_headers(Any),
        )
        .with_state(app_state);

    let listener = tokio::net::TcpListener::bind(&config.bind_addr)
        .await
        .expect("failed to bind TCP listener");

    tracing::info!(addr = %config.bind_addr, "nav-backend listening");

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .expect("axum server exited with error");
}

async fn shutdown_signal() {
    let ctrl_c = async {
        tokio::signal::ctrl_c()
            .await
            .expect("failed to install Ctrl+C handler");
    };

    #[cfg(unix)]
    let terminate = async {
        tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
            .expect("failed to install SIGTERM handler")
            .recv()
            .await;
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }

    tracing::info!("shutdown signal received, stopping nav-backend");
}
