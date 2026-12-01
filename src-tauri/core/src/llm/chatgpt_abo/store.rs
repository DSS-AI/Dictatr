//! Dauerhafter Speicher der Abo-Anmeldung: nur Refresh-Token und Konto-ID.
//! Das Zugriffstoken liegt ausschließlich im Speicher (siehe `ChatgptAboProvider`).

use crate::error::{AppError, Result};
use crate::secrets;
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use uuid::Uuid;

#[derive(Serialize, Deserialize, Clone, PartialEq)]
pub struct StoredLogin {
    pub refresh_token: String,
    pub account_id: String,
}

/// Debug ohne Token-Wert, damit ein versehentliches `{:?}` nichts preisgibt.
impl std::fmt::Debug for StoredLogin {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("StoredLogin")
            .field("refresh_token", &"<redacted>")
            .field("account_id", &self.account_id)
            .finish()
    }
}

pub trait AboStore: Send + Sync {
    fn load(&self) -> Option<StoredLogin>;
    fn save(&self, l: &StoredLogin) -> Result<()>;
    fn delete(&self);
}

/// Windows Credential Manager / Keychain über `secrets::*_named_secret`.
pub struct KeyringAboStore {
    provider_id: Uuid,
}

impl KeyringAboStore {
    pub fn new(provider_id: Uuid) -> Self {
        Self { provider_id }
    }

    fn name(&self) -> String {
        format!("chatgpt_abo-{}", self.provider_id)
    }
}

impl AboStore for KeyringAboStore {
    fn load(&self) -> Option<StoredLogin> {
        let raw = secrets::get_named_secret(&self.name()).ok()?;
        serde_json::from_str(&raw).ok()
    }

    fn save(&self, l: &StoredLogin) -> Result<()> {
        let raw = serde_json::to_string(l)?;
        secrets::set_named_secret(&self.name(), &raw)
    }

    fn delete(&self) {
        let _ = secrets::delete_named_secret(&self.name());
    }
}

/// Speicher im RAM, für Tests (auch in der Binary).
#[derive(Default)]
pub struct MemoryAboStore {
    inner: Mutex<Option<StoredLogin>>,
}

impl MemoryAboStore {
    pub fn with(l: StoredLogin) -> Self {
        Self { inner: Mutex::new(Some(l)) }
    }
}

impl AboStore for MemoryAboStore {
    fn load(&self) -> Option<StoredLogin> {
        self.inner.lock().ok()?.clone()
    }

    fn save(&self, l: &StoredLogin) -> Result<()> {
        let mut g = self.inner.lock().map_err(|e| AppError::Keyring(e.to_string()))?;
        *g = Some(l.clone());
        Ok(())
    }

    fn delete(&self) {
        if let Ok(mut g) = self.inner.lock() {
            *g = None;
        }
    }
}
