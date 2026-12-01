# Dictatr

Diktat-Tool für Windows und macOS. Hotkey drücken, sprechen, loslassen — der Text wird transkribiert und direkt ins aktive Textfeld geschrieben.

GPU-Server (Remote-Whisper), lokales whisper.cpp und KI-Anbieter mit Audio-Input (Gemini 2.5, gpt-4o-audio) stehen als Spracherkennung zur Auswahl. Optionale Nachbearbeitung durch einen KI-Anbieter bügelt Satzzeichen und Fachbegriffe glatt; als Anbieter ist auch ein ChatGPT-Abo ohne API-Key möglich.

## Features

- **Hotkeys**: normale Kombos (Ctrl+Alt+Space …) per `global-hotkey`, zusätzlich Windows-Multimedia- und Launch-Tasten (LaunchMail, VolumeUp, BrowserHome, Media-Keys …) via Low-Level-Keyboard-Hook — Outlook & Co. werden dabei unterdrückt. Push-to-talk oder Toggle pro Profil.
- **Spracherkennung** pro Profil wählbar. Für deutsches Diktat empfohlen in dieser Reihenfolge:
  1. **KI-Anbieter (Chat-Audio)** — Chat-Completion mit `input_audio`-Content-Part. Gemini 2.5 Flash/Pro via OpenRouter oder gpt-4o-audio-preview via OpenAI. Höchste Qualität, minimale Halluzinationen, Namen/Zahlen sitzen. Kostet pro Request, aber bei Dictatr-Nutzungs-Volumen vernachlässigbar. **Empfohlene Standard-Wahl.**
  2. **GPU-Server** — OpenAI-kompatibler Whisper-Server (z. B. `faster-whisper-server`) im LAN. Server-seitig lässt sich Silero-VAD + `suppress_tokens`-Config sauber einrichten, was die Qualität gegenüber lokalem whisper.cpp deutlich anhebt. Server-Adresse auf der Seite „Spracherkennung" konfigurierbar (Schema optional — `whisper.example.com` wird automatisch zu `https://…` ergänzt), mit **„Verbindung testen"-Button**, der `/v1/models` probt und die verfügbaren Modelle bzw. eine differenzierte Fehlermeldung anzeigt. **Cloudflare Access** wird unterstützt: liegt der Server hinter einem CF-Access-Tunnel, lassen sich Service-Token (`CF-Access-Client-Id` + `-Secret`) auf der Seite „Spracherkennung" hinterlegen — das Secret landet im OS-Keyring, nicht in der config.
  3. **Lokal (whisper.cpp)** — heruntergeladenes `ggml-*.bin` (tiny / base / small / medium / large-v3), rein CPU (Metal-Beschleunigung wird von `whisper-rs` 0.12 auf Apple Silicon noch nicht zuverlässig unterstützt). **Nur als Offline-Fallback gedacht, sehr experimentell.** Kann auf Stille Trainingsdaten-Floskeln halluzinieren („Danke fürs Zuschauen", „Untertitel im Auftrag des ZDF", „Schreibt es in die Kommentare", „SWR 2020" usw.) und auf kurzen Utterances in Repeat-Loops kippen. Im Code sind mehrere Post-Filter aktiv (`collapse_repetitions`, `strip_trailing_hallucinations`, `temperature_inc`-Fallback), die die gröbsten Kanten abfangen — die Qualität kommt aber nicht an die LLM- oder Remote-GPU-Backends heran. Für produktive Nutzung nicht empfohlen.
