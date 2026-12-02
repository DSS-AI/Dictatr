# ChatGPT-Abo als Nachbearbeitungs-Anbieter — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Neuer Anbietertyp „ChatGPT (Abo)“, der die Nachbearbeitung über das ChatGPT-Abo erledigt: Gerätecode-Anmeldung per Knopf, Modellliste per Knopf, Windows-Benachrichtigung bei abgemeldetem Abo.

**Architecture:** Die gesamte Abo-Logik (Anmeldung, Token-Erneuerung, Modellaufruf, Modellliste) sitzt als Modul `llm::chatgpt_abo` in `dictatr-core`, ohne Tauri, mit austauschbaren Endpunkt-URLs und austauschbarem Speicher, damit alles gegen wiremock testbar ist. Die Tauri-Binary hält pro Abo-Anbieter **ein** geteiltes `Arc<ChatgptAboProvider>` in einer Registry, das sowohl der Orchestrator (Nachbearbeitung) als auch die neuen IPC-Befehle (Anmelden, Status, Modelle) benutzen. Die React-Oberfläche bekommt im Tab „LLM-Provider“ eine Abo-Karte und im Profil eine Modellauswahl.

**Tech Stack:** Rust (reqwest 0.12, tokio, keyring 3, serde_json, base64 0.22, wiremock 0.6), Tauri 2 (+ `tauri-plugin-notification`), React 18 + TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-01-chatgpt-abo-nachbearbeitung-design.md`

## Global Constraints

- `client_id` = `app_EMoamEEZ73f0CkXaXp7hrann`
- Auth-Basis `https://auth.openai.com`, API-Basis `https://chatgpt.com/backend-api/codex`, Bestätigungsseite `https://auth.openai.com/codex/device`, `redirect_uri` = `https://auth.openai.com/deviceauth/callback`
- Modellliste: `GET {api}/models?client_version=9.0.0`
- Kopfzeilen an der API: `Authorization: Bearer <access>`, `chatgpt-account-id: <id>`, `originator: codex_cli_rs`; beim Modellaufruf zusätzlich `OpenAI-Beta: responses=experimental`
- Modellaufruf: `stream: true`, `store: false`, **kein** `max_output_tokens`
- Code-Tausch **form-encoded**, Refresh **JSON**
- Abgemeldet **nur** bei HTTP 400/401 auf den Refresh; alles andere löscht nichts
- Im Keyring nur Refresh-Token + Konto-ID; das Zugriffstoken nur im Speicher; Refresh 5 Minuten vor Ablauf
- **Niemals** `%USERPROFILE%\.codex\auth.json` lesen oder schreiben
- `dictatr-core` bleibt frei von Tauri; UI-Texte deutsch mit Umlauten, Ansprache „Sie“, keine Emoji; kein Design-Umbau
- Neue Config-Felder mit `#[serde(default)]`, alte `config.json` muss weiter laden
- Vor Code gegen eine externe Bibliothek (reqwest, wiremock, tauri-plugin-notification, Tauri-Capabilities) die API über Context7 prüfen
- **Build/Test nur mit Windows-Werkzeugen** (Sitzung läuft in WSL als `dss-ssh`, Cargo nicht im PATH):
  - Rust: `cd /mnt/c/dev/Dictatr/src-tauri && cmd.exe /c "set CARGO_HOME=C:\Users\MatthiasGeist\.cargo&& set RUSTUP_HOME=C:\Users\MatthiasGeist\.rustup&& set PATH=C:\Users\MatthiasGeist\.cargo\bin;%PATH%&& cargo test -p dictatr-core <filter>"` (für die Binary `cargo check -p dictatr`)
  - TS: `cd /mnt/c/dev/Dictatr && /mnt/c/Users/MatthiasGeist/.bun/bin/bun.exe x tsc --noEmit`
  - Git nur als `git.exe`
- Bekannt flaky und kein Abbruchgrund: `transcription::remote::tests::transcribes_against_mock_server`

## Review Focus

