//! JWT-Claims und Token-Erneuerung gegen `{auth_base}/oauth/token`.

use super::{Endpoints, CLIENT_ID, REDIRECT_URI};
use crate::error::{AppError, Result};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine as _;
use serde::Deserialize;
use std::time::Duration;

/// Ergebnis einer Erneuerung. Bewusst ohne `Debug`, damit Token nicht in Logs landen.
pub struct TokenSet {
    pub access_token: String,
    /// `None`, wenn der Server kein neues Refresh-Token geschickt hat: dann bleibt das alte gültig.
    pub refresh_token: Option<String>,
    pub expires_in_secs: u64,
}

/// Gesamt-Timeout der Erneuerung; ein Timeout ist vorübergehend (`AppError::Llm`).
/// In Tests verkürzt, damit der Timeout-Test nicht 30 s dauert.
#[cfg(not(test))]
pub(super) const REFRESH_TIMEOUT: Duration = Duration::from_secs(30);
#[cfg(test)]
pub(super) const REFRESH_TIMEOUT: Duration = Duration::from_secs(1);

/// Fallback, falls die Antwort kein `expires_in` trägt.
const DEFAULT_EXPIRES_IN_SECS: u64 = 3600;

fn jwt_claims(token: &str) -> Option<serde_json::Value> {
    let payload = token.split('.').nth(1)?;
    let bytes = URL_SAFE_NO_PAD.decode(payload.trim_end_matches('=')).ok()?;
    serde_json::from_slice(&bytes).ok()
}

fn claim_str(token: &str, namespace: &str, field: &str) -> Option<String> {
    jwt_claims(token)?.get(namespace)?.get(field)?.as_str().map(str::to_string)
}

pub fn account_id_from_jwt(token: &str) -> Option<String> {
    claim_str(token, "https://api.openai.com/auth", "chatgpt_account_id")
}

pub fn email_from_jwt(token: &str) -> Option<String> {
    claim_str(token, "https://api.openai.com/profile", "email")
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    #[serde(default)]
    refresh_token: Option<String>,
    #[serde(default)]
    expires_in: Option<u64>,
}

/// Erneuert das Zugriffstoken. Nur HTTP 400/401 bedeuten „abgemeldet“; alles andere
/// (Netzfehler, 403-Challenge, 5xx, kaputte Antwort) ist vorübergehend und löscht nichts.
/// Fehlermeldungen enthalten nie Token-Werte, nur den Status.
pub async fn refresh(client: &reqwest::Client, ep: &Endpoints, refresh_token: &str) -> Result<TokenSet> {
    let body = serde_json::json!({
        "grant_type": "refresh_token",
        "refresh_token": refresh_token,
        "client_id": CLIENT_ID,
    });
    let resp = client
        .post(format!("{}/oauth/token", ep.auth_base))
        .json(&body)
        .timeout(REFRESH_TIMEOUT)
        .send()
        .await
        .map_err(|e| AppError::Llm(format!("Token-Erneuerung fehlgeschlagen: {}", e.without_url())))?;

    let status = resp.status();
    if status.as_u16() == 400 || status.as_u16() == 401 {
        return Err(AppError::AboLoggedOut(format!("Token-Erneuerung abgelehnt ({status})")));
    }
    if !status.is_success() {
        return Err(AppError::Llm(format!("Token-Erneuerung vorübergehend fehlgeschlagen ({status})")));
    }

    // Auch ein Timeout beim Lesen des Bodys landet hier und ist damit vorübergehend.
    let parsed: TokenResponse = resp
        .json()
        .await
        .map_err(|_| AppError::Llm("Token-Erneuerung: unlesbare Antwort".into()))?;
    Ok(TokenSet {
        access_token: parsed.access_token,
        refresh_token: parsed.refresh_token.filter(|t| !t.is_empty()),
        expires_in_secs: parsed.expires_in.unwrap_or(DEFAULT_EXPIRES_IN_SECS),
    })
}

#[derive(Deserialize)]
struct UserCodeResponse {
    device_auth_id: String,
    user_code: String,
    /// Kommt als Zeichenkette, zur Sicherheit auch als Zahl akzeptiert.
    #[serde(default)]
    interval: Option<serde_json::Value>,
}

/// Rohdaten des Gerätecode-Starts.
pub(super) struct UserCode {
    pub device_auth_id: String,
    pub user_code: String,
    pub interval_secs: u64,
}