- **Nachbearbeitung** (optional): ein beliebiger OpenAI-kompatibler oder Anthropic-Anbieter oder ein **ChatGPT-Abo** korrigiert das Transkript (Großschreibung, Interpunktion, Fachbegriffe aus dem Wörterbuch, eigener System-Prompt möglich). Das Abo wird unter „KI-Anbieter" mit Typ „ChatGPT (Abo)" per Gerätecode angemeldet, Modelle lassen sich dort aktualisieren und auswählen. Ohne gewähltes Modell findet keine Nachbearbeitung statt.
- **Modell-Manager**: Whisper-Modelle direkt aus der App von Huggingface laden, löschen, Größe & Status ablesen (Seite „Spracherkennung").
- **Wörterbuch**: Ein Begriff pro Zeile, live editierbar (kein Neustart), wird als Hint an Whisper und als Kontext an die Nachbearbeitung gegeben.
- **Prompt-Manager**: Wiederkehrende Texte und Prompts auf der Seite „Prompt-Manager" anlegen, nach frei wählbaren Kategorien gruppiert. Ein eigener globaler Hotkey (auf derselben Seite, standardmäßig deaktiviert) öffnet ein Quick-Pick-Popup: Kategorie-Reiter wählen, Textblock anklicken → wird ins zuvor aktive Fenster eingefügt und bleibt in der Zwischenablage. Esc schließt. Unabhängig vom Diktat-Hotkey.
- **Audio-Preview**: „Mikrofon testen"-Button mit Live-Pegelanzeige auf der Seite „Mikrofon".
- **Sound-Cues** beim Aufnahme-Start/-Stopp (aufsteigender/absteigender Zwei-Ton-Chirp).
- **Aufnahme-Indikator**: Kleines Overlay am unteren Bildschirmrand (Primary Monitor, mittig) zeigt während jeder Aufnahme einen pulsierenden REC-Dot plus eine Oszilloskop-Waveform, die live auf den Mikrofonpegel reagiert. Beim Ende der Aufnahme blendet sich das Overlay aus. Gilt für Push-to-talk und Toggle gleichermaßen.
- **Zwischenablage-Modi pro Profil**:
  - „Nur in Zwischenablage (kein Auto-Einfügen)" — Text landet nach dem Diktat nur im Clipboard, du fügst selbst mit Strg+V ein. Sinnvoll für Remote-Desktop-Fenster oder elevierte Apps (PowerShell als Admin), in die das automatische Einfügen durch Windows-UIPI oder RDP-Keyboard-Capture nicht durchkommt.
  - „Text ins Clipboard kopieren" — Auto-Einfügen läuft wie gewohnt, aber der transkribierte Text bleibt zusätzlich in der Zwischenablage liegen (normal würde der alte Clipboard-Inhalt wiederhergestellt).
- **Tray-Menü** mit „Einstellungen", „Neustart" und „Beenden"; „Neustart" hilft, wenn größere Config-Änderungen (Spracherkennung, KI-Anbieter, API-Keys) einen sauberen Restart brauchen.
- **Hotkey-Änderungen greifen live** — nach „Speichern" wird die globale Hotkey-Registrierung im laufenden Prozess ausgetauscht, kein App-Neustart nötig.
- **Sichere Key-Verwaltung**: API-Keys liegen im OS-Keyring (Windows Credential Manager / macOS Keychain), nicht in `config.json`.
- **Verlauf** der letzten Transkripte mit Copy-Icon und Löschen.
- **Tooltips** bei Hover auf erklärungsbedürftige Felder; abschaltbar unter „Allgemein".
- **Menüführung und Design**: Die Einstellungen sind in vier Gruppen gegliedert: Diktieren (Profile, Wörterbuch, Prompt-Manager), Dienste (Spracherkennung, KI-Anbieter), Gerät & App (Mikrofon, Allgemein) und Verlauf. Die Oberfläche folgt dem DSS-Design-System V3.1 (hell, Akzent Grün).

## Download

| Plattform | Installer |
|-----------|-----------|
| Windows (x64)        | [Aktuelle Release auf GitHub](https://github.com/DSS-AI/Dictatr/releases/latest) — `.msi` herunterladen und ausführen |
| macOS (Apple Silicon)| Ab nächstem Release als `.dmg` verfügbar. Aktuell nur Build aus Source, siehe [`docs/BUILD-MACOS.md`](docs/BUILD-MACOS.md). Auf macOS 26 beta ist nach `bun run tauri build` zusätzlich `./tools/macos-resign.sh` nötig (ad-hoc-Re-Sign ohne Hardened Runtime), sonst blockiert TCC stumm die Mic- und Bedienungshilfen-Dialoge. |

Nach der Installation prüft Dictatr beim Start auf neue Releases (auf der Seite „Allgemein" abschaltbar) und bietet das Update per Banner im Settings-Fenster an; alternativ manuell über den Button „Nach Updates suchen" auf der Seite „Allgemein".

## macOS: Berechtigungen beim ersten Start

macOS verlangt drei Freigaben, bevor Dictatr arbeiten kann. Das ist eine **Sicherheitsvorgabe von Apple** — keine App kann sie selbst setzen, du musst sie einmalig manuell erteilen. Danach merkt sich das System die Freigabe.

1. **Mikrofon** — der Dialog erscheint **automatisch** beim ersten Diktat (oder über „Mikrofon testen" auf der Seite „Mikrofon"). → **Erlauben**.
2. **Bedienungshilfen** (System­einstellungen → Datenschutz & Sicherheit → Bedienungshilfen) — nötig fürs automatische Einfügen am Cursor (synthetisches Cmd+V). **Dictatr in der Liste einschalten.** Erscheint Dictatr nicht: „**+**" → `Dictatr.app` auswählen.
3. **Eingabeüberwachung** (gleiche Einstellungs­seite) — nötig für globale Hotkeys. Wird beim ersten Hotkey-Druck abgefragt → **erlauben**.

**Nach dem Erteilen Dictatr einmal neu starten** — Bedienungshilfen/Eingabeüberwachung greifen erst beim nächsten Start.

> **Hinweis zu unsignierten Builds (aktueller Stand):** Solange Dictatr nur ad-hoc signiert (nicht via Apple Developer ID notarisiert) ausgeliefert wird, blockt Gatekeeper den ersten Start („… kann nicht geöffnet werden, weil Apple es nicht prüfen kann"). Workaround: **Rechtsklick auf Dictatr.app → „Öffnen"** (einmalig bestätigen). Auf **macOS 26 beta** kommen die Berechtigungs­dialoge bei ad-hoc-Builds nur durch, wenn der Build mit `./tools/macos-resign.sh` ohne Hardened Runtime re-signiert wurde (siehe [`docs/BUILD-MACOS.md`](docs/BUILD-MACOS.md)). Ein notarisierter Release-Build macht beides überflüssig.

## Empfohlenes Setup (für deutsches Diktat)

1. **Spracherkennung:** KI-Anbieter mit Chat-Audio mit Gemini 2.5 Flash via OpenRouter (günstig, schnell, sehr robust für Deutsch) oder gpt-4o-audio-preview via OpenAI. Key unter Einstellungen → KI-Anbieter hinterlegen, Profil auf „KI-Anbieter (Chat-Audio)" stellen.
2. **Hotkey:** Push-to-talk auf eine Taste, die nicht in Editor/Terminal kollidiert (z. B. eine unbenutzte Multimedia-/Funktionstaste oder `Ctrl+Alt+Space`).
3. **Wörterbuch** mit wiederkehrenden Eigennamen/Fachbegriffen befüllen — wird als Kontext-Hint an die Spracherkennung übergeben.
4. **Lokales whisper.cpp** nur als Offline-Fallback konfigurieren, falls Internet ausfällt; nicht als primären Pfad.

## Build

| Plattform | Doku |
|-----------|------|
| Windows   | [`docs/BUILD-WINDOWS.md`](docs/BUILD-WINDOWS.md) |
| macOS     | [`docs/BUILD-MACOS.md`](docs/BUILD-MACOS.md)     |

Schnellstart (beide Plattformen, nach Voraussetzungen):

```bash
bun install
bun run tauri dev    # Development
bun run tauri build  # Release (.msi / .dmg)
```

## Konfiguration

Gespeichert in:

- Windows: `%APPDATA%\dss\Dictatr\config\config.json`
- macOS: `~/Library/Application Support/de.dss.Dictatr/config.json`

Modelle in `…\data\models\ggml-*.bin` (Windows) bzw. `…/data/models/` (macOS).

API-Keys landen **nicht** in der config, sondern im OS-Keyring.

## Plattform-Unterschiede

| Feature                        | Windows | macOS |
|--------------------------------|---------|-------|
| Normale Hotkey-Kombos          | ✓       | ✓     |
| Multimedia-/Systemtasten       | ✓       | ✗ (Stub, nicht implementiert) |
| Remote-Whisper                 | ✓       | ✓     |
| LLM-Transkription (Chat-Audio) | ✓       | ✓     |
| Cloudflare Access (GPU-Server) | ✓       | ✓     |
| Prompt-Manager                 | ✓       | ✓     |
| Lokales whisper.cpp            | ✓ (experimentell) | ✓ (experimentell, CPU-only) |
| Mic-Level-Preview              | ✓       | ✓     |
| Text-Injection (Clipboard-Paste) | ✓     | ✓ (auf macOS 26 beta ohne Developer ID: Text landet in Zwischenablage, manueller Cmd+V) |
| Keyring                        | Credential Manager | Keychain |

Details zu Änderungen: [`docs/CHANGELOG.md`](docs/CHANGELOG.md).

## Stack

- Tauri 2 + Rust (Orchestrator, Audio, Hotkeys, Transkription, Injection)
- React + TypeScript + Vite (Settings-UI)
- whisper-rs (lokal), reqwest (remote + LLM), rodio (Sounds), global-hotkey + windows-sys (Hotkey-Hooks), enigo + arboard (Text-Injection)
- bun als Paketmanager / Dev-Runner

Versionen und externe Dienste im Detail: [`TECH_STACK.md`](TECH_STACK.md).
