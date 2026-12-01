import { useEffect, useState } from "react";
import { ipc } from "../ipc";

export default function Vocabulary() {
  const [text, setText] = useState("");
  const [loaded, setLoaded] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    ipc.getVocabulary()
      .then(v => { setText(v); setLoaded(v); })
      .catch(e => setError(String(e)));
  }, []);

  const dirty = text !== loaded;

  const save = async () => {
    setError(null); setStatus(null);
    try {
      await ipc.saveVocabulary(text);
      setLoaded(text);
      const count = text.split("\n").filter(l => l.trim()).length;
      setStatus(`Gespeichert (${count} Einträge). Wirkt ab dem nächsten Hotkey-Druck.`);
      setTimeout(() => setStatus(null), 4000);
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <div className="page">
      <h1>Wörterbuch</h1>
      <p className="page-intro">
        Namen, Fachbegriffe und Abkürzungen, die richtig geschrieben werden sollen. Die Liste
        hilft der Spracherkennung und der KI-Nachbearbeitung in allen Profilen.
      </p>
      <section className="card">
        <h2 className="card-title">Eigene Begriffe</h2>
        <p className="card-text">Ein Begriff pro Zeile.</p>
        <textarea
          className="mono"
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={"z. B.\nInvoice Ninja\nISO 10218-1\nwhisper.cpp"}
          style={{ width: "100%", minHeight: 360, display: "block", marginBottom: 16 }}
        />
        <div className="actions">
          <button className="primary" onClick={save} disabled={!dirty}>Speichern</button>
          <button onClick={() => setText(loaded)} disabled={!dirty}>Zurücksetzen</button>
          <span className="hint" style={{ margin: 0 }}>
            {text.split("\n").filter(l => l.trim()).length} Einträge
            {dirty ? " · ungespeichert" : ""}
          </span>
        </div>
        {status && <p className="status-ok">{status}</p>}
        {error && <p className="status-fehler">Fehler: {error}</p>}
      </section>
    </div>
  );
}
