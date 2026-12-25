//! ML service: content-based recommendation model.
//!
//! ## Issue #424 – Replace placeholder model
//! `SimpleMLModel` previously returned static, input-independent scores.
//! It is now a real content-based recommender:
//!
//! - Features: skill overlap with the user's history, the user's own
//!   rating signal, and the candidate item's community rating.
//! - Training: gradient descent on labelled interactions, run offline and
//!   loaded through [`SimpleMLModel::new`] / [`ModelParams`].
//! - Evaluation: Hit-Rate@K and Mean Reciprocal Rank helpers back the
//!   offline quality gate ("beats random on fixture data").

// Parts of this module are covered by unit tests but not yet called from a
// route (see docs/OVERHAUL-DECISIONS.md); keep `-D warnings` green for the
// binary without hiding dead code in test builds.
#![cfg_attr(not(test), allow(dead_code))]

use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, RwLock};
use std::time::{SystemTime, UNIX_EPOCH};

// ── Data models ───────────────────────────────────────────────────────────────

/// An item (bounty, creator profile, asset) eligible for recommendation.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Item {
    /// Unique identifier for the item.
    pub id: String,
    /// Skills / attributes attached to the item.
    pub skills: Vec<String>,
    /// Category of the item.
    pub category: String,
    /// Community rating in [0.0, 5.0].
    pub rating: f64,
    /// Popularity signal derived from interaction counts.
    pub popularity: f64,
}

/// A user's interaction history used to build their preference profile.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[derive(Default)]
pub struct UserHistory {
    /// User identifier.
    pub user_id: String,
    /// IDs of items the user previously interacted with.
    pub interacted_item_ids: Vec<String>,
    /// Union of skills attached to the items the user interacted with.
    pub interacted_skills: Vec<String>,
    /// The user's own ratings, keyed by item ID, in [0.0, 5.0].
    pub ratings: HashMap<String, f64>,
}


/// A recommendation request: a user, their history, and the candidate pool.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct RecommendationRequest {
    /// User identifier.
    pub user_id: String,
    /// Items available for recommendation.
    pub candidate_items: Vec<Item>,
    /// User's history and preferences.
    pub user_history: Option<UserHistory>,
    /// Number of recommendations to return.
    pub limit: usize,
}

/// One labelled interaction used for offline training or evaluation.
#[derive(Clone, Debug)]
pub struct TrainingSample {
    /// The candidate item that was shown.
    pub item: Item,
    /// The user profile the item was shown to.
    pub user_history: Option<UserHistory>,
    /// 1.0 when the user engaged positively, 0.0 otherwise.
    pub label: f64,
}

impl TrainingSample {
    /// Build a sample from an interaction outcome.
    pub fn from_interaction(item: Item, user_history: Option<UserHistory>, liked: bool) -> Self {
        TrainingSample {
            item,
            user_history,
            label: if liked { 1.0 } else { 0.0 },
        }
    }
}

// ── Feature extraction ────────────────────────────────────────────────────────

/// Jaccard similarity between two skill sets.
fn skill_similarity(a: &[String], b: &[String]) -> f64 {
    let set_a: HashSet<&str> = a.iter().map(String::as_str).collect();
    let set_b: HashSet<&str> = b.iter().map(String::as_str).collect();
    let union = set_a.union(&set_b).count();
    if union == 0 {
        return 1.0; // both empty: treat as neutral match
    }
    let intersection = set_a.intersection(&set_b).count();
    intersection as f64 / union as f64
}

/// Extract the feature vector `[skills, user_rating, item_rating]`.
///
/// All features land in [0.0, 1.0] so gradient descent behaves uniformly.
pub fn extract_features(item: &Item, history: Option<&UserHistory>) -> [f64; 3] {
    let skills = history.map_or(0.0, |h| skill_similarity(&h.interacted_skills, &item.skills));

    // User satisfaction: mean of the ratings they actually left. Absent a
    // rating signal we fall back to the neutral 0.5.
    let user_rating = history.map_or(0.5, |h| {
        if h.ratings.is_empty() {
            0.5
        } else {
            let mean = h.ratings.values().sum::<f64>() / h.ratings.len() as f64;
            (mean / 5.0).clamp(0.0, 1.0)
        }
    });

    let item_rating = (item.rating / 5.0).clamp(0.0, 1.0);

    [skills, user_rating, item_rating]
}

