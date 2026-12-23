use std::time::Duration;

use axum::{
    Json, Router,
    extract::State,
    http::{HeaderMap, HeaderValue, header::SET_COOKIE},
    response::IntoResponse,
    routing::{get, post, put},
};
use sa_token_plugin_axum::{LoginIdExtractor, SaTokenExtractor, StpUtil};
use serde::{Deserialize, Serialize};

use crate::auth::{
    TOKEN_NAME, dummy_verify_password, hash_password, user_has_admin_role, verify_password,
};
use crate::error::{ApiResponse, AppError, AppResult};
use crate::models::{SysUser, UserProfile};
use crate::state::{AppState, extract_client_ip, should_use_secure_cookie};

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
    token_name: String,
    token_value: String,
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
    headers: HeaderMap,
    Json(req): Json<LoginRequest>,
) -> AppResult<impl IntoResponse> {
    let username = req.username.trim().to_string();
    if username.is_empty() || req.password.is_empty() {
        return Err(AppError::BadRequest("请输入用户名和密码".into()));
    }

    let client_ip = extract_client_ip(&headers);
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

    let valid_user = match user_opt {
        Some(u) if u.is_enabled && user_has_admin_role(&u) => {
            if verify_password(&req.password, &u.password_hash) {
                Some(u)
            } else {
                None
            }
        }
        _ => {
            dummy_verify_password(&req.password);
            None
        }
    };

    let Some(valid_user) = valid_user else {
        let mut attempts = state.login_attempts.lock().await;
        attempts.record(rate_key, LOGIN_WINDOW);
        attempts.record(client_ip, LOGIN_WINDOW);
        return Err(AppError::Unauthorized("用户名或密码错误".into()));
    };

    // 登录成功，重置该账号在当前 IP 的失败计数
    {
        let mut attempts = state.login_attempts.lock().await;
        attempts.clear(&rate_key);
    }

    let token = StpUtil::login(&valid_user.id.to_string())
        .await
        .map_err(|e| AppError::Internal(format!("签发登录令牌失败: {e}")))?;

    let token_str = token.as_str().to_string();
    let secure = should_use_secure_cookie(&state.config, &headers);
    let cookie_val = build_cookie_header(&token_str, state.config.sa_token_timeout_secs, secure);

    let mut resp_headers = HeaderMap::new();
    if let Ok(hv) = HeaderValue::from_str(&cookie_val) {
        resp_headers.insert(SET_COOKIE, hv);
    }

    Ok((
        resp_headers,
        ApiResponse::ok(LoginResponse {
            token_name: TOKEN_NAME.to_string(),
            token_value: token_str,
            user: UserProfile::from(&valid_user),
        }),
    ))
}

async fn logout(
    State(state): State<AppState>,
    headers: HeaderMap,
    SaTokenExtractor(token): SaTokenExtractor,
) -> AppResult<impl IntoResponse> {
    let _ = StpUtil::logout_by_token(&token).await;

    let mut resp_headers = HeaderMap::new();
    let secure = should_use_secure_cookie(&state.config, &headers);
    let clear = build_cookie_header("", 0, secure);
    if let Ok(hv) = HeaderValue::from_str(&clear) {
        resp_headers.insert(SET_COOKIE, hv);
    }

    Ok((resp_headers, ApiResponse::ok(true)))
}

async fn me(
    State(state): State<AppState>,
    LoginIdExtractor(login_id): LoginIdExtractor,
) -> AppResult<Json<ApiResponse<UserProfile>>> {
    let uid: i64 = login_id
        .parse()
        .map_err(|_| AppError::Unauthorized("无效会话".into()))?;

    let user: SysUser =
        sqlx::query_as("SELECT * FROM sys_users WHERE id = $1 AND is_enabled = TRUE")
            .bind(uid)
            .fetch_optional(&state.pool)
            .await?
            .ok_or_else(|| AppError::Unauthorized("账户不存在或已禁用".into()))?;

    if !user_has_admin_role(&user) {
        return Err(AppError::Forbidden("当前账号缺少管理员权限".into()));
    }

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
    headers: HeaderMap,
    LoginIdExtractor(login_id): LoginIdExtractor,
    Json(req): Json<ChangePasswordRequest>,
) -> AppResult<impl IntoResponse> {
    if req.new_password.len() < 8 {
        return Err(AppError::BadRequest("新密码长度至少为 8 位".into()));
    }

    let uid: i64 = login_id
        .parse()
        .map_err(|_| AppError::Unauthorized("无效会话".into()))?;

    let user: SysUser =
        sqlx::query_as("SELECT * FROM sys_users WHERE id = $1 AND is_enabled = TRUE")
            .bind(uid)
            .fetch_optional(&state.pool)
            .await?
            .ok_or_else(|| AppError::Unauthorized("账户不存在或已禁用".into()))?;

    if !verify_password(&req.old_password, &user.password_hash) {
        return Err(AppError::BadRequest("原密码不正确".into()));
    }

    let new_hash = hash_password(&req.new_password)?;
    sqlx::query("UPDATE sys_users SET password_hash = $1 WHERE id = $2")
        .bind(&new_hash)
        .bind(uid)
        .execute(&state.pool)
        .await?;

    // 踢出全部旧会话并清理当前浏览器 Cookie
    let _ = StpUtil::kick_out(&login_id).await;

    let mut resp_headers = HeaderMap::new();
    let secure = should_use_secure_cookie(&state.config, &headers);
    let clear = build_cookie_header("", 0, secure);
    if let Ok(hv) = HeaderValue::from_str(&clear) {
        resp_headers.insert(SET_COOKIE, hv);
    }

    Ok((resp_headers, ApiResponse::ok(true)))
}
