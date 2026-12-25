pub mod admin;
pub mod auth;
pub mod public;
pub mod publish;
pub mod software;

use axum::Router;

use crate::state::AppState;

pub fn api_router() -> Router<AppState> {
    Router::new()
        .merge(public::routes())
        .merge(auth::routes())
        .merge(admin::routes())
        .merge(software::routes())
        .merge(publish::routes())
}
