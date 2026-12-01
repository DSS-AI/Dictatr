//! ChatGPT-Abo als LLM-Anbieter (Geräte-Anmeldung, Codex-Backend).

pub const CLIENT_ID: &str = "app_EMoamEEZ73f0CkXaXp7hrann";
pub const CLIENT_VERSION: &str = "9.0.0";
pub const VERIFY_URL: &str = "https://auth.openai.com/codex/device";
pub const REDIRECT_URI: &str = "https://auth.openai.com/deviceauth/callback";

/// Basis-URLs; in Tests auf einen Mock-Server umbiegbar.
#[derive(Debug, Clone)]
pub struct Endpoints {
    pub auth_base: String,
    pub api_base: String,
}

impl Default for Endpoints {
    fn default() -> Self {
        Self {
            auth_base: "https://auth.openai.com".to_string(),
            api_base: "https://chatgpt.com/backend-api/codex".to_string(),
        }
    }
}

pub mod auth;
pub mod store;

pub use auth::{account_id_from_jwt, email_from_jwt, refresh, TokenSet};
pub use store::{AboStore, KeyringAboStore, MemoryAboStore, StoredLogin};

use crate::error::{AppError, Result};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

/// Erneuern, sobald weniger als fünf Minuten Restlaufzeit bleiben.
const REFRESH_MARGIN: Duration = Duration::from_secs(300);

/// Zugriffstoken im Speicher, dazu das zuletzt gültige Refresh-Token.
struct CachedToken {
    access_token: String,
    account_id: String,
    refresh_token: String,
    expires_at: Instant,
}

pub struct ChatgptAboProvider {
    ep: Endpoints,
    store: Arc<dyn AboStore>,
    client: reqwest::Client,
    cache: Mutex<Option<CachedToken>>,
}

impl ChatgptAboProvider {
    pub fn new(ep: Endpoints, store: Arc<dyn AboStore>) -> Self {
        Self { ep, store, client: reqwest::Client::new(), cache: Mutex::new(None) }
    }

    /// Liefert (Zugriffstoken, Konto-ID) und erneuert bei Bedarf.
    ///
    /// Der Cache-Lock wird über die ganze Erneuerung gehalten: Zwei gleichzeitige
    /// Aufrufe dürfen nie beide mit demselben Refresh-Token erneuern, sonst verbrennt
    /// der zweite das schon rotierte Token und meldet das Abo ab.
    pub async fn access(&self) -> Result<(String, String)> {
        let mut cache = self.cache.lock().await;
        if let Some(c) = cache.as_ref() {
            if c.expires_at.saturating_duration_since(Instant::now()) > REFRESH_MARGIN {
                return Ok((c.access_token.clone(), c.account_id.clone()));
            }
        }

        // Das Refresh-Token im Speicher hat Vorrang: Ist das Schreiben in den Keyring
        // einmal gescheitert, steht dort noch ein bereits verbrauchtes Token.
        let current = match cache.as_ref() {
            Some(c) => StoredLogin { refresh_token: c.refresh_token.clone(), account_id: c.account_id.clone() },
            None => self
                .store
                .load()
                .ok_or_else(|| AppError::AboLoggedOut("nicht angemeldet".into()))?,
        };

        let ts = match refresh(&self.client, &self.ep, &current.refresh_token).await {
            Ok(ts) => ts,
            Err(AppError::AboLoggedOut(msg)) => {
                self.store.delete();
                *cache = None;
                return Err(AppError::AboLoggedOut(msg));
            }
            Err(e) => return Err(e),
        };

        let account_id = account_id_from_jwt(&ts.access_token).unwrap_or(current.account_id.clone());
        // Nur ersetzen, wenn wirklich ein neues Refresh-Token kam.
        let refresh_token = ts.refresh_token.unwrap_or(current.refresh_token.clone());
        let next = StoredLogin { refresh_token, account_id };
        if next != current {
            if let Err(e) = self.store.save(&next) {
                // Zugriff funktioniert trotzdem; das neue Token bleibt im Speicher und
                // wird bei der nächsten Erneuerung verwendet und erneut gespeichert.
                eprintln!("[chatgpt_abo] Anmeldung konnte nicht gespeichert werden: {e}");
            }
        }

        let token = CachedToken {
            access_token: ts.access_token,
            account_id: next.account_id,
            refresh_token: next.refresh_token,
            expires_at: Instant::now() + Duration::from_secs(ts.expires_in_secs),
        };
        let out = (token.access_token.clone(), token.account_id.clone());
        *cache = Some(token);
        Ok(out)
    }

