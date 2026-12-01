# ChatGPT-Abo als Anbieter für die Nachbearbeitung

Stand: 01.12.2026 · Status: Entwurf, zur Freigabe

## Absicht

Die Nachbearbeitung des Diktats (Großschreibung, Satzzeichen, Fachbegriffe) soll
alternativ über das vorhandene **ChatGPT-Abo** laufen statt über einen API-Key mit
Abrechnung pro Aufruf. Die Anmeldung erfolgt per Knopf in der App, so wie in
SmartCon AI OS. Neue Modelle sollen sich per Knopf in die Auswahl holen lassen.

## Ziele

- Neuer Anbietertyp **„ChatGPT (Abo)“** im Tab „LLM-Provider“, wählbar in jedem Profil
  unter „Post-Processing“.
- Knopf **„Anmelden“**: Gerätecode-Anmeldung bei OpenAI. Dictatr zeigt Code und Link,
  öffnet den Link im Browser und meldet „Angemeldet als <E-Mail>“, sobald bestätigt.
- Knopf **„Abmelden“**.
- Knopf **„Modelle aktualisieren“**: holt die aktuelle Modellliste des Abos und legt sie
  am Anbieter ab. Im Profil wird das Modell dann aus dieser Liste gewählt.
- Knopf **„Verbindung testen“** (wie „API-Key testen“ bei den anderen Anbietern).
- Kurze Wartezeit: ein HTTP-Aufruf pro Diktat, kein Programmstart.

## Nicht-Ziele

- Transkription über das Abo (der Endpunkt nimmt kein Audio).
- Anzeige des Abo-Kontingents (AI OS hat das, hier nicht gefragt).
- Kimi oder andere Abos.
- Umstellung der Oberfläche auf Design V3 (eigener Auftrag).
- Behebung der bekannten Einschränkung, dass ein **neu angelegter** Anbieter erst nach
  einem Neustart in der Nachbearbeitung greift (gilt für alle Anbietertypen).

## Anti-Ziele

- **Niemals** die Codex-Anmeldung des Nutzers (`%USERPROFILE%\.codex\auth.json`) lesen,
  übernehmen oder verändern. Das Refresh-Token rotiert bei jeder Erneuerung; zwei
  Besitzer desselben Tokens melden sich gegenseitig ab (in PMS/AI OS belegt).
  Dictatr hat seine **eigene** Anmeldung.
- Kein echter Token-Refresh gegen fremde Anmeldungen zu Testzwecken.
- Kein stilles Weiterarbeiten mit kaputter Anmeldung: Ist das Abo abgemeldet, zeigt der
  Anbieter das im Tab „LLM-Provider“ an und bietet „Anmelden“ an.

## Rahmenbedingungen

- Die Endpunkte sind **nicht offiziell dokumentiert**. Alle Werte stammen aus
  SmartCon AI OS (`/mnt/synology/Coding/DSS-AI-OS/src/lib/abo-auth/*`,
  `src/agent/providers.ts`), dort am echten Abo gemessen (01.09.–19.11.2026).
- Dictatr ist eine Desktop-App ohne Server: kein zweiter Prozess, der dieselbe Anmeldung
  benutzt. Aufrufe und Erneuerungen innerhalb der App laufen trotzdem über eine Sperre,
  damit nie zwei Erneuerungen gleichzeitig dasselbe Refresh-Token verbrauchen.
- Geheimnisse gehören in den OS-Keyring (Windows-Anmeldeinformationsspeicher, macOS
  Keychain), nicht in `config.json`. Der Windows-Speicher fasst pro Eintrag höchstens
  2.560 Byte; ein Zugriffstoken von OpenAI kann darüber liegen.
- `dictatr-core` bleibt frei von Tauri (Logik dort, Befehle in `src-tauri/src`).

## Ansätze

| | Weg | Bewertung |
|---|---|---|
| **A** | **Direkt über HTTP wie AI OS:** Gerätecode-Anmeldung und Aufrufe aus Rust | **Gewählt.** Keine Wartezeit durch Programmstart, nichts zu installieren. Risiko: undokumentierte Endpunkte. |
| B | Codex-CLI wie Transcribe/PMS (`codex.exe` laden, `codex exec` pro Diktat) | Rund 7 s extra pro Diktat, nachgeladene ausführbare Datei. Verworfen wegen der Wartezeit. |

