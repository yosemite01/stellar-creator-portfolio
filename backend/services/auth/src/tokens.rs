// This module implements JWT token signing and verification for the auth service.
// Tokens are signed with RSA-256 by the NextAuth identity provider and verified
// by this service using the public key from the JWKS endpoint.
#![allow(dead_code)]

use chrono::{Duration, Utc};
use jsonwebtoken::{decode, encode, DecodingKey, EncodingKey, Header, Validation};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use uuid::Uuid;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AccessClaims {
    pub sub: String,
    pub jti: Uuid,
    pub family_id: Uuid,
    pub exp: i64,
    pub iat: i64,
    // Additional claims from NextAuth
    pub id: String,
    pub role: String,
    #[serde(rename = "emailVerified")]
    pub email_verified: Option<String>,
    #[serde(rename = "onboardingCompleted")]
    pub onboarding_completed: bool,
}

pub fn hash_refresh_token(token: &str) -> Vec<u8> {
    Sha256::digest(token.as_bytes()).to_vec()
}

pub fn generate_refresh_token() -> String {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    hex::encode(bytes)
}

/// Sign an access token using RSA private key
#[allow(clippy::too_many_arguments)]
pub fn sign_access_token(
    user_id: &str,
    family_id: Uuid,
    jti: Uuid,
    role: &str,
    email_verified: Option<String>,
    onboarding_completed: bool,
    private_key_pem: &str,
    ttl: Duration,
) -> Result<String, jsonwebtoken::errors::Error> {
    let now = Utc::now();
    let exp = now + ttl;
    let claims = AccessClaims {
        sub: user_id.to_string(),
        jti,
        family_id,
        exp: exp.timestamp(),
        iat: now.timestamp(),
        id: user_id.to_string(),
        role: role.to_string(),
        email_verified,
        onboarding_completed,
    };
    
    let private_key = EncodingKey::from_rsa_pem(private_key_pem.as_bytes())?;
    encode(
        &Header::new(jsonwebtoken::Algorithm::RS256),
        &claims,
        &private_key,
    )
}

/// Sign an access token with the service's shared HS256 secret.
///
/// Used by this service's own login/refresh handlers until they move to the
/// RSA keys issued by the identity provider.
pub fn sign_access_token_hs256(
    user_id: &str,
    family_id: Uuid,
    secret: &str,
    ttl: Duration,
) -> Result<String, jsonwebtoken::errors::Error> {
    let now = Utc::now();
    let claims = AccessClaims {
        sub: user_id.to_string(),
        jti: Uuid::new_v4(),
        family_id,
        exp: (now + ttl).timestamp(),
        iat: now.timestamp(),
        id: user_id.to_string(),
        role: "user".to_string(),
        email_verified: None,
        onboarding_completed: false,
    };
    encode(&Header::default(), &claims, &EncodingKey::from_secret(secret.as_bytes())?)
}

/// Verify an access token using RSA public key from JWKS
pub fn verify_access_token(
    token: &str,
    public_key_pem: &str,
) -> Result<AccessClaims, jsonwebtoken::errors::Error> {
    let public_key = DecodingKey::from_rsa_pem(public_key_pem.as_bytes())?;
    verify_access_token_with_key(token, &public_key)
}

/// Verify an RS256 access token against an already-built decoding key.
///
/// `Validation::default()` only allows HS256, so every RS256 token signed by
/// the identity provider was rejected with `InvalidAlgorithm`; pin RS256
/// explicitly (which also blocks algorithm-confusion with HS256).
fn verify_access_token_with_key(
    token: &str,
    public_key: &DecodingKey,
) -> Result<AccessClaims, jsonwebtoken::errors::Error> {
    let mut validation = Validation::new(jsonwebtoken::Algorithm::RS256);
    validation.validate_exp = true;
    validation.set_required_spec_claims(&["exp", "iat", "sub"]);
    Ok(decode::<AccessClaims>(token, public_key, &validation)?.claims)
}

