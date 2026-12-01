import { useEffect, useState } from "react";
import { ipc } from "../ipc";
import type { AppConfig } from "../types";
import InfoTip from "../components/InfoTip";
import Models from "./Models";

type ProbeState =
  | { kind: "idle" }
  | { kind: "probing" }
  | { kind: "ok"; message: string }
  | { kind: "error"; message: string };

export default function SpeechRecognition() {
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const [probe, setProbe] = useState<ProbeState>({ kind: "idle" });
  const [cfSecretInput, setCfSecretInput] = useState<string>("");
  const [cfSecretStored, setCfSecretStored] = useState<boolean>(false);

  useEffect(() => { ipc.getConfig().then(setCfg).catch(console.error); }, []);
  useEffect(() => { ipc.hasCfAccessSecret().then(setCfSecretStored).catch(() => {}); }, []);

  if (!cfg) return <div className="page">Lade…</div>;

  const save = (patch: Partial<AppConfig["general"]>) => {
    const next = { ...cfg, general: { ...cfg.general, ...patch } };
    setCfg(next);
    ipc.saveConfig(next);
  };

  const runProbe = async () => {
    setProbe({ kind: "probing" });
    try {
      const msg = await ipc.testRemoteWhisper(
        cfg.general.remote_whisper_url,
        cfg.general.cf_access_client_id ?? "",
        cfSecretInput || null,
      );
      setProbe({ kind: "ok", message: msg });
    } catch (e) {
      setProbe({ kind: "error", message: String(e) });
    }
  };

  const saveCfSecret = async () => {
    try {
      await ipc.setCfAccessSecret(cfSecretInput);
      setCfSecretStored(cfSecretInput.length > 0);
      setCfSecretInput("");
      setProbe({ kind: "idle" });
    } catch (e) {
      alert("Speichern fehlgeschlagen: " + String(e));
    }
  };

  const showTips = cfg.general.show_tooltips !== false;
  return (
    <div className="page">
      <h1>Spracherkennung</h1>
      <p className="page-intro">
        Hier richten Sie die Dienste ein, die Ihre Sprache in Text umwandeln: den GPU-Server im
        Netzwerk und die lokalen Whisper-Modelle für den Betrieb ohne Server. Welcher Weg benutzt
        wird, legt jedes Profil fest.
      </p>

      <section className="card">
        <h2 className="card-title">GPU-Server</h2>
        <p className="card-text">Für Profile mit Spracherkennung über „GPU-Server“.</p>
        <label>Server-Adresse<InfoTip enabled={showTips} text="Root-URL des OpenAI-kompatiblen Whisper-Servers (z. B. faster-whisper-server im LAN). Dictatr ruft /v1/audio/transcriptions an dieser Adresse auf. Das Schema kann weggelassen werden — ohne Präfix wird https:// angenommen." />
          <input value={cfg.general.remote_whisper_url}
            onChange={e => { save({ remote_whisper_url: e.target.value }); setProbe({ kind: "idle" }); }}
            placeholder="whisper.example.com oder http://192.168.1.5:8000" />
          <span className="hint">Änderung greift nach App-Neustart.</span>
        </label>
        <label>Cloudflare Access Client-ID (optional)<InfoTip enabled={showTips} text="Für Server hinter Cloudflare Access mit Service-Token: Tragen Sie hier die Client-ID aus dem Service-Token ein. Leer lassen, wenn der Server ohne Cloudflare Access läuft." />
          <input value={cfg.general.cf_access_client_id ?? ""}
            onChange={e => { save({ cf_access_client_id: e.target.value }); setProbe({ kind: "idle" }); }}
            placeholder="xxxxxxxxxxxx.access" />
        </label>
        <label>Cloudflare Access Client-Secret<InfoTip enabled={showTips} text="Das zugehörige Service-Token-Secret. Wird im OS-Keyring gespeichert, nicht in der config.json. Leer lassen und auf Speichern klicken, um ein gespeichertes Secret zu löschen." />
          <input type="password"
            value={cfSecretInput}
            onChange={e => setCfSecretInput(e.target.value)}
            placeholder={cfSecretStored ? "●●●●●●●● (gespeichert)" : "Noch nicht gespeichert"} />
        </label>
        <div className="actions">
          <button className="primary" onClick={saveCfSecret}>Secret speichern</button>
          <button
            onClick={runProbe}
            disabled={probe.kind === "probing" || !cfg.general.remote_whisper_url.trim()}
          >
            {probe.kind === "probing" ? "Teste…" : "Verbindung testen"}
          </button>
          {cfSecretStored && <span className="badge badge-ok">Secret im Keyring</span>}
        </div>
        {probe.kind === "ok" && <p className="status-ok">{probe.message}</p>}
        {probe.kind === "error" && <p className="status-fehler">{probe.message}</p>}
      </section>

      <Models />
    </div>
  );
}
