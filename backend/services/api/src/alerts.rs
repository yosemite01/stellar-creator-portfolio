//! Alert management for users.
//!
//! Alerts are owned by the user who created them (identified by the JWT `sub` claim).
//! Update and delete operations enforce ownership: a request is rejected with 403 Forbidden
//! if the authenticated user's `sub` does not match the alert's `user_id`.

use actix_web::{web, HttpMessage, HttpRequest, HttpResponse};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;
use uuid::Uuid;

use crate::{ApiError, ApiErrorCode, ApiResponse};
use crate::auth::Claims;

// ── Data model ────────────────────────────────────────────────────────────────

/// Severity level of an alert.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AlertSeverity {
    Info,
    Warning,
    Critical,
}

/// A stored alert record.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Alert {
    /// Unique alert identifier.
    pub id: String,
    /// The `sub` claim of the JWT that created this alert — used for ownership checks.
    pub user_id: String,
    pub title: String,
    pub message: String,
    pub severity: AlertSeverity,
    pub created_at: String,
    /// ISO timestamp set when the alert is acknowledged; `None` if unread.
    pub read_at: Option<String>,
}

/// Request body for creating a new alert.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateAlertRequest {
    pub title: String,
    pub message: String,
    pub severity: Option<AlertSeverity>,
}

/// Request body for updating an existing alert.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateAlertRequest {
    pub title: Option<String>,
    pub message: Option<String>,
    pub severity: Option<AlertSeverity>,
    /// Pass `true` to mark the alert as read, `false` to clear the read timestamp.
    pub mark_read: Option<bool>,
}

// ── In-memory store (development / testing) ───────────────────────────────────

/// Env var holding the duplicate-alert cooldown in seconds (`0` disables it).
pub const ALERT_COOLDOWN_ENV: &str = "ALERT_COOLDOWN_SECS";

/// Thread-safe in-memory alert store keyed by alert ID.
pub struct AlertStore {
    pub alerts: Mutex<HashMap<String, Alert>>,
    /// Window in which an identical alert (same user, title, message and
    /// severity) is suppressed instead of stored again. Zero disables it.
    pub cooldown: chrono::Duration,
}

impl AlertStore {
    /// Store with the cooldown disabled.
    pub fn new() -> Self {
        Self::with_cooldown(chrono::Duration::zero())
    }

    pub fn with_cooldown(cooldown: chrono::Duration) -> Self {
        AlertStore {
            alerts: Mutex::new(HashMap::new()),
            cooldown,
        }
    }

    /// Store configured from [`ALERT_COOLDOWN_ENV`]. Missing, empty or
    /// non-numeric values fall back to `0` (disabled) with a warning.
    pub fn from_env() -> Self {
        Self::with_cooldown(parse_cooldown(std::env::var(ALERT_COOLDOWN_ENV).ok().as_deref()))
    }
}

fn parse_cooldown(raw: Option<&str>) -> chrono::Duration {
    match raw.map(str::trim).filter(|v| !v.is_empty()) {
        None => chrono::Duration::zero(),
        Some(v) => match v.parse::<u32>() {
            Ok(secs) => chrono::Duration::seconds(i64::from(secs)),
            Err(_) => {
                tracing::warn!("{ALERT_COOLDOWN_ENV}={v:?} is not a whole number of seconds; cooldown disabled");
                chrono::Duration::zero()
            }
        },
    }
}

/// Returns the most recent alert equal to `candidate` (same user, title,
/// message and severity) created less than `cooldown` before `now`.
fn recent_duplicate<'a>(
    alerts: impl Iterator<Item = &'a Alert>,
    candidate: &Alert,
    now: chrono::DateTime<chrono::Utc>,
    cooldown: chrono::Duration,
) -> Option<&'a Alert> {
    if cooldown <= chrono::Duration::zero() {
        return None;
    }
    alerts
        .filter(|a| {
            a.user_id == candidate.user_id
                && a.title == candidate.title
                && a.message == candidate.message
                && a.severity == candidate.severity
        })
        .filter_map(|a| {
            let created = chrono::DateTime::parse_from_rfc3339(&a.created_at).ok()?;
            let age = now.signed_duration_since(created.with_timezone(&chrono::Utc));
            (age >= chrono::Duration::zero() && age < cooldown).then_some((created, a))
        })
        .max_by_key(|(created, _)| *created)
        .map(|(_, a)| a)
}

impl Default for AlertStore {
    fn default() -> Self {
        Self::new()
    }
}

// ── Validation helpers ────────────────────────────────────────────────────────

fn validate_create_request(req: &CreateAlertRequest) -> Vec<(String, String)> {
    let mut errors = Vec::new();
    if req.title.trim().is_empty() {
        errors.push(("title".to_string(), "Title is required".to_string()));
    }
    if req.message.trim().is_empty() {
        errors.push(("message".to_string(), "Message is required".to_string()));
    }
    errors
}