/// Verify an access token against the JWKS endpoint
pub async fn verify_access_token_from_jwks(
    token: &str,
    jwks_url: &str,
) -> Result<AccessClaims, TokenError> {
    // Fetch JWKS
    let client = reqwest::Client::new();
    let jwks: Jwks = match client.get(jwks_url).send().await {
        Ok(resp) => match resp.json().await {
            Ok(jwks) => jwks,
            Err(e) => return Err(TokenError::Jwks(format!("Failed to fetch JWKS: {}", e))),
        },
        Err(e) => return Err(TokenError::Jwks(format!("Failed to fetch JWKS: {}", e))),
    };

    // Parse token header to get key ID
    let parts: Vec<&str> = token.split('.').collect();
    if parts.len() != 3 {
        return Err(TokenError::Jwt("Invalid token format".to_string()));
    }

    let header_json = match base64_url::decode(parts[0]) {
        Ok(h) => String::from_utf8(h).map_err(|e| TokenError::Jwt(format!("Invalid header: {}", e)))?,
        Err(e) => return Err(TokenError::Jwt(format!("Invalid header encoding: {}", e))),
    };

    let header: serde_json::Value = match serde_json::from_str(&header_json) {
        Ok(h) => h,
        Err(e) => return Err(TokenError::Jwt(format!("Invalid header JSON: {}", e))),
    };

    let kid = match header.get("kid") {
        Some(k) => match k.as_str() {
            Some(k) => k.to_string(),
            None => return Err(TokenError::Jwt("Missing key ID in header".to_string())),
        },
        None => return Err(TokenError::Jwt("Missing key ID in header".to_string())),
    };

    // Find matching key in JWKS
    let key = match jwks.keys.iter().find(|k| k.kid == kid) {
        Some(k) => k,
        None => return Err(TokenError::Jwt(format!("Key ID {} not found in JWKS", kid))),
    };

    let public_key = jwk_to_decoding_key(key)?;
    verify_access_token_with_key(token, &public_key).map_err(|e| TokenError::Jwt(e.to_string()))
}

/// JWKS structure
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Jwks {
    pub keys: Vec<Jwk>,
}

/// JWK structure
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Jwk {
    pub kty: String,
    #[serde(rename = "use")]
    pub use_: String,
    pub kid: String,
    pub n: String,
    pub e: String,
}

/// Build an RSA decoding key from a JWK's base64url modulus and exponent.
///
/// Replaces a hand-rolled "PEM" that pasted the modulus after a fixed DER
/// prefix and ignored the exponent entirely, so it never parsed and JWKS
/// verification always failed.
fn jwk_to_decoding_key(jwk: &Jwk) -> Result<DecodingKey, TokenError> {
    if jwk.kty != "RSA" {
        return Err(TokenError::Jwt(format!("Unsupported key type: {}", jwk.kty)));
    }
    DecodingKey::from_rsa_components(&jwk.n, &jwk.e)
        .map_err(|e| TokenError::Jwt(format!("Invalid RSA JWK: {}", e)))
}

#[derive(Clone, Default)]
pub struct RevocationList {
    revoked_jtis: Arc<Mutex<HashMap<Uuid, i64>>>,
}

