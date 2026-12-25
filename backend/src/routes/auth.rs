use std::time::Duration;

use axum::{
    Json, Router,
    extract::State,
    http::{HeaderMap, HeaderValue, header::SET_COOKIE},
    response::IntoResponse,
    routing::{get, post, put},
};
use sa_token_plugin_axum::{SaTokenExtractor, StpUtil};
use serde::{Deserialize, Serialize};

use crate::auth::{
    AdminUser, MAX_PASSWORD_CHARS, TOKEN_NAME, dummy_verify_password_async, hash_password_async,
    user_has_admin_role, validate_new_password, verify_password_async,
};
use crate::error::{ApiResponse, AppError, AppResult};
use crate::models::{SysUser, UserProfile};
use crate::state::{AppState, PeerAddr, client_ip_from_req, should_use_secure_cookie};

const LOGIN_WINDOW: Duration = Duration::from_secs(15 * 60);
const MAX_FAILED_ATTEMPTS: usize = 5;

pub fn routes() -> Router<AppState> {
    Router::new()
        .route("/api/auth/login", post(login))
        .route("/api/auth/logout", post(logout))
        .route("/api/auth/me", get(me))
        .route("/api/auth/password", put(change_password))
}

#[derive(Debug, Deserialize)]
struct LoginRequest {
    username: String,
    password: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct LoginResponse {
    user: UserProfile,
}

fn build_cookie_header(value: &str, max_age: i64, secure: bool) -> String {
    if secure {
        format!("{TOKEN_NAME}={value}; HttpOnly; SameSite=Lax; Path=/; Max-Age={max_age}; Secure")
    } else {
        format!("{TOKEN_NAME}={value}; HttpOnly; SameSite=Lax; Path=/; Max-Age={max_age}")
    }
}

async fn login(
    State(state): State<AppState>,
    peer: PeerAddr,
    headers: HeaderMap,
    Json(req): Json<LoginRequest>,
) -> AppResult<impl IntoResponse> {
    let username = req.username.trim().to_string();
    if username.is_empty() || req.password.is_empty() {
        return Err(AppError::BadRequest("请输入用户名和密码".into()));
    }
    if username.chars().count() > 64 || req.password.chars().count() > MAX_PASSWORD_CHARS {
        return Err(AppError::BadRequest("用户名或密码长度超出限制".into()));
    }

    let client_ip = client_ip_from_req(&headers, peer, &state);
    let rate_key = format!("{client_ip}:{username}");

    {
        let mut attempts = state.login_attempts.lock().await;
        if attempts.is_limited(&rate_key, LOGIN_WINDOW, MAX_FAILED_ATTEMPTS)
            || attempts.is_limited(&client_ip, LOGIN_WINDOW, MAX_FAILED_ATTEMPTS * 4)
        {
            return Err(AppError::TooManyRequests(
                "登录失败次数过多，请 15 分钟后再试".into(),
            ));
        }
    }

    let user_opt: Option<SysUser> = sqlx::query_as("SELECT * FROM sys_users WHERE username = $1")
        .bind(&username)
        .fetch_optional(&state.pool)
        .await?;

    let password = req.password;
    let valid_user = match user_opt {
        Some(u) if u.is_enabled && user_has_admin_role(&u) => {
            if verify_password_async(password, u.password_hash.clone()).await? {
                Some(u)
            } else {
                None
            }
        }
        _ => {
            dummy_verify_password_async(password).await;
            None
        }
    };

    let Some(valid_user) = valid_user else {
        let mut attempts = state.login_attempts.lock().await;
        attempts.record(rate_key, LOGIN_WINDOW);
        attempts.record(client_ip, LOGIN_WINDOW);
        return Err(AppError::Unauthorized("用户名或密码错误".into()));
    };

    {
        let mut attempts = state.login_attempts.lock().await;
        attempts.clear(&rate_key);
    }

    let token = StpUtil::login(&valid_user.id.to_string())
        .await
        .map_err(|e| AppError::Internal(format!("签发登录令牌失败: {e}")))?;

    let secure = should_use_secure_cookie(&state.config, &headers, peer, &state.trusted_proxies);
    let cookie_val =
        build_cookie_header(token.as_str(), state.config.sa_token_timeout_secs, secure);

    let mut resp_headers = HeaderMap::new();
    if let Ok(hv) = HeaderValue::from_str(&cookie_val) {
        resp_headers.insert(SET_COOKIE, hv);
    }

    Ok((
        resp_headers,
        ApiResponse::ok(LoginResponse {
            user: UserProfile::from(&valid_user),
        }),
    ))
}

async fn logout(
    State(state): State<AppState>,
    peer: PeerAddr,
    headers: HeaderMap,
    SaTokenExtractor(token): SaTokenExtractor,
) -> AppResult<impl IntoResponse> {
    let _ = StpUtil::logout_by_token(&token).await;

    let mut resp_headers = HeaderMap::new();
    let secure = should_use_secure_cookie(&state.config, &headers, peer, &state.trusted_proxies);
    let clear = build_cookie_header("", 0, secure);
    if let Ok(hv) = HeaderValue::from_str(&clear) {
        resp_headers.insert(SET_COOKIE, hv);
    }

    Ok((resp_headers, ApiResponse::ok(true)))
}

async fn me(AdminUser(user): AdminUser) -> AppResult<Json<ApiResponse<UserProfile>>> {
    Ok(ApiResponse::ok(UserProfile::from(&user)))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChangePasswordRequest {
    old_password: String,
    new_password: String,
}

async fn change_password(
    State(state): State<AppState>,
    peer: PeerAddr,
    headers: HeaderMap,
    AdminUser(user): AdminUser,
    Json(req): Json<ChangePasswordRequest>,
) -> AppResult<impl IntoResponse> {
    if req.old_password.is_empty() || req.old_password.chars().count() > MAX_PASSWORD_CHARS {
        return Err(AppError::BadRequest("请输入正确的原密码".into()));
    }
    validate_new_password(&req.new_password)?;

    if !verify_password_async(req.old_password, user.password_hash.clone()).await? {
        return Err(AppError::BadRequest("原密码不正确".into()));
    }

    let new_hash = hash_password_async(req.new_password).await?;
    sqlx::query("UPDATE sys_users SET password_hash = $1 WHERE id = $2")
        .bind(&new_hash)
        .bind(user.id)
        .execute(&state.pool)
        .await?;

    let _ = StpUtil::kick_out(&user.id.to_string()).await;

    let mut resp_headers = HeaderMap::new();
    let secure = should_use_secure_cookie(&state.config, &headers, peer, &state.trusted_proxies);
    let clear = build_cookie_header("", 0, secure);
    if let Ok(hv) = HeaderValue::from_str(&clear) {
        resp_headers.insert(SET_COOKIE, hv);
    }

    Ok((resp_headers, ApiResponse::ok(true)))
}