    /// Nach der Anmeldung (Task 3): frische Token direkt in den Cache legen.
    /// Speichert nicht im `AboStore`, das übernimmt der Aufrufer.
    pub(crate) async fn set_cached(&self, access_token: String, refresh_token: String, account_id: String, expires_in_secs: u64) {
        *self.cache.lock().await = Some(CachedToken {
            access_token,
            account_id,
            refresh_token,
            expires_at: Instant::now() + Duration::from_secs(expires_in_secs),
        });
    }

    /// Erzwingt beim nächsten `access()` eine Erneuerung (z. B. nach HTTP 401 vom Modell).
    /// Das Refresh-Token im Speicher bleibt erhalten.
    pub(crate) async fn invalidate(&self) {
        if let Some(c) = self.cache.lock().await.as_mut() {
            c.expires_at = Instant::now();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::auth::tests::make_jwt;
    use super::*;
    use wiremock::matchers::{body_json, method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    fn login(rt: &str) -> StoredLogin {
        StoredLogin { refresh_token: rt.into(), account_id: "acc-alt".into() }
    }

    fn jwt(account: &str) -> String {
        make_jwt(serde_json::json!({
            "https://api.openai.com/auth": { "chatgpt_account_id": account }
        }))
    }

    fn setup(server: &MockServer, store: Arc<MemoryAboStore>) -> ChatgptAboProvider {
        let ep = Endpoints { auth_base: server.uri(), api_base: server.uri() };
        ChatgptAboProvider::new(ep, store)
    }

    async fn mock_token(server: &MockServer, rt_in: &str, resp: ResponseTemplate, times: u64) {
        Mock::given(method("POST"))
            .and(path("/oauth/token"))
            .and(body_json(serde_json::json!({
                "grant_type": "refresh_token",
                "refresh_token": rt_in,
                "client_id": CLIENT_ID,
            })))
            .respond_with(resp)
            .expect(times)
            .mount(server)
            .await;
    }

    fn ok_body(access: &str, rt: Option<&str>, expires_in: u64) -> ResponseTemplate {
        let mut b = serde_json::json!({ "access_token": access, "expires_in": expires_in });
        if let Some(rt) = rt {
            b["refresh_token"] = serde_json::json!(rt);
        }
        ResponseTemplate::new(200).set_body_json(b)
    }

    #[tokio::test]
    async fn access_without_login_is_logged_out() {
        let server = MockServer::start().await;
        let store = Arc::new(MemoryAboStore::default());
        let p = setup(&server, store);
        assert!(matches!(p.access().await, Err(AppError::AboLoggedOut(_))));
    }

    #[tokio::test]
    async fn refresh_rotates_and_persists() {
        let server = MockServer::start().await;
        let access = jwt("acc-neu");
        mock_token(&server, "rt-alt", ok_body(&access, Some("rt-neu"), 3600), 1).await;
        let store = Arc::new(MemoryAboStore::with(login("rt-alt")));
        let p = setup(&server, store.clone());

        let (tok, acc) = p.access().await.unwrap();
        assert_eq!(tok, access);
        assert_eq!(acc, "acc-neu");
        assert_eq!(store.load(), Some(StoredLogin { refresh_token: "rt-neu".into(), account_id: "acc-neu".into() }));
    }

    #[tokio::test]
    async fn refresh_without_new_token_keeps_old() {
        let server = MockServer::start().await;
        mock_token(&server, "rt-alt", ok_body(&jwt("acc-alt"), None, 3600), 1).await;
        let store = Arc::new(MemoryAboStore::with(login("rt-alt")));
        let p = setup(&server, store.clone());

        p.access().await.unwrap();
        assert_eq!(store.load().unwrap().refresh_token, "rt-alt");
    }

    async fn assert_logged_out(status: u16) {
        let server = MockServer::start().await;
        mock_token(&server, "rt-alt", ResponseTemplate::new(status).set_body_string(r#"{"error":"invalid_grant"}"#), 1).await;
        let store = Arc::new(MemoryAboStore::with(login("rt-alt")));
        let p = setup(&server, store.clone());

        assert!(matches!(p.access().await, Err(AppError::AboLoggedOut(_))));
        assert_eq!(store.load(), None);
    }

    #[tokio::test]
    async fn refresh_401_logs_out() {
        assert_logged_out(401).await;
    }

    #[tokio::test]
    async fn refresh_400_logs_out() {
        assert_logged_out(400).await;
    }

    async fn assert_transient(resp: ResponseTemplate) {
        let server = MockServer::start().await;
        mock_token(&server, "rt-alt", resp, 1).await;
        let store = Arc::new(MemoryAboStore::with(login("rt-alt")));
        let p = setup(&server, store.clone());

        assert!(matches!(p.access().await, Err(AppError::Llm(_))));
        assert_eq!(store.load(), Some(login("rt-alt")));
    }

    #[tokio::test]
    async fn refresh_503_keeps_login() {
        assert_transient(ResponseTemplate::new(503)).await;
    }

    #[tokio::test]
    async fn refresh_403_html_is_transient() {
        assert_transient(
            ResponseTemplate::new(403).set_body_raw("<html><body>Just a moment...</body></html>", "text/html"),
        )
        .await;
    }

    #[tokio::test]
    async fn cached_token_is_reused() {
        let server = MockServer::start().await;
        mock_token(&server, "rt-alt", ok_body(&jwt("acc"), Some("rt-neu"), 3600), 1).await;
        let p = setup(&server, Arc::new(MemoryAboStore::with(login("rt-alt"))));

        let a = p.access().await.unwrap();
        let b = p.access().await.unwrap();
        assert_eq!(a, b);
    }

    #[tokio::test]
    async fn concurrent_calls_refresh_once() {
        let server = MockServer::start().await;
        mock_token(&server, "rt-alt", ok_body(&jwt("acc"), Some("rt-neu"), 3600), 1).await;
        let p = setup(&server, Arc::new(MemoryAboStore::with(login("rt-alt"))));

        let (a, b) = tokio::join!(p.access(), p.access());
        assert_eq!(a.unwrap(), b.unwrap());
    }

    #[tokio::test]
    async fn token_near_expiry_is_refreshed() {
        let server = MockServer::start().await;
        // Antwort ohne neues Refresh-Token: beide Erneuerungen laufen mit rt-alt.
        mock_token(&server, "rt-alt", ok_body(&jwt("acc"), None, 200), 2).await;
        let p = setup(&server, Arc::new(MemoryAboStore::with(login("rt-alt"))));

        p.access().await.unwrap();
        p.access().await.unwrap();
    }

    #[tokio::test]
    async fn second_refresh_uses_rotated_token() {
        let server = MockServer::start().await;
        mock_token(&server, "rt-alt", ok_body(&jwt("acc"), Some("rt-neu"), 200), 1).await;
        mock_token(&server, "rt-neu", ok_body(&jwt("acc"), Some("rt-neu2"), 200), 1).await;
        let store = Arc::new(MemoryAboStore::with(login("rt-alt")));
        let p = setup(&server, store.clone());

        p.access().await.unwrap();
        p.access().await.unwrap();
        assert_eq!(store.load().unwrap().refresh_token, "rt-neu2");
    }

    #[tokio::test]
    async fn invalidate_forces_refresh_and_set_cached_skips_it() {
        let server = MockServer::start().await;
        mock_token(&server, "rt-login", ok_body(&jwt("acc"), Some("rt-neu"), 3600), 1).await;
        let p = setup(&server, Arc::new(MemoryAboStore::default()));

        p.set_cached("at-login".into(), "rt-login".into(), "acc".into(), 3600).await;
        assert_eq!(p.access().await.unwrap(), ("at-login".to_string(), "acc".to_string()));
        p.invalidate().await;
        assert_eq!(p.access().await.unwrap().0, jwt("acc"));
    }
}