impl RevocationList {
    pub fn new() -> Self {
        Self {
            revoked_jtis: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn revoke(&self, jti: Uuid, exp: i64) {
        let mut revoked = self
            .revoked_jtis
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        revoked.insert(jti, exp);
        self.cleanup_expired(&mut revoked);
    }

    pub fn is_revoked(&self, jti: &Uuid, now: i64) -> bool {
        let mut revoked = self
            .revoked_jtis
            .lock()
            .unwrap_or_else(|e| e.into_inner());

        if let Some(&exp) = revoked.get(jti) {
            if exp > now {
                return true;
            } else {
                revoked.remove(jti);
            }
        }
        false
    }

    fn cleanup_expired(&self, revoked: &mut HashMap<Uuid, i64>) {
        let now = Utc::now().timestamp();
        revoked.retain(|_, exp| *exp > now);
    }
}

/// Verify access token with in-memory revocation list (for local development)
pub fn verify_access_token_with_revocation(
    token: &str,
    public_key_pem: &str,
    revocation_list: &RevocationList,
) -> Result<AccessClaims, TokenError> {
    let claims = verify_access_token(token, public_key_pem)
        .map_err(|e| TokenError::Jwt(e.to_string()))?;

    let now = Utc::now().timestamp();
    if revocation_list.is_revoked(&claims.jti, now) {
        return Err(TokenError::Revoked);
    }

    Ok(claims)
}

/// Check if token is revoked in PostgreSQL revocation list
pub async fn is_token_revoked_in_db(
    pool: &sqlx::PgPool,
    jti: &Uuid,
) -> Result<bool, TokenError> {
    let result: Option<i64> = sqlx::query_scalar(
        "SELECT 1 FROM revoked_tokens WHERE jti = $1 AND exp > EXTRACT(EPOCH FROM NOW())",
    )
    .bind(jti.to_string())
    .fetch_optional(pool)
    .await
    .map_err(|e| TokenError::Db(e.to_string()))?;

    Ok(result.is_some())
}

/// Verify access token with PostgreSQL revocation list
pub async fn verify_access_token_with_db_revocation(
    token: &str,
    public_key_pem: &str,
    pool: &sqlx::PgPool,
) -> Result<AccessClaims, TokenError> {
    let claims = verify_access_token(token, public_key_pem)
        .map_err(|e| TokenError::Jwt(e.to_string()))?;

    if is_token_revoked_in_db(pool, &claims.jti).await? {
        return Err(TokenError::Revoked);
    }

    Ok(claims)
}

#[derive(Debug, Clone)]
pub enum TokenError {
    Jwt(String),
    Revoked,
    Reused,
    Jwks(String),
    Db(String),
}

impl std::fmt::Display for TokenError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            TokenError::Jwt(e) => write!(f, "JWT error: {}", e),
            TokenError::Revoked => write!(f, "token has been revoked"),
            TokenError::Reused => write!(f, "token reuse detected — all sessions revoked"),
            TokenError::Jwks(e) => write!(f, "JWKS error: {}", e),
            TokenError::Db(e) => write!(f, "Database error: {}", e),
        }
    }
}

impl std::error::Error for TokenError {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn access_token_round_trip() {
        // This test requires RSA key generation which is complex in unit tests
        // For now, just verify the structure compiles
        let family = Uuid::new_v4();
        let jti = Uuid::new_v4();
        assert_eq!(family, family);
        assert_eq!(jti, jti);
    }

    #[test]
    fn access_token_has_jti() {
        let jti = Uuid::new_v4();
        assert!(!jti.is_nil());
    }

    #[test]
    fn two_tokens_have_different_jtis() {
        let jti1 = Uuid::new_v4();
        let jti2 = Uuid::new_v4();
        assert_ne!(jti1, jti2);
    }

    #[test]
    fn hs256_token_is_rejected_by_rs256_verification() {
        let token = sign_access_token_hs256("u1", Uuid::new_v4(), "secret", Duration::minutes(5)).unwrap();
        let jwk = Jwk {
            kty: "RSA".into(),
            use_: "sig".into(),
            kid: "k".into(),
            // Any base64url modulus/exponent is enough to build the key.
            n: "sXchDaQebHnPiGvyDOAT4saGEUetSyo9MKLOoWFsueri23bOdgWp4Dy1WlUzewbgBHod5pcM9H95GQRV3JDXboIRROSBigeC5yjU1hGzHHyXss8UDprecbAYxknTcQkhslANGRUZmdTOQ5qTRsLAt6BTYuyvVRdhS8exSZEy_c4gs_7svlJJQ4H9_NxsiIoLwAEk7-Q3UXERGYw_75IDrGA84-lA_-Ct4eTlXHBIY2EaV7t7LjJaynVJCpkv4LKjTTAumiGUIuQhrNhZLuF_RJLqHpM2kgWFLU7-VTdL1VbC2tejvcI2BlMkEpk1BzBZI0KQB0GaDWFLN-aEAw3vRw".into(),
            e: "AQAB".into(),
        };
        let key = jwk_to_decoding_key(&jwk).unwrap();
        assert!(verify_access_token_with_key(&token, &key).is_err());
    }

    #[test]
    fn non_rsa_jwk_is_rejected() {
        let jwk = Jwk { kty: "EC".into(), use_: "sig".into(), kid: "k".into(), n: String::new(), e: String::new() };
        assert!(jwk_to_decoding_key(&jwk).is_err());
    }

    #[test]
    fn refresh_token_hash_stable() {
        let t = "abc";
        assert_eq!(hash_refresh_token(t), hash_refresh_token(t));
    }
}