Der Nutzer hat am 01.12.2026 Weg A gewählt („A, wie in AI OS“). Statt „CLI aktualisieren“
gibt es deshalb „Modelle aktualisieren“.

## Entwurf

### Endpunkte (aus AI OS übernommen)

| Zweck | Aufruf |
|---|---|
| Anmeldung starten | `POST https://auth.openai.com/api/accounts/deviceauth/usercode`, JSON `{client_id}` → `device_auth_id`, `user_code`, `interval` (String), `expires_at` |
| Nutzer bestätigt | im Browser unter `https://auth.openai.com/codex/device` |
| Anmeldung abfragen | `POST https://auth.openai.com/api/accounts/deviceauth/token`, JSON `{device_auth_id, user_code}`. **403 = wartet noch** (kein Fehler). Danach `authorization_code` + `code_verifier` |
| Code tauschen | `POST https://auth.openai.com/oauth/token`, **form-encoded**: `grant_type=authorization_code`, `code`, `code_verifier`, `redirect_uri=https://auth.openai.com/deviceauth/callback`, `client_id` |
| Token erneuern | `POST https://auth.openai.com/oauth/token`, **JSON**: `grant_type=refresh_token`, `refresh_token`, `client_id` |
| Modellaufruf | `POST https://chatgpt.com/backend-api/codex/responses`, Responses-API, **`stream: true`, `store: false`, ohne `max_output_tokens`** |
| Modellliste | `GET https://chatgpt.com/backend-api/codex/models?client_version=9.0.0` |

- `client_id` = `app_EMoamEEZ73f0CkXaXp7hrann`.
- Kopfzeilen für Modellaufruf und Modellliste: `Authorization: Bearer <access>`,
  `chatgpt-account-id: <id>`, `originator: codex_cli_rs`; beim Modellaufruf zusätzlich
  `OpenAI-Beta: responses=experimental`.
- `chatgpt-account-id` steht im Zugriffstoken (JWT) unter dem Claim
  `https://api.openai.com/auth` → `chatgpt_account_id`, die E-Mail unter
  `https://api.openai.com/profile` → `email`.
- `client_version=9.0.0` absichtlich weit über jeder echten Codex-Version: Der Endpunkt
  verschweigt Modelle, deren `minimal_client_version` darüber liegt (AI OS, 19.11.2026).
- Die Antwort ist ein SSE-Strom; der Text kommt in `response.output_text.delta`-Ereignissen,
  das Ende mit `response.completed`. Systemprompt geht als `instructions`, das Transkript
  als einzelne Nutzernachricht in `input`.

### Speicherung

- Im Keyring je Anbieter (Schlüssel z. B. `named-chatgpt_abo-<provider-uuid>`): nur das
  **Refresh-Token** und die Konto-ID. Das Zugriffstoken lebt nur im Speicher und wird beim
  ersten Aufruf nach dem Start sowie 5 Minuten vor Ablauf erneuert.
- Jede Erneuerung schreibt das neue Refresh-Token **sofort** zurück. Kommt kein neues,
  bleibt das alte.
- Als abgemeldet gilt das Abo **nur bei HTTP 400 oder 401** auf die Erneuerung (etwa
  `invalid_grant`): Dann wird der Keyring-Eintrag gelöscht. 5xx, 429, eine
  Cloudflare-Challenge (403 mit HTML) und Netzwerkfehler gelten als vorübergehend und
  löschen nichts. *(Entscheidung Claude, Gutachter-Check: Auf einem Desktop in
  wechselnden Netzen würde „jede Nicht-ok-Antwort löscht“ wie in AI OS unnötig
  Neuanmeldungen erzwingen, zumal nach jedem Programmstart erneuert wird.)*
- Am Anbieter in `config.json`: die zuletzt geholte Modellliste (`models: Vec<String>`,
  `#[serde(default)]`, alte Konfigurationen laden weiter). **Geschrieben wird sie von der
  Oberfläche, nicht von Rust:** Der Befehl „Modelle aktualisieren“ gibt die Liste zurück,
  die Oberfläche legt sie am Anbieter ab und speichert wie gewohnt die ganze
  Konfiguration. *(Entscheidung Claude: Die Oberfläche speichert bei jeder Änderung die
  komplette `config.json` aus ihrem eigenen Stand und würde einen Schreibvorgang aus Rust
  sonst wieder überschreiben.)*
- Die E-Mail wird nicht gespeichert: Der Statusbefehl liest sie bei Bedarf aus dem Token.

