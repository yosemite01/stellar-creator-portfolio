//! File upload endpoints for freelancer avatars, project images, and bounty
//! attachments.
//!
//! Storage backends:
//! - **Local** (default) – writes to `UPLOAD_DIR` on disk and serves files via
//!   `GET /api/v1/uploads/{category}/{filename}`.
//! - **S3** – when `UPLOAD_S3_BUCKET` is set, the bytes are PUT to S3 (or an
//!   S3-compatible store such as MinIO via `UPLOAD_S3_ENDPOINT`) with a
//!   SigV4-signed request whose `x-amz-content-sha256` lets S3 verify the
//!   payload checksum. The response URL is `UPLOAD_S3_PUBLIC_BASE_URL/<key>`
//!   (CDN) when set, otherwise a pre-signed GET URL. A failed PUT fails the
//!   request with 502 and nothing is recorded (#1906).

use actix_multipart::Multipart;
use actix_web::{web, HttpMessage, HttpRequest, HttpResponse};
use futures::StreamExt;
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use std::path::PathBuf;
use uuid::Uuid;

// ── Configuration ────────────────────────────────────────────────────────────

/// Upload settings resolved from environment variables at startup.
#[derive(Clone, Debug)]
pub struct UploadConfig {
    /// Local directory to store uploaded files (default: `./uploads`).
    pub upload_dir: PathBuf,
    /// Maximum file size in bytes (default: 10 MB).
    pub max_file_size: usize,
    /// Allowed MIME types.
    pub allowed_types: Vec<String>,
    /// Optional S3 bucket name – when set, files go to S3 instead of local disk.
    pub s3_bucket: Option<String>,
    /// S3 region (default: `us-east-1`).
    pub s3_region: String,
    /// Optional S3 endpoint for S3-compatible stores (path-style addressing).
    pub s3_endpoint: Option<String>,
    /// Credentials (`AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` / `AWS_SESSION_TOKEN`).
    pub s3_access_key_id: Option<String>,
    pub s3_secret_access_key: Option<String>,
    pub s3_session_token: Option<String>,
    /// Public/CDN base URL; when unset a pre-signed GET URL is returned.
    pub s3_public_base_url: Option<String>,
    /// Lifetime of pre-signed GET URLs in seconds (default 3600, max 604800).
    pub s3_presign_ttl_secs: u64,
}

impl UploadConfig {
    pub fn from_env() -> Self {
        let upload_dir = PathBuf::from(
            std::env::var("UPLOAD_DIR").unwrap_or_else(|_| "./uploads".to_string()),
        );
        let max_file_size = std::env::var("UPLOAD_MAX_FILE_SIZE")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(10 * 1024 * 1024); // 10 MB

        let allowed_types = std::env::var("UPLOAD_ALLOWED_TYPES")
            .unwrap_or_else(|_| {
                "image/jpeg,image/png,image/webp,image/gif,application/pdf".to_string()
            })
            .split(',')
            .map(|s| s.trim().to_string())
            .collect();

        Self {
            upload_dir,
            max_file_size,
            allowed_types,
            s3_bucket: std::env::var("UPLOAD_S3_BUCKET").ok().filter(|s| !s.is_empty()),
            s3_region: std::env::var("UPLOAD_S3_REGION")
                .unwrap_or_else(|_| "us-east-1".to_string()),
            s3_endpoint: std::env::var("UPLOAD_S3_ENDPOINT").ok().filter(|s| !s.is_empty()),
            s3_access_key_id: std::env::var("AWS_ACCESS_KEY_ID").ok().filter(|s| !s.is_empty()),
            s3_secret_access_key: std::env::var("AWS_SECRET_ACCESS_KEY")
                .ok()
                .filter(|s| !s.is_empty()),
            s3_session_token: std::env::var("AWS_SESSION_TOKEN").ok().filter(|s| !s.is_empty()),
            s3_public_base_url: std::env::var("UPLOAD_S3_PUBLIC_BASE_URL")
                .ok()
                .filter(|s| !s.is_empty()),
            s3_presign_ttl_secs: std::env::var("UPLOAD_S3_PRESIGN_TTL_SECS")
                .ok()
                .and_then(|v| v.parse().ok())
                .unwrap_or(3600)
                .min(604_800),
        }
    }
}