1. **Refresh-Token rotiert, Schreiben schlägt fehl oder kommt ohne neues Token** — das alte Token darf nur ersetzt werden, wenn ein neues kam; fehlt `refresh_token` in der Antwort, bleibt das alte gespeichert. → Test in Task 2 (`refresh_without_new_token_keeps_old`).
2. **Zwei Diktate kurz hintereinander bei abgelaufenem Token** — es darf nur **eine** Erneuerung laufen, sonst verbrennt die zweite das schon rotierte Token. → Test in Task 2 (`concurrent_calls_refresh_once`, wiremock `expect(1)`).
3. **Cloudflare-Challenge (403 mit HTML) oder 503 beim Refresh** — kein Abmelden, Fehler ist vorübergehend. → Test in Task 2 (`refresh_403_html_is_transient`, `refresh_503_keeps_login`).
4. **SSE-Strom endet mit `response.failed` / `error`-Ereignis oder ohne Text** — `complete()` muss einen Fehler liefern, nie einen leeren String als „korrigierten“ Text, sonst fügt Dictatr nichts ein. → Tests in Task 4 (`sse_failed_event_is_error`, `sse_without_text_is_error`).
5. **Abo-Anbieter in der Auswahl „LLM-Provider (Chat-Audio)“** — das Abo nimmt kein Audio; er darf dort nicht wählbar sein. → Schritt in Task 7.

---

## File Structure

| Datei | Verantwortung |
|---|---|
| `src-tauri/core/src/config/provider.rs` | `ProviderType::ChatgptAbo`, Feld `models` |
| `src-tauri/core/src/error.rs` | `AppError::AboLoggedOut` |
| `src-tauri/core/src/llm/chatgpt_abo/mod.rs` | Konstanten, `Endpoints`, `ChatgptAboProvider` (Token-Cache, Status, Modelle, `LlmProvider`) |
| `src-tauri/core/src/llm/chatgpt_abo/store.rs` | `AboStore`-Trait, `StoredLogin`, `KeyringAboStore`, `MemoryAboStore` (Tests) |
| `src-tauri/core/src/llm/chatgpt_abo/auth.rs` | JWT-Claims, Token-Endpunkt (Refresh, Code-Tausch), Gerätecode-Start/-Abfrage |
| `src-tauri/core/src/llm/chatgpt_abo/sse.rs` | SSE-Text der Responses-API zu Ergebnistext |
| `src-tauri/core/src/orchestrator.rs` | Callback `on_abo_logged_out` |
| `src-tauri/src/abo.rs` (neu) | Registry der Abo-Provider + IPC-Befehle |
| `src-tauri/src/main.rs`, `commands.rs` | Verdrahtung, Notification-Plugin, `test_llm_provider`-Zweig |
| `src/types.ts`, `src/ipc.ts`, `src/pages/Providers.tsx`, `src/pages/Profiles.tsx` | Oberfläche |

---

### Task 1: Config-Typ, Fehlerfall, Modul-Gerüst

**Files:**
- Modify: `src-tauri/core/src/config/provider.rs`
- Modify: `src-tauri/core/src/error.rs`
- Modify: `src-tauri/core/src/llm/mod.rs` (`pub mod chatgpt_abo;`)
- Create: `src-tauri/core/src/llm/chatgpt_abo/mod.rs` (vorerst nur Konstanten + `Endpoints`)
- Test: in `provider.rs` (`#[cfg(test)]`)

**Interfaces:**
- Produces:
  - `ProviderType::ChatgptAbo` (serde `"chatgpt_abo"`)
  - `LlmProviderConfig.models: Vec<String>` (`#[serde(default)]`)
  - `AppError::AboLoggedOut(String)` mit `#[error("ChatGPT-Abo abgemeldet: {0}")]`
  - `chatgpt_abo::CLIENT_ID`, `CLIENT_VERSION = "9.0.0"`, `VERIFY_URL`, `REDIRECT_URI`
  - `pub struct Endpoints { pub auth_base: String, pub api_base: String }` mit `impl Default` (Werte aus Global Constraints)