fn validate_update_request(req: &UpdateAlertRequest) -> Vec<(String, String)> {
    let mut errors = Vec::new();
    if let Some(ref title) = req.title {
        if title.trim().is_empty() {
            errors.push(("title".to_string(), "Title must not be empty".to_string()));
        }
    }
    if let Some(ref message) = req.message {
        if message.trim().is_empty() {
            errors.push(("message".to_string(), "Message must not be empty".to_string()));
        }
    }
    errors
}

// ── Ownership check ───────────────────────────────────────────────────────────

/// Returns `true` when the authenticated user owns the alert.
///
/// Admins bypass the ownership check so they can manage any alert.
fn is_owner_or_admin(claims: &Claims, alert: &Alert) -> bool {
    claims.role == "admin" || claims.sub == alert.user_id
}

// ── Handlers ─────────────────────────────────────────────────────────────────

/// `POST /api/v1/alerts` — create a new alert for the authenticated user.
pub async fn create_alert(
    req: HttpRequest,
    store: web::Data<AlertStore>,
    body: web::Json<CreateAlertRequest>,
) -> HttpResponse {
    let claims = match req.extensions().get::<Claims>().cloned() {
        Some(c) => c,
        None => {
            return HttpResponse::Unauthorized().json(ApiResponse::<()>::err(ApiError::new(
                ApiErrorCode::Unauthorized,
                "Authentication required",
            )));
        }
    };

    let field_errors = validate_create_request(&body);
    if !field_errors.is_empty() {
        let errors = field_errors
            .into_iter()
            .map(|(field, message)| crate::FieldError { field, message })
            .collect();
        return HttpResponse::UnprocessableEntity().json(ApiResponse::<()>::err(
            ApiError::with_field_errors(
                ApiErrorCode::ValidationError,
                "Alert creation failed",
                errors,
            ),
        ));
    }

    let id = Uuid::new_v4().to_string();
    let now = chrono::Utc::now();

    let alert = Alert {
        id: id.clone(),
        user_id: claims.sub.clone(),
        title: body.title.trim().to_string(),
        message: body.message.trim().to_string(),
        severity: body.severity.clone().unwrap_or(AlertSeverity::Info),
        created_at: now.to_rfc3339(),
        read_at: None,
    };

    let mut alerts = store.alerts.lock().unwrap_or_else(|e| e.into_inner());
    // Cooldown: an identical alert inside the window is not stored twice; the
    // existing one is returned with 200 instead of 201.
    if let Some(existing) = recent_duplicate(alerts.values(), &alert, now, store.cooldown) {
        let existing = existing.clone();
        tracing::info!("Alert for user {} suppressed by cooldown (existing {})", claims.sub, existing.id);
        return HttpResponse::Ok().json(ApiResponse::ok(
            existing,
            Some("Duplicate alert suppressed (cooldown)".to_string()),
        ));
    }
    alerts.insert(id.clone(), alert.clone());
    drop(alerts);

    tracing::info!("Alert {} created by user {}", id, claims.sub);

    HttpResponse::Created().json(ApiResponse::ok(alert, Some("Alert created".to_string())))
}

/// `GET /api/v1/alerts` — list all alerts belonging to the authenticated user.
pub async fn list_alerts(
    req: HttpRequest,
    store: web::Data<AlertStore>,
) -> HttpResponse {
    let claims = match req.extensions().get::<Claims>().cloned() {
        Some(c) => c,
        None => {
            return HttpResponse::Unauthorized().json(ApiResponse::<()>::err(ApiError::new(
                ApiErrorCode::Unauthorized,
                "Authentication required",
            )));
        }
    };

    let alerts: Vec<Alert> = store
        .alerts
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .values()
        .filter(|a| a.user_id == claims.sub)
        .cloned()
        .collect();

    HttpResponse::Ok().json(ApiResponse::ok(alerts, None))
}