// ── Response types ───────────────────────────────────────────────────────────

#[derive(Serialize, Deserialize, Debug)]
pub struct UploadResponse {
    pub success: bool,
    pub file_id: Option<String>,
    pub filename: Option<String>,
    pub url: Option<String>,
    pub content_type: Option<String>,
    pub size: Option<usize>,
    pub error: Option<String>,
}

impl UploadResponse {
    fn ok(file_id: String, filename: String, url: String, content_type: String, size: usize) -> Self {
        Self {
            success: true,
            file_id: Some(file_id),
            filename: Some(filename),
            url: Some(url),
            content_type: Some(content_type),
            size: Some(size),
            error: None,
        }
    }

    fn err(error: impl Into<String>) -> Self {
        Self {
            success: false,
            file_id: None,
            filename: None,
            url: None,
            content_type: None,
            size: None,
            error: Some(error.into()),
        }
    }
}

// ── Database ─────────────────────────────────────────────────────────────────

// The `uploads` table is owned by Prisma (prisma/migrations/*_api_uploads, #1754).


/// Upload categories (also the local sub-directories / S3 key prefixes).
const CATEGORIES: [&str; 3] = ["avatars", "project-images", "bounty-attachments"];

// ── Caller identity ──────────────────────────────────────────────────────────

/// Wallet address of the authenticated caller (set by `auth::JwtMiddleware`).
fn caller_id(req: &HttpRequest) -> Option<String> {
    req.extensions().get::<crate::auth::Claims>().map(|c| c.sub.clone())
}

/// File extension derived from the validated MIME type, never from the
/// client-supplied filename (which could smuggle e.g. `.html`).
fn extension_for(content_type: &str) -> &'static str {
    match content_type {
        "image/jpeg" => "jpg",
        "image/png" => "png",
        "image/webp" => "webp",
        "image/gif" => "gif",
        "application/pdf" => "pdf",
        _ => "bin",
    }
}

// ── Upload handler (shared logic) ────────────────────────────────────────────