- [ ] **Step 1: Failing tests** — `chatgpt_abo_type_roundtrips` (Config mit `"type": "chatgpt_abo"` und `"models": ["gpt-6.1-sol"]` → deserialisiert → `r#type == ProviderType::ChatgptAbo`, `models == ["gpt-6.1-sol"]`, serialisiert wieder `"chatgpt_abo"`) und `provider_without_models_loads` (JSON ohne `models` → `models.is_empty()`).
- [ ] **Step 2:** Tests laufen lassen (`cargo test -p dictatr-core provider`) → FAIL (unbekannte Variante / Feld).
- [ ] **Step 3:** Variante, Feld, Fehlerfall, Konstanten und `Endpoints` anlegen. Bestehende `match p.r#type`-Stellen in `src-tauri/src/main.rs` und `commands.rs` vorerst mit einem `ProviderType::ChatgptAbo => continue` bzw. `=> return Err("…")` kompilierbar halten (Task 6 ersetzt das). Struct-Literale von `LlmProviderConfig` in Tests um `models: vec![]` ergänzen.
- [ ] **Step 4:** `cargo test -p dictatr-core` → alle grün außer dem bekannten flaky Test; `cargo check -p dictatr` sauber.
- [ ] **Step 5:** Commit `feat(core): Anbietertyp chatgpt_abo und Fehlerfall AboLoggedOut`

---

### Task 2: Speicher, JWT-Claims, Token-Erneuerung

**Files:**
- Create: `src-tauri/core/src/llm/chatgpt_abo/store.rs`, `auth.rs`
- Modify: `src-tauri/core/src/llm/chatgpt_abo/mod.rs`
- Test: `#[cfg(test)]` in `auth.rs` und `mod.rs` (wiremock, `MemoryAboStore`)

**Interfaces:**
- Consumes: `Endpoints`, `CLIENT_ID`, `AppError::AboLoggedOut` (Task 1); `secrets::{get,set,delete}_named_secret`
- Produces:
  - `#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)] pub struct StoredLogin { pub refresh_token: String, pub account_id: String }`
  - `pub trait AboStore: Send + Sync { fn load(&self) -> Option<StoredLogin>; fn save(&self, l: &StoredLogin) -> Result<()>; fn delete(&self); }`
  - `pub struct KeyringAboStore { provider_id: Uuid }` — `KeyringAboStore::new(id)`; Keyring-Name `chatgpt_abo-<uuid>` über `secrets::*_named_secret`, Wert = `StoredLogin` als JSON
  - `pub struct MemoryAboStore` (`Default`, `pub fn with(l: StoredLogin)`) — `pub`, damit die Binary-Tests ihn nutzen können
  - `pub struct TokenSet { pub access_token: String, pub refresh_token: Option<String>, pub expires_in_secs: u64 }`
  - `pub fn account_id_from_jwt(token: &str) -> Option<String>` (Claim `https://api.openai.com/auth` → `chatgpt_account_id`)
  - `pub fn email_from_jwt(token: &str) -> Option<String>` (Claim `https://api.openai.com/profile` → `email`)
  - `pub async fn refresh(client: &reqwest::Client, ep: &Endpoints, refresh_token: &str) -> Result<TokenSet>` — POST `{auth_base}/oauth/token`, JSON `{grant_type:"refresh_token", refresh_token, client_id}`; 400/401 → `AboLoggedOut`, andere Nicht-ok-Antworten und Netzfehler → `AppError::Llm`
  - In `mod.rs`: `pub struct ChatgptAboProvider` mit `pub fn new(ep: Endpoints, store: Arc<dyn AboStore>) -> Self` und `pub async fn access(&self) -> Result<(String, String)>` (Zugriffstoken, Konto-ID). Cache als `tokio::sync::Mutex<Option<CachedToken>>`; der Lock wird **über die Erneuerung hinweg** gehalten.