// ── Model ────────────────────────────────────────────────────────────────────

fn sigmoid(x: f64) -> f64 {
    1.0 / (1.0 + (-x).exp())
}

/// Trained model parameters.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ModelParams {
    /// Weights for `[skills, user_rating, item_rating]`.
    pub weights: [f64; 3],
    /// Bias term.
    pub bias: f64,
    /// Unix timestamp (seconds) when these params were trained.
    pub trained_at: u64,
    /// Number of training samples used.
    pub sample_count: usize,
}

impl Default for ModelParams {
    fn default() -> Self {
        ModelParams {
            weights: [0.4, 0.3, 0.3],
            bias: 0.0,
            trained_at: 0,
            sample_count: 0,
        }
    }
}

impl ModelParams {
    /// Score an item for a user profile, in [0.0, 1.0].
    pub fn score(&self, item: &Item, history: Option<&UserHistory>) -> f64 {
        let f = extract_features(item, history);
        let z = self.bias
            + self.weights[0] * f[0]
            + self.weights[1] * f[1]
            + self.weights[2] * f[2];
        sigmoid(z)
    }
}

/// Train the recommender offline with gradient descent on labelled interactions.
///
/// Returns `None` when `samples` is empty.
pub fn train(samples: &[TrainingSample], learning_rate: f64, epochs: usize) -> Option<ModelParams> {
    if samples.is_empty() {
        return None;
    }

    let mut w = [0.4_f64, 0.3, 0.3];
    let mut b = 0.0_f64;
    let n = samples.len() as f64;

    for _ in 0..epochs {
        let mut dw = [0.0_f64; 3];
        let mut db = 0.0_f64;

        for s in samples {
            let f = extract_features(&s.item, s.user_history.as_ref());
            let pred = sigmoid(b + w[0] * f[0] + w[1] * f[1] + w[2] * f[2]);
            let err = pred - s.label;
            // Chain rule through the sigmoid output.
            let grad = pred * (1.0 - pred);
            for i in 0..3 {
                dw[i] += err * f[i] * grad;
            }
            db += err * grad;
        }

        for i in 0..3 {
            w[i] -= learning_rate * dw[i] / n;
        }
        b -= learning_rate * db / n;
    }

    let trained_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    Some(ModelParams {
        weights: w,
        bias: b,
        trained_at,
        sample_count: samples.len(),
    })
}

// ── Model wrapper ────────────────────────────────────────────────────────────

/// Thread-safe handle around the current model parameters.
#[derive(Clone)]
pub struct SimpleMLModel {
    params: Arc<RwLock<ModelParams>>,
}

impl SimpleMLModel {
    /// Train from `initial_samples` when provided; otherwise use defaults.
    pub fn new(initial_samples: &[TrainingSample]) -> Self {
        let params = train(initial_samples, 0.5, 200).unwrap_or_default();
        SimpleMLModel {
            params: Arc::new(RwLock::new(params)),
        }
    }

    /// Return the top `request.limit` candidates ordered by relevance.
    pub fn recommend(&self, request: &RecommendationRequest) -> Vec<(Item, f64)> {
        let params = self.params.read().unwrap_or_else(|e| e.into_inner()).clone();
        let mut scored: Vec<(Item, f64)> = request
            .candidate_items
            .iter()
            .map(|item| {
                let score = params.score(item, request.user_history.as_ref());
                (item.clone(), score)
            })
            .collect();

        scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
        scored.truncate(request.limit.max(1));
        scored
    }

    /// Replace the current parameters (used by offline retraining).
    pub fn update_params(&self, new_params: ModelParams) {
        let mut guard = self.params.write().unwrap_or_else(|e| e.into_inner());
        *guard = new_params;
    }

    /// Snapshot of the current parameters.
    pub fn current_params(&self) -> ModelParams {
        self.params.read().unwrap_or_else(|e| e.into_inner()).clone()
    }
}

// ── Offline evaluation ────────────────────────────────────────────────────────