/// Process a multipart upload for a given `category` (avatar, project-image,
/// bounty-attachment).
async fn handle_upload(
    req: HttpRequest,
    mut payload: Multipart,
    pool: web::Data<PgPool>,
    config: web::Data<UploadConfig>,
    category: &str,
) -> HttpResponse {
    let Some(owner_id) = caller_id(&req) else {
        return HttpResponse::Unauthorized().json(UploadResponse::err("Authentication required"));
    };

    // Ensure local upload directory exists
    if config.s3_bucket.is_none() {
        let dir = config.upload_dir.join(category);
        if let Err(e) = tokio::fs::create_dir_all(&dir).await {
            tracing::error!("Failed to create upload directory {}: {e}", dir.display());
            return HttpResponse::InternalServerError()
                .json(UploadResponse::err("Failed to prepare storage"));
        }
    }

    // Only the first multipart field is stored; one file per request.
    if let Some(item) = payload.next().await {
        let mut field = match item {
            Ok(f) => f,
            Err(e) => {
                return HttpResponse::BadRequest()
                    .json(UploadResponse::err(format!("Invalid multipart data: {e}")));
            }
        };

        // ── Validate content type ────────────────────────────────────────
        let content_type = field
            .content_type()
            .map(|ct| ct.to_string())
            .unwrap_or_default();

        if !config.allowed_types.iter().any(|t| t == &content_type) {
            return HttpResponse::BadRequest().json(UploadResponse::err(format!(
                "File type '{content_type}' is not allowed. Accepted: {}",
                config.allowed_types.join(", ")
            )));
        }

        // ── Determine filename ───────────────────────────────────────────
        let original_name = field
            .content_disposition()
            .and_then(|cd| cd.get_filename())
            .unwrap_or("upload")
            .to_string();

        let extension = extension_for(&content_type);

        let file_id = Uuid::new_v4();
        let stored_name = format!("{file_id}.{extension}");

        // ── Read bytes (with size limit) ─────────────────────────────────
        let mut bytes = Vec::new();
        while let Some(chunk) = field.next().await {
            let chunk = match chunk {
                Ok(c) => c,
                Err(e) => {
                    return HttpResponse::BadRequest()
                        .json(UploadResponse::err(format!("Failed to read upload: {e}")));
                }
            };
            bytes.extend_from_slice(&chunk);
            if bytes.len() > config.max_file_size {
                return HttpResponse::PayloadTooLarge().json(UploadResponse::err(format!(
                    "File exceeds maximum size of {} bytes",
                    config.max_file_size
                )));
            }
        }

        let size = bytes.len();
        if size == 0 {
            return HttpResponse::BadRequest()
                .json(UploadResponse::err("Empty file"));
        }

        // ── Store the file ───────────────────────────────────────────────
        let url = if let Some(ref bucket) = config.s3_bucket {
            let key = format!("{category}/{stored_name}");
            if let Err(e) = s3::put_object(&config, bucket, &key, &bytes, &content_type).await {
                tracing::error!("S3 upload failed: bucket={bucket} key={key}: {e}");
                return HttpResponse::BadGateway()
                    .json(UploadResponse::err("Failed to store file"));
            }
            match s3::object_url(&config, bucket, &key, chrono::Utc::now()) {
                Ok(u) => u,
                Err(e) => {
                    tracing::error!("Failed to build S3 object URL: {e}");
                    return HttpResponse::InternalServerError()
                        .json(UploadResponse::err("Failed to build file URL"));
                }
            }
        } else {
            // Local file storage
            let dest = config.upload_dir.join(category).join(&stored_name);
            if let Err(e) = tokio::fs::write(&dest, &bytes).await {
                tracing::error!("Failed to write file {}: {e}", dest.display());
                return HttpResponse::InternalServerError()
                    .json(UploadResponse::err("Failed to save file"));
            }
            format!("/api/v1/uploads/{category}/{stored_name}")
        };

        // ── Persist metadata in DB ───────────────────────────────────────
        if let Err(e) = sqlx::query(
            "INSERT INTO uploads (id, original_name, stored_name, content_type, size_bytes, category, owner_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7)",
        )
        .bind(file_id)
        .bind(&original_name)
        .bind(&stored_name)
        .bind(&content_type)
        .bind(size as i64)
        .bind(category)
        .bind(&owner_id)
        .execute(pool.get_ref())
        .await
        {
            tracing::error!("Failed to persist upload metadata: {e}");
            return HttpResponse::InternalServerError()
                .json(UploadResponse::err("Failed to record upload"));
        }

        tracing::info!(
            file_id = %file_id,
            category = %category,
            name = %original_name,
            size = %size,
            "File uploaded"
        );

        return HttpResponse::Created().json(UploadResponse::ok(
            file_id.to_string(),
            original_name,
            url,
            content_type,
            size,
        ));
    }

    HttpResponse::BadRequest().json(UploadResponse::err("No file provided in the request"))
}

// ── Public route handlers ────────────────────────────────────────────────────

// All routes except `serve_upload` are mounted behind `auth::JwtMiddleware`;
// uploads are recorded with the caller as `owner_id`, and listing/deleting is
// limited to the caller's own files.

/// Upload a freelancer avatar image.
pub async fn upload_avatar(
    req: HttpRequest,
    payload: Multipart,
    pool: web::Data<PgPool>,
    config: web::Data<UploadConfig>,
) -> HttpResponse {
    handle_upload(req, payload, pool, config, "avatars").await
}

/// Upload a project portfolio image.
pub async fn upload_project_image(
    req: HttpRequest,
    payload: Multipart,
    pool: web::Data<PgPool>,
    config: web::Data<UploadConfig>,
) -> HttpResponse {
    handle_upload(req, payload, pool, config, "project-images").await
}

/// Upload a bounty attachment (images, PDFs, etc.).
pub async fn upload_bounty_attachment(
    req: HttpRequest,
    payload: Multipart,
    pool: web::Data<PgPool>,
    config: web::Data<UploadConfig>,
) -> HttpResponse {
    handle_upload(req, payload, pool, config, "bounty-attachments").await
}

