mod auth;
mod config;
mod db;
mod error;
mod models;
mod routes;
mod services;
mod state;

use std::net::SocketAddr;
use std::time::Duration;

use axum::http::{HeaderValue, Method, header};
use sa_token_plugin_axum::SaTokenLayer;
use sqlx::postgres::PgPoolOptions;
use tower_http::{
    compression::{
        CompressionLayer,
        predicate::{DefaultPredicate, NotForContentType, Predicate},
    },
    cors::CorsLayer,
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
    if config.admin_password == "Admin@2026!" {
        tracing::warn!(
            "ADMIN_PASSWORD is still set to the default development password; please change it in production"
        );
    }

    for sub in ["icons", "wallpapers", "screenshots", "releases"] {
        tokio::fs::create_dir_all(config.upload_dir.join(sub))
            .await
            .unwrap_or_else(|e| panic!("failed to create {sub} upload dir: {e}"));
    }

    let pool = PgPoolOptions::new()
        .max_connections(config.db_max_connections)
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

    // Always spawn loop; it dynamically checks `site_settings.health_check` (falling back to env).
    spawn_health_check_loop(app_state.clone());
    routes::public::spawn_activity_retention_loop(app_state.pool.clone());

    let path_auth = build_path_auth_config();
    let compression = CompressionLayer::new().compress_when(
        DefaultPredicate::new().and(NotForContentType::new("application/octet-stream")),
    );

    let mut app = routes::api_router()
        .layer(SaTokenLayer::with_path_auth(sa_token_state, path_auth))
        .layer(compression)
        .layer(TraceLayer::new_for_http());

    let origins: Vec<HeaderValue> = config
        .cors_allowed_origins
        .iter()
        .filter_map(|o| HeaderValue::from_str(o).ok())
        .collect();
    if !origins.is_empty() {
        app = app.layer(
            CorsLayer::new()
                .allow_origin(origins)
                .allow_methods([
                    Method::GET,
                    Method::POST,
                    Method::PUT,
                    Method::DELETE,
                    Method::OPTIONS,
                ])
                .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE])
                .allow_credentials(true),
        );
    }

    let app = app.with_state(app_state);

    let listener = tokio::net::TcpListener::bind(&config.bind_addr)
        .await
        .expect("failed to bind TCP listener");

    tracing::info!(addr = %config.bind_addr, "nav-backend listening");

    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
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