- [ ] **Step 1: Failing tests** (JWT-Testtokens im Test selbst bauen: `header.<base64url(json)>.sig`):
  - `jwt_claims_extracted` — Account-ID und E-Mail werden gelesen; kaputtes Token → `None`.
  - `access_without_login_is_logged_out` — leerer Store → `Err(AboLoggedOut)`.
  - `refresh_rotates_and_persists` — Store mit `rt-alt`; Mock antwortet `{access_token: <jwt mit account>, refresh_token: "rt-neu", expires_in: 3600}` → `access()` ok, Store enthält `rt-neu`, Konto-ID aus JWT.
  - `refresh_without_new_token_keeps_old` — Antwort ohne `refresh_token` → Store behält `rt-alt`.
  - `refresh_401_logs_out` und `refresh_400_logs_out` — Ergebnis `AboLoggedOut`, Store danach leer.
  - `refresh_503_keeps_login` und `refresh_403_html_is_transient` (403, Body `<html>…`) — Ergebnis `AppError::Llm`, Store unverändert.
  - `cached_token_is_reused` — zwei `access()`-Aufrufe, Mock `expect(1)`.
  - `concurrent_calls_refresh_once` — zwei `access()` per `tokio::join!` auf leeren Cache, Mock `expect(1)`.
  - `token_near_expiry_is_refreshed` — `expires_in: 200` (unter 5 Minuten Marge) → zweiter Aufruf erneuert erneut (`expect(2)`).
- [ ] **Step 2:** `cargo test -p dictatr-core chatgpt_abo` → FAIL.
- [ ] **Step 3:** Implementieren wie in Interfaces. Ablauf im Cache als `Instant`; gilt als frisch, wenn noch mehr als 300 s übrig sind.
- [ ] **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat(core): ChatGPT-Abo-Token-Erneuerung mit Keyring-Speicher`

---

### Task 3: Gerätecode-Anmeldung, Status, Abmelden

**Files:**
- Modify: `src-tauri/core/src/llm/chatgpt_abo/auth.rs`, `mod.rs`
- Test: wiremock in `mod.rs`

**Interfaces:**
- Consumes: Task 2
- Produces:
  - `#[derive(Serialize, Clone, Debug)] pub struct DeviceStart { pub device_auth_id: String, pub user_code: String, pub verification_url: String, pub interval_secs: u64 }` (`interval` kommt als String; Fallback 5; `verification_url` = `VERIFY_URL`)
  - `#[derive(Serialize, Clone, Debug, PartialEq)] #[serde(tag = "state", rename_all = "snake_case")] pub enum LoginPoll { Pending, Done { email: Option<String> } }`
  - `#[derive(Serialize, Clone, Debug, PartialEq)] pub struct AboStatus { pub logged_in: bool, pub email: Option<String> }`
  - `impl ChatgptAboProvider`:
    - `pub async fn start_login(&self) -> Result<DeviceStart>` — POST `{auth_base}/api/accounts/deviceauth/usercode`, JSON `{client_id}`
    - `pub async fn poll_login(&self, device_auth_id: &str, user_code: &str) -> Result<LoginPoll>` — POST `{auth_base}/api/accounts/deviceauth/token`, JSON `{device_auth_id, user_code}`; jede Nicht-ok-Antwort (insb. 403) und fehlende Felder → `Pending`; bei `authorization_code` + `code_verifier` Tausch per form-encoded POST `{auth_base}/oauth/token` (`grant_type=authorization_code`, `code`, `code_verifier`, `redirect_uri`, `client_id`), dann `StoredLogin` speichern, Cache setzen, `Done { email }`
    - `pub async fn status(&self) -> AboStatus` — versucht `access()`; ok → `logged_in: true` + E-Mail aus dem Token; `AboLoggedOut` → `false`; andere Fehler → `logged_in: true` wenn ein Login gespeichert ist (vorübergehend), E-Mail `None`
    - `pub async fn logout(&self)` — Store löschen, Cache leeren