/// Serve a locally stored file.
pub async fn serve_upload(
    path: web::Path<(String, String)>,
    config: web::Data<UploadConfig>,
) -> HttpResponse {
    let (category, filename) = path.into_inner();
    if !CATEGORIES.contains(&category.as_str()) {
        return HttpResponse::NotFound().json(UploadResponse::err("File not found"));
    }

    // Prevent path traversal
    if filename.contains("..") || filename.contains('/') || filename.contains('\\')
        || category.contains("..") || category.contains('/') || category.contains('\\')
    {
        return HttpResponse::BadRequest().json(UploadResponse::err("Invalid filename"));
    }

    let file_path = config.upload_dir.join(&category).join(&filename);

    match tokio::fs::read(&file_path).await {
        Ok(contents) => {
            let content_type = match filename.rsplit('.').next() {
                Some("jpg") | Some("jpeg") => "image/jpeg",
                Some("png") => "image/png",
                Some("webp") => "image/webp",
                Some("gif") => "image/gif",
                Some("pdf") => "application/pdf",
                _ => "application/octet-stream",
            };
            HttpResponse::Ok()
                .content_type(content_type)
                .insert_header(("X-Content-Type-Options", "nosniff"))
                .body(contents)
        }
        Err(_) => HttpResponse::NotFound().json(UploadResponse::err("File not found")),
    }
}

/// List uploads, optionally filtered by category.
pub async fn list_uploads(
    req: HttpRequest,
    query: web::Query<std::collections::HashMap<String, String>>,
    pool: web::Data<PgPool>,
) -> HttpResponse {
    let Some(owner_id) = caller_id(&req) else {
        return HttpResponse::Unauthorized().json(UploadResponse::err("Authentication required"));
    };
    let category = query.get("category").cloned();
    let page = query
        .get("page")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(1)
        .max(1);
    let limit = query
        .get("limit")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(20)
        .clamp(1, 100);
    let offset = (page - 1) * limit;

    let rows = sqlx::query_as::<_, UploadRecord>(
        r#"
        SELECT id, original_name, stored_name, content_type, size_bytes, category,
               EXTRACT(EPOCH FROM created_at)::BIGINT AS created_at
        FROM uploads
        WHERE ($1::TEXT IS NULL OR category = $1) AND owner_id = $4
        ORDER BY created_at DESC
        LIMIT $2 OFFSET $3
        "#,
    )
    .bind(category.as_deref())
    .bind(limit)
    .bind(offset)
    .bind(&owner_id)
    .fetch_all(pool.get_ref())
    .await;

    match rows {
        Ok(records) => HttpResponse::Ok().json(serde_json::json!({
            "success": true,
            "uploads": records,
            "page": page,
            "limit": limit
        })),
        Err(e) => {
            tracing::error!("Failed to list uploads: {e}");
            HttpResponse::InternalServerError()
                .json(UploadResponse::err("Database error"))
        }
    }
}

/// Delete an uploaded file by ID.
pub async fn delete_upload(
    req: HttpRequest,
    path: web::Path<String>,
    pool: web::Data<PgPool>,
    config: web::Data<UploadConfig>,
) -> HttpResponse {
    let Some(owner_id) = caller_id(&req) else {
        return HttpResponse::Unauthorized().json(UploadResponse::err("Authentication required"));
    };
    let file_id = path.into_inner();
    let parsed_id = match Uuid::parse_str(&file_id) {
        Ok(id) => id,
        Err(_) => {
            return HttpResponse::BadRequest()
                .json(UploadResponse::err("Invalid file ID"));
        }
    };

    // Look up the file record
    let record = sqlx::query_as::<_, UploadRecord>(
        r#"
        SELECT id, original_name, stored_name, content_type, size_bytes, category,
               EXTRACT(EPOCH FROM created_at)::BIGINT AS created_at
        FROM uploads WHERE id = $1 AND owner_id = $2
        "#,
    )
    .bind(parsed_id)
    .bind(&owner_id)
    .fetch_optional(pool.get_ref())
    .await;

    let record = match record {
        Ok(Some(r)) => r,
        Ok(None) => {
            return HttpResponse::NotFound()
                .json(UploadResponse::err("File not found"));
        }
        Err(e) => {
            tracing::error!("Failed to look up upload {file_id}: {e}");
            return HttpResponse::InternalServerError()
                .json(UploadResponse::err("Database error"));
        }
    };

    // Delete from local storage
    if config.s3_bucket.is_none() {
        let file_path = config
            .upload_dir
            .join(&record.category)
            .join(&record.stored_name);
        let _ = tokio::fs::remove_file(&file_path).await;
    }

    // Delete from DB
    if let Err(e) = sqlx::query("DELETE FROM uploads WHERE id = $1")
        .bind(parsed_id)
        .execute(pool.get_ref())
        .await
    {
        tracing::error!("Failed to delete upload record {file_id}: {e}");
        return HttpResponse::InternalServerError()
            .json(UploadResponse::err("Failed to delete record"));
    }

    HttpResponse::Ok().json(serde_json::json!({
        "success": true,
        "message": "File deleted"
    }))
}

