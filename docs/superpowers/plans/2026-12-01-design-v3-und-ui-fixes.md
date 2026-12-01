# Dictatr: Design V3.1 und UI-Fixes — Implementation Plan

**Spec (bindend):** `/mnt/synology/Coding/dss-vault/DSS-CI/design-system.md` (DSS Design System V3.1) für Task 1; die Fix-Liste unten (vom Nutzer am 01.12.2026 beim Abo-Test beauftragt) für Task 2.

**Ziel:** Die Settings-Oberfläche von Dictatr vom dunklen Violett-Theme (v1) auf DSS V3.1 umstellen und acht beim Abo-Test gefundene Bedienfallen beheben.

**Branch:** `feat/design-v3`, abgezweigt von `feat/chatgpt-abo` @ `0daf554` (die Fixes betreffen den Abo-Teil von `Providers.tsx`). Arbeitsordner `C:\Dev\Dictatr\.worktrees\design-v3`.

## Global Constraints

- **V3.1-Werte exakt aus der Spec** (Abschnitte 1–9): Seite `#f3f4f6`, Karten `#ffffff` mit 2 px `#000` nur für Hauptkarten, innere Kästen `1px #e5e7eb`, Text `#111827` / `#374151` / `#6b7280`, Akzent `#08987a` (Fläche), Grün als Text nur `#056b56`, `#009879` nie. Radien Karte 14 / Button-Input 10 / Badge 6. Status nur `#16a34a` / `#d97706` / `#dc2626` mit Tints aus der Spec.
- **Hover-Regel V3.1:** Alles Klickbare außer Primärknopf, aktivem Eintrag, destruktiven Knöpfen und Textlinks füllt sich im Hover `#08987a` mit weißer Schrift (Sekundärknopf, Ghost-Knopf, Navigation, Tabs/Reiter, Segmente, klickbare Listenzeilen). Primär `#08987a` → `#056b56`. Destruktiv: weiß, Text `#dc2626`, Rahmen `rgba(220,38,38,.35)`, Hover `#fef2f2`. Disabled `opacity:.45; cursor:not-allowed`, kein Hover. Übergänge 150 ms ease, keine Bewegung.
- **Eine grün gefüllte Fläche pro Blickfeld im Ruhezustand:** Pro Karte höchstens ein Primärknopf; weitere Aktionen sind Sekundär- oder Ghost-Knöpfe.
- **Eingabefelder** im Ruhezustand `1px #d1d5db`, Fokus `#08987a` + `0 0 0 4px rgba(8,152,122,.15)`; Labels 12 px `#6b7280`; Checkbox `accent-color:#08987a`.
- **Navigation** (Sidebar): aktiv Tint `rgba(8,152,122,.10)`, Text `#056b56`, 600, Radius 8; kein Unterstrich, kein linker Balken.
- **Schrift Geist Sans / Geist Mono, lokal gebündelt** (Desktop-App ohne garantiertes Netz, keine Google-Fonts-Anfrage): `@fontsource-variable/geist` und `@fontsource-variable/geist-mono` als Abhängigkeit, Fallback `"Segoe UI", system-ui, sans-serif`.
- **Kein Dark Mode, keine Emoji** (auch keine ✓/✗/⚠-Zeichen als Statusträger in der Settings-UI; Status als Text, ggf. mit Badge). Deutsch, „Sie“, Knöpfe mit Verb zuerst — bestehende Texte nur dort ändern, wo sie gegen die Spec verstoßen oder eine Fix-Aufgabe es verlangt.
- **Token-Ebene:** CSS-Variablen auf `:root` in `src/index.css` mit den Spec-Namen (`--brand`, `--brand-hover`, `--brand-10`, `--background`, `--card`, `--border`, `--input`, `--border-strong`, `--border-card`, `--foreground`, `--secondary-foreground`, `--muted-foreground`, `--success`, `--warning`, `--destructive`, `--shadow-md`, `--shadow-brand`). Keine Projektkopie der Spec anlegen (Hausregel); Kommentar im CSS verweist auf die Vault-Datei.
- **Inline-Farbwerte in `.tsx`** (`#888`, `#b23`, `var(--success)` alter Bedeutung …) durch Klassen oder neue Tokens ersetzen; Layout-Inline-Styles dürfen bleiben.
- Recording-Overlay (`public/overlay.html`) schwebt über fremden Fenstern: bleibt eine kompakte Pille, aber ohne `backdrop-filter` (Anti-Pattern) und mit V3-Farben (weiße Pille, Rahmen `#e5e7eb`, `--shadow-lg`-artiger Schatten, Aufnahmepunkt rot als Status ist erlaubt).
- **Build/Test nur mit Windows-Werkzeugen** (WSL-Sitzung als `dss-ssh`): TS `bun.exe x tsc --noEmit` im Worktree; Rust `cmd.exe /c "set CARGO_HOME=C:\Users\MatthiasGeist\.cargo&& set RUSTUP_HOME=C:\Users\MatthiasGeist\.rustup&& set PATH=C:\Users\MatthiasGeist\.cargo\bin;%PATH%&& cargo test -p dictatr-core <filter>"` bzw. `cargo check -p dictatr` im Worktree-`src-tauri`. Git nur `git.exe`. Bekannt flaky: `transcription::remote::tests::transcribes_against_mock_server`.
- Vor Code gegen eine externe Bibliothek (fontsource, React, Tauri) die API über Context7 prüfen.