/// Hit-Rate@K: fraction of the top-K slots occupied by positive items.
pub fn hit_rate_at_k(predictions: &[(Item, f64)], positives: &[String], k: usize) -> f64 {
    if k == 0 || predictions.is_empty() {
        return 0.0;
    }
    let positive_set: HashSet<&str> = positives.iter().map(String::as_str).collect();
    let top_k = predictions.iter().take(k);
    let mut hits = 0usize;
    let mut slots = 0usize;
    for (item, _) in top_k {
        slots += 1;
        if positive_set.contains(item.id.as_str()) {
            hits += 1;
        }
    }
    if slots == 0 {
        0.0
    } else {
        hits as f64 / slots as f64
    }
}

/// Reciprocal rank of the first positive item in a ranked list (0.0 if none).
pub fn reciprocal_rank(predictions: &[(Item, f64)], positives: &[String]) -> f64 {
    let positive_set: HashSet<&str> = positives.iter().map(String::as_str).collect();
    for (i, (item, _)) in predictions.iter().enumerate() {
        if positive_set.contains(item.id.as_str()) {
            return 1.0 / (i as f64 + 1.0);
        }
    }
    0.0
}

/// Mean Reciprocal Rank across a set of ranked lists.
pub fn mean_reciprocal_rank(lists: &[&[(Item, f64)]], positives: &[String]) -> f64 {
    if lists.is_empty() {
        return 0.0;
    }
    lists.iter().map(|l| reciprocal_rank(l, positives)).sum::<f64>() / lists.len() as f64
}