/// `PATCH /api/v1/alerts/{id}` — update an alert.
///
/// Only the alert owner (or an admin) may update the alert.
/// Returns 403 Forbidden if the authenticated user does not own the alert.
pub async fn update_alert(
    req: HttpRequest,
    store: web::Data<AlertStore>,
    path: web::Path<String>,
    body: web::Json<UpdateAlertRequest>,
) -> HttpResponse {
    let claims = match req.extensions().get::<Claims>().cloned() {
        Some(c) => c,
        None => {
            return HttpResponse::Unauthorized().json(ApiResponse::<()>::err(ApiError::new(
                ApiErrorCode::Unauthorized,
                "Authentication required",
            )));
        }
    };

    let alert_id = path.into_inner();

    let field_errors = validate_update_request(&body);
    if !field_errors.is_empty() {
        let errors = field_errors
            .into_iter()
            .map(|(field, message)| crate::FieldError { field, message })
            .collect();
        return HttpResponse::UnprocessableEntity().json(ApiResponse::<()>::err(
            ApiError::with_field_errors(
                ApiErrorCode::ValidationError,
                "Alert update failed",
                errors,
            ),
        ));
    }

    let mut store_lock = store.alerts.lock().unwrap_or_else(|e| e.into_inner());

    let alert = match store_lock.get(&alert_id) {
        Some(a) => a.clone(),
        None => {
            return HttpResponse::NotFound().json(ApiResponse::<()>::err(
                ApiError::not_found("Alert"),
            ));
        }
    };

    // ── Ownership check ───────────────────────────────────────────────────────
    if !is_owner_or_admin(&claims, &alert) {
        tracing::warn!(
            "User {} attempted to update alert {} owned by {}",
            claims.sub,
            alert_id,
            alert.user_id
        );
        return HttpResponse::Forbidden().json(ApiResponse::<()>::err(ApiError::new(
            ApiErrorCode::Forbidden,
            "You do not have permission to modify this alert",
        )));
    }

    // Apply partial updates.
    let mut updated = alert;
    if let Some(title) = &body.title {
        updated.title = title.trim().to_string();
    }
    if let Some(message) = &body.message {
        updated.message = message.trim().to_string();
    }
    if let Some(severity) = &body.severity {
        updated.severity = severity.clone();
    }
    if let Some(mark_read) = body.mark_read {
        updated.read_at = if mark_read {
            Some(chrono::Utc::now().to_rfc3339())
        } else {
            None
        };
    }

    store_lock.insert(alert_id.clone(), updated.clone());
    drop(store_lock);

    tracing::info!("Alert {} updated by user {}", alert_id, claims.sub);

    HttpResponse::Ok().json(ApiResponse::ok(updated, Some("Alert updated".to_string())))
}

/// `DELETE /api/v1/alerts/{id}` — delete an alert.
///
/// Only the alert owner (or an admin) may delete the alert.
/// Returns 403 Forbidden if the authenticated user does not own the alert.
pub async fn delete_alert(
    req: HttpRequest,
    store: web::Data<AlertStore>,
    path: web::Path<String>,
) -> HttpResponse {
    let claims = match req.extensions().get::<Claims>().cloned() {
        Some(c) => c,
        None => {
            return HttpResponse::Unauthorized().json(ApiResponse::<()>::err(ApiError::new(
                ApiErrorCode::Unauthorized,
                "Authentication required",
            )));
        }
    };

    let alert_id = path.into_inner();
    let mut store_lock = store.alerts.lock().unwrap_or_else(|e| e.into_inner());

    let alert = match store_lock.get(&alert_id) {
        Some(a) => a.clone(),
        None => {
            return HttpResponse::NotFound().json(ApiResponse::<()>::err(
                ApiError::not_found("Alert"),
            ));
        }
    };

    // ── Ownership check ───────────────────────────────────────────────────────
    if !is_owner_or_admin(&claims, &alert) {
        tracing::warn!(
            "User {} attempted to delete alert {} owned by {}",
            claims.sub,
            alert_id,
            alert.user_id
        );
        return HttpResponse::Forbidden().json(ApiResponse::<()>::err(ApiError::new(
            ApiErrorCode::Forbidden,
            "You do not have permission to delete this alert",
        )));
    }

    store_lock.remove(&alert_id);
    drop(store_lock);

    tracing::info!("Alert {} deleted by user {}", alert_id, claims.sub);

    HttpResponse::Ok().json(ApiResponse::ok(
        serde_json::json!({ "id": alert_id }),
        Some("Alert deleted".to_string()),
    ))
}