## Task 1: V3.1-Design

**Files:** `src/index.css` (Neuschrieb), `src/main.tsx` (Font-Imports), `package.json` + `bun.lock` (fontsource), `src/App.tsx`, alle `src/pages/*.tsx`, `src/components/*.tsx`, `src/PromptPicker.tsx`, `public/overlay.html`.

- [ ] Step 1: Tokens + Basis (body, Überschriften H1 24/700, H2 20/600, Body 14/1.5, Caption 12) + Geist lokal.
- [ ] Step 2: Komponentenklassen nach Spec: Karte (Hauptkarte; die bestehenden `fieldset`/Anbieter-/Profil-Boxen sind Hauptkarten, ihre `legend` wird Kartentitel 14/600 `#111827` ohne gefüllte Fläche), innere Kästen, Knöpfe `primary` (Standard-`button` bleibt nicht automatisch grün — Standard ist Sekundär), `secondary`, `ghost`, `danger`; Eingabefelder, Selects, Checkboxen; Sidebar-Navigation; Reiter im PromptPicker und in TextBlocks als Tabs bzw. Segmente nach Spec; Badges; Listen (History); InfoTip-Popover (neutraler Rahmen, `--shadow-lg`); UpdateBanner; LevelMeter (Fläche `#08987a`).
- [ ] Step 3: Pro Seite die Knopf-Hierarchie setzen: höchstens ein Primärknopf pro Karte (z. B. „API-Key speichern“ primär, „API-Key testen“ sekundär); alle Lösch-Aktionen `danger`.
- [ ] Step 4: **Fix 4 hier:** „Provider löschen“ (und gleichartige Lösch-Knöpfe in Profiles/TextBlocks) räumlich von den übrigen Aktionen trennen — eigene Fußzeile der Karte, rechtsbündig, mit `border-top:1px solid #e5e7eb` und 16 px Abstand.
- [ ] Step 5: Inline-Farbwerte und ✓/✗-Zeichen ersetzen (Status-Text mit Klasse `status-ok` `#15803d` / `status-fehler` `#b91c1c`).
- [ ] Step 6: Overlay auf V3-Farben.
- [ ] Step 7: **Menüführung selbsterklärender** (Nutzerwunsch 01.12.2026, siehe Abschnitt „Menüführung“ unten).
- [ ] Step 8: `tsc --noEmit` 0 Fehler; `bun.exe x vite build` läuft durch. Commit `feat(ui): Design V3.1 und neue Menüführung` (bei Bedarf zwei Commits: Struktur, dann Optik).

