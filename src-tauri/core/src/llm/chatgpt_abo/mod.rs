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
