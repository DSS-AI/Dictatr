import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ipc } from "../ipc";
import type { AppConfig } from "../types";
import InfoTip from "../components/InfoTip";
import Models from "./Models";
import { SaveStatus, useSaveStatus } from "../components/SaveStatus";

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
  const [confirmRemove, setConfirmRemove] = useState(false);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const confirmSince = useRef(0);
  const saveStatus = useSaveStatus();

  useEffect(() => { ipc.getConfig().then(setCfg).catch(console.error); }, []);
  useEffect(() => { ipc.hasCfAccessSecret().then(setCfSecretStored).catch(() => {}); }, []);
  useEffect(() => () => clearTimeout(confirmTimer.current), []);

  if (!cfg) return <div className="page">Lade…</div>;

  const save = (patch: Partial<AppConfig["general"]>) => {
    const next = { ...cfg, general: { ...cfg.general, ...patch } };
    setCfg(next);
    saveStatus.track(ipc.saveConfig(next));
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

  // Leeres Feld speichert nie: Löschen geht nur über „Secret entfernen“.
  const saveCfSecret = async () => {
    if (!cfSecretInput) return;
    try {
      await ipc.setCfAccessSecret(cfSecretInput);
      setCfSecretStored(true);
      setCfSecretInput("");
      setProbe({ kind: "idle" });
    } catch (e) {
      alert("Speichern fehlgeschlagen: " + String(e));
    }
  };

  // Zwei Klicks: erster Klick fragt nach, zweiter innerhalb von 5 s entfernt.
  // Ein zweiter Klick in den ersten 400 ms (Doppelklick) zählt nicht.
  const removeCfSecret = async () => {
    if (confirmRemove && Date.now() - confirmSince.current < 400) return;
    clearTimeout(confirmTimer.current);
    if (!confirmRemove) {
      confirmSince.current = Date.now();
      setConfirmRemove(true);
      confirmTimer.current = setTimeout(() => setConfirmRemove(false), 5000);
      return;
    }
    setConfirmRemove(false);
    try {
      await ipc.setCfAccessSecret("");
      setCfSecretStored(false);
      setProbe({ kind: "idle" });
    } catch (e) {
      alert("Entfernen fehlgeschlagen: " + String(e));
    }
  };

  const showTips = cfg.general.show_tooltips !== false;
  return (
    <div className="page">
      <div className="page-head">
        <h1>Spracherkennung</h1>
        <SaveStatus state={saveStatus.state} />
      </div>
      <p className="page-intro">
        Hier richten Sie die Dienste ein, die Ihre Sprache in Text umwandeln: den GPU-Server im
        Netzwerk und die lokalen Whisper-Modelle für den Betrieb ohne Server. Welcher Weg benutzt
        wird, legt jedes Profil fest. Spracherkennung per KI-Anbieter (Chat-Audio) richten Sie
        unter <Link className="text-link" to="/ki-anbieter">KI-Anbieter</Link> ein.
      </p>

      <section className="card">
        <h2 className="card-title">GPU-Server</h2>
        <p className="card-text">
          Für Profile mit Spracherkennung über „GPU-Server“. Änderungen an Adresse und
          Zugangsdaten greifen nach einem Neustart von Dictatr.
        </p>
        <label>Server-Adresse<InfoTip enabled={showTips} text="Root-URL des OpenAI-kompatiblen Whisper-Servers (z. B. faster-whisper-server im LAN). Dictatr ruft /v1/audio/transcriptions an dieser Adresse auf. Das Schema kann weggelassen werden — ohne Präfix wird https:// angenommen. Ein mitkopierter API-Pfad ab /v1 (z. B. /v1/models) wird abgeschnitten." />
          <input value={cfg.general.remote_whisper_url}
            onChange={e => { save({ remote_whisper_url: e.target.value }); setProbe({ kind: "idle" }); }}
            placeholder="whisper.example.com oder http://192.168.1.5:8000" />
        </label>
        <label>Cloudflare Access Client-ID (optional)<InfoTip enabled={showTips} text="Für Server hinter Cloudflare Access mit Service-Token: Tragen Sie hier die Client-ID aus dem Service-Token ein. Leer lassen, wenn der Server ohne Cloudflare Access läuft." />
          <input value={cfg.general.cf_access_client_id ?? ""}
            onChange={e => { save({ cf_access_client_id: e.target.value }); setProbe({ kind: "idle" }); }}
            placeholder="xxxxxxxxxxxx.access" />
        </label>
        <label>Cloudflare Access Client-Secret<InfoTip enabled={showTips} text="Das zugehörige Service-Token-Secret. Wird im OS-Keyring gespeichert, nicht in der config.json. Ein gespeichertes Secret löschen Sie mit „Secret entfernen“." />
          <input type="password"
            value={cfSecretInput}
            onChange={e => setCfSecretInput(e.target.value)}
            placeholder={cfSecretStored ? "●●●●●●●● (gespeichert)" : "Noch nicht gespeichert"} />
        </label>
        <div className="actions">
          <button className="primary" onClick={saveCfSecret} disabled={!cfSecretInput}>Secret speichern</button>
          <button
            onClick={runProbe}
            disabled={probe.kind === "probing" || !cfg.general.remote_whisper_url.trim()}
          >
            {probe.kind === "probing" ? "Teste…" : "Verbindung testen"}
          </button>
          {cfSecretStored && <span className="badge badge-ok">Secret im Keyring</span>}
          {cfSecretStored && (
            <button className="danger" onClick={removeCfSecret} style={{ marginLeft: "auto" }}>
              {confirmRemove ? "Wirklich entfernen?" : "Secret entfernen"}
            </button>
          )}
        </div>
        {probe.kind === "ok" && <p className="status-ok">{probe.message}</p>}
        {probe.kind === "error" && <p className="status-fehler">{probe.message}</p>}
      </section>

      <Models />
    </div>
  );
}