### Menüführung (Rulings des Controllers, bindend für Task 1)

Problem: Begriffe sind technisch („LLM-Anbieter (Post-Processing)“, „Backend“, „History“), zusammengehörige Einstellungen liegen verstreut (GPU-Server-Adresse und Cloudflare-Zugang stecken mitten in „Allgemein“, lokale Whisper-Modelle sind eine eigene Seite „Modelle“), Seiten erklären nicht, wofür sie da sind.

1. **Sidebar gruppiert** mit kleinen Gruppenüberschriften (Caption 12 px, `#6b7280`, Großbuchstaben nicht nötig), Breite 220–240 px:
   - **Diktieren:** „Profile“, „Wörterbuch“, „Textblöcke“
   - **Dienste:** „Spracherkennung“ (neu), „KI-Anbieter“ (bisher „LLM-Anbieter“)
   - **Gerät & App:** „Mikrofon“ (bisher „Audio“), „Allgemein“
   - **Verlauf** (bisher „History“), allein unten
   Routen dürfen umbenannt werden; alte Routen leiten per `<Navigate>` um. Startseite bleibt Profile.
2. **Neue Seite „Spracherkennung“** führt zusammen, was die Transkription braucht: Karte „GPU-Server“ (Adresse, Cloudflare-Client-ID, -Secret, „Verbindung testen“ — aus Allgemein verschoben) und Karte „Lokale Whisper-Modelle“ (Inhalt der bisherigen Seite „Modelle“). Die Seite `Models.tsx` darf dafür zu einer Komponente werden; Logik unverändert übernehmen.
3. **Jede Seite** bekommt unter dem H1 einen Satz in `#374151`, der sagt, wofür sie da ist und wann man sie braucht (z. B. KI-Anbieter: „Zugänge zu KI-Diensten für die Nachbearbeitung und für die Spracherkennung per Chat-Audio. Ein Profil wählt aus, welchen es benutzt.“). Seitentitel und Menüname stimmen überein.
4. **Profile:** Felder einer Profilkarte in drei beschriftete Abschnitte gliedern (innere Kästen oder Zwischenüberschriften 14/600): „Auslösen“ (Hotkey, Modus), „Spracherkennung“ (Backend, ggf. Anbieter/Modell, Sprache), „Nachbearbeitung“ (Schalter, Anbieter, Modell, Prompt). Technische Optionsnamen in verständliche deutsche Bezeichnungen übersetzen (Werte im Config unverändert!), z. B. Backend → „Spracherkennung über“: „GPU-Server“, „Lokal (whisper.cpp)“, „KI-Anbieter (Chat-Audio)“. Sind Felder nur für eine Auswahl relevant, nur dann zeigen.
5. **Leere Zustände** sagen, was zu tun ist (z. B. keine Anbieter: „Noch keine KI-Anbieter angelegt. Legen Sie über ‚Anbieter hinzufügen‘ einen an.“). Hinzufügen-Knöpfe als Verb zuerst („Profil hinzufügen“, „Anbieter hinzufügen“, „Textblock hinzufügen“).
6. **Verweise statt Sackgassen:** Wo eine Einstellung von einer anderen Seite abhängt, einen Textlink dorthin (z. B. Profil mit GPU-Server-Backend, aber ohne Server-Adresse → „GPU-Server unter Spracherkennung einrichten“; Abo-Modell-Hinweis → Link auf KI-Anbieter).
7. InfoTips bleiben, werden aber nicht zum Ersatz für fehlende Beschriftung; wo ein Label selbst klar genug wird, darf der InfoTip entfallen.
8. Keine Funktion entfernen. Alle bisherigen Felder bleiben erreichbar.

## Task 2: UI-Fixes aus dem Abo-Test

**Files:** `src/pages/General.tsx`, `src/pages/Providers.tsx`, `src/pages/Profiles.tsx`, ggf. `src/ipc.ts`, `src-tauri/core/src/config/mod.rs` (+ Tests), `src-tauri/src/commands.rs` falls nötig.