// ── Tests ─────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use actix_web::{test as awtest, web, App};
    use crate::auth::{tests::make_token, JwtMiddleware};

    fn build_app(store: web::Data<AlertStore>) -> actix_web::App<
        impl actix_web::dev::ServiceFactory<
            actix_web::dev::ServiceRequest,
            Config = (),
            Response = actix_web::dev::ServiceResponse,
            Error = actix_web::Error,
            InitError = (),
        >,
    > {
        App::new()
            .app_data(store)
            .service(
                web::scope("/api/v1/alerts")
                    .wrap(JwtMiddleware)
                    .route("", web::post().to(create_alert))
                    .route("", web::get().to(list_alerts))
                    .route("/{id}", web::patch().to(update_alert))
                    .route("/{id}", web::delete().to(delete_alert)),
            )
    }

    // ── create ────────────────────────────────────────────────────────────────

    #[actix_web::test]
    async fn create_alert_returns_201() {
        std::env::remove_var("JWT_SECRET");
        let store = web::Data::new(AlertStore::new());
        let app = awtest::init_service(build_app(store)).await;
        let token = make_token("user-1", "creator", 3600);

        let req = awtest::TestRequest::post()
            .uri("/api/v1/alerts")
            .insert_header(("Authorization", format!("Bearer {}", token)))
            .set_json(serde_json::json!({
                "title": "Low balance",
                "message": "Your wallet balance is below 10 XLM"
            }))
            .to_request();

        let resp = awtest::call_service(&app, req).await;
        assert_eq!(resp.status(), actix_web::http::StatusCode::CREATED);

        let body: serde_json::Value = awtest::read_body_json(resp).await;
        assert_eq!(body["success"], true);
        assert_eq!(body["data"]["userId"], "user-1");
        assert_eq!(body["data"]["title"], "Low balance");
    }

    #[actix_web::test]
    async fn create_alert_without_token_returns_401() {
        std::env::remove_var("JWT_SECRET");
        let store = web::Data::new(AlertStore::new());
        let app = awtest::init_service(build_app(store)).await;

        let req = awtest::TestRequest::post()
            .uri("/api/v1/alerts")
            .set_json(serde_json::json!({ "title": "t", "message": "m" }))
            .to_request();

        let resp = awtest::call_service(&app, req).await;
        assert_eq!(resp.status(), actix_web::http::StatusCode::UNAUTHORIZED);
    }

    #[actix_web::test]
    async fn create_alert_empty_title_returns_422() {
        std::env::remove_var("JWT_SECRET");
        let store = web::Data::new(AlertStore::new());
        let app = awtest::init_service(build_app(store)).await;
        let token = make_token("user-1", "creator", 3600);

        let req = awtest::TestRequest::post()
            .uri("/api/v1/alerts")
            .insert_header(("Authorization", format!("Bearer {}", token)))
            .set_json(serde_json::json!({ "title": "  ", "message": "msg" }))
            .to_request();

        let resp = awtest::call_service(&app, req).await;
        assert_eq!(resp.status(), actix_web::http::StatusCode::UNPROCESSABLE_ENTITY);
    }

    // ── update ────────────────────────────────────────────────────────────────

    /// Helper: create an alert as `owner_sub` and return its ID.
    async fn seed_alert<S, B>(app: &S, owner_sub: &str) -> String
    where
        S: actix_web::dev::Service<
            actix_http::Request,
            Response = actix_web::dev::ServiceResponse<B>,
            Error = actix_web::Error,
        >,
        B: actix_web::body::MessageBody,
    {
        let token = make_token(owner_sub, "creator", 3600);
        let req = awtest::TestRequest::post()
            .uri("/api/v1/alerts")
            .insert_header(("Authorization", format!("Bearer {}", token)))
            .set_json(serde_json::json!({ "title": "Seed alert", "message": "Seed message" }))
            .to_request();
        let resp = awtest::call_service(app, req).await;
        let body: serde_json::Value = awtest::read_body_json(resp).await;
        body["data"]["id"].as_str().unwrap().to_string()
    }

    #[actix_web::test]
    async fn owner_can_update_their_alert() {
        std::env::remove_var("JWT_SECRET");
        let store = web::Data::new(AlertStore::new());
        let app = awtest::init_service(build_app(store)).await;

        let id = seed_alert(&app, "user-1").await;
        let token = make_token("user-1", "creator", 3600);

        let req = awtest::TestRequest::patch()
            .uri(&format!("/api/v1/alerts/{}", id))
            .insert_header(("Authorization", format!("Bearer {}", token)))
            .set_json(serde_json::json!({ "title": "Updated title" }))
            .to_request();

        let resp = awtest::call_service(&app, req).await;
        assert_eq!(resp.status(), actix_web::http::StatusCode::OK);

        let body: serde_json::Value = awtest::read_body_json(resp).await;
        assert_eq!(body["data"]["title"], "Updated title");
    }

    #[actix_web::test]
    async fn other_user_cannot_update_alert_returns_403() {
        std::env::remove_var("JWT_SECRET");
        let store = web::Data::new(AlertStore::new());
        let app = awtest::init_service(build_app(store)).await;

        let id = seed_alert(&app, "user-1").await;
        // Different user attempts to update user-1's alert.
        let token = make_token("user-2", "creator", 3600);

        let req = awtest::TestRequest::patch()
            .uri(&format!("/api/v1/alerts/{}", id))
            .insert_header(("Authorization", format!("Bearer {}", token)))
            .set_json(serde_json::json!({ "title": "Hijacked title" }))
            .to_request();

        let resp = awtest::call_service(&app, req).await;
        assert_eq!(resp.status(), actix_web::http::StatusCode::FORBIDDEN);

        let body: serde_json::Value = awtest::read_body_json(resp).await;
        assert_eq!(body["error"]["code"], "FORBIDDEN");
    }

    #[actix_web::test]
    async fn admin_can_update_any_alert() {
        std::env::remove_var("JWT_SECRET");
        let store = web::Data::new(AlertStore::new());
        let app = awtest::init_service(build_app(store)).await;

        let id = seed_alert(&app, "user-1").await;
        let admin_token = make_token("admin-user", "admin", 3600);

        let req = awtest::TestRequest::patch()
            .uri(&format!("/api/v1/alerts/{}", id))
            .insert_header(("Authorization", format!("Bearer {}", admin_token)))
            .set_json(serde_json::json!({ "title": "Admin override" }))
            .to_request();

        let resp = awtest::call_service(&app, req).await;
        assert_eq!(resp.status(), actix_web::http::StatusCode::OK);
    }

    #[actix_web::test]
    async fn update_nonexistent_alert_returns_404() {
        std::env::remove_var("JWT_SECRET");
        let store = web::Data::new(AlertStore::new());
        let app = awtest::init_service(build_app(store)).await;
        let token = make_token("user-1", "creator", 3600);

        let req = awtest::TestRequest::patch()
            .uri("/api/v1/alerts/does-not-exist")
            .insert_header(("Authorization", format!("Bearer {}", token)))
            .set_json(serde_json::json!({ "title": "x" }))
            .to_request();

        let resp = awtest::call_service(&app, req).await;
        assert_eq!(resp.status(), actix_web::http::StatusCode::NOT_FOUND);
    }

    #[actix_web::test]
    async fn update_alert_empty_title_returns_422() {
        std::env::remove_var("JWT_SECRET");
        let store = web::Data::new(AlertStore::new());
        let app = awtest::init_service(build_app(store)).await;

        let id = seed_alert(&app, "user-1").await;
        let token = make_token("user-1", "creator", 3600);

        let req = awtest::TestRequest::patch()
            .uri(&format!("/api/v1/alerts/{}", id))
            .insert_header(("Authorization", format!("Bearer {}", token)))
            .set_json(serde_json::json!({ "title": "   " }))
            .to_request();

        let resp = awtest::call_service(&app, req).await;
        assert_eq!(resp.status(), actix_web::http::StatusCode::UNPROCESSABLE_ENTITY);
    }

    // ── delete ────────────────────────────────────────────────────────────────

    #[actix_web::test]
    async fn owner_can_delete_their_alert() {
        std::env::remove_var("JWT_SECRET");
        let store = web::Data::new(AlertStore::new());
        let app = awtest::init_service(build_app(store)).await;

        let id = seed_alert(&app, "user-1").await;
        let token = make_token("user-1", "creator", 3600);

        let req = awtest::TestRequest::delete()
            .uri(&format!("/api/v1/alerts/{}", id))
            .insert_header(("Authorization", format!("Bearer {}", token)))
            .to_request();

        let resp = awtest::call_service(&app, req).await;
        assert_eq!(resp.status(), actix_web::http::StatusCode::OK);

        let body: serde_json::Value = awtest::read_body_json(resp).await;
        assert_eq!(body["data"]["id"], id);
    }

    #[actix_web::test]
    async fn other_user_cannot_delete_alert_returns_403() {
        std::env::remove_var("JWT_SECRET");
        let store = web::Data::new(AlertStore::new());
        let app = awtest::init_service(build_app(store)).await;

        let id = seed_alert(&app, "user-1").await;
        let token = make_token("user-2", "creator", 3600);

        let req = awtest::TestRequest::delete()
            .uri(&format!("/api/v1/alerts/{}", id))
            .insert_header(("Authorization", format!("Bearer {}", token)))
            .to_request();

        let resp = awtest::call_service(&app, req).await;
        assert_eq!(resp.status(), actix_web::http::StatusCode::FORBIDDEN);

        let body: serde_json::Value = awtest::read_body_json(resp).await;
        assert_eq!(body["error"]["code"], "FORBIDDEN");
    }

    #[actix_web::test]
    async fn admin_can_delete_any_alert() {
        std::env::remove_var("JWT_SECRET");
        let store = web::Data::new(AlertStore::new());
        let app = awtest::init_service(build_app(store)).await;

        let id = seed_alert(&app, "user-1").await;
        let admin_token = make_token("admin-user", "admin", 3600);

        let req = awtest::TestRequest::delete()
            .uri(&format!("/api/v1/alerts/{}", id))
            .insert_header(("Authorization", format!("Bearer {}", admin_token)))
            .to_request();

        let resp = awtest::call_service(&app, req).await;
        assert_eq!(resp.status(), actix_web::http::StatusCode::OK);
    }

    #[actix_web::test]
    async fn delete_nonexistent_alert_returns_404() {
        std::env::remove_var("JWT_SECRET");
        let store = web::Data::new(AlertStore::new());
        let app = awtest::init_service(build_app(store)).await;
        let token = make_token("user-1", "creator", 3600);

        let req = awtest::TestRequest::delete()
            .uri("/api/v1/alerts/does-not-exist")
            .insert_header(("Authorization", format!("Bearer {}", token)))
            .to_request();

        let resp = awtest::call_service(&app, req).await;
        assert_eq!(resp.status(), actix_web::http::StatusCode::NOT_FOUND);
    }

    #[actix_web::test]
    async fn delete_without_token_returns_401() {
        std::env::remove_var("JWT_SECRET");
        let store = web::Data::new(AlertStore::new());
        let app = awtest::init_service(build_app(store)).await;

        let req = awtest::TestRequest::delete()
            .uri("/api/v1/alerts/some-id")
            .to_request();

        let resp = awtest::call_service(&app, req).await;
        assert_eq!(resp.status(), actix_web::http::StatusCode::UNAUTHORIZED);
    }

    // ── mark-read ─────────────────────────────────────────────────────────────

    #[actix_web::test]
    async fn owner_can_mark_alert_as_read() {
        std::env::remove_var("JWT_SECRET");
        let store = web::Data::new(AlertStore::new());
        let app = awtest::init_service(build_app(store)).await;

        let id = seed_alert(&app, "user-1").await;
        let token = make_token("user-1", "creator", 3600);

        let req = awtest::TestRequest::patch()
            .uri(&format!("/api/v1/alerts/{}", id))
            .insert_header(("Authorization", format!("Bearer {}", token)))
            .set_json(serde_json::json!({ "markRead": true }))
            .to_request();

        let resp = awtest::call_service(&app, req).await;
        assert_eq!(resp.status(), actix_web::http::StatusCode::OK);

        let body: serde_json::Value = awtest::read_body_json(resp).await;
        assert!(body["data"]["readAt"].is_string());
    }

    #[actix_web::test]
    async fn other_user_cannot_mark_alert_as_read() {
        std::env::remove_var("JWT_SECRET");
        let store = web::Data::new(AlertStore::new());
        let app = awtest::init_service(build_app(store)).await;

        let id = seed_alert(&app, "user-1").await;
        let token = make_token("user-2", "creator", 3600);

        let req = awtest::TestRequest::patch()
            .uri(&format!("/api/v1/alerts/{}", id))
            .insert_header(("Authorization", format!("Bearer {}", token)))
            .set_json(serde_json::json!({ "markRead": true }))
            .to_request();

        let resp = awtest::call_service(&app, req).await;
        assert_eq!(resp.status(), actix_web::http::StatusCode::FORBIDDEN);
    }

    // ── list ──────────────────────────────────────────────────────────────────

    #[actix_web::test]
    async fn list_only_returns_own_alerts() {
        std::env::remove_var("JWT_SECRET");
        let store = web::Data::new(AlertStore::new());
        let app = awtest::init_service(build_app(store)).await;

        // user-1 creates two alerts, user-2 creates one.
        seed_alert(&app, "user-1").await;
        seed_alert(&app, "user-1").await;
        seed_alert(&app, "user-2").await;

        let token = make_token("user-1", "creator", 3600);
        let req = awtest::TestRequest::get()
            .uri("/api/v1/alerts")
            .insert_header(("Authorization", format!("Bearer {}", token)))
            .to_request();

        let resp = awtest::call_service(&app, req).await;
        assert_eq!(resp.status(), actix_web::http::StatusCode::OK);

        let body: serde_json::Value = awtest::read_body_json(resp).await;
        let alerts = body["data"].as_array().unwrap();
        assert_eq!(alerts.len(), 2);
        assert!(alerts.iter().all(|a| a["userId"] == "user-1"));
    }

    #[actix_web::test]
    async fn list_without_token_returns_401() {
        std::env::remove_var("JWT_SECRET");
        let store = web::Data::new(AlertStore::new());
        let app = awtest::init_service(build_app(store)).await;

        let req = awtest::TestRequest::get().uri("/api/v1/alerts").to_request();

        let resp = awtest::call_service(&app, req).await;
        assert_eq!(resp.status(), actix_web::http::StatusCode::UNAUTHORIZED);
    }

    #[actix_web::test]
    async fn create_alert_defaults_severity_and_trims_fields() {
        std::env::remove_var("JWT_SECRET");
        let store = web::Data::new(AlertStore::new());
        let app = awtest::init_service(build_app(store.clone())).await;
        let token = make_token("user-1", "creator", 3600);

        let req = awtest::TestRequest::post()
            .uri("/api/v1/alerts")
            .insert_header(("Authorization", format!("Bearer {}", token)))
            .set_json(serde_json::json!({ "title": "  Padded  ", "message": "  body  " }))
            .to_request();

        let resp = awtest::call_service(&app, req).await;
        assert_eq!(resp.status(), actix_web::http::StatusCode::CREATED);

        let body: serde_json::Value = awtest::read_body_json(resp).await;
        assert_eq!(body["data"]["title"], "Padded");
        assert_eq!(body["data"]["message"], "body");
        assert_eq!(body["data"]["severity"], "info");
        assert!(body["data"]["readAt"].is_null());
        assert_eq!(store.alerts.lock().unwrap().len(), 1);
    }

    #[actix_web::test]
    async fn create_alert_empty_title_and_message_reports_both_fields() {
        std::env::remove_var("JWT_SECRET");
        let store = web::Data::new(AlertStore::new());
        let app = awtest::init_service(build_app(store.clone())).await;
        let token = make_token("user-1", "creator", 3600);

        let req = awtest::TestRequest::post()
            .uri("/api/v1/alerts")
            .insert_header(("Authorization", format!("Bearer {}", token)))
            .set_json(serde_json::json!({ "title": "", "message": " " }))
            .to_request();

        let resp = awtest::call_service(&app, req).await;
        assert_eq!(resp.status(), actix_web::http::StatusCode::UNPROCESSABLE_ENTITY);
        assert!(store.alerts.lock().unwrap().is_empty());
    }

    #[actix_web::test]
    async fn owner_can_clear_read_timestamp_and_change_severity() {
        std::env::remove_var("JWT_SECRET");
        let store = web::Data::new(AlertStore::new());
        let app = awtest::init_service(build_app(store)).await;

        let id = seed_alert(&app, "user-1").await;
        let token = make_token("user-1", "creator", 3600);

        let mark = awtest::TestRequest::patch()
            .uri(&format!("/api/v1/alerts/{}", id))
            .insert_header(("Authorization", format!("Bearer {}", token)))
            .set_json(serde_json::json!({ "markRead": true }))
            .to_request();
        awtest::call_service(&app, mark).await;

        let req = awtest::TestRequest::patch()
            .uri(&format!("/api/v1/alerts/{}", id))
            .insert_header(("Authorization", format!("Bearer {}", token)))
            .set_json(serde_json::json!({ "markRead": false, "severity": "critical" }))
            .to_request();

        let resp = awtest::call_service(&app, req).await;
        assert_eq!(resp.status(), actix_web::http::StatusCode::OK);

        let body: serde_json::Value = awtest::read_body_json(resp).await;
        assert!(body["data"]["readAt"].is_null());
        assert_eq!(body["data"]["severity"], "critical");
        // Fields not in the request are left untouched.
        assert_eq!(body["data"]["title"], "Seed alert");
    }

    #[actix_web::test]
    async fn deleted_alert_is_removed_from_store() {
        std::env::remove_var("JWT_SECRET");
        let store = web::Data::new(AlertStore::new());
        let app = awtest::init_service(build_app(store.clone())).await;

        let id = seed_alert(&app, "user-1").await;
        let token = make_token("user-1", "creator", 3600);

        let req = awtest::TestRequest::delete()
            .uri(&format!("/api/v1/alerts/{}", id))
            .insert_header(("Authorization", format!("Bearer {}", token)))
            .to_request();
        awtest::call_service(&app, req).await;

        assert!(!store.alerts.lock().unwrap().contains_key(&id));
    }

    // ── pure helpers ──────────────────────────────────────────────────────────

    fn sample_alert(user_id: &str) -> Alert {
        Alert {
            id: "a-1".to_string(),
            user_id: user_id.to_string(),
            title: "t".to_string(),
            message: "m".to_string(),
            severity: AlertSeverity::Warning,
            created_at: "2026-01-01T00:00:00Z".to_string(),
            read_at: None,
        }
    }

    fn claims(sub: &str, role: &str) -> Claims {
        Claims { sub: sub.to_string(), exp: 0, role: role.to_string() }
    }

    #[test]
    fn is_owner_or_admin_checks_sub_and_role() {
        let alert = sample_alert("user-1");
        assert!(is_owner_or_admin(&claims("user-1", "creator"), &alert));
        assert!(is_owner_or_admin(&claims("someone-else", "admin"), &alert));
        assert!(!is_owner_or_admin(&claims("user-2", "creator"), &alert));
        assert!(!is_owner_or_admin(&claims("user-2", "Admin"), &alert));
    }

    #[test]
    fn validate_create_request_flags_blank_fields() {
        let ok = CreateAlertRequest {
            title: "t".to_string(),
            message: "m".to_string(),
            severity: None,
        };
        assert!(validate_create_request(&ok).is_empty());

        let bad = CreateAlertRequest {
            title: "  ".to_string(),
            message: "".to_string(),
            severity: None,
        };
        let fields: Vec<String> = validate_create_request(&bad).into_iter().map(|(f, _)| f).collect();
        assert_eq!(fields, vec!["title", "message"]);
    }

    #[test]
    fn validate_update_request_only_checks_provided_fields() {
        let empty = UpdateAlertRequest { title: None, message: None, severity: None, mark_read: None };
        assert!(validate_update_request(&empty).is_empty());

        let bad_message = UpdateAlertRequest {
            title: Some("fine".to_string()),
            message: Some("   ".to_string()),
            severity: None,
            mark_read: None,
        };
        let errors = validate_update_request(&bad_message);
        assert_eq!(errors.len(), 1);
        assert_eq!(errors[0].0, "message");
    }

    #[test]
    fn severity_serializes_lowercase() {
        assert_eq!(serde_json::to_value(AlertSeverity::Critical).unwrap(), "critical");
        let parsed: AlertSeverity = serde_json::from_str("\"warning\"").unwrap();
        assert_eq!(parsed, AlertSeverity::Warning);
        assert!(serde_json::from_str::<AlertSeverity>("\"Warning\"").is_err());
    }

    #[test]
    fn alert_serializes_camel_case() {
        let value = serde_json::to_value(sample_alert("user-1")).unwrap();
        assert_eq!(value["userId"], "user-1");
        assert_eq!(value["createdAt"], "2026-01-01T00:00:00Z");
        assert!(value.get("readAt").is_some());
        assert!(value.get("user_id").is_none());
    }

    #[test]
    fn alert_store_default_is_empty() {
        assert!(AlertStore::default().alerts.lock().unwrap().is_empty());
    }

    // ── cooldown / env config (#1946) ─────────────────────────────────────────

    fn at(rfc3339: &str) -> chrono::DateTime<chrono::Utc> {
        chrono::DateTime::parse_from_rfc3339(rfc3339).unwrap().with_timezone(&chrono::Utc)
    }

    fn stored(created_at: &str) -> Alert {
        Alert { created_at: created_at.to_string(), ..sample_alert("user-1") }
    }

    #[test]
    fn parse_cooldown_reads_seconds_and_falls_back_to_disabled() {
        assert_eq!(parse_cooldown(Some("300")), chrono::Duration::seconds(300));
        assert_eq!(parse_cooldown(Some(" 60 ")), chrono::Duration::seconds(60));
        assert_eq!(parse_cooldown(None), chrono::Duration::zero());
        assert_eq!(parse_cooldown(Some("")), chrono::Duration::zero());
        assert_eq!(parse_cooldown(Some("-5")), chrono::Duration::zero());
        assert_eq!(parse_cooldown(Some("abc")), chrono::Duration::zero());
    }

    #[test]
    fn duplicate_inside_cooldown_is_found() {
        let existing = stored("2026-01-01T00:00:00+00:00");
        let candidate = sample_alert("user-1");
        let pool = [existing.clone()];
        let hit = recent_duplicate(
            pool.iter(),
            &candidate,
            at("2026-01-01T00:04:59+00:00"),
            chrono::Duration::minutes(5),
        );
        assert_eq!(hit.map(|a| a.id.clone()), Some(existing.id));
    }

    #[test]
    fn cooldown_expires_at_window_boundary() {
        let existing = [stored("2026-01-01T00:00:00+00:00")];
        let candidate = sample_alert("user-1");
        let now = at("2026-01-01T00:05:00+00:00");
        assert!(recent_duplicate(existing.iter(), &candidate, now, chrono::Duration::minutes(5)).is_none());
    }

    #[test]
    fn cooldown_ignores_other_users_and_different_content() {
        let now = at("2026-01-01T00:00:10+00:00");
        let cd = chrono::Duration::minutes(5);
        let mut other_user = stored("2026-01-01T00:00:00+00:00");
        other_user.user_id = "user-2".into();
        let mut other_severity = stored("2026-01-01T00:00:00+00:00");
        other_severity.severity = AlertSeverity::Critical;
        let candidate = sample_alert("user-1");
        assert!(recent_duplicate([other_user, other_severity].iter(), &candidate, now, cd).is_none());
    }

    #[test]
    fn zero_cooldown_never_suppresses() {
        let existing = [stored("2026-01-01T00:00:00+00:00")];
        let candidate = sample_alert("user-1");
        let now = at("2026-01-01T00:00:01+00:00");
        assert!(recent_duplicate(existing.iter(), &candidate, now, chrono::Duration::zero()).is_none());
    }

    #[actix_web::test]
    async fn repeated_create_within_cooldown_returns_existing_alert() {
        std::env::remove_var("JWT_SECRET");
        let store = web::Data::new(AlertStore::with_cooldown(chrono::Duration::minutes(5)));
        let app = awtest::init_service(build_app(store.clone())).await;
        let token = make_token("user-1", "creator", 3600);
        let post = || {
            awtest::TestRequest::post()
                .uri("/api/v1/alerts")
                .insert_header(("Authorization", format!("Bearer {}", token)))
                .set_json(serde_json::json!({ "title": "Low balance", "message": "Below 10 XLM" }))
                .to_request()
        };

        let first = awtest::call_service(&app, post()).await;
        assert_eq!(first.status(), actix_web::http::StatusCode::CREATED);
        let first: serde_json::Value = awtest::read_body_json(first).await;

        let second = awtest::call_service(&app, post()).await;
        assert_eq!(second.status(), actix_web::http::StatusCode::OK);
        let second: serde_json::Value = awtest::read_body_json(second).await;
        assert_eq!(second["data"]["id"], first["data"]["id"]);
        assert_eq!(store.alerts.lock().unwrap().len(), 1);
    }
}