- [ ] **Step 1: Failing tests:** `start_login_parses_string_interval` (`"interval": "7"` → 7), `poll_403_is_pending`, `poll_done_exchanges_and_stores` (Tausch-Mock prüft per `body_string_contains("grant_type=authorization_code")`, danach `status().logged_in == true` und E-Mail gesetzt), `logout_clears_store_and_cache` (nach Logout `access()` → `AboLoggedOut` ohne Netzaufruf).
- [ ] **Step 2:** Tests → FAIL.
- [ ] **Step 3:** Implementieren.
- [ ] **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat(core): Gerätecode-Anmeldung für das ChatGPT-Abo`

---

### Task 4: Modellaufruf (SSE) und Modellliste

**Files:**
- Create: `src-tauri/core/src/llm/chatgpt_abo/sse.rs`
- Modify: `src-tauri/core/src/llm/chatgpt_abo/mod.rs`
- Test: `sse.rs` (rein), `mod.rs` (wiremock)

**Interfaces:**
- Consumes: Task 2 (`access()`)
- Produces:
  - `pub fn text_from_sse(body: &str) -> Result<String>` — sammelt `data:`-Zeilen; verkettet `delta` aus Ereignissen mit `"type": "response.output_text.delta"`; Ereignis `response.failed` oder `error` → `AppError::Llm` mit der Meldung daraus; leeres Ergebnis → `AppError::Llm("leere Antwort")`; Ergebnis getrimmt
  - `impl LlmProvider for ChatgptAboProvider` — `id()` = `"chatgpt-abo"`; `complete(system, user, model)`: POST `{api_base}/responses` mit Body `{model, instructions: system, input: [{type:"message", role:"user", content:[{type:"input_text", text:user}]}], stream: true, store: false}` und den Kopfzeilen aus Global Constraints; Body komplett lesen (`resp.text()`), dann `text_from_sse`. HTTP 401 → Cache leeren und **einmal** neu versuchen; zweites 401 → `AboLoggedOut`. Timeout des Clients 30 s (wie `OpenAiCompatProvider`)
  - `pub async fn list_models(&self) -> Result<Vec<String>>` — GET `{api_base}/models?client_version=9.0.0`; Antwort `{models: [{slug, visibility, priority}]}`; nur `visibility == "list"`, sortiert nach `priority` aufsteigend (fehlend = ans Ende), Rückgabe der `slug`s

- [ ] **Step 1: Failing tests:**
  - `sse_concatenates_deltas` — Body mit zwei Deltas `"Hallo "` + `"Welt."` und `response.completed` → `"Hallo Welt."`
  - `sse_failed_event_is_error`, `sse_without_text_is_error`
  - `complete_sends_required_fields` — wiremock prüft Header `chatgpt-account-id`, `originator: codex_cli_rs`, `OpenAI-Beta: responses=experimental` und per `body_partial_json` `{"stream": true, "store": false, "instructions": "SYS"}`; Body enthält kein `max_output_tokens`
  - `complete_retries_once_on_401` (erst 401, dann 200 → ok; Refresh-Mock `expect(2)`)
  - `list_models_filters_and_sorts` — `[{slug:"b",visibility:"list",priority:2},{slug:"x",visibility:"hide",priority:0},{slug:"a",visibility:"list",priority:1}]` → `["a","b"]`; Mock prüft `query_param("client_version","9.0.0")`
- [ ] **Step 2:** Tests → FAIL.
- [ ] **Step 3:** Implementieren.
- [ ] **Step 4:** Tests → PASS.
- [ ] **Step 5:** Commit `feat(core): Nachbearbeitung und Modellliste über das ChatGPT-Abo`

---

### Task 5: Orchestrator meldet „Abo abgemeldet“

**Files:**
- Modify: `src-tauri/core/src/orchestrator.rs`
- Test: `#[cfg(test)]` in `orchestrator.rs`

**Interfaces:**
- Produces:
  - Feld `pub on_abo_logged_out: Option<Arc<dyn Fn() + Send + Sync>>` im `Orchestrator`
  - `fn report_post_processing_error(err: &AppError, cb: &Option<Arc<dyn Fn() + Send + Sync>>)` — ruft `cb` genau dann, wenn `err` ein `AppError::AboLoggedOut` ist; wird im bestehenden `Err(e)`-Zweig der Nachbearbeitung zusätzlich zum `eprintln!` aufgerufen. Das Rohtranskript wird weiter eingefügt.
  - „Einmal pro Sitzung“ ist **nicht** Sache des Orchestrators, sondern des Callbacks (Task 6).