### Einbindung in Dictatr

- `ProviderType::ChatgptAbo` (serde `chatgpt_abo`). Kein API-Key, keine Basis-URL im
  Formular.
- Neues Modul `dictatr-core/src/llm/chatgpt_abo.rs` mit Anmeldung, Erneuerung,
  Modellliste und `impl LlmProvider` (`complete(system, user, model)`).
- `main.rs` legt für **jeden** Anbieter dieses Typs beim Start ein Objekt an, auch ohne
  Anmeldung. Die Anmeldedaten liest es erst beim Aufruf aus dem Keyring. So greift eine
  Anmeldung **ohne Neustart**, solange der Anbieter beim Start schon existierte.
  `test_llm_provider` bekommt denselben Zweig.
- Neue Tauri-Befehle: Anmeldung starten, Anmeldestatus abfragen, abmelden, Modelle
  aktualisieren. Den Link öffnet die App über das vorhandene `tauri-plugin-shell`.
- **Tab „LLM-Provider“**, Typ „ChatGPT (Abo)“: statt des API-Key-Felds der Anmeldestatus
  („Nicht angemeldet“ / „Angemeldet als …“), Knöpfe „Anmelden“ bzw. „Abmelden“,
  „Modelle aktualisieren“, „Verbindung testen“. Während der Anmeldung: Code groß sichtbar,
  Link, Hinweis „Code im Browser eingeben“.
- **Tab „Profile“**: Ist der gewählte Nachbearbeitungs-Anbieter ein Abo, wird „Modell“ eine
  Auswahl aus der gespeicherten Liste. Bei den anderen Typen bleibt das freie Textfeld.
  Fällt ein gewähltes Modell beim Aktualisieren aus der Liste, bleibt es im Profil stehen
  und wird weiter benutzt; die Auswahl zeigt es mit dem Zusatz „(nicht mehr gelistet)“.
  Rust fasst beim Aktualisieren keine Profile an. *(Entscheidung Claude.)*
- Schlägt die Nachbearbeitung fehl, bleibt es beim heutigen Verhalten: Das Rohtranskript
  wird eingefügt, der Fehler steht im Log.
- **Abmeldung beim Diktat sichtbar machen (Entscheidung Nutzer, 01.12.2026):** Scheitert die
  Nachbearbeitung, weil das Abo abgemeldet ist (nie angemeldet oder Erneuerung mit 400/401
  abgelehnt), zeigt Dictatr **einmal pro Sitzung** eine Windows-Benachrichtigung:
  „ChatGPT-Abo abgemeldet – Text unkorrigiert eingefügt. Bitte unter LLM-Provider neu
  anmelden.“ Der Rohtext wird trotzdem eingefügt. Nach einer erfolgreichen Neuanmeldung
  darf die Meldung in derselben Sitzung wieder einmal erscheinen.
  - Dafür ein eigener Fehlerfall „Abo abgemeldet“ in `AppError`, damit er sich von
    vorübergehenden Fehlern (Netz, 5xx) unterscheiden lässt; nur er löst die Meldung aus.
  - Rückkanal wie beim vorhandenen `state_observer`: ein optionaler Callback im
    Orchestrator, den `main.rs` mit dem Tauri-Benachrichtigungs-Plugin
    (`tauri-plugin-notification`, neue Abhängigkeit samt Capability) verdrahtet. Der Core
    bleibt frei von Tauri.
  - Andere Fehler der Nachbearbeitung lösen keine Meldung aus (nicht gefragt).

## Offen für die Umsetzung

- Die genaue Ereignisstruktur des SSE-Stroms und welche Felder die Modellliste trägt
  (z. B. `visibility`), am echten Abo prüfen. Nur Modelle zeigen, die für die Liste gedacht
  sind.
- Ob ein `reasoning`-Parameter mit niedriger Stufe die Antwort spürbar beschleunigt, messen.
  Das Ziel ist die kürzeste Wartezeit bei einer reinen Korrekturaufgabe.
- Tatsächliche Länge von Refresh- und Zugriffstoken prüfen (2.560-Byte-Grenze); das
  Zugriffstoken bleibt so oder so nur im Speicher.
- Tests: SSE-Auswertung, JWT-Claims, Ablauf- und Erneuerungslogik (inkl. „Ablehnung löscht,
  Netzwerkfehler nicht“) gegen wiremock, ohne echte Tokens.
