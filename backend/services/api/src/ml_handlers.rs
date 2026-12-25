//! HTTP handlers that expose ML recommendations and real-time updates.
//!
//! ## Issue #424 – Content-based recommendations
//! This module provides recommendation endpoints using the trained ML model.
//! Recommendations are based on:
//! - Content features (skills, category, rating)
//! - User history and preferences
//! - Popularity signals

use actix_web::{web, HttpResponse};
use serde::{Deserialize, Serialize};
use std::sync::Arc;

use crate::ml::{Item, RecommendationRequest, SimpleMLModel};

// ── Shared state ──────────────────────────────────────────────────────────────

/// Application state injected via `web::Data`.
pub struct MlAppState {
    pub model: Arc<SimpleMLModel>,
}

// ── Request / response types ──────────────────────────────────────────────────

/// Query parameters for the recommendation endpoint.
#[derive(Debug, Deserialize)]
pub struct RecommendationQuery {
    /// User identifier for personalization.
    pub user_id: String,
    /// Number of recommendations to return.
    pub limit: Option<usize>,
    /// Optional categories to filter by.
    pub category: Option<String>,
}

/// Single recommendation response.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecommendationResponse {
    /// Recommended item ID.
    pub item_id: String,
    /// Item name/title.
    pub title: String,
    /// Item category.
    pub category: String,
    /// Average user rating [0.0, 5.0].
    pub rating: f64,
    /// Popularity score.
    pub popularity: f64,
    /// ML-derived relevance score [0.0, 1.0].
    pub relevance_score: f64,
}

/// Batch recommendation response.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecommendationsResponse {
    /// User ID for which recommendations were generated.
    pub user_id: String,
    /// List of recommended items.
    pub recommendations: Vec<RecommendationResponse>,
    /// Timestamp when recommendations were generated.
    pub generated_at: u64,
}

// ── Helpers ───────────────────────────────────────────────────────────────────

fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

// ── Handlers ──────────────────────────────────────────────────────────────────

/// `GET /api/v1/recommendations`
///
/// Returns personalized item recommendations based on ML model predictions.
pub async fn get_recommendations(
    query: web::Query<RecommendationQuery>,
    state: web::Data<MlAppState>,
) -> HttpResponse {
    let user_id = query.user_id.clone();
    let limit = query.limit.unwrap_or(10);
    
    // In a real system, fetch candidate items from database
    // For now, provide placeholder data that would come from storage
    let candidate_items = fetch_candidate_items();
    
    // Apply category filter if specified
    let candidate_items = if let Some(ref category) = query.category {
        candidate_items
            .into_iter()
            .filter(|item| item.category == *category)
            .collect()
    } else {
        candidate_items
    };
    
    let request = RecommendationRequest {
        user_id,
        candidate_items,
        user_history: None, // Would be fetched from database
        limit,
    };
    
    let recommendations = state.model.recommend(&request);
    
    let response = RecommendationsResponse {
        user_id: query.user_id.clone(),
        recommendations: recommendations
            .into_iter()
            .map(|(item, score)| RecommendationResponse {
                title: item.id.clone(), // In real system, fetch title from item metadata
                item_id: item.id,
                category: item.category,
                rating: item.rating,
                popularity: item.popularity,
                relevance_score: (score * 10_000.0).round() / 10_000.0,
            })
            .collect(),
        generated_at: now_secs(),
    };
    
    HttpResponse::Ok().json(response)
}

/// Fetch candidate items for recommendation.
/// In production, this would query the database.
fn fetch_candidate_items() -> Vec<Item> {
    vec![
        Item {
            id: "asset_001".to_string(),
            skills: vec!["rust".to_string(), "web".to_string()],
            category: "course".to_string(),
            rating: 4.8,
            popularity: 250.0,
        },
        Item {
            id: "asset_002".to_string(),
            skills: vec!["python".to_string(), "ml".to_string()],
            category: "course".to_string(),
            rating: 4.2,
            popularity: 180.0,
        },
        Item {
            id: "asset_003".to_string(),
            skills: vec!["solidity".to_string(), "blockchain".to_string()],
            category: "course".to_string(),
            rating: 4.5,
            popularity: 200.0,
        },
        Item {
            id: "asset_004".to_string(),
            skills: vec!["rust".to_string(), "blockchain".to_string()],
            category: "course".to_string(),
            rating: 4.7,
            popularity: 220.0,
        },
        Item {
            id: "asset_005".to_string(),
            skills: vec!["go".to_string(), "backend".to_string()],
            category: "course".to_string(),
            rating: 4.0,
            popularity: 150.0,
        },
    ]
}

// ── Tests ─────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use actix_web::{test as awtest, App};

    fn make_state() -> web::Data<MlAppState> {
        let items = fetch_candidate_items();
        let samples = items.iter()
            .map(|item| crate::ml::TrainingSample::from_interaction(item.clone(), None, true))
            .collect::<Vec<_>>();
        
        web::Data::new(MlAppState {
            model: Arc::new(SimpleMLModel::new(&samples)),
        })
    }

    #[actix_web::test]
    async fn recommendations_endpoint_returns_data() {
        let state = make_state();
        let app = awtest::init_service(
            App::new()
                .app_data(state)
                .route("/api/v1/recommendations", web::get().to(get_recommendations)),
        )
        .await;

        let req = awtest::TestRequest::get()
            .uri("/api/v1/recommendations?user_id=test_user")
            .to_request();
        let resp = awtest::call_service(&app, req).await;
        assert_eq!(resp.status(), actix_web::http::StatusCode::OK);

        let body = awtest::read_body(resp).await;
        let json: serde_json::Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(json["userId"], "test_user");
        assert!(json["recommendations"].is_array());
        assert!(!json["recommendations"].as_array().unwrap().is_empty());
    }

    #[actix_web::test]
    async fn recommendations_respects_limit() {
        let state = make_state();
        let app = awtest::init_service(
            App::new()
                .app_data(state)
                .route("/api/v1/recommendations", web::get().to(get_recommendations)),
        )
        .await;

        let req = awtest::TestRequest::get()
            .uri("/api/v1/recommendations?user_id=test_user&limit=2")
            .to_request();
        let resp = awtest::call_service(&app, req).await;
        let body = awtest::read_body(resp).await;
        let json: serde_json::Value = serde_json::from_slice(&body).unwrap();
        
        assert!(json["recommendations"].as_array().unwrap().len() <= 2);
    }

    #[actix_web::test]
    async fn recommendations_sort_by_relevance() {
        let state = make_state();
        let app = awtest::init_service(
            App::new()
                .app_data(state)
                .route("/api/v1/recommendations", web::get().to(get_recommendations)),
        )
        .await;

        let req = awtest::TestRequest::get()
            .uri("/api/v1/recommendations?user_id=test_user")
            .to_request();
        let resp = awtest::call_service(&app, req).await;
        let body = awtest::read_body(resp).await;
        let json: serde_json::Value = serde_json::from_slice(&body).unwrap();
        
        let recs = json["recommendations"].as_array().unwrap();
        for i in 0..recs.len() - 1 {
            let score_i = recs[i]["relevanceScore"].as_f64().unwrap();
            let score_j = recs[i + 1]["relevanceScore"].as_f64().unwrap();
            assert!(
                score_i >= score_j,
                "Recommendations should be sorted by relevance score"
            );
        }
    }
}
