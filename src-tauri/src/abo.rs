//! ChatGPT-Abo: Anbieter-Registry, IPC-Befehle und Abmelde-Benachrichtigung.
//!
//! Pro Anbieter-ID gibt es im ganzen Prozess genau EINEN `ChatgptAboProvider`.
//! Zwei Instanzen mit demselben Keyring-Eintrag würden das Refresh-Token
//! gegeneinander rotieren und den Nutzer abmelden. Orchestrator, alle Befehle
//! und `test_llm_provider` holen den Anbieter deshalb über `abo_provider`.
//!
//! Anbieteraufrufe werden nie mit `tokio::time::timeout`/`select!` umhüllt:
//! Ein Abbruch nach der Rotation verlöre das Token; der Anbieter hat eigene
//! Timeouts pro Anfrage.

use dictatr_core::llm::chatgpt_abo::{
    AboStatus, ChatgptAboProvider, DeviceStart, Endpoints, KeyringAboStore, LoginPoll,
};
use parking_lot::Mutex;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Manager, State};
use uuid::Uuid;

pub type AboRegistry = Arc<Mutex<HashMap<Uuid, Arc<ChatgptAboProvider>>>>;

/// Wurde die Abmelde-Benachrichtigung schon gezeigt? Erst eine erfolgreiche
/// Anmeldung setzt das zurück, damit nicht jedes Diktat erneut benachrichtigt.
pub static ABO_HINT_SHOWN: AtomicBool = AtomicBool::new(false);

const HINT_TITLE: &str = "Dictatr";
const HINT_BODY: &str =
    "ChatGPT-Abo abgemeldet – Text unkorrigiert eingefügt. Bitte unter LLM-Provider neu anmelden.";

/// Holt den Anbieter zur ID oder legt ihn (einmalig) an.
pub fn abo_provider(reg: &AboRegistry, id: Uuid) -> Arc<ChatgptAboProvider> {
    reg.lock()
        .entry(id)
        .or_insert_with(|| {
            Arc::new(ChatgptAboProvider::new(
                Endpoints::default(),
                Arc::new(KeyringAboStore::new(id)),
            ))
        })
        .clone()
}

/// Für `Orchestrator.on_abo_logged_out`: zeigt die Benachrichtigung nur beim
/// ersten Mal (bis zur nächsten erfolgreichen Anmeldung).
pub fn logged_out_notifier(app: AppHandle) -> Arc<dyn Fn() + Send + Sync> {
    Arc::new(move || {
        if ABO_HINT_SHOWN.swap(true, Ordering::SeqCst) {
            return;
        }
        let h = app.clone();
        let _ = app.run_on_main_thread(move || {
            use tauri_plugin_notification::NotificationExt;
            if let Err(e) = h.notification().builder().title(HINT_TITLE).body(HINT_BODY).show() {
                eprintln!("abo notification failed: {e}");
            }
        });
    })
}

fn registry(app: &AppHandle) -> AboRegistry {
    app.state::<AboRegistry>().inner().clone()
}

#[tauri::command]
pub async fn abo_start_login(app: AppHandle, provider_id: Uuid) -> Result<DeviceStart, String> {
    let p = abo_provider(&registry(&app), provider_id);
    let start = p.start_login().await.map_err(|e| e.to_string())?;
    {
        use tauri_plugin_shell::ShellExt;
        // `shell().open` ist seit 2.1 zugunsten von tauri-plugin-opener veraltet,
        // reicht hier aber und spart eine weitere Abhängigkeit.
        #[allow(deprecated)]
        let opened = app.shell().open(start.verification_url.clone(), None);
        if let Err(e) = opened {
            eprintln!("could not open verification url: {e}");
        }
    }
    Ok(start)
}

#[tauri::command]
pub async fn abo_poll_login(
    app: AppHandle,
    provider_id: Uuid,
    device_auth_id: String,
    user_code: String,
) -> Result<LoginPoll, String> {
    let p = abo_provider(&registry(&app), provider_id);
    let res = p.poll_login(&device_auth_id, &user_code).await.map_err(|e| e.to_string())?;
    if matches!(res, LoginPoll::Done { .. }) {
        ABO_HINT_SHOWN.store(false, Ordering::SeqCst);
    }
    Ok(res)
}

#[tauri::command]
pub async fn abo_status(app: AppHandle, provider_id: Uuid) -> AboStatus {
    abo_provider(&registry(&app), provider_id).status().await
}

#[tauri::command]
pub async fn abo_logout(app: AppHandle, provider_id: Uuid) {
    abo_provider(&registry(&app), provider_id).logout().await
}

#[tauri::command]
pub async fn abo_list_models(
    reg: State<'_, AboRegistry>,
    provider_id: Uuid,
) -> Result<Vec<String>, String> {
    let p = abo_provider(&reg, provider_id);
    p.list_models().await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registry_returns_same_instance_per_id() {
        let reg: AboRegistry = Arc::new(Mutex::new(HashMap::new()));
        let id = Uuid::new_v4();
        let a = abo_provider(&reg, id);
        let b = abo_provider(&reg, id);
        assert!(Arc::ptr_eq(&a, &b));
        let c = abo_provider(&reg, Uuid::new_v4());
        assert!(!Arc::ptr_eq(&a, &c));
        assert_eq!(reg.lock().len(), 2);
    }
}
