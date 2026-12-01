import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { Link } from "react-router-dom";
import { ipc } from "../ipc";
import type { AppConfig } from "../types";
import InfoTip from "../components/InfoTip";
import HotkeyRecorder from "../components/HotkeyRecorder";
import { SaveStatus, useSaveStatus } from "../components/SaveStatus";
import { checkForUpdate, installUpdate, type DownloadProgress } from "../lib/updater";
import type { Update } from "@tauri-apps/plugin-updater";

type UpdateState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "current" }
  | { kind: "available"; update: Update }
  | { kind: "installing"; update: Update; progress: DownloadProgress | null }
  | { kind: "error"; message: string };

export default function General() {
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const [version, setVersion] = useState<string>("");
  const [upd, setUpd] = useState<UpdateState>({ kind: "idle" });
  const saveStatus = useSaveStatus();

  useEffect(() => { ipc.getConfig().then(setCfg).catch(console.error); }, []);
  useEffect(() => { getVersion().then(setVersion).catch(() => setVersion("?")); }, []);

  if (!cfg) return <div className="page">Lade…</div>;

  const save = (patch: Partial<AppConfig["general"]>) => {
    const next = { ...cfg, general: { ...cfg.general, ...patch } };
    setCfg(next);
    saveStatus.track(ipc.saveConfig(next));
  };

  const runCheck = async () => {
    setUpd({ kind: "checking" });
    try {
      const found = await checkForUpdate();
      setUpd(found ? { kind: "available", update: found } : { kind: "current" });
    } catch (e) {
      setUpd({ kind: "error", message: String(e) });
    }
  };

  const runInstall = async () => {
    if (upd.kind !== "available") return;
    const update = upd.update;
    setUpd({ kind: "installing", update, progress: null });
    try {
      await installUpdate(update, (progress) =>
        setUpd({ kind: "installing", update, progress }),
      );
    } catch (e) {
      setUpd({ kind: "error", message: String(e) });
    }
  };

  const showTips = cfg.general.show_tooltips !== false;
  return (
    <div className="page">
      <div className="page-head">
        <h1>Allgemein</h1>
        <SaveStatus state={saveStatus.state} />
      </div>
      <p className="page-intro">
        Verhalten der App selbst: Autostart, Signaltöne, Aufnahme-Overlay, Hilfetexte,
        den Hotkey für den Prompt-Manager und Updates. Die Spracherkennung richten Sie
        unter <Link className="text-link" to="/spracherkennung">Spracherkennung</Link> ein.
      </p>

      <section className="card">
        <h2 className="card-title">Start und Anzeige</h2>
        <label className="check"><input type="checkbox" checked={cfg.general.autostart} onChange={e => save({ autostart: e.target.checked })} /> Automatisch starten<InfoTip enabled={showTips} text="Dictatr bei der Anmeldung automatisch in den Infobereich (Tray) laden." /></label>
        <label className="check"><input type="checkbox" checked={cfg.general.sounds} onChange={e => save({ sounds: e.target.checked })} /> Signaltöne abspielen<InfoTip enabled={showTips} text="Kurzer Zwei-Ton beim Start (aufsteigend) und Ende (absteigend) der Aufnahme." /></label>
        <label className="check"><input type="checkbox" checked={cfg.general.overlay} onChange={e => save({ overlay: e.target.checked })} /> Aufnahme-Overlay einblenden<InfoTip enabled={showTips} text="Während der Aufnahme ein kleines Fenster im Vordergrund mit Pegelanzeige zeigen." /></label>
        <label className="check"><input type="checkbox" checked={cfg.general.show_tooltips} onChange={e => save({ show_tooltips: e.target.checked })} /> Hilfetexte beim Überfahren mit der Maus anzeigen</label>
        <label className="check"><input type="checkbox" checked={cfg.general.check_updates !== false} onChange={e => save({ check_updates: e.target.checked })} /> Beim Start nach Updates suchen<InfoTip enabled={showTips} text="Ruft beim App-Start die latest.json von GitHub ab und zeigt bei neuer Version einen Hinweis. Ausgeschaltet entsteht ohne manuellen Klick kein Netzwerkverkehr." /></label>
      </section>

      <section className="card">
        <h2 className="card-title">Aufnahme und Verlauf</h2>
        <label>Maximale Aufnahmedauer (Sekunden)<InfoTip enabled={showTips} text="Obergrenze für eine einzelne Aufnahme. Beim Überschreiten werden die ältesten Teile verworfen." />
          <input type="number" value={cfg.general.max_recording_seconds}
          onChange={e => save({ max_recording_seconds: parseInt(e.target.value) || 120 })} /></label>
        <label>Einträge im Verlauf<InfoTip enabled={showTips} text="Wie viele Diktate unter „Verlauf“ aufbewahrt werden. Ältere werden automatisch gelöscht." />
          <input type="number" value={cfg.general.history_limit}
          onChange={e => save({ history_limit: parseInt(e.target.value) || 100 })} /></label>
      </section>

      <section className="card">
        <h2 className="card-title">Prompt-Manager</h2>
        <p className="card-text">
          Öffnet per Hotkey ein Fenster mit Ihren{" "}
          <Link className="text-link" to="/prompt-manager">Textblöcken</Link>; ein Klick fügt den Text ein.
        </p>
        <label>Hotkey zum Öffnen<InfoTip enabled={showTips} text="Globaler Hotkey, der das Prompt-Manager-Fenster öffnet: Kategorie wählen, Textblock anklicken, der Text wird ins aktive Fenster eingefügt und liegt in der Zwischenablage. Leer lassen = ausgeschaltet." />
          <HotkeyRecorder
            value={cfg.general.prompt_manager_hotkey ?? ""}
            onChange={v => save({ prompt_manager_hotkey: v })}
          />
        </label>
        {cfg.general.prompt_manager_hotkey && (
          <button onClick={() => save({ prompt_manager_hotkey: "" })}>
            Hotkey entfernen
          </button>
        )}
      </section>

      <section className="card">
        <h2 className="card-title">Updates</h2>
        <p>
          Aktuelle Version: <code>{version || "…"}</code>
        </p>
        <div className="actions">
          <button
            onClick={runCheck}
            disabled={upd.kind === "checking" || upd.kind === "installing"}
          >
            {upd.kind === "checking" ? "Suche…" : "Nach Updates suchen"}
          </button>
          {upd.kind === "available" && (
            <button className="primary" onClick={runInstall}>
              Version {upd.update.version} installieren
            </button>
          )}
        </div>
        {upd.kind === "current" && (
          <p className="status-ok">Sie verwenden bereits die aktuelle Version.</p>
        )}
        {upd.kind === "available" && (
          <p>Version {upd.update.version} ist verfügbar.</p>
        )}
        {upd.kind === "installing" && (
          <p>
            Installiere {upd.update.version}
            {upd.progress && upd.progress.total
              ? ` — ${Math.round((upd.progress.downloaded / upd.progress.total) * 100)} %`
              : "…"}
          </p>
        )}
        {upd.kind === "error" && (
          <p className="status-fehler">Fehler: {upd.message}</p>
        )}
      </section>
    </div>
  );
}