- [ ] **Step 1: Failing tests:** `abo_logged_out_triggers_callback` (Zähler-Closure mit `AtomicUsize`, Fehler `AboLoggedOut` → 1) und `other_llm_error_does_not_trigger` (`AppError::Llm` → 0).
- [ ] **Step 2:** Tests → FAIL.
- [ ] **Step 3:** Implementieren; im Struct-Literal in `src-tauri/src/main.rs` vorerst `on_abo_logged_out: None`.
- [ ] **Step 4:** Tests → PASS; `cargo check -p dictatr` sauber.
- [ ] **Step 5:** Commit `feat(core): Orchestrator meldet abgemeldetes Abo`

---

### Task 6: Tauri-Verdrahtung, IPC-Befehle, Benachrichtigung

**Files:**
- Create: `src-tauri/src/abo.rs`
- Modify: `src-tauri/src/main.rs`, `src-tauri/src/commands.rs`, `src-tauri/Cargo.toml`, `src-tauri/capabilities/default.json`

**Interfaces:**
- Consumes: Tasks 1–5
- Produces (Tauri-Befehle, Argumente in camelCase aus TS):
  - `type AboRegistry = Arc<parking_lot::Mutex<HashMap<Uuid, Arc<ChatgptAboProvider>>>>` als Tauri-State; `fn abo_provider(reg, id) -> Arc<ChatgptAboProvider>` holt oder legt an (`KeyringAboStore::new(id)`, `Endpoints::default()`)
  - `abo_start_login(provider_id: Uuid) -> Result<DeviceStart, String>` — öffnet zusätzlich `verification_url` über `tauri-plugin-shell` (`ShellExt::shell().open`)
  - `abo_poll_login(provider_id: Uuid, device_auth_id: String, user_code: String) -> Result<LoginPoll, String>` — bei `Done` die statische `ABO_HINT_SHOWN: AtomicBool` auf `false` zurücksetzen
  - `abo_status(provider_id: Uuid) -> AboStatus`
  - `abo_logout(provider_id: Uuid) -> ()`
  - `abo_list_models(provider_id: Uuid) -> Result<Vec<String>, String>`
  - Copy der Benachrichtigung exakt: Titel `Dictatr`, Text `ChatGPT-Abo abgemeldet – Text unkorrigiert eingefügt. Bitte unter LLM-Provider neu anmelden.`

- [ ] **Step 1:** `tauri-plugin-notification = "2"` in `src-tauri/Cargo.toml`, Plugin in `main.rs` registrieren (nach single-instance), `"notification:default"` in `capabilities/default.json`. API vorher über Context7 prüfen.
- [ ] **Step 2:** `abo.rs` mit Registry und den fünf Befehlen; in `invoke_handler` eintragen.
- [ ] **Step 3:** `main.rs`: Registry beim Start befüllen — für jeden Anbieter mit `ProviderType::ChatgptAbo` **ohne** API-Key-Prüfung ein Provider aus der Registry in `providers` eintragen (nicht in `provider_keys`). `on_abo_logged_out` setzen: Closure, die per `ABO_HINT_SHOWN.swap(true)` nur beim ersten Mal die Benachrichtigung über `run_on_main_thread` zeigt.
- [ ] **Step 4:** `commands.rs::test_llm_provider`: Zweig für `ChatgptAbo` ohne Keyring-Key; nutzt den Registry-Provider; Modell = `default_model`, sonst erstes aus `models`, sonst Fehler `Kein Modell gewählt – bitte „Modelle aktualisieren“`.
- [ ] **Step 5:** `cargo check -p dictatr` sauber, `cargo test -p dictatr-core` grün (bis auf den bekannten flaky Test).
- [ ] **Step 6:** Commit `feat: ChatGPT-Abo-Befehle, Registry und Windows-Benachrichtigung`

---

### Task 7: Oberfläche

**Files:**
- Modify: `src/types.ts`, `src/ipc.ts`, `src/pages/Providers.tsx`, `src/pages/Profiles.tsx`

**Interfaces:**
- Consumes: Befehle aus Task 6
- Produces:
  - `ProviderType` um `"chatgpt_abo"` erweitert; `LlmProviderConfig.models?: string[]`
  - `ipc.aboStartLogin(id)`, `aboPollLogin(id, deviceAuthId, userCode)`, `aboStatus(id)`, `aboLogout(id)`, `aboListModels(id)` mit Typen `DeviceStart`, `LoginPoll`, `AboStatus`