// ── DB record ────────────────────────────────────────────────────────────────

#[derive(sqlx::FromRow, Serialize)]
struct UploadRecord {
    id: uuid::Uuid,
    original_name: String,
    stored_name: String,
    content_type: String,
    size_bytes: i64,
    category: String,
    created_at: Option<i64>,
}

// ── S3 storage (SigV4, no AWS SDK) ───────────────────────────────────────────

pub(crate) mod s3 {
    use super::UploadConfig;
    use chrono::{DateTime, Utc};
    use hmac::{Hmac, KeyInit, Mac};
    use sha2::{Digest, Sha256};

    type HmacSha256 = Hmac<Sha256>;

    pub struct Target {
        pub url: String,
        pub host: String,
        pub canonical_uri: String,
    }

    fn hmac(key: &[u8], data: &str) -> Vec<u8> {
        let mut mac = HmacSha256::new_from_slice(key).expect("HMAC accepts any key length");
        mac.update(data.as_bytes());
        mac.finalize().into_bytes().to_vec()
    }

    pub fn sha256_hex(data: &[u8]) -> String {
        hex::encode(Sha256::digest(data))
    }

    /// RFC 3986 encoding as required by SigV4 (`/` kept when `keep_slash`).
    pub fn uri_encode(s: &str, keep_slash: bool) -> String {
        let mut out = String::with_capacity(s.len());
        for b in s.bytes() {
            match b {
                b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                    out.push(b as char)
                }
                b'/' if keep_slash => out.push('/'),
                _ => out.push_str(&format!("%{b:02X}")),
            }
        }
        out
    }

    /// Resolve the request URL: path-style for custom endpoints (MinIO),
    /// virtual-hosted style for AWS.
    pub fn target(config: &UploadConfig, bucket: &str, key: &str) -> Result<Target, String> {
        let enc_key = uri_encode(key, true);
        match &config.s3_endpoint {
            Some(endpoint) => {
                let base = reqwest::Url::parse(endpoint).map_err(|e| format!("bad endpoint: {e}"))?;
                let host = match base.port() {
                    Some(p) => format!("{}:{p}", base.host_str().unwrap_or_default()),
                    None => base.host_str().unwrap_or_default().to_string(),
                };
                let canonical_uri = format!("/{}/{enc_key}", uri_encode(bucket, false));
                Ok(Target {
                    url: format!("{}://{host}{canonical_uri}", base.scheme()),
                    host,
                    canonical_uri,
                })
            }
            None => {
                let host = format!("{bucket}.s3.{}.amazonaws.com", config.s3_region);
                let canonical_uri = format!("/{enc_key}");
                Ok(Target { url: format!("https://{host}{canonical_uri}"), host, canonical_uri })
            }
        }
    }

    fn signing_key(secret: &str, date: &str, region: &str) -> Vec<u8> {
        let k_date = hmac(format!("AWS4{secret}").as_bytes(), date);
        let k_region = hmac(&k_date, region);
        let k_service = hmac(&k_region, "s3");
        hmac(&k_service, "aws4_request")
    }

    fn credentials(config: &UploadConfig) -> Result<(&str, &str), String> {
        match (&config.s3_access_key_id, &config.s3_secret_access_key) {
            (Some(a), Some(s)) => Ok((a.as_str(), s.as_str())),
            _ => Err("AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY not configured".into()),
        }
    }

    /// Build the signed headers for a PUT of `body` (header-based SigV4).
    pub fn sign_put(
        config: &UploadConfig,
        t: &Target,
        body: &[u8],
        content_type: &str,
        now: DateTime<Utc>,
    ) -> Result<Vec<(String, String)>, String> {
        let (access_key, secret) = credentials(config)?;
        let amz_date = now.format("%Y%m%dT%H%M%SZ").to_string();
        let date = now.format("%Y%m%d").to_string();
        let payload_hash = sha256_hex(body);

        let mut headers: Vec<(String, String)> = vec![
            ("content-type".into(), content_type.to_string()),
            ("host".into(), t.host.clone()),
            ("x-amz-content-sha256".into(), payload_hash.clone()),
            ("x-amz-date".into(), amz_date.clone()),
        ];
        if let Some(tok) = &config.s3_session_token {
            headers.push(("x-amz-security-token".into(), tok.clone()));
        }
        headers.sort();

        let canonical_headers: String =
            headers.iter().map(|(k, v)| format!("{k}:{}\n", v.trim())).collect();
        let signed_headers = headers.iter().map(|(k, _)| k.as_str()).collect::<Vec<_>>().join(";");
        let canonical_request = format!(
            "PUT\n{}\n\n{canonical_headers}\n{signed_headers}\n{payload_hash}",
            t.canonical_uri
        );
        let scope = format!("{date}/{}/s3/aws4_request", config.s3_region);
        let string_to_sign = format!(
            "AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n{}",
            sha256_hex(canonical_request.as_bytes())
        );
        let signature = hex::encode(hmac(&signing_key(secret, &date, &config.s3_region), &string_to_sign));

        headers.retain(|(k, _)| k != "host");
        headers.push((
            "authorization".into(),
            format!(
                "AWS4-HMAC-SHA256 Credential={access_key}/{scope}, SignedHeaders={signed_headers}, Signature={signature}"
            ),
        ));
        Ok(headers)
    }

    /// Query-string pre-signed GET URL.
    pub fn presign_get(
        config: &UploadConfig,
        t: &Target,
        now: DateTime<Utc>,
    ) -> Result<String, String> {
        let (access_key, secret) = credentials(config)?;
        let amz_date = now.format("%Y%m%dT%H%M%SZ").to_string();
        let date = now.format("%Y%m%d").to_string();
        let scope = format!("{date}/{}/s3/aws4_request", config.s3_region);

        let mut params: Vec<(String, String)> = vec![
            ("X-Amz-Algorithm".into(), "AWS4-HMAC-SHA256".into()),
            ("X-Amz-Credential".into(), format!("{access_key}/{scope}")),
            ("X-Amz-Date".into(), amz_date.clone()),
            ("X-Amz-Expires".into(), config.s3_presign_ttl_secs.to_string()),
            ("X-Amz-SignedHeaders".into(), "host".into()),
        ];
        if let Some(tok) = &config.s3_session_token {
            params.push(("X-Amz-Security-Token".into(), tok.clone()));
        }
        let mut encoded: Vec<(String, String)> =
            params.iter().map(|(k, v)| (uri_encode(k, false), uri_encode(v, false))).collect();
        encoded.sort();
        let query = encoded.iter().map(|(k, v)| format!("{k}={v}")).collect::<Vec<_>>().join("&");

        let canonical_request = format!(
            "GET\n{}\n{query}\nhost:{}\n\nhost\nUNSIGNED-PAYLOAD",
            t.canonical_uri, t.host
        );
        let string_to_sign = format!(
            "AWS4-HMAC-SHA256\n{amz_date}\n{scope}\n{}",
            sha256_hex(canonical_request.as_bytes())
        );
        let signature = hex::encode(hmac(&signing_key(secret, &date, &config.s3_region), &string_to_sign));
        Ok(format!("{}?{query}&X-Amz-Signature={signature}", t.url))
    }

    /// PUT the object; any non-2xx response is an error.
    pub async fn put_object(
        config: &UploadConfig,
        bucket: &str,
        key: &str,
        body: &[u8],
        content_type: &str,
    ) -> Result<(), String> {
        let t = target(config, bucket, key)?;
        let headers = sign_put(config, &t, body, content_type, Utc::now())?;
        let mut req = reqwest::Client::new().put(&t.url).body(body.to_vec());
        for (k, v) in headers {
            req = req.header(k, v);
        }
        let res = req.send().await.map_err(|e| format!("request failed: {e}"))?;
        if !res.status().is_success() {
            let status = res.status();
            let detail = res.text().await.unwrap_or_default();
            return Err(format!("S3 returned {status}: {detail}"));
        }
        Ok(())
    }

    /// URL returned to the client: CDN URL when configured, else pre-signed GET.
    pub fn object_url(
        config: &UploadConfig,
        bucket: &str,
        key: &str,
        now: DateTime<Utc>,
    ) -> Result<String, String> {
        if let Some(base) = &config.s3_public_base_url {
            return Ok(format!("{}/{}", base.trim_end_matches('/'), uri_encode(key, true)));
        }
        let t = target(config, bucket, key)?;
        presign_get(config, &t, now)
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use chrono::TimeZone;
        use std::path::PathBuf;

        fn cfg(endpoint: Option<&str>) -> UploadConfig {
            UploadConfig {
                upload_dir: PathBuf::from("/tmp"),
                max_file_size: 1024,
                allowed_types: vec![],
                s3_bucket: Some("examplebucket".into()),
                s3_region: "us-east-1".into(),
                s3_endpoint: endpoint.map(String::from),
                s3_access_key_id: Some("AKIAIOSFODNN7EXAMPLE".into()),
                s3_secret_access_key: Some("wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY".into()),
                s3_session_token: None,
                s3_public_base_url: None,
                s3_presign_ttl_secs: 86400,
            }
        }

        /// AWS documentation example "Example: Presigned URL" for S3 SigV4.
        #[test]
        fn presign_matches_aws_reference_vector() {
            let c = cfg(None);
            // The AWS example uses the legacy global endpoint host.
            let t = Target {
                url: "https://examplebucket.s3.amazonaws.com/test.txt".into(),
                host: "examplebucket.s3.amazonaws.com".into(),
                canonical_uri: "/test.txt".into(),
            };
            let now = Utc.with_ymd_and_hms(2013, 5, 24, 0, 0, 0).unwrap();
            let url = presign_get(&c, &t, now).unwrap();
            assert!(url.starts_with("https://examplebucket.s3.amazonaws.com/test.txt?"));
            assert!(url.ends_with(
                "X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404"
            ));
        }

        #[test]
        fn path_style_for_custom_endpoint() {
            let c = cfg(Some("http://localhost:9000"));
            let t = target(&c, "uploads", "avatars/a b.png").unwrap();
            assert_eq!(t.host, "localhost:9000");
            assert_eq!(t.url, "http://localhost:9000/uploads/avatars/a%20b.png");
        }

        #[test]
        fn put_is_signed_with_payload_checksum_and_never_an_s3_uri() {
            let c = cfg(Some("http://localhost:9000"));
            let t = target(&c, "uploads", "k").unwrap();
            let headers = sign_put(&c, &t, b"hello", "text/plain", Utc::now()).unwrap();
            let get = |n: &str| headers.iter().find(|(k, _)| k == n).map(|(_, v)| v.clone());
            assert_eq!(get("x-amz-content-sha256").unwrap(), sha256_hex(b"hello"));
            assert!(get("authorization").unwrap().starts_with("AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/"));
            let url = object_url(&c, "uploads", "k", Utc::now()).unwrap();
            assert!(url.starts_with("http://localhost:9000/uploads/k?"));
            assert!(!url.starts_with("s3://"));
        }

        #[test]
        fn missing_credentials_is_an_error() {
            let mut c = cfg(None);
            c.s3_secret_access_key = None;
            let t = target(&c, "b", "k").unwrap();
            assert!(sign_put(&c, &t, b"", "text/plain", Utc::now()).is_err());
        }
    }
}