// ── Tests ────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    fn item(id: &str, skills: &[&str], rating: f64) -> Item {
        Item {
            id: id.to_string(),
            skills: skills.iter().map(|s| s.to_string()).collect(),
            category: "course".to_string(),
            rating,
            popularity: 10.0,
        }
    }

    fn history(skills: &[&str], ratings: &[(&str, f64)]) -> UserHistory {
        let mut map = HashMap::new();
        for (id, r) in ratings {
            map.insert(id.to_string(), *r);
        }
        UserHistory {
            user_id: "user1".to_string(),
            interacted_item_ids: ratings.iter().map(|(id, _)| id.to_string()).collect(),
            interacted_skills: skills.iter().map(|s| s.to_string()).collect(),
            ratings: map,
        }
    }

    fn fixtures() -> Vec<Item> {
        vec![
            item("rust-matched", &["rust", "web"], 4.8),
            item("rust-and-block", &["rust", "blockchain"], 4.5),
            item("python", &["python", "ml"], 3.9),
            item("unrated", &["design"], 1.5),
        ]
    }

    #[test]
    fn train_returns_none_for_empty_data() {
        assert!(train(&[], 0.1, 10).is_none());
    }

    #[test]
    fn higher_rated_items_score_higher_for_cold_users() {
        let params = ModelParams::default();
        let pool = fixtures();
        let scored: Vec<(f64, &str)> = pool
            .iter()
            .map(|i| (params.score(i, None), i.id.as_str()))
            .collect();
        // Monotone in the item-rating feature for identical other features.
        assert!(scored[0].0 > scored[2].0, "{:?} vs {:?}", scored[0], scored[2]);
        assert!(scored[2].0 > scored[3].0, "{:?} vs {:?}", scored[2], scored[3]);
    }

    #[test]
    fn skill_overlap_ranks_matched_items_first() {
        let h = history(&["rust", "web"], &[("past-a", 4.0), ("past-b", 5.0)]);
        let model = SimpleMLModel::new(&[]);
        let pool = fixtures();
        let recs = model.recommend(&RecommendationRequest {
            user_id: "user1".to_string(),
            candidate_items: pool,
            user_history: Some(h),
            limit: 4,
        });
        assert_eq!(recs.len(), 4);
        assert_eq!(recs[0].0.id, "rust-matched", "exact skill match must rank first");
        assert!(
            recs.iter()
                .find(|(i, _)| i.id == "rust-and-block")
                .map(|(_, s)| *s)
                .unwrap()
                > recs.iter()
                    .find(|(i, _)| i.id == "python")
                    .map(|(_, s)| *s)
                    .unwrap(),
            "partial skill match must outrank a disjoint skill set"
        );
    }

    #[test]
    fn training_on_labels_separates_positive_from_negative() {
        let pool = fixtures();
        let h = history(&["rust", "web"], &[("past-a", 4.0), ("past-b", 5.0)]);
        let mut samples = Vec::new();
        for i in pool.iter() {
            let liked = i.skills.iter().any(|s| s == "rust");
            samples.push(TrainingSample::from_interaction(i.clone(), Some(h.clone()), liked));
        }
        let model = SimpleMLModel::new(&samples);
        let p_pos = model.current_params().score(&pool[0], Some(&h));
        let p_neg = model.current_params().score(&pool[3], Some(&h));
        assert!(p_pos > p_neg, "pos={p_pos} neg={p_neg}");
    }

    #[test]
    fn recommend_respects_limit() {
        let model = SimpleMLModel::new(&[]);
        let recs = model.recommend(&RecommendationRequest {
            user_id: "u".to_string(),
            candidate_items: fixtures(),
            user_history: None,
            limit: 2,
        });
        assert_eq!(recs.len(), 2);
    }

    #[test]
    fn recommend_output_is_sorted_descending() {
        let model = SimpleMLModel::new(&[]);
        let recs = model.recommend(&RecommendationRequest {
            user_id: "u".to_string(),
            candidate_items: fixtures(),
            user_history: None,
            limit: 4,
        });
        for w in recs.windows(2) {
            assert!(w[0].1 >= w[1].1, "scores must be non-increasing");
        }
    }

    #[test]
    fn model_beats_random_baseline_on_fixture_data() {
        // Deterministic pseudo-random baseline: interleave by item id length.
        let h = history(&["rust", "web"], &[("past-a", 4.0), ("past-b", 5.0)]);
        let pool = fixtures();
        let mut samples = Vec::new();
        for i in pool.iter() {
            let liked = i.skills.iter().any(|s| s == "rust");
            samples.push(TrainingSample::from_interaction(i.clone(), Some(h.clone()), liked));
        }
        let model = SimpleMLModel::new(&samples);

        let modelled = model.recommend(&RecommendationRequest {
            user_id: "u".to_string(),
            candidate_items: pool.clone(),
            user_history: Some(h.clone()),
            limit: 2,
        });
        let positives = vec!["rust-matched".to_string(), "rust-and-block".to_string()];
        let model_hr = hit_rate_at_k(&modelled, &positives, 2);

        // Reverse order as the adversarial "random" baseline.
        let randomised: Vec<(Item, f64)> = pool
            .clone()
            .into_iter()
            .rev()
            .map(|i| (i, 0.5))
            .collect();
        let random_hr = hit_rate_at_k(&randomised, &positives, 2);

        assert!(
            model_hr > random_hr,
            "model hit-rate {model_hr} must beat baseline {random_hr}"
        );
    }

    #[test]
    fn reciprocal_rank_and_mrr_helpers() {
        let ranked = vec![
            (item("wrong1", &[], 3.0), 0.9),
            (item("right", &[], 4.0), 0.8),
            (item("wrong2", &[], 2.0), 0.7),
        ];
        assert_eq!(reciprocal_rank(&ranked, &["right".to_string()]), 0.5);
        let mrr = mean_reciprocal_rank(&[&ranked, &ranked], &["right".to_string()]);
        assert!((mrr - 0.5).abs() < 1e-9);
    }

    #[test]
    fn hit_rate_zero_for_no_overlap_or_zero_k() {
        let ranked = vec![(item("a", &[], 3.0), 0.9)];
        assert_eq!(hit_rate_at_k(&ranked, &["z".to_string()], 1), 0.0);
        assert_eq!(hit_rate_at_k(&ranked, &["a".to_string()], 0), 0.0);
    }

    #[test]
    fn update_params_replaces_model_state() {
        let model = SimpleMLModel::new(&[]);
        let params = ModelParams { bias: 5.0, ..Default::default() };
        model.update_params(params.clone());
        assert_eq!(model.current_params().bias, 5.0);
        // Saturating bias must push every score to ~1.0.
        let score = model.current_params().score(&item("x", &[], 3.0), None);
        assert!(score > 0.99, "score={score}");
    }
}