- [ ] **Step 1:** `Providers.tsx`: Typ „ChatGPT (Abo)“ in der Auswahl; Preset mit leerer `base_url` und `default_model: ""`. Für diesen Typ statt Basis-URL/API-Key: Status-Zeile („Nicht angemeldet“ / „Angemeldet als <E-Mail>“, beim Laden per `aboStatus`), Knöpfe „Anmelden“ / „Abmelden“, „Modelle aktualisieren“, „Verbindung testen“ (bestehender `testLlmProvider`). Anmelden: `aboStartLogin` → Code groß anzeigen, Link als Text, Hinweis „Code im Browser eingeben“; alle `interval_secs` `aboPollLogin`, bis `Done` (dann Status neu laden) oder 15 Minuten vorbei. „Modelle aktualisieren“: Liste in `models` des Anbieters schreiben und über den vorhandenen Speicherweg (`saveConfig` des ganzen Configs) sichern; Fehler sichtbar unter dem Knopf.
- [ ] **Step 2:** `Profiles.tsx`: Ist der gewählte Nachbearbeitungs-Anbieter `chatgpt_abo`, wird „Modell“ ein `<select>` aus `models`; ein gesetztes Modell, das nicht in der Liste steht, bleibt als Option mit Zusatz „(nicht mehr gelistet)“ erhalten. Ist `models` leer: Hinweis „Bitte unter LLM-Provider ‚Modelle aktualisieren‘“. In der Anbieterauswahl für „LLM-Provider (Chat-Audio)“ Anbieter vom Typ `chatgpt_abo` ausfiltern.
- [ ] **Step 3:** `bun.exe x tsc --noEmit` → 0 Fehler; `cargo check -p dictatr` sauber.
- [ ] **Step 4:** Commit `feat(ui): ChatGPT-Abo-Anbieter mit Anmeldung und Modellauswahl`

---

### Task 8: Abnahme am echten Abo und Doku

Braucht den Nutzer am PC (Gerätecode bestätigt nur ein Mensch; Fenster sind aus der WSL-Sitzung unsichtbar).

**Files:**
- Modify: `docs/CHANGELOG.md` (Abschnitt `## Unreleased`), `CLAUDE.md` (Phasen-Stand, Key Files), Vault `knowledge/concepts/dictatr.md` + `daily/2026-12-01.md` (oder Tag der Abnahme)

- [ ] **Step 1:** Nutzer startet `bun run tauri dev`, legt „ChatGPT (Abo)“ an, **startet die App einmal neu** (Anbieter muss beim Start existieren), meldet sich an. Erwartet: „Angemeldet als …“.
- [ ] **Step 2:** „Modelle aktualisieren“ → Liste nicht leer, interne Modelle fehlen. Ergebnis (Anzahl, Beispiele) notieren.
- [ ] **Step 3:** Profil auf Abo-Nachbearbeitung stellen, diktieren. Terminal-Zeilen `[orch] transcription done` → `[orch] injecting` mitnehmen; Wartezeit der Nachbearbeitung messen (Zeitstempel oder Stoppuhr). Weicht die SSE-Struktur ab (kein Text trotz 200), echten Body ins Log schreiben lassen und `text_from_sse` samt Test anpassen.
- [ ] **Step 4:** Wartezeit über 3 s? Dann `reasoning: {effort: "low"}` (bzw. was das Modell annimmt) im Body probieren und erneut messen; nur übernehmen, wenn es spürbar schneller ist und das Modell es akzeptiert.
- [x] **Step 5:** Abmelden → diktieren → Benachrichtigung erscheint genau einmal, Rohtext wird eingefügt; zweites Diktat ohne erneute Meldung.
- [ ] **Step 6:** Doku nachziehen (CHANGELOG mit Messwerten, CLAUDE.md, Vault inkl. Gotchas aus Step 3/4), Commit `docs: ChatGPT-Abo als Nachbearbeitungs-Anbieter`.
