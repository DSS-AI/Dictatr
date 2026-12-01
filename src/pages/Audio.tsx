import { useEffect, useState } from "react";
import { ipc } from "../ipc";
import type { AppConfig } from "../types";
import LevelMeter from "../components/LevelMeter";
import { SaveStatus, useSaveStatus } from "../components/SaveStatus";

export default function Audio() {
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const [devices, setDevices] = useState<string[]>([]);
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const saveStatus = useSaveStatus();

  useEffect(() => {
    ipc.getConfig().then(setCfg).catch(console.error);
    ipc.listInputDevices().then(setDevices).catch(console.error);
    return () => { ipc.stopMicPreview().catch(() => {}); };
  }, []);

  if (!cfg) return <div className="page">Lade…</div>;

  const stopIfActive = async () => {
    if (previewing) {
      await ipc.stopMicPreview().catch(() => {});
      setPreviewing(false);
    }
  };

  const save = async (micDevice: string | null) => {
    await stopIfActive();
    const next = { ...cfg, general: { ...cfg.general, mic_device: micDevice } };
    setCfg(next);
    saveStatus.track(ipc.saveConfig(next));
  };

  const togglePreview = async () => {
    setPreviewError(null);
    if (previewing) {
      try { await ipc.stopMicPreview(); } catch (e) { setPreviewError(String(e)); }
      setPreviewing(false);
    } else {
      try {
        await ipc.startMicPreview(cfg.general.mic_device ?? null);
        setPreviewing(true);
      } catch (e) { setPreviewError(String(e)); }
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <h1>Mikrofon</h1>
        <SaveStatus state={saveStatus.state} />
      </div>
      <p className="page-intro">
        Wählen Sie, welches Mikrofon Dictatr für alle Profile benutzt, und prüfen Sie, ob es
        ankommt. Nötig, wenn die Aufnahme leer bleibt oder das falsche Gerät aufnimmt.
      </p>
      <section className="card">
      <h2 className="card-title">Eingabegerät</h2>
      <p className="card-text">
        Ein neu gewähltes Mikrofon gilt für Diktate nach einem Neustart von Dictatr; der Test
        unten nutzt es sofort.
      </p>
      <label>Mikrofon
        <select value={cfg.general.mic_device ?? ""} onChange={e => save(e.target.value || null)}>
          <option value="">System-Standard</option>
          {devices.map(d => <option key={d} value={d}>{d}</option>)}
        </select>
      </label>
      <div>
        <label style={{ marginBottom: 0 }}>Live-Pegelanzeige</label>
        <LevelMeter />
        <div className="actions">
          <button className={previewing ? undefined : "primary"} onClick={togglePreview}>
            {previewing ? "Mikrofon-Test stoppen" : "Mikrofon testen"}
          </button>
          {previewing && <span className="hint" style={{ margin: 0 }}>Sprechen Sie ins Mikrofon — der Pegel sollte ausschlagen.</span>}
        </div>
        {previewError && <p className="status-fehler">Fehler: {previewError}</p>}
      </div>
      </section>
    </div>
  );
}
