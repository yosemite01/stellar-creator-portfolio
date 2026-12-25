//! Per-user delivery preferences backed by the Prisma-owned
//! `NotificationPreference` table (#1758). The Next.js dispatcher reads the
//! same row, so both delivery paths honour one setting.

use crate::models::UserNotificationPreferences;
use sqlx::postgres::{PgPool, PgPoolOptions};

#[derive(sqlx::FromRow)]
struct PreferenceRow {
    #[sqlx(rename = "emailBountyAlerts")]
    email_bounty_alerts: bool,
    #[sqlx(rename = "emailApplicationUpdates")]
    email_application_updates: bool,
    #[sqlx(rename = "emailMessages")]
    email_messages: bool,
    #[sqlx(rename = "pushEnabled")]
    push_enabled: bool,
    #[sqlx(rename = "smsEnabled")]
    sms_enabled: bool,
    #[sqlx(rename = "quietHoursStart")]
    quiet_hours_start: Option<i32>,
    #[sqlx(rename = "quietHoursEnd")]
    quiet_hours_end: Option<i32>,
}

fn hour(v: Option<i32>) -> Option<u32> {
    v.and_then(|h| u32::try_from(h).ok()).filter(|h| *h < 24)
}

impl PreferenceRow {
    fn into_preferences(self, user_id: &str) -> UserNotificationPreferences {
        UserNotificationPreferences {
            user_id: user_id.to_string(),
            // Same rule as the Next.js push route: email is on if any
            // transactional email category is on.
            email_enabled: self.email_bounty_alerts
                || self.email_application_updates
                || self.email_messages,
            sms_enabled: self.sms_enabled,
            push_enabled: self.push_enabled,
            quiet_hours_start: hour(self.quiet_hours_start),
            quiet_hours_end: hour(self.quiet_hours_end),
        }
    }
}

/// Reads preferences from Postgres. Without `DATABASE_URL` (local runs,
/// tests) every lookup returns `None`, which means "use defaults".
#[derive(Clone)]
pub struct PreferenceStore {
    pool: Option<PgPool>,
}

impl PreferenceStore {
    pub fn from_env() -> Self {
        let pool = std::env::var("DATABASE_URL")
            .ok()
            .filter(|u| !u.is_empty())
            .and_then(|url| match PgPoolOptions::new().max_connections(5).connect_lazy(&url) {
                Ok(pool) => Some(pool),
                Err(e) => {
                    tracing::warn!("Invalid DATABASE_URL, notification preferences disabled: {e}");
                    None
                }
            });
        Self { pool }
    }

    /// The user's saved preferences, or `None` if they never saved any (or
    /// the lookup failed; delivery then falls back to the defaults).
    pub async fn for_user(&self, user_id: &str) -> Option<UserNotificationPreferences> {
        let pool = self.pool.as_ref()?;
        let row = sqlx::query_as::<_, PreferenceRow>(
            r#"SELECT "emailBountyAlerts", "emailApplicationUpdates", "emailMessages",
                      "pushEnabled", "smsEnabled", "quietHoursStart", "quietHoursEnd"
               FROM "NotificationPreference" WHERE "userId" = $1"#,
        )
        .bind(user_id)
        .fetch_optional(pool)
        .await;
        match row {
            Ok(row) => row.map(|r| r.into_preferences(user_id)),
            Err(e) => {
                tracing::warn!("Failed to load notification preferences for {user_id}: {e}");
                None
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row() -> PreferenceRow {
        PreferenceRow {
            email_bounty_alerts: false,
            email_application_updates: false,
            email_messages: true,
            push_enabled: false,
            sms_enabled: true,
            quiet_hours_start: Some(22),
            quiet_hours_end: Some(7),
        }
    }

    #[test]
    fn maps_row_to_channel_switches() {
        let p = row().into_preferences("u1");
        assert!(p.email_enabled);
        assert!(!p.push_enabled);
        assert!(p.sms_enabled);
        assert_eq!((p.quiet_hours_start, p.quiet_hours_end), (Some(22), Some(7)));
    }

    #[test]
    fn email_off_when_every_email_category_is_off() {
        let mut r = row();
        r.email_messages = false;
        assert!(!r.into_preferences("u1").email_enabled);
    }

    #[test]
    fn out_of_range_hours_are_ignored() {
        let mut r = row();
        r.quiet_hours_start = Some(25);
        assert_eq!(r.into_preferences("u1").quiet_hours_start, None);
    }

    #[test]
    fn overnight_quiet_hours_wrap() {
        let p = row().into_preferences("u1");
        assert!(p.in_quiet_hours(23));
        assert!(p.in_quiet_hours(3));
        assert!(!p.in_quiet_hours(7));
        assert!(!p.in_quiet_hours(12));
    }

    #[tokio::test]
    async fn without_database_every_lookup_uses_defaults() {
        let store = PreferenceStore { pool: None };
        assert!(store.for_user("u1").await.is_none());
    }
}
