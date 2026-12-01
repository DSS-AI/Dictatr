import { useEffect, useState } from "react";
import { ipc, type ModelInfo, type DownloadProgress } from "../ipc";

function formatBytes(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1).replace(".", ",")} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
  return `${(b / 1024 / 1024 / 1024).toFixed(2).replace(".", ",")} GB`;
}

/// Karte „Lokale Whisper-Modelle“ auf der Seite Spracherkennung.
export default function Models() {
  const [dir, setDir] = useState<string>("");
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = () => {
    ipc.listModels().then(setModels).catch(e => setError(String(e)));
  };

  useEffect(() => {
    ipc.getModelsDir().then(setDir).catch(console.error);
    refresh();
    const id = setInterval(() => {
      ipc.getDownloadProgress()
        .then(p => {
          setProgress(p);
          if (p.done) refresh();
        })
        .catch(() => {});
    }, 500);
    return () => clearInterval(id);
  }, []);

  const startDownload = async (name: string) => {
    setError(null);
    try {
      await ipc.startModelDownload(name);
    } catch (e) {
      setError(String(e));
    }
  };

  const remove = async (name: string) => {
    if (!confirm(`Modell ${name} wirklich löschen?`)) return;
    try {
      await ipc.deleteModel(name);
      refresh();
    } catch (e) { setError(String(e)); }
  };

  const downloading = progress?.name && !progress.done;
  const pct = progress && progress.total > 0
    ? Math.min(100, Math.round((progress.downloaded / progress.total) * 100))
    : 0;

  return (
    <section className="card">
      <h2 className="card-title">Lokale Whisper-Modelle</h2>
      <p className="card-text">
        Werden für die Spracherkennung „Lokal (whisper.cpp)“ benötigt, die ohne Netz auf diesem
        Rechner läuft. Nach dem Download die App einmal neu starten (Tray → Beenden → App aus dem
        Startmenü starten), damit das Modell geladen wird.
      </p>
      <div className="path">Pfad: {dir || "…"}</div>

      {downloading && (
        <div className="box">
          <div>Lade <b>{progress!.name}</b> …</div>
          <div className="progress">
            <div className="progress-fill" style={{ width: `${pct}%` }} />
          </div>
          <span className="mono hint" style={{ margin: 0 }}>
            {formatBytes(progress!.downloaded)}
            {progress!.total > 0 ? ` / ${formatBytes(progress!.total)}` : ""}
            {progress!.total > 0 ? ` (${pct} %)` : ""}
          </span>
        </div>
      )}
      {progress?.error && (
        <p className="status-fehler">Download-Fehler: {progress.error}</p>
      )}
      {error && <p className="status-fehler">{error}</p>}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Modell</th>
              <th>Größe</th>
              <th>Status</th>
              <th>Aktion</th>
            </tr>
          </thead>
          <tbody>
            {models.map(m => (
              <tr key={m.name}>
                <td>{m.name}</td>
                <td className="mono">~{m.size_mb} MB</td>
                <td>
                  {m.installed
                    ? <span className="badge badge-ok">Installiert ({formatBytes(m.installed_bytes)})</span>
                    : <span className="badge">Nicht installiert</span>}
                </td>
                <td>
                  {m.installed
                    ? <button className="danger compact" onClick={() => remove(m.name)} disabled={!!downloading}>Löschen</button>
                    : <button className="compact" onClick={() => startDownload(m.name)} disabled={!!downloading}>Herunterladen</button>}
                </td>
              </tr>
            ))}
            {models.length === 0 && (
              <tr><td colSpan={4} className="list-empty">Keine Modelle gefunden.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
