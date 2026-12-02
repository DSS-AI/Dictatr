# CLAUDE.md

Guidance für Claude Code in diesem Repo.

## Project Overview

**Dictatr** — leichtgewichtige Desktop-Diktier-App für Windows (später macOS). Self-hosted Alternative zu [wisprflow.ai](https://www.wisprflow.ai).

Läuft im Hintergrund, wird per globalem Hotkey aktiviert, transkribiert Sprache (Whisper) und fügt den Text an der aktuellen Cursor-Position ein. Multi-LLM-Post-Processing für Korrektur und Umformulierung. User wählt den LLM-Provider frei.

GitHub: https://github.com/DSS-AI/Dictatr

---

## Tech Stack

| Technology | Purpose |
|---|---|
| Rust 1.80+ | Backend-Core (Audio, Hotkey, Transcription, State-Machine) |
| Tauri 2.x | Desktop-App-Framework, cross-platform Win+Mac |
| React 18 + TypeScript | Settings-UI im Tauri-Webview |
| Bun | JS-Runtime + Paketmanager |
| Vite 5 | Build-Tool für Frontend |
| cpal | Audio-Capture cross-platform |
| whisper-rs | Lokales Whisper (whisper.cpp via FFI) |
| enigo | Keystroke-Simulation (Text-Injection) |
| global-hotkey | Globale Hotkey-Registrierung |
| rusqlite | Lokale History-DB |
| keyring | OS-Keyring (Credential Manager / Keychain) |

---

## Workspace-Architektur

Cargo-Workspace mit zwei Crates:

- **`dictatr-core`** (`src-tauri/core/`) — reine Logik, keine Tauri-Deps. Alle Module testbar ohne GUI-Stack. Enthält: audio, config, error, history, hotkey, inject, llm, orchestrator, secrets, state, transcription.
- **`dictatr`** (`src-tauri/`) — Tauri-Binary mit IPC-Commands, Tray, Overlay, main.rs-Verdrahtung.

Frontend-Code liegt in `src/` (React + TS).

---

## Commands

```bash
# Frontend-Deps installieren
bun install

# Dev-Build (Hot-Reload)
bun run tauri dev

# Release-Build (MSI auf Windows)
bun run tauri build

# Core-Tests (Linux: läuft ohne whisper-rs)
cd src-tauri && cargo test -p dictatr-core

# TypeScript-Check
bunx tsc --noEmit
```

---

## Project Structure

```
Dictatr/
├── .github/workflows/release.yml     # CI-Release: v*-Tag-Push baut signiert auf windows-latest
├── CLAUDE.md, README.md, TECH_STACK.md  # Projekt-Doku, Versionen
├── package.json, bun.lock            # Frontend-Deps + Tauri-Skripte
├── tsconfig*.json, vite.config.ts    # TS- und Vite-Konfig
├── index.html, public/               # Frontend-Entry, statische Assets
├── src/                              # React-App
│   ├── App.tsx, main.tsx, index.css, ipc.ts, types.ts
│   ├── lib/updater.ts                # Tauri-Updater-Hook (check + downloadAndInstall)
│   ├── components/                   # HotkeyRecorder, LevelMeter, InfoTip, UpdateBanner, SaveStatus
│   └── pages/                        # Profiles, Vocabulary, TextBlocks (Prompt-Manager), SpeechRecognition, Providers (KI-Anbieter), Audio (Mikrofon), General, History (Verlauf); Models ist nur noch Baustein von SpeechRecognition
├── src-tauri/                        # Rust-Workspace-Root + Tauri-Binary
│   ├── Cargo.toml                    # Workspace + dictatr-binary-Manifest
│   ├── tauri.conf.json               # Tauri-App-Konfig (inkl. plugins.updater)
│   ├── icons/                        # App-Icons (icon.ico, tray-*.png)
│   ├── src/                          # Tauri-Binary (main.rs, commands.rs, tray.rs, overlay.rs, models.rs)
│   └── core/                         # dictatr-core Crate (reine Logik, testbar)
│       ├── Cargo.toml
│       └── src/
│           ├── lib.rs
│           ├── audio/                # capture, controller, ringbuffer
│           ├── config/               # profile, provider, general (inkl. check_updates-Flag)
│           ├── error.rs, state.rs, secrets.rs, hotkey.rs, hotkey_ll.rs, inject.rs
│           ├── history/              # SQLite-Store
│           ├── llm/                  # openai_compat, anthropic, prompt, chatgpt_abo/ (Gerätecode-Login, Token-Store, SSE)
│           ├── transcription/        # remote, local, llm (Chat-Audio)
│           └── orchestrator.rs
└── docs/
    ├── BUILD-WINDOWS.md              # Windows-Build-Guide
    ├── BUILD-MACOS.md                # macOS-Build-Guide
    ├── RELEASE.md                    # Release-Prozess (CI primär, manuell Fallback)
    ├── CHANGELOG.md                  # Versions-Log
    ├── HANDOFF-prompt-manager.md     # Übergabe-Notiz Prompt-Manager (v0.1.10)
    └── superpowers/                  # Specs + Implementierungspläne
        ├── specs/                    # 2026-04-13 Dictation-Design, 2026-12-01 ChatGPT-Abo
        └── plans/                    # 2026-04-13 Phase-1-MVP, 2026-12-01 ChatGPT-Abo, 2026-12-01 Design V3 + UI-Fixes
```

`.claude/` (Projekt-lokale Commands/Skills/Context), `.dictatr/` (Updater-Private-Key auf Windows) und `aios-uploads/` (lokale Screenshots) sind gitignored und nicht im Repo.

---

## Architektur-Überblick

```
Global-Hotkey → AudioCapture (16 kHz mono, Ringbuffer)
             → State-Machine (Idle/Recording/Transcribing/Injecting)
             → TranscriptionBackend (remote GPU-Server ODER lokales whisper.cpp)
             → [optional] LLM-Post-Processing (openai-compat / anthropic / ollama)
             → Text-Injection via enigo (Clipboard-Fallback)
             → History (SQLite) + Tray-Icon-Update
```

Profile binden Hotkey + Backend + Sprache + Post-Processing-Einstellungen zusammen. Mehrere Profile parallel (z.B. „schnell", „E-Mail formal", „Englisch").

---

## Konfiguration & Datenpfade (Windows)

| Pfad | Inhalt |
|---|---|
| `%APPDATA%\dss\Dictatr\config\config.json` | Profile, LLM-Provider-Metadaten, UI-Einstellungen |
| `%APPDATA%\dss\Dictatr\data\vocabulary.txt` | Eigene Begriffe (eine Zeile pro Eintrag) |
| `%APPDATA%\dss\Dictatr\data\history.db` | SQLite-History |
| `%APPDATA%\dss\Dictatr\data\models\ggml-*.bin` | Lokales Whisper-Modell (~140 MB, separat runterladen) |
| Windows Credential Manager | API-Keys (Service „Dictatr") |

macOS-Äquivalent: `~/Library/Application Support/de.dss.Dictatr/`.

---

## Testing

```bash
# Rust-Unit-Tests (dictatr-core)
cd src-tauri && cargo test -p dictatr-core

# TypeScript-Typecheck
bunx tsc --noEmit
```

Stand 01.12.2026 (v0.1.11 mit ChatGPT-Abo + Design V3.1): **81 von 82 Rust-Unit-Tests grün** (1 ignored) (Ringbuffer, Resample, State-Machine, Hotkey-Parsing, Config-Serde, Profile-Validation, History, Prompt-Builder, wiremock für RemoteWhisper + OpenAI-compat, Whisper-Post-Filter wie `collapse_repetitions`/`strip_trailing_hallucinations`). Der wiremock-basierte `transcribes_against_mock_server` war nicht flaky, sondern veraltet (Mock-Pfad `/api/dictate` statt `/v1/audio/transcriptions`) und ist repariert. TS-Check 0 Fehler.

---

## Phasen-Stand

### Phase 1 MVP — ✅ abgeschlossen

- Tauri-Skeleton, Settings-UI (inzwischen 8 Seiten in 4 Gruppen, siehe unten), Tray-Icon, Overlay
- Audio-Capture + globale Hotkeys (push-to-talk + toggle)
- TranscriptionBackend-Trait + RemoteWhisperBackend (HTTP) + LocalWhisperBackend (whisper.cpp)
- LlmProvider-Trait + OpenAI-compat + Anthropic-Adapter + Prompt-Builder
- Orchestrator mit Auto-Fallback (Remote offline → Local)
- SQLite-History, OS-Keyring für API-Keys
- Text-Injection via enigo mit Clipboard-Fallback

### MSI-Build — 2026-04-14 verifiziert

MSI wurde via `bun run tauri build` auf dem Windows-Host erstellt, auf einem frischen Windows-11-Test-Rechner installiert und erfolgreich gestartet.

### Phase 2 — Auto-Updater (ab 2026-04-14, funktionsfähig mit v0.1.3)

- `tauri-plugin-updater` + `tauri-plugin-process`, `plugins.updater`-Endpoint auf `https://github.com/DSS-AI/Dictatr/releases/latest/download/latest.json`
- Auto-Check beim App-Start (abschaltbar via `general.check_updates`), manueller Button auf der Seite Allgemein, `UpdateBanner` mit Download-Progress + Relaunch
- CI-Workflow `.github/workflows/release.yml` baut Matrix `windows-latest` + `macos-latest (aarch64)` auf jedem `v*`-Tag-Push; `tauri-action` mergt die `latest.json`-Plattform-Einträge
- **Zwei Pflicht-Configs** (sonst ist der Updater tot):
  - `src-tauri/capabilities/default.json` grantet `core:default` + `updater:default` + `process:default` — ohne das scheitert der Webview-Call mit „not allowed by ACL" und `getVersion()` liefert nichts.
  - `bundle.createUpdaterArtifacts: true` in `tauri.conf.json` — ohne das markiert `tauri-cli` die `.msi.zip`/`.app.tar.gz` nicht als Updater-Bundles, `tauri-action` skippt den `latest.json`-Upload stillschweigend, Release enthält nur Binaries (genau der Fehler in v0.1.2).
- Einmaliges Setup: `bunx @tauri-apps/cli signer generate` auf Windows, Pubkey in `tauri.conf.json`, Private Key + Passwort als Repo-Secrets (`TAURI_SIGNING_PRIVATE_KEY` / `_PASSWORD`) und **lokal als User-Env-Vars** (mit `createUpdaterArtifacts=true` verlangt auch `bun run tauri build` lokal die Keys — MSI wird trotzdem fertig, nur der Signing-Schritt scheitert).
- Details + Troubleshooting: [`docs/RELEASE.md`](docs/RELEASE.md), Versions-History: [`docs/CHANGELOG.md`](docs/CHANGELOG.md).

### Phase 3 — macOS-Port (in Arbeit, `feat/macos-port` gemerged 2026-04-15)

- Cross-platform Keystroke-Injection via enigo; `tools/macos-*.sh`-Wrappers für cmake/clang
- Whisper-Halluzinations-Fixes (Non-Speech-Token-Suppression, Temperature-Fallback, Trailing-Hallucination-Stripper)
- TCC-Permission-Fix: `tools/macos-resign.sh` re-signiert ad-hoc ohne Hardened Runtime (sonst schluckt macOS 26 den Mic-Dialog stumm)
- **Offen:** Developer-ID-Signatur + Notarization, Kontext-aware Prompts, Command-Mode

### ChatGPT-Abo und Design V3.1 (released als v0.1.11, 01.12.2026)

- **ChatGPT-Abo als Nachbearbeitungs-Anbieter** (Typ `chatgpt_abo`): Anmeldung per Gerätecode, Token im Keyring, Modellliste und Nachbearbeitung per SSE. Abnahme am echten Abo bestanden, Abmelde-Test am 02.12.2026 ebenfalls (Benachrichtigung genau einmal, Rohtext eingefügt). Offen ist ein Test von `reasoning: {effort: "low"}` als Beschleunigung (vor dem Merge ungemessen wieder entfernt).
- **Design V3.1** (DSS-Design-System, Single Source im Vault `DSS-CI/design-system.md`, keine Projektkopie): reines CSS in `src/index.css`, Geist lokal über `@fontsource-variable`.
- **Menüführung:** Diktieren (Profile, Wörterbuch, Prompt-Manager), Dienste (Spracherkennung, KI-Anbieter), Gerät & App (Mikrofon, Allgemein), Verlauf. Alte Pfade leiten in `App.tsx` um.
- Details: [`docs/CHANGELOG.md`](docs/CHANGELOG.md), Spec und Pläne unter `docs/superpowers/`.

---

## Key Files

| File | Purpose |
|---|---|
| `src-tauri/src/main.rs` | Tauri-Setup, verdrahtet Orchestrator + Audio + Hotkey + Tray |
| `src-tauri/src/commands.rs` | IPC-Commands (Config-CRUD, History, API-Keys) |
| `src-tauri/core/src/orchestrator.rs` | Kern-Event-Loop: Hotkey → Audio → Transcribe → LLM → Inject |
| `src-tauri/core/src/audio/controller.rs` | Send-sicherer Wrapper um AudioCapture |
| `src-tauri/core/src/transcription/{remote,local}.rs` | Backend-Implementierungen |
| `src-tauri/core/src/llm/{openai_compat,anthropic}.rs` | LLM-Provider-Adapter |
| `src-tauri/core/src/llm/chatgpt_abo/` | ChatGPT-Abo: Gerätecode-Login, Token-Erneuerung, Keyring-Store, SSE |
| `src-tauri/src/abo.rs` | Tauri-Befehle fürs Abo, Abmelde-Benachrichtigung |
| `src/pages/SpeechRecognition.tsx` | Seite Spracherkennung: GPU-Server, Cloudflare, Verbindungstest, lokale Modelle |
| `src/pages/Profiles.tsx` | Zentrale Settings-UI für Dictation-Profile |
| `docs/BUILD-WINDOWS.md` | Windows-Build-Guide für neue Umgebungen |
| `docs/superpowers/specs/2026-04-13-*-design.md` | Design-Dokument |
| `docs/superpowers/plans/2026-04-13-*-phase1-mvp.md` | Implementation-Plan mit 20 Tasks |

---

## Notes

- **Branch-Strategie (seit 01.12.2026):** `master` ist der einzige Hauptzweig und trägt alle Releases. `feat/phase1-mvp` (Arbeitszweig bis v0.1.10) und `feat/macos-port` wurden per Fast-Forward nach `master` übernommen und gelöscht. Neue Arbeit in kurzlebigen Feature-Branches von `master` aus.
- **Build-Abhängigkeiten auf Linux:** cpal braucht `libasound2-dev`, enigo braucht `libxdo-dev`, whisper-rs braucht `cmake` + `clang` + `libclang-dev` (nicht alle auf diesem Debian-Host installiert — Builds auf Windows-Host verschieben, wo MSVC alles mitbringt).
- **Vom NAS-Mount bauen ist verboten:** Build-Artefakte gehören nicht auf die NAS (Locking + Performance). Unter Windows lokal nach `C:\Dev\Dictatr\` klonen.
- **DSS-V-A-Transcribe bleibt unangetastet:** Das Remote-Whisper-Backend spricht den OpenAI-kompatiblen `faster-whisper-server` (speaches) an — Container `dss-v-a-transcribe-whisper-1` aus der DSS-V-A-Transcribe-Compose-Stack, erreichbar unter `http://192.168.178.43:8000/v1/audio/transcriptions` (GPU, RTX 5090). **Nicht** Port 8503 — das ist die Streamlit-App ohne `/v1/audio/transcriptions`-Endpoint. Am DSS-V-A-Transcribe-Code wird von diesem Projekt aus nichts geändert.
- **GPU-Server seit 02.12.2026 über den SC-SYS-Proxy der dss-ki:** In der App (Dienste → Spracherkennung, je PC) Server-Adresse `https://sys-whisper.dsski.smartcon-ai.de` ohne `/v1`, Client-ID beliebig, Client-Secret = Schlüssel der App „Dictatr“ aus der Weiche. Das alte Secret des CF-Tokens `whisper-client` ergibt dort 401. `sys-whisper.dsski…` löst auf die LAN-Adresse `192.168.178.43` auf und ist außerhalb dieses Netzes nicht erreichbar; dort stattdessen die X1Pro-Weiche `https://sys-whisper.x1pro.smartcon-ai.de` nehmen (eigene App „Dictatr“, angelegt 02.12.2026, Schlüssel in der Oberfläche `sys-proxy.x1pro…` unter Apps). Die alte Adresse `x1pro-whisper.smartcon-ai.de` ist tot. Reine Konfiguration, kein Code. Details: Vault `concepts/sc-sys-proxy.md` und `concepts/dictatr.md`.
- **Wenn das Remote-Backend `error sending request for url`/Connection-Fehler liefert:** auf dem Debian-Host prüfen — `docker ps -a | grep whisper` (Container down?), `docker logs dss-v-a-transcribe-whisper-1` (häufig `CUDA out of memory`, weil die RTX 5090 mit SD/LLM geteilt wird), und `nvidia-smi` (bei `Driver/library version mismatch` nach `apt upgrade` ist ein Host-Reboot fällig — DKMS baut das neue Modul, geladenes ≠ installiertes bis zum Neustart). Sofort-Workaround ohne Server: in Dictatr lokales Whisper-Modell laden (Seite „Spracherkennung"), App neu starten, Profil-Backend auf „Lokal".
- **LL-Hook-Dedup & verlorene KeyUps (harter Bug, 2026-06-18):** Wenn eine Hotkey-Aktion den **Vordergrund wechselt** (z.B. ein Fenster öffnet wie der Prompt-Manager), kann Windows das `WM_KEYUP` der Taste verschlucken. Die Auto-Repeat-Dedup im `WH_KEYBOARD_LL`-Hook (`hotkey_ll.rs`) darf sich darauf **nicht** verlassen, dass jedes KeyUp ankommt — sonst bleibt der „gedrückt"-Zustand hängen und der nächste echte Druck wird als Auto-Repeat verschluckt („Hotkey reagiert erst beim zweiten Mal"). Lösung: Auto-Repeat **zeitbasiert** erkennen (`pressed` speichert `Instant`, Schwelle `REPEAT_GAP = 600 ms`), nie über das KeyUp. **Debugging-Lehre:** Bei „Hotkey reagiert nicht zuverlässig" *zuerst* den Event-Pfad am Hook instrumentieren (KeyDown/KeyUp + `pressed`-Status loggen) — **nicht** das Fenster/Fokus-Verhalten. Vordergrund-Trickserei (`AttachThreadInput`/`SetForegroundWindow`-Grab) war hier eine teure Sackgasse.
- **Dev-Rechner Vertrieb (WSL, `dss-ssh`):** Bauen und Git laufen über Windows-Werkzeuge (`cmd.exe`, `powershell.exe`, `git.exe`). Zwei Fallen vom 01.12.2026: (1) `bun install` aus der WSL-Sitzung kopiert Dateien aus dem Bun-Cache mit ACLs nur für `dss-ssh`, der Desktop-Benutzer bekommt dann EPERM auf `node_modules`; Abhilfe `icacls node_modules /reset /T /C /Q`. (2) Linux-`git` kann ein von `git.exe` angelegtes Worktree (`.worktrees/…`) nicht lesen, weil das gitdir ein Windows-Pfad ist; dort immer `git.exe` nehmen. `tauri dev` baut Rust bei Quelländerungen selbst neu.
- **Config ist nicht abwärtskompatibel:** Eine `config.json`, die eine neuere Version geschrieben hat (z. B. Anbietertyp `chatgpt_abo` seit v0.1.11), lässt ältere Versionen beim Laden scheitern. Jede Seite bleibt dann bei „Lade…“, auch „Nach Updates suchen“ unter Allgemein. Abhilfe ist die MSI der neuen Version von Hand. Wer Entwicklerversionen gegen die echte Config testet, muss danach releasen oder die Config sichern.
- **WebView2-reservierte F-Tasten meiden:** Die Dictatr-UI ist WebView2 — **F7** (Caret Browsing), F1/F3/F5/F11/F12 lösen Browser-Dialoge/Funktionen aus und sollten nicht als Hotkey vorgeschlagen werden. Gut: F6, F8, F9.

---

## Dev-Workflow: Windows als primäre Umgebung

Dictatr wird auf dem Windows-PC Vertrieb in `C:\Dev\Dictatr` entwickelt (MSVC, `bun run tauri dev` / `build`, Git per `git.exe`; aus WSL erreichbar als `/mnt/c/Dev/Dictatr`). Einzige Quelle neben diesem Klon ist `origin` auf GitHub.

Der frühere Linux-Workspace `/mnt/synology/Coding/DSS-Dictatr` auf dem NAS ist **veraltet und wird nicht mehr gepflegt** (Stand 01.12.2026). Der dort eingerichtete `SessionStart`-Hook (`.claude/hooks/git-sync.sh`, `git fetch` + `git pull --ff-only`) gehörte zu diesem Workspace; in `C:\Dev\Dictatr` ist er nicht eingerichtet. Wer den NAS-Klon doch wieder nutzt: dort zuerst `master` auf `origin/master` setzen (siehe Branch-Strategie oben), nicht mergen.