/// Fordert einen Gerätecode an (eigener OpenAI-Endpunkt, nicht der Standard-Device-Flow).
pub(super) async fn request_user_code(client: &reqwest::Client, ep: &Endpoints) -> Result<UserCode> {
    let resp = client
        .post(format!("{}/api/accounts/deviceauth/usercode", ep.auth_base))
        .json(&serde_json::json!({ "client_id": CLIENT_ID }))
        .timeout(REFRESH_TIMEOUT)
        .send()
        .await
        .map_err(|e| AppError::Llm(format!("Anmeldung konnte nicht gestartet werden: {}", e.without_url())))?;
    let status = resp.status();
    if !status.is_success() {
        return Err(AppError::Llm(format!("Anmeldung konnte nicht gestartet werden ({status})")));
    }
    let p: UserCodeResponse = resp
        .json()
        .await
        .map_err(|_| AppError::Llm("Anmeldung: unlesbare Antwort".into()))?;
    let interval_secs = match p.interval {
        Some(serde_json::Value::String(s)) => s.trim().parse().ok(),
        Some(serde_json::Value::Number(n)) => n.as_u64(),
        _ => None,
    }
    .filter(|n| *n > 0)
    .unwrap_or(5);
    Ok(UserCode { device_auth_id: p.device_auth_id, user_code: p.user_code, interval_secs })
}

#[derive(Deserialize)]
struct DeviceTokenResponse {
    #[serde(default)]
    authorization_code: Option<String>,
    #[serde(default)]
    code_verifier: Option<String>,
}

/// Ein Poll-Schritt. `None` = noch nicht bestätigt (jede Nicht-ok-Antwort, insbesondere
/// 403, und fehlende Felder), sonst (Autorisierungscode, Code-Verifier).
pub(super) async fn poll_device(
    client: &reqwest::Client,
    ep: &Endpoints,
    device_auth_id: &str,
    user_code: &str,
) -> Result<Option<(String, String)>> {
    let resp = client
        .post(format!("{}/api/accounts/deviceauth/token", ep.auth_base))
        .json(&serde_json::json!({ "device_auth_id": device_auth_id, "user_code": user_code }))
        .timeout(REFRESH_TIMEOUT)
        .send()
        .await
        .map_err(|e| AppError::Llm(format!("Anmeldung: Abfrage fehlgeschlagen: {}", e.without_url())))?;
    if !resp.status().is_success() {
        return Ok(None);
    }
    let Ok(j) = resp.json::<DeviceTokenResponse>().await else { return Ok(None) };
    match (j.authorization_code, j.code_verifier) {
        (Some(c), Some(v)) if !c.is_empty() && !v.is_empty() => Ok(Some((c, v))),
        _ => Ok(None),
    }
}

/// Tauscht den Autorisierungscode gegen Token (form-encoded, anders als der Refresh).
pub(super) async fn exchange_code(
    client: &reqwest::Client,
    ep: &Endpoints,
    code: &str,
    code_verifier: &str,
) -> Result<TokenSet> {
    let resp = client
        .post(format!("{}/oauth/token", ep.auth_base))
        .form(&[
            ("grant_type", "authorization_code"),
            ("code", code),
            ("code_verifier", code_verifier),
            ("redirect_uri", REDIRECT_URI),
            ("client_id", CLIENT_ID),
        ])
        .timeout(REFRESH_TIMEOUT)
        .send()
        .await
        .map_err(|e| AppError::Llm(format!("Anmeldung fehlgeschlagen: {}", e.without_url())))?;
    let status = resp.status();
    if !status.is_success() {
        return Err(AppError::Llm(format!("Anmeldung fehlgeschlagen ({status})")));
    }
    let parsed: TokenResponse = resp
        .json()
        .await
        .map_err(|_| AppError::Llm("Anmeldung: unlesbare Antwort".into()))?;
    Ok(TokenSet {
        access_token: parsed.access_token,
        refresh_token: parsed.refresh_token.filter(|t| !t.is_empty()),
        expires_in_secs: parsed.expires_in.unwrap_or(DEFAULT_EXPIRES_IN_SECS),
    })
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    /// Baut ein unsigniertes Test-JWT `header.<payload>.sig`.
    pub(crate) fn make_jwt(claims: serde_json::Value) -> String {
        let header = URL_SAFE_NO_PAD.encode(br#"{"alg":"none"}"#);
        let payload = URL_SAFE_NO_PAD.encode(claims.to_string().as_bytes());
        format!("{header}.{payload}.sig")
    }

    #[test]
    fn jwt_claims_extracted() {
        let t = make_jwt(serde_json::json!({
            "https://api.openai.com/auth": { "chatgpt_account_id": "acc-123" },
            "https://api.openai.com/profile": { "email": "nutzer@example.com" }
        }));
        assert_eq!(account_id_from_jwt(&t).as_deref(), Some("acc-123"));
        assert_eq!(email_from_jwt(&t).as_deref(), Some("nutzer@example.com"));

        assert_eq!(account_id_from_jwt("kaputt"), None);
        assert_eq!(email_from_jwt("a.!!!.c"), None);
        let ohne = make_jwt(serde_json::json!({ "sub": "x" }));
        assert_eq!(account_id_from_jwt(&ohne), None);
        assert_eq!(email_from_jwt(&ohne), None);
    }
}
