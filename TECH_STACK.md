# Tech Stack

Stand v0.1.11 (01.12.2026). Versionen aus `package.json`, `src-tauri/Cargo.toml` und `src-tauri/core/Cargo.toml`.

## Sprachen & Runtimes
| Technologie | Version | Zweck |
|---|---|---|
| Rust | 1.80+, Edition 2021 | Backend-Core und Tauri-Binary |
| TypeScript | ^5.4 | Settings-UI |
| Bun | aktuell | JS-Runtime, Paketmanager, Dev-Runner |

## Frameworks & Libraries
| Name | Version | Zweck |
|---|---|---|
| Tauri | 2 | Desktop-Framework (Tray, Fenster, IPC) |
| tauri-plugin-updater / -process | 2 | Auto-Update über GitHub-Releases, Relaunch |
| tauri-plugin-autostart / -single-instance / -notification / -shell | 2 | Autostart, nur eine Instanz, Windows-Benachrichtigungen |
| React / React DOM | ^18.3 | UI |
| react-router-dom | ^7.14 | Seiten-Navigation |
| @fontsource-variable/geist, geist-mono | ^5.3 | Schrift lokal gebündelt (DSS-Design V3.1) |
| tokio | 1 | Async-Runtime |
| reqwest | 0.12 | HTTP: Remote-Whisper, LLM-Anbieter, SSE |
| cpal | 0.15 | Audio-Aufnahme |
| hound / rodio | 3 / 0.19 | WAV-Encoding / Signaltöne |
| whisper-rs | 0.12 | Lokales Whisper (whisper.cpp) |
| global-hotkey + windows-sys | 0.6 / 0.59 | Globale Hotkeys, `WH_KEYBOARD_LL`-Hook |
| enigo + arboard | 0.2 / 3 | Text-Injection, Zwischenablage-Fallback |
| rusqlite (bundled) | 0.31 | Verlauf (SQLite) |
| keyring | 3 | API-Keys und Abo-Token im OS-Keyring |
| serde / serde_json, thiserror, anyhow, chrono, uuid, directories | — | Config, Fehler, Hilfsfunktionen |

## Infrastruktur & Deployment
| Komponente | Details |
|---|---|
| Windows-Installer | MSI über `bun run tauri build` (MSVC) |
| CI-Release | `.github/workflows/release.yml`: `v*`-Tag-Push baut Windows + macOS (aarch64), signiert, lädt `latest.json` hoch |
| Updater-Endpoint | `https://github.com/DSS-AI/Dictatr/releases/latest/download/latest.json` |

## Tools & Dev-Dependencies
| Tool | Zweck |
|---|---|
| Vite ^5.3 + @vitejs/plugin-react ^4.3 | Frontend-Build, Dev-Server |
| @tauri-apps/cli / @tauri-apps/api 2 | Tauri-CLI, JS-API |
| wiremock 0.6, tempfile 3 (Rust, dev) | HTTP-Mocks in Core-Tests |

## Externe Services / APIs
| Service | Zweck |
|---|---|
| Whisper-GPU-Server (OpenAI-kompatibel, `/v1/audio/transcriptions`) | Remote-Transkription, optional hinter Cloudflare Access |
| OpenAI-kompatible Anbieter (OpenRouter, OpenAI, Ollama …), Anthropic | Nachbearbeitung per LLM |
| ChatGPT-Abo (Gerätecode-Login, Responses-API per SSE) | Nachbearbeitung ohne API-Key |
| GitHub Releases | Auto-Update |
