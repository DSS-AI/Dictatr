//! ChatGPT-Abo als LLM-Anbieter (Geräte-Anmeldung, Codex-Backend).

pub mod auth;
pub mod sse;
pub mod store;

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

pub use auth::{account_id_from_jwt, email_from_jwt, refresh, TokenSet};
pub use store::{AboStore, KeyringAboStore, MemoryAboStore, StoredLogin};

use crate::error::{AppError, Result};
use crate::llm::LlmProvider;
use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::{Mutex, OwnedMutexGuard};

/// Reasoning-Aufwand der Responses-API-Anfrage (niedrig = schneller).
const REASONING_EFFORT: &str = "low";

/// Erneuern, sobald weniger als fünf Minuten Restlaufzeit bleiben.
const REFRESH_MARGIN: Duration = Duration::from_secs(300);

/// Zugriffstoken im Speicher, dazu das zuletzt gültige Refresh-Token.
struct CachedToken {
    access_token: String,
    account_id: String,
    refresh_token: String,
    expires_at: Instant,
}

/// Start der Gerätecode-Anmeldung: Nutzer öffnet `verification_url` und gibt `user_code` ein.
#[derive(Serialize, Clone, Debug)]
pub struct DeviceStart {
    pub device_auth_id: String,
    pub user_code: String,
    pub verification_url: String,
    pub interval_secs: u64,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum LoginPoll {
    Pending,
    Done { email: Option<String> },
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct AboStatus {
    pub logged_in: bool,
    pub email: Option<String>,
}

pub struct ChatgptAboProvider {
    ep: Endpoints,
    store: Arc<dyn AboStore>,
    client: reqwest::Client,
    cache: Arc<Mutex<Option<CachedToken>>>,
}

impl ChatgptAboProvider {
    pub fn new(ep: Endpoints, store: Arc<dyn AboStore>) -> Self {
        // Nur Verbindungs-Timeout am Client: Der Modellaufruf (Task 4) liest einen Strom
        // mit demselben Client und setzt seinen eigenen Timeout pro Anfrage.
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self { ep, store, client, cache: Arc::new(Mutex::new(None)) }
    }

    /// Liefert (Zugriffstoken, Konto-ID) und erneuert bei Bedarf.
    ///
    /// Der Cache-Lock wird über die ganze Erneuerung gehalten: Zwei gleichzeitige
    /// Aufrufe dürfen nie beide mit demselben Refresh-Token erneuern, sonst verbrennt
    /// der zweite das schon rotierte Token und meldet das Abo ab.
    ///
    /// Erneuerung und Speichern laufen in einem eigenen Task, der den Lock mitnimmt.
    /// Bricht der Aufrufer ab (Future verworfen), läuft der Task zu Ende: Das von
    /// OpenAI schon rotierte Token wird trotzdem gespeichert, und bis dahin kann
    /// kein zweiter Aufruf mit dem alten Token erneuern.
    pub async fn access(&self) -> Result<(String, String)> {
        let cache = self.cache.clone().lock_owned().await;
        if let Some(c) = cache.as_ref() {
            if c.expires_at.saturating_duration_since(Instant::now()) > REFRESH_MARGIN {
                return Ok((c.access_token.clone(), c.account_id.clone()));
            }
        }

        let task = tokio::spawn(refresh_locked(cache, self.client.clone(), self.ep.clone(), self.store.clone()));
        task.await
            .map_err(|e| AppError::Llm(format!("Token-Erneuerung abgebrochen: {e}")))?
    }

    pub async fn start_login(&self) -> Result<DeviceStart> {
        let u = auth::request_user_code(&self.client, &self.ep).await?;
        Ok(DeviceStart {
            device_auth_id: u.device_auth_id,
            user_code: u.user_code,
            verification_url: VERIFY_URL.to_string(),
            interval_secs: u.interval_secs,
        })
    }

    /// Ein Poll-Schritt. Solange der Nutzer nicht bestätigt hat, ist das `Pending`
    /// (Normalfall, kein Fehler). Nach dem Code-Tausch werden Refresh-Token und
    /// Konto-ID gespeichert und das Zugriffstoken in den Cache gelegt.
    pub async fn poll_login(&self, device_auth_id: &str, user_code: &str) -> Result<LoginPoll> {
        let Some((code, verifier)) = auth::poll_device(&self.client, &self.ep, device_auth_id, user_code).await? else {
            return Ok(LoginPoll::Pending);
        };
        let ts = auth::exchange_code(&self.client, &self.ep, &code, &verifier).await?;
        let refresh_token = ts
            .refresh_token
            .ok_or_else(|| AppError::Llm("Anmeldung: kein Refresh-Token erhalten".into()))?;
        let account_id = account_id_from_jwt(&ts.access_token)
            .ok_or_else(|| AppError::Llm("Anmeldung: Konto-ID fehlt im Token".into()))?;
        let email = email_from_jwt(&ts.access_token);

        // Unter dem Cache-Lock, damit keine laufende Erneuerung das neue Token überschreibt.
        let mut cache = self.cache.lock().await;
        self.store
            .save(&StoredLogin { refresh_token: refresh_token.clone(), account_id: account_id.clone() })
            .map_err(|e| AppError::Llm(format!("Anmeldung konnte nicht gespeichert werden: {e}")))?;
        *cache = Some(CachedToken {
            access_token: ts.access_token,
            account_id,
            refresh_token,
            expires_at: Instant::now() + Duration::from_secs(ts.expires_in_secs),
        });
        Ok(LoginPoll::Done { email })
    }

    pub async fn status(&self) -> AboStatus {
        match self.access().await {
            Ok((token, _)) => AboStatus { logged_in: true, email: email_from_jwt(&token) },
            Err(AppError::AboLoggedOut(_)) => AboStatus { logged_in: false, email: None },
            // Vorübergehender Fehler: angemeldet, solange ein Login vorhanden ist.
            Err(_) => AboStatus { logged_in: self.store.load().is_some(), email: None },
        }
    }

    /// Löscht den gespeicherten Login und leert den Cache samt Refresh-Token im
    /// Speicher; danach kann der Anbieter nicht mehr erneuern. Wartet auf eine
    /// laufende Erneuerung, damit diese den Login nicht wieder anlegt.
    pub async fn logout(&self) {
        let mut cache = self.cache.lock().await;
        *cache = None;
        self.store.delete();
    }

    /// Nur für Tests: Token direkt in den Cache legen (ohne `AboStore`).
    #[cfg(test)]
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

/// Zeitlimit je Anfrage an die API (der Client selbst hat nur ein Verbindungs-Timeout).
const API_TIMEOUT: Duration = Duration::from_secs(30);

impl ChatgptAboProvider {
    /// Schickt eine Anfrage mit den Abo-Kopfzeilen. Bei HTTP 401 wird das Zugriffstoken
    /// verworfen (das Refresh-Token bleibt) und genau einmal neu versucht; ein zweites
    /// 401 bedeutet abgemeldet. Gibt den Body einer erfolgreichen Antwort zurück.
    async fn call_api(&self, build: impl Fn(&reqwest::Client) -> reqwest::RequestBuilder) -> Result<String> {
        for attempt in 0..2 {
            let (token, account_id) = self.access().await?;
            let resp = build(&self.client)
                .bearer_auth(&token)
                .header("chatgpt-account-id", account_id)
                .header("originator", "codex_cli_rs")
                .timeout(API_TIMEOUT)
                .send()
                .await
                .map_err(|e| AppError::Llm(e.without_url().to_string()))?;
            let status = resp.status();
            if status == reqwest::StatusCode::UNAUTHORIZED {
                if attempt == 0 {
                    self.invalidate().await;
                    continue;
                }
                return Err(AppError::AboLoggedOut("vom Dienst abgelehnt (401)".into()));
            }
            let body = resp.text().await.map_err(|e| AppError::Llm(e.without_url().to_string()))?;
            if !status.is_success() {
                let short: String = body.chars().take(300).collect();
                return Err(AppError::Llm(format!("{status}: {short}")));
            }
            return Ok(body);
        }
        Err(AppError::AboLoggedOut("vom Dienst abgelehnt (401)".into()))
    }

    /// Modelle, die das Abo anbietet: nur `visibility == "list"`, nach `priority`
    /// aufsteigend (fehlend = ans Ende).
    pub async fn list_models(&self) -> Result<Vec<String>> {
        #[derive(Deserialize)]
        struct Model {
            slug: String,
            visibility: Option<String>,
            priority: Option<f64>,
        }
        #[derive(Deserialize)]
        struct Models {
            #[serde(default)]
            models: Vec<Model>,
        }
        let url = format!("{}/models", self.ep.api_base);
        let body = self
            .call_api(|c| c.get(&url).query(&[("client_version", CLIENT_VERSION)]))
            .await?;
        let parsed: Models = serde_json::from_str(&body).map_err(|e| AppError::Llm(format!("Modellliste ungültig: {e}")))?;
        let mut models: Vec<Model> = parsed.models.into_iter().filter(|m| m.visibility.as_deref() == Some("list")).collect();
        models.sort_by(|a, b| a.priority.unwrap_or(f64::INFINITY).total_cmp(&b.priority.unwrap_or(f64::INFINITY)));
        Ok(models.into_iter().map(|m| m.slug).collect())
    }
}

#[async_trait]
impl LlmProvider for ChatgptAboProvider {
    fn id(&self) -> &'static str {
        "chatgpt-abo"
    }

    async fn complete(&self, system: &str, user: &str, model: &str) -> Result<String> {
        let payload = serde_json::json!({
            "model": model,
            "instructions": system,
            "input": [{
                "type": "message",
                "role": "user",
                "content": [{ "type": "input_text", "text": user }]
            }],
            "stream": true,
            "store": false,
            "reasoning": { "effort": REASONING_EFFORT },
        });
        let url = format!("{}/responses", self.ep.api_base);
        let body = self
            .call_api(|c| c.post(&url).header("OpenAI-Beta", "responses=experimental").json(&payload))
            .await?;
        sse::text_from_sse(&body)
    }
}

/// Erneuert unter gehaltenem Lock und schreibt das Ergebnis in Store und Cache.
async fn refresh_locked(
    mut cache: OwnedMutexGuard<Option<CachedToken>>,
    client: reqwest::Client,
    ep: Endpoints,
    store: Arc<dyn AboStore>,
) -> Result<(String, String)> {
    // Das Refresh-Token im Speicher hat Vorrang: Ist das Schreiben in den Keyring
    // einmal gescheitert, steht dort noch ein bereits verbrauchtes Token.
    let current = match cache.as_ref() {
        Some(c) => StoredLogin { refresh_token: c.refresh_token.clone(), account_id: c.account_id.clone() },
        None => store.load().ok_or_else(|| AppError::AboLoggedOut("nicht angemeldet".into()))?,
    };

    let ts = match refresh(&client, &ep, &current.refresh_token).await {
        Ok(ts) => ts,
        Err(AppError::AboLoggedOut(msg)) => {
            store.delete();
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
        if let Err(e) = store.save(&next) {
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

    #[tokio::test]
    async fn refresh_timeout_is_transient() {
        // Antwort kommt erst nach dem (in Tests auf 1 s verkürzten) Timeout.
        assert_transient(
            ok_body(&jwt("acc"), Some("rt-neu"), 3600).set_delay(std::time::Duration::from_secs(3)),
        )
        .await;
    }

    #[tokio::test]
    async fn cancelled_access_still_persists_rotated_token() {
        let server = MockServer::start().await;
        let delayed = ok_body(&jwt("acc"), Some("rt-neu"), 3600).set_delay(std::time::Duration::from_millis(300));
        mock_token(&server, "rt-alt", delayed, 1).await;
        let store = Arc::new(MemoryAboStore::with(login("rt-alt")));
        let p = setup(&server, store.clone());

        // Aufrufer gibt nach 50 ms auf; die Antwort steht dann noch aus.
        let r = tokio::time::timeout(std::time::Duration::from_millis(50), p.access()).await;
        assert!(r.is_err(), "access() hätte abgebrochen werden sollen");

        // Der Aufruf wartet auf den Lock, bis der abgekoppelte Task fertig ist, und
        // trifft dann den Cache (kein zweiter Refresh, expect(1)).
        assert_eq!(p.access().await.unwrap().1, "acc");
        assert_eq!(store.load().unwrap().refresh_token, "rt-neu");
    }

    // --- Gerätecode-Anmeldung ---

    use wiremock::matchers::body_string_contains;

    async fn mock_usercode(server: &MockServer, interval: serde_json::Value) {
        Mock::given(method("POST"))
            .and(path("/api/accounts/deviceauth/usercode"))
            .and(body_json(serde_json::json!({ "client_id": CLIENT_ID })))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
                "device_auth_id": "dev-1", "user_code": "ABCD-1234", "interval": interval
            })))
            .expect(1)
            .mount(server)
            .await;
    }

    #[tokio::test]
    async fn start_login_parses_string_interval() {
        let server = MockServer::start().await;
        mock_usercode(&server, serde_json::json!("7")).await;
        let p = setup(&server, Arc::new(MemoryAboStore::default()));
        let d = p.start_login().await.unwrap();
        assert_eq!(d.device_auth_id, "dev-1");
        assert_eq!(d.user_code, "ABCD-1234");
        assert_eq!(d.verification_url, VERIFY_URL);
        assert_eq!(d.interval_secs, 7);
    }

    #[tokio::test]
    async fn start_login_interval_falls_back_to_5() {
        let server = MockServer::start().await;
        mock_usercode(&server, serde_json::Value::Null).await;
        let p = setup(&server, Arc::new(MemoryAboStore::default()));
        assert_eq!(p.start_login().await.unwrap().interval_secs, 5);
    }

    #[tokio::test]
    async fn poll_403_is_pending() {
        let server = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/api/accounts/deviceauth/token"))
            .and(body_json(serde_json::json!({ "device_auth_id": "dev-1", "user_code": "ABCD-1234" })))
            .respond_with(ResponseTemplate::new(403))
            .expect(1)
            .mount(&server)
            .await;
        let store = Arc::new(MemoryAboStore::default());
        let p = setup(&server, store.clone());
        assert_eq!(p.poll_login("dev-1", "ABCD-1234").await.unwrap(), LoginPoll::Pending);
        assert_eq!(store.load(), None);
    }

    #[tokio::test]
    async fn poll_done_exchanges_and_stores() {
        let server = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/api/accounts/deviceauth/token"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
                "authorization_code": "code-1", "code_verifier": "ver-1"
            })))
            .mount(&server)
            .await;
        let access = make_jwt(serde_json::json!({
            "https://api.openai.com/auth": { "chatgpt_account_id": "acc-x" },
            "https://api.openai.com/profile": { "email": "nutzer@example.com" }
        }));
        Mock::given(method("POST"))
            .and(path("/oauth/token"))
            .and(body_string_contains("grant_type=authorization_code"))
            .and(body_string_contains("code=code-1"))
            .and(body_string_contains("code_verifier=ver-1"))
            .and(body_string_contains("client_id="))
            .and(body_string_contains("redirect_uri="))
            .respond_with(ok_body(&access, Some("rt-login"), 3600))
            .expect(1)
            .mount(&server)
            .await;
        let store = Arc::new(MemoryAboStore::default());
        let p = setup(&server, store.clone());

        let r = p.poll_login("dev-1", "ABCD-1234").await.unwrap();
        assert_eq!(r, LoginPoll::Done { email: Some("nutzer@example.com".into()) });
        assert_eq!(store.load(), Some(StoredLogin { refresh_token: "rt-login".into(), account_id: "acc-x".into() }));
        // Cache gefüllt: Status ohne weiteren Netzaufruf (der Refresh-Endpunkt ist nicht gemockt).
        let st = p.status().await;
        assert_eq!(st, AboStatus { logged_in: true, email: Some("nutzer@example.com".into()) });
    }

    #[tokio::test]
    async fn poll_exchange_failure_is_error_and_stores_nothing() {
        let server = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/api/accounts/deviceauth/token"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
                "authorization_code": "c", "code_verifier": "v"
            })))
            .mount(&server)
            .await;
        Mock::given(method("POST")).and(path("/oauth/token")).respond_with(ResponseTemplate::new(500)).mount(&server).await;
        let store = Arc::new(MemoryAboStore::default());
        let p = setup(&server, store.clone());
        assert!(matches!(p.poll_login("d", "u").await, Err(AppError::Llm(_))));
        assert_eq!(store.load(), None);
    }

    #[tokio::test]
    async fn status_logged_out_and_transient() {
        let server = MockServer::start().await;
        let p = setup(&server, Arc::new(MemoryAboStore::default()));
        assert_eq!(p.status().await, AboStatus { logged_in: false, email: None });

        mock_token(&server, "rt-alt", ResponseTemplate::new(503), 1).await;
        let p = setup(&server, Arc::new(MemoryAboStore::with(login("rt-alt"))));
        assert_eq!(p.status().await, AboStatus { logged_in: true, email: None });
    }

    #[tokio::test]
    async fn logout_clears_store_and_cache() {
        let server = MockServer::start().await;
        let store = Arc::new(MemoryAboStore::with(login("rt-alt")));
        let p = setup(&server, store.clone());
        p.set_cached("at".into(), "rt-alt".into(), "acc".into(), 3600).await;

        p.logout().await;
        assert_eq!(store.load(), None);
        // Keine Mocks gemountet: ein Netzaufruf wäre ein 404 und damit ein Llm-Fehler.
        assert!(matches!(p.access().await, Err(AppError::AboLoggedOut(_))));
        assert_eq!(p.status().await, AboStatus { logged_in: false, email: None });
    }

    // --- Modellaufruf und Modellliste ---

    use wiremock::matchers::{body_partial_json, header, query_param};

    fn sse_ok(text: &str) -> ResponseTemplate {
        let body = format!(
            "data: {}\n\ndata: {}\n\n",
            serde_json::json!({"type":"response.output_text.delta","delta":text}),
            serde_json::json!({"type":"response.completed"})
        );
        ResponseTemplate::new(200).set_body_raw(body, "text/event-stream")
    }

    #[tokio::test]
    async fn complete_sends_required_fields() {
        let server = MockServer::start().await;
        let access = jwt("acc-1");
        mock_token(&server, "rt-alt", ok_body(&access, Some("rt-neu"), 3600), 1).await;
        Mock::given(method("POST"))
            .and(path("/responses"))
            .and(header("authorization", format!("Bearer {access}").as_str()))
            .and(header("chatgpt-account-id", "acc-1"))
            .and(header("originator", "codex_cli_rs"))
            .and(header("OpenAI-Beta", "responses=experimental"))
            .and(body_partial_json(serde_json::json!({
                "model": "gpt-x",
                "stream": true,
                "store": false,
                "instructions": "SYS",
                "input": [{"type":"message","role":"user","content":[{"type":"input_text","text":"hallo"}]}]
            })))
            .respond_with(sse_ok("Korrigiert."))
            .expect(1)
            .mount(&server)
            .await;
        let p = setup(&server, Arc::new(MemoryAboStore::with(login("rt-alt"))));

        assert_eq!(p.complete("SYS", "hallo", "gpt-x").await.unwrap(), "Korrigiert.");
        let reqs = server.received_requests().await.unwrap();
        let body: serde_json::Value = serde_json::from_slice(&reqs.iter().find(|r| r.url.path() == "/responses").unwrap().body).unwrap();
        assert!(body.get("max_output_tokens").is_none());
        assert_eq!(body["reasoning"], serde_json::json!({"effort":"low"}));
        assert_eq!(p.id(), "chatgpt-abo");
    }

    #[tokio::test]
    async fn complete_retries_once_on_401() {
        let server = MockServer::start().await;
        let (a1, a2) = (jwt("acc-1"), jwt("acc-2"));
        mock_token(&server, "rt-alt", ok_body(&a1, Some("rt-neu"), 3600), 1).await;
        // Der Neuversuch muss mit dem rotierten Token erneuern.
        mock_token(&server, "rt-neu", ok_body(&a2, Some("rt-neu2"), 3600), 1).await;
        Mock::given(method("POST"))
            .and(path("/responses"))
            .and(header("authorization", format!("Bearer {a1}").as_str()))
            .respond_with(ResponseTemplate::new(401))
            .expect(1)
            .mount(&server)
            .await;
        Mock::given(method("POST"))
            .and(path("/responses"))
            .and(header("authorization", format!("Bearer {a2}").as_str()))
            .respond_with(sse_ok("ok"))
            .expect(1)
            .mount(&server)
            .await;
        let p = setup(&server, Arc::new(MemoryAboStore::with(login("rt-alt"))));

        assert_eq!(p.complete("S", "u", "m").await.unwrap(), "ok");
    }

    #[tokio::test]
    async fn complete_second_401_is_logged_out() {
        let server = MockServer::start().await;
        mock_token(&server, "rt-alt", ok_body(&jwt("a"), Some("rt-neu"), 3600), 1).await;
        mock_token(&server, "rt-neu", ok_body(&jwt("b"), Some("rt-neu2"), 3600), 1).await;
        Mock::given(method("POST")).and(path("/responses")).respond_with(ResponseTemplate::new(401)).expect(2).mount(&server).await;
        let p = setup(&server, Arc::new(MemoryAboStore::with(login("rt-alt"))));

        assert!(matches!(p.complete("S", "u", "m").await, Err(AppError::AboLoggedOut(_))));
    }

    #[tokio::test]
    async fn complete_http_500_is_llm_error() {
        let server = MockServer::start().await;
        mock_token(&server, "rt-alt", ok_body(&jwt("a"), Some("rt-neu"), 3600), 1).await;
        Mock::given(method("POST")).and(path("/responses")).respond_with(ResponseTemplate::new(500).set_body_string("boom")).mount(&server).await;
        let p = setup(&server, Arc::new(MemoryAboStore::with(login("rt-alt"))));
        assert!(matches!(p.complete("S", "u", "m").await, Err(AppError::Llm(m)) if m.contains("500")));
    }

    #[tokio::test]
    async fn complete_failed_stream_with_200_is_llm_error() {
        let server = MockServer::start().await;
        mock_token(&server, "rt-alt", ok_body(&jwt("a"), Some("rt-neu"), 3600), 1).await;
        let body = format!(
            "data: {}\n\n",
            serde_json::json!({"type":"response.failed","response":{"error":{"message":"Limit erreicht"}}})
        );
        Mock::given(method("POST"))
            .and(path("/responses"))
            .respond_with(ResponseTemplate::new(200).set_body_raw(body, "text/event-stream"))
            .mount(&server)
            .await;
        let p = setup(&server, Arc::new(MemoryAboStore::with(login("rt-alt"))));
        assert!(matches!(p.complete("S", "u", "m").await, Err(AppError::Llm(m)) if m.contains("Limit erreicht")));
    }

    #[tokio::test]
    async fn list_models_filters_and_sorts() {
        let server = MockServer::start().await;
        let access = jwt("acc-1");
        mock_token(&server, "rt-alt", ok_body(&access, Some("rt-neu"), 3600), 1).await;
        Mock::given(method("GET"))
            .and(path("/models"))
            .and(query_param("client_version", "9.0.0"))
            .and(header("chatgpt-account-id", "acc-1"))
            .and(header("originator", "codex_cli_rs"))
            .and(header("authorization", format!("Bearer {access}").as_str()))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({"models":[
                {"slug":"b","visibility":"list","priority":2},
                {"slug":"x","visibility":"hide","priority":0},
                {"slug":"z","visibility":"list"},
                {"slug":"a","visibility":"list","priority":1}
            ]})))
            .expect(1)
            .mount(&server)
            .await;
        let p = setup(&server, Arc::new(MemoryAboStore::with(login("rt-alt"))));

        assert_eq!(p.list_models().await.unwrap(), vec!["a", "b", "z"]);
    }
}
