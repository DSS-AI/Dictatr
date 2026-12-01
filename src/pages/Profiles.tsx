import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ipc } from "../ipc";
import type { AppConfig, Profile } from "../types";
import HotkeyRecorder from "../components/HotkeyRecorder";
import InfoTip from "../components/InfoTip";
import { SaveStatus, useSaveStatus } from "../components/SaveStatus";

export default function Profiles() {
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const saveStatus = useSaveStatus();

  useEffect(() => { ipc.getConfig().then(setCfg).catch(console.error); }, []);

  if (!cfg) return <div className="page">Lade…</div>;

  const save = (next: AppConfig) => { setCfg(next); saveStatus.track(ipc.saveConfig(next)); };

  const add = () => {
    const p: Profile = {
      id: crypto.randomUUID(),
      name: "Neues Profil",
      hotkey: "Ctrl+Alt+Space",
      hotkey_mode: "push_to_talk",
      transcription_backend: "remote_whisper",
      language: "de",
      post_processing: { enabled: false, llm_provider_id: null, model: null, system_prompt: null },
      llm_transcription: { llm_provider_id: null, model: null },
      clipboard_only: false,
      keep_on_clipboard: false,
    };
    save({ ...cfg, profiles: [...cfg.profiles, p] });
  };

  const update = (i: number, patch: Partial<Profile>) => {
    const profiles = cfg.profiles.map((p, idx) => idx === i ? { ...p, ...patch } : p);
    save({ ...cfg, profiles });
  };

  const remove = (i: number) =>
    save({ ...cfg, profiles: cfg.profiles.filter((_, idx) => idx !== i) });

  const showTips = cfg.general.show_tooltips !== false;
  const audioProviders = cfg.providers.filter(pr => pr.type !== "chatgpt_abo");

  return (
    <div className="page">
      <div className="page-head">
        <h1>Profile</h1>
        <SaveStatus state={saveStatus.state} />
      </div>
      <p className="page-intro">
        Ein Profil legt fest, was ein Hotkey auslöst: wie die Sprache erkannt wird, in welcher
        Sprache Sie sprechen und ob eine KI den Text danach überarbeitet. Legen Sie für jede
        Arbeitsweise ein eigenes Profil an, etwa „Schnell“ und „E-Mail förmlich“.
      </p>
      <div className="page-actions">
        <button onClick={add}>Profil hinzufügen</button>
      </div>
      {cfg.profiles.length === 0 && (
        <p>Noch keine Profile angelegt. Legen Sie über „Profil hinzufügen“ eines an.</p>
      )}
      {cfg.profiles.map((p, i) => (
        <section className="card" key={p.id}>
          <h2 className="card-title">{p.name || "(ohne Namen)"}</h2>
          <label>Name<input value={p.name} onChange={e => update(i, { name: e.target.value })} /></label>

          <div className="box">
            <h3 className="box-title">Auslösen</h3>
            <label>Hotkey<HotkeyRecorder value={p.hotkey} onChange={v => update(i, { hotkey: v })} /></label>
            <label>Modus<InfoTip enabled={showTips} text="Gedrückt halten: Aufnahme läuft, solange der Hotkey gedrückt ist; Loslassen stoppt und transkribiert. Ein/Aus umschalten: Einmal drücken startet, erneut drücken stoppt." />
              <select value={p.hotkey_mode} onChange={e => update(i, { hotkey_mode: e.target.value as Profile["hotkey_mode"] })}>
                <option value="push_to_talk">Gedrückt halten (Push-to-talk)</option>
                <option value="toggle">Ein/Aus umschalten (Toggle)</option>
              </select>
            </label>
          </div>

          <div className="box">
            <h3 className="box-title">Spracherkennung</h3>
            <label>Spracherkennung über<InfoTip enabled={showTips} text="GPU-Server: Whisper auf Ihrem Server im Netzwerk (schnell, beste Qualität mit large-v3). Lokal: whisper.cpp mit heruntergeladenem Modell (offline, CPU). KI-Anbieter: Chat-Modell mit Audio-Eingang (z. B. Gemini 2.5 Flash über OpenRouter, gpt-4o-audio-preview)." />
              <select value={p.transcription_backend} onChange={e => update(i, { transcription_backend: e.target.value as Profile["transcription_backend"] })}>
                <option value="remote_whisper">GPU-Server</option>
                <option value="local_whisper">Lokal (whisper.cpp)</option>
                <option value="llm_transcription">KI-Anbieter (Chat-Audio)</option>
              </select>
            </label>
            {p.transcription_backend === "remote_whisper" && !cfg.general.remote_whisper_url.trim() && (
              <p className="hint">
                Noch keine Server-Adresse hinterlegt.{" "}
                <Link className="text-link" to="/spracherkennung">GPU-Server unter Spracherkennung einrichten</Link>
              </p>
            )}
            {p.transcription_backend === "local_whisper" && (
              <p className="hint">
                Benötigt ein heruntergeladenes Modell.{" "}
                <Link className="text-link" to="/spracherkennung">Modelle unter Spracherkennung verwalten</Link>
              </p>
            )}
            {p.transcription_backend === "llm_transcription" && (
              <>
                <label>KI-Anbieter<InfoTip enabled={showTips} text="Der Anbieter, der die Aufnahme als Audio-Anhang einer Chat-Nachricht erhält. Nur Modelle mit Audio-Eingang funktionieren." />
                  <select value={p.llm_transcription.llm_provider_id ?? ""}
                    onChange={e => update(i, { llm_transcription: { ...p.llm_transcription, llm_provider_id: e.target.value || null } })}>
                    <option value="">— wählen —</option>
                    {audioProviders.map(pr => <option key={pr.id} value={pr.id}>{pr.name}</option>)}
                  </select>
                </label>
                {audioProviders.length === 0 && (
                  <p className="hint">
                    Noch kein passender KI-Anbieter angelegt.{" "}
                    <Link className="text-link" to="/ki-anbieter">KI-Anbieter anlegen</Link>
                  </p>
                )}
                <label>Modell (leer = Standardmodell des Anbieters)<InfoTip enabled={showTips} text="Audio-fähiges Modell, z. B. google/gemini-2.5-flash oder google/gemini-2.5-pro (über OpenRouter), gpt-4o-audio-preview (direkt bei OpenAI). Reine Text-Modelle geben einen Fehler zurück." />
                  <input value={p.llm_transcription.model ?? ""}
                    onChange={e => update(i, { llm_transcription: { ...p.llm_transcription, model: e.target.value || null } })}
                    placeholder="z. B. google/gemini-2.5-flash" />
                </label>
                <p className="hint">
                  Funktioniert nur mit Modellen, die Audio verstehen (Gemini 2.5 Flash/Pro über OpenRouter, gpt-4o-audio-preview, …).
                </p>
              </>
            )}
            <label>Sprache<InfoTip enabled={showTips} text="Sprache, in der Sie sprechen. „Automatisch erkennen“ ist meist zuverlässig, kann aber bei kurzen Aufnahmen oder starkem Akzent danebenliegen." />
              <select value={p.language} onChange={e => update(i, { language: e.target.value as Profile["language"] })}>
                <option value="de">Deutsch</option>
                <option value="en">Englisch</option>
                <option value="auto">Automatisch erkennen</option>
              </select>
            </label>
          </div>

          <div className="box">
            <h3 className="box-title">Nachbearbeitung</h3>
            <label className="check">
              <input type="checkbox" checked={p.post_processing.enabled}
                onChange={e => update(i, { post_processing: { ...p.post_processing, enabled: e.target.checked } })} />
              Text von einer KI nachbearbeiten lassen<InfoTip enabled={showTips} text="Nach der Spracherkennung überarbeitet ein KI-Modell den Text: Satzzeichen, Großschreibung, Fachbegriffe aus dem Wörterbuch." />
            </label>
            {p.post_processing.enabled && (
              <>
                <label>KI-Anbieter<InfoTip enabled={showTips} text="Der Anbieter, der den erkannten Text überarbeitet. Ein Text-Modell reicht, Audio-Eingang ist nicht nötig." />
                  <select value={p.post_processing.llm_provider_id ?? ""}
                    onChange={e => update(i, { post_processing: { ...p.post_processing, llm_provider_id: e.target.value || null } })}>
                    <option value="">— wählen —</option>
                    {cfg.providers.map(pr => <option key={pr.id} value={pr.id}>{pr.name}</option>)}
                  </select>
                </label>
                {cfg.providers.length === 0 && (
                  <p className="hint">
                    Noch kein KI-Anbieter angelegt.{" "}
                    <Link className="text-link" to="/ki-anbieter">KI-Anbieter anlegen</Link>
                  </p>
                )}
                {(() => {
                  const abo = cfg.providers.find(pr => pr.id === p.post_processing.llm_provider_id && pr.type === "chatgpt_abo");
                  if (!abo) return (
                    <>
                      <label>Modell<InfoTip enabled={showTips} text="Konkretes Modell des Anbieters. Bei OpenRouter im Format vendor/model (z. B. google/gemini-2.5-flash)." />
                        <input value={p.post_processing.model ?? ""}
                        onChange={e => update(i, { post_processing: { ...p.post_processing, model: e.target.value || null } })} /></label>
                      {!p.post_processing.model && <p className="hint">Ohne Modell keine Nachbearbeitung.</p>}
                    </>
                  );
                  const models = abo.models ?? [];
                  const cur = p.post_processing.model ?? "";
                  return (
                    <>
                      <label>Modell<InfoTip enabled={showTips} text="Modell aus Ihrem ChatGPT-Abo. Die Liste wird unter „KI-Anbieter“ mit „Modelle aktualisieren“ geladen." />
                        <select value={cur}
                          onChange={e => update(i, { post_processing: { ...p.post_processing, model: e.target.value || null } })}>
                          <option value="">— bitte wählen —</option>
                          {cur && !models.includes(cur) && <option value={cur}>{cur} (nicht mehr gelistet)</option>}
                          {models.map(m => <option key={m} value={m}>{m}</option>)}
                        </select>
                      </label>
                      {!cur && <p className="hint">Ohne Modell keine Nachbearbeitung.</p>}
                      {models.length === 0 && (
                        <p className="hint">
                          Noch keine Modelle geladen.{" "}
                          <Link className="text-link" to="/ki-anbieter">Unter KI-Anbieter „Modelle aktualisieren“</Link>
                        </p>
                      )}
                    </>
                  );
                })()}
                <label>Eigener System-Prompt (optional)<InfoTip enabled={showTips} text="Ersetzt den Standard-Prompt der Nachbearbeitung. Hier können Sie eigene Regeln vorgeben, z. B. „Keine Emojis“ oder „Förmliche Anrede“." />
                  <textarea value={p.post_processing.system_prompt ?? ""}
                  onChange={e => update(i, { post_processing: { ...p.post_processing, system_prompt: e.target.value || null } })} /></label>
              </>
            )}
          </div>

          <div className="box">
            <h3 className="box-title">Einfügen</h3>
            <label className="check">
              <input type="checkbox" checked={p.clipboard_only ?? false}
                onChange={e => update(i, { clipboard_only: e.target.checked })} />
              Nur in die Zwischenablage (nicht automatisch einfügen)<InfoTip enabled={showTips} text="Der Text landet nur in der Zwischenablage; Sie fügen ihn selbst mit Strg+V ein. Sinnvoll für Remote-Desktop-Fenster oder Programme mit Administratorrechten, in die das automatische Einfügen nicht durchkommt." />
            </label>
            <label className="check">
              <input type="checkbox" checked={p.keep_on_clipboard ?? false}
                onChange={e => update(i, { keep_on_clipboard: e.target.checked })} />
              Text zusätzlich in der Zwischenablage behalten<InfoTip enabled={showTips} text="Lässt den Text nach dem automatischen Einfügen auch in der Zwischenablage liegen (sonst wird der vorherige Inhalt wiederhergestellt). Praktisch, wenn Sie den Text zusätzlich woanders einfügen möchten." />
            </label>
          </div>

          <div className="card-footer">
            <button className="danger" onClick={() => remove(i)}>Profil löschen</button>
          </div>
        </section>
      ))}
    </div>
  );
}