1. **CF-Secret-Falle (Priorität):** „Secret speichern“ mit leerem Feld darf **nie** löschen — Knopf ist bei leerem Feld deaktiviert. Neuer Knopf „Secret entfernen“ (danger, nur sichtbar, wenn ein Secret gespeichert ist) mit eingebauter Bestätigung im UI (kein `window.confirm`: zweiter Klick auf „Wirklich entfernen?“ innerhalb von 5 s, sonst zurück). InfoTip-Text entsprechend korrigieren. Backend-Befehl `set_cf_access_secret("")` darf weiter löschen, die UI ruft ihn nur noch über „Secret entfernen“ auf.
2. **Autospeichern sichtbar:** In Allgemein und Profile nach jedem automatischen Speichern eine dezente Anzeige „Gespeichert“ (Caption, `#6b7280`, ~1,5 s) an fester Stelle im Seitenkopf; bei Fehler des `saveConfig`-Promise „Speichern fehlgeschlagen“ in `#b91c1c` (Promise nicht mehr ignorieren).
3. **`/v1`-Suffix:** `normalize_remote_url` schneidet ein angehängtes `/v1` bzw. `/v1/<irgendwas>` (z. B. `/v1/models`, `/v1/audio/transcriptions`) ab. TDD: Tests `strips_v1_models_suffix`, `strips_v1_suffix`, `strips_v1_audio_transcriptions_suffix`, `keeps_plain_host`, `keeps_path_prefix_without_v1` (z. B. `https://host/whisper` bleibt). Der InfoTip nennt das Verhalten.
4. (in Task 1 erledigt)
5. **Modellfeld neuer Anbieter leer:** Presets setzen `default_model: ""`; der Beispielwert steht nur noch als `placeholder` bzw. im bestehenden `model_hint` (Format-Hinweis, Beispiele aktualisieren auf `google/gemini-2.5-flash`, `openai/gpt-4o-mini`). Freies Textfeld, kein Dropdown. `changeType` darf ein vom Nutzer gesetztes Modell nicht mehr mit einem Preset-Wert überschreiben.
6. **Warnung beim Typwechsel:** Wird der Typ eines Anbieters geändert, den mindestens ein Profil benutzt (`transcription`-LLM-Anbieter oder `post_processing.llm_provider_id`), erscheint statt des sofortigen Wechsels eine Inline-Bestätigung in der Karte: „Dieser Anbieter wird von N Profil(en) benutzt (Namen). Typ trotzdem ändern?“ mit „Typ ändern“ (secondary) und „Abbrechen“ (ghost). Ohne Nutzung: Wechsel wie bisher.
7. **Abo: „Anmelden“ ausblenden**, solange angemeldet; „Abmelden“ ausblenden, solange nicht angemeldet.
8. **Abo: Erfolgsmeldung** nach „Modelle aktualisieren“: „N Modelle geladen“ (Caption) unter den Knöpfen, bis zur nächsten Aktion.

- [ ] Step 1: Fix 3 per TDD (Rust), `cargo test -p dictatr-core config` grün.
- [ ] Step 2: Fixes 1, 2, 5, 6, 7, 8 im Frontend.
- [ ] Step 3: `tsc --noEmit` 0 Fehler, `cargo check -p dictatr` sauber, `cargo test -p dictatr-core` grün (bis auf den bekannten flaky Test). Commit `fix(ui): Bedienfallen aus dem Abo-Test`.

## Review Focus

1. CF-Secret kann durch keinen einzelnen Klick mehr gelöscht werden.
2. Kein Grün als Textfarbe außer `#056b56`; kein `#009879`; keine zweite gefüllte Grünfläche pro Karte im Ruhezustand.
3. Kein Hover, der nur die Schriftfarbe ändert (V3.1).
4. Bestehende Funktionen unverändert erreichbar (alle Knöpfe/Felder der Seiten noch da; nur Optik und die acht Fixes geändert).
