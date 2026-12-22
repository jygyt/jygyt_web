use std::time::{Duration, Instant};

use axum::{
    Json, Router,
    extract::State,
    http::{HeaderMap, HeaderValue, header::SET_COOKIE},
    response::IntoResponse,
    routing::{get, post, put},
};
use sa_token_plugin_axum::{LoginIdExtractor, SaTokenExtractor, StpUtil};
use serde::{Deserialize, Serialize};

use crate::auth::{TOKEN_NAME, hash_password, verify_password};
use crate::error::{ApiResponse, AppError, AppResult};
use crate::models::{SysUser, UserProfile};
use crate::state::AppState;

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

async fn login(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<LoginRequest>,
) -> AppResult<impl IntoResponse> {
    let username = req.username.trim().to_string();
    if username.is_empty() || req.password.is_empty() {
        return Err(AppError::BadRequest("请输入用户名和密码".into()));
    }

    let client_ip = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(',').next())
        .map(str::trim)
        .unwrap_or("unknown");
    let rate_key = format!("{client_ip}:{username}");

    {
        let mut attempts = state.login_attempts.lock().await;
        let entry = attempts.entry(rate_key.clone()).or_default();
        entry.retain(|t| t.elapsed() < LOGIN_WINDOW);
        if entry.len() >= MAX_FAILED_ATTEMPTS {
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
        Some(u) if u.is_enabled && verify_password(&req.password, &u.password_hash) => u,
        _ => {
            let mut attempts = state.login_attempts.lock().await;
            attempts.entry(rate_key).or_default().push(Instant::now());
            return Err(AppError::Unauthorized("用户名或密码错误".into()));
        }
    };

    // 登录成功，重置限流计数
    {
        let mut attempts = state.login_attempts.lock().await;
        attempts.remove(&rate_key);
    }

    let token = StpUtil::login(&valid_user.id.to_string())
        .await
        .map_err(|e| AppError::Internal(format!("签发登录令牌失败: {e}")))?;

    let token_str = token.as_str().to_string();
    let cookie_val = format!(
        "{TOKEN_NAME}={token_str}; HttpOnly; SameSite=Lax; Path=/; Max-Age={}",
        state.config.sa_token_timeout_secs
    );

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

async fn logout(SaTokenExtractor(token): SaTokenExtractor) -> AppResult<impl IntoResponse> {
    let _ = StpUtil::logout_by_token(&token).await;

    let mut resp_headers = HeaderMap::new();
    let clear = format!("{TOKEN_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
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

    let user: SysUser = sqlx::query_as("SELECT * FROM sys_users WHERE id = $1 AND is_enabled = TRUE")
        .bind(uid)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::Unauthorized("账户不存在或已禁用".into()))?;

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
    LoginIdExtractor(login_id): LoginIdExtractor,
    Json(req): Json<ChangePasswordRequest>,
) -> AppResult<Json<ApiResponse<bool>>> {
    if req.new_password.len() < 8 {
        return Err(AppError::BadRequest("新密码长度至少为 8 位".into()));
    }

    let uid: i64 = login_id
        .parse()
        .map_err(|_| AppError::Unauthorized("无效会话".into()))?;

    let user: SysUser = sqlx::query_as("SELECT * FROM sys_users WHERE id = $1")
        .bind(uid)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::Unauthorized("账户不存在".into()))?;

    if !verify_password(&req.old_password, &user.password_hash) {
        return Err(AppError::BadRequest("原密码不正确".into()));
    }

    let new_hash = hash_password(&req.new_password)?;
    sqlx::query("UPDATE sys_users SET password_hash = $1 WHERE id = $2")
        .bind(&new_hash)
        .bind(uid)
        .execute(&state.pool)
        .await?;

    // 踢出旧会话要求重新登录
    let _ = StpUtil::kick_out(&login_id).await;

    Ok(ApiResponse::ok(true))
}
