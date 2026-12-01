import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ipc } from "../ipc";
import type { HistoryEntry } from "../types";

const BACKEND_LABELS: Record<string, string> = {
  "remote-whisper": "GPU-Server",
  "local-whisper": "Lokal",
  "llm": "KI-Anbieter",
};

export default function History() {
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const load = () => ipc.listHistory(100).then(setEntries).catch(console.error);
  useEffect(() => { load(); }, []);

  const remove = async (id: number) => {
    await ipc.deleteHistory(id);
    load();
  };

  const copy = async (id: number, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(prev => (prev === id ? null : prev)), 1500);
    } catch (e) {
      console.error("clipboard write failed", e);
    }
  };

  return (
    <div className="page page-wide">
      <h1>Verlauf</h1>
      <p className="page-intro">
        Ihre letzten Diktate. Ein Klick auf einen Eintrag kopiert den Text in die Zwischenablage,
        etwa wenn das Einfügen nicht geklappt hat. Wie viele Einträge aufbewahrt werden, legen
        Sie unter <Link className="text-link" to="/allgemein">Allgemein</Link> fest.
      </p>
      <div className="page-actions">
        <button onClick={load}>Aktualisieren</button>
      </div>
      <div className="list">
        {entries.length === 0 && (
          <div className="list-empty">Noch keine Diktate vorhanden. Nach dem ersten Diktat erscheint es hier.</div>
        )}
        {entries.map(e => (
          <div className="list-row" key={e.id}>
            <button
              className="list-row-main"
              title={e.text}
              onClick={() => copy(e.id, e.text)}
            >
              <span className="list-title">{e.text}</span>
              <span className="list-meta">
                <span className="mono">{new Date(e.timestamp).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
                <span>{e.profile_name}</span>
                <span>{BACKEND_LABELS[e.backend_id] ?? e.backend_id}</span>
                <span className="mono">{e.duration_ms} ms</span>
                {copiedId === e.id && <span>Kopiert</span>}
              </span>
            </button>
            <div className="list-row-actions">
              <button
                className="ghost icon"
                onClick={() => copy(e.id, e.text)}
                title={copiedId === e.id ? "Kopiert" : "In Zwischenablage kopieren"}
                aria-label="Kopieren"
              >
                {copiedId === e.id ? (
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="3 8 7 12 13 4" />
                  </svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="5" y="5" width="9" height="9" rx="1.5" />
                    <path d="M3 11V3.5A1.5 1.5 0 0 1 4.5 2H11" />
                  </svg>
                )}
              </button>
              <button className="danger icon" onClick={() => remove(e.id)} title="Eintrag löschen" aria-label="Eintrag löschen">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 6h18" />
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                  <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                </svg>
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
