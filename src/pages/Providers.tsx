import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ipc } from "../ipc";
import type { AboStatus, AppConfig, DeviceStart, LlmProviderConfig, ProviderType } from "../types";
import InfoTip from "../components/InfoTip";
import { SaveStatus, useSaveStatus } from "../components/SaveStatus";

type TestState = { status: "idle" | "running" | "ok" | "error"; message?: string };

// Presets setzen kein Modell: Der Beispielwert steht nur als Platzhalter im Feld.
const PROVIDER_PRESETS: Partial<Record<ProviderType, { base_url: string; placeholder?: string; model_hint?: string }>> = {
  openai:            { base_url: "https://api.openai.com",         placeholder: "z. B. gpt-4o-mini" },
  openai_compatible: { base_url: "http://localhost:11434",         placeholder: "z. B. llama3.1" },
  open_router:       { base_url: "https://openrouter.ai/api",      placeholder: "z. B. google/gemini-2.5-flash",
                       model_hint: "Format: vendor/model — z. B. google/gemini-2.5-flash, openai/gpt-4o-mini" },
  anthropic:         { base_url: "https://api.anthropic.com",      placeholder: "z. B. claude-3-5-sonnet-latest" },
  ollama:            { base_url: "http://localhost:11434",         placeholder: "z. B. llama3.1" },
  chatgpt_abo:       { base_url: "" },
};

const TYPE_LABELS: Record<ProviderType, string> = {
  openai: "OpenAI",
  open_router: "OpenRouter",
  anthropic: "Anthropic",
  ollama: "Ollama",
  chatgpt_abo: "ChatGPT (Abo)",
  openai_compatible: "OpenAI-kompatibel (Groq, LiteLLM, Custom)",
};

const LOGIN_LIMIT_MS = 15 * 60 * 1000;

function AboSection({ id, ts, onTest, onModels }: {
  id: string;
  ts: TestState;
  onTest: () => Promise<void>;
  onModels: (id: string, models: string[]) => void;
}) {
  const [status, setStatus] = useState<AboStatus | null>(null);
  const [login, setLogin] = useState<DeviceStart | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modelsBusy, setModelsBusy] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [modelsLoaded, setModelsLoaded] = useState<number | null>(null);
  const run = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const stopPolling = () => { run.current++; clearTimeout(timer.current); setLogin(null); };
  const mounted = useRef(true);
  const refresh = () => ipc.aboStatus(id)
    .then(st => { if (mounted.current) setStatus(st); })
    .catch(() => { if (mounted.current) setStatus({ logged_in: false, email: null }); });

  useEffect(() => { mounted.current = true; refresh(); return () => { mounted.current = false; run.current++; clearTimeout(timer.current); }; }, [id]);

  const startLogin = async () => {
    setModelsLoaded(null);
    stopPolling();
    setError(null);
    const me = ++run.current;
    try {
      const d = await ipc.aboStartLogin(id);
      if (me !== run.current) return;
      const deadline = Date.now() + LOGIN_LIMIT_MS;
      const delay = Math.max(1, d.interval_secs) * 1000;
      setLogin(d);
      const tick = async () => {
        if (me !== run.current) return;
        if (Date.now() > deadline) { setLogin(null); setError("Anmeldung abgelaufen. Bitte erneut anmelden."); return; }
        try {
          const r = await ipc.aboPollLogin(id, d.device_auth_id, d.user_code);
          if (r.state === "done") {
            refresh();
            if (me === run.current) { setLogin(null); setError(null); }
            return;
          }
          if (me !== run.current) return;
        } catch (e) {
          if (me !== run.current) return;
          setError(String(e));
        }
        timer.current = setTimeout(tick, delay);
      };
      timer.current = setTimeout(tick, delay);
    } catch (e) {
      if (me === run.current) setError(String(e));
    }
  };

  const logout = async () => {
    setModelsLoaded(null);
    stopPolling();
    try { await ipc.aboLogout(id); } catch (e) { setError(String(e)); }
    refresh();
  };

  const updateModels = async () => {
    setModelsBusy(true);
    setModelsError(null);
    setModelsLoaded(null);
    try {
      const models = await ipc.aboListModels(id);
      onModels(id, models);
      setModelsLoaded(models.length);
    }
    catch (e) { setModelsError(String(e)); }
    finally { setModelsBusy(false); }
  };

  return (
    <>
      <p>
        {status?.logged_in
          ? <span className="badge badge-ok">Angemeldet als {status.email ?? "unbekannt"}</span>
          : <span className="badge">Nicht angemeldet</span>}
      </p>
      {login && (
        <div className="box">
          <div className="abo-code mono">{login.user_code}</div>
          <p className="hint" style={{ margin: 0 }}>
            Code im Browser eingeben: {login.verification_url}
          </p>
        </div>
      )}
      {error && <p className="status-fehler">{error}</p>}
      <div className="actions">
        {login
          ? <button onClick={stopPolling}>Abbrechen</button>
          : status && !status.logged_in && <button className="primary" onClick={startLogin}>Anmelden</button>}
        {status?.logged_in && <button onClick={logout}>Abmelden</button>}
        <button onClick={updateModels} disabled={modelsBusy}>
          {modelsBusy ? "Lade…" : "Modelle aktualisieren"}
        </button>
        <button onClick={async () => { setModelsLoaded(null); await onTest(); refresh(); }} disabled={ts.status === "running"}>
          {ts.status === "running" ? "Teste…" : "Verbindung testen"}
        </button>
      </div>
      {modelsLoaded !== null && (
        <p className="hint" style={{ marginTop: 0 }}>
          {modelsLoaded === 1 ? "1 Modell geladen" : `${modelsLoaded} Modelle geladen`}
        </p>
      )}
      {modelsError && <p className="status-fehler">Fehler: {modelsError}</p>}
      {status?.logged_in && (
        <p className="hint" style={{ marginTop: 0 }}>
          Nach der ersten Anmeldung Dictatr einmal neu starten, damit Profile das Abo nutzen.
        </p>
      )}
    </>
  );
}

export default function Providers() {
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const [apiKeyInputs, setApiKeyInputs] = useState<Record<string, string>>({});
  const [testState, setTestState] = useState<Record<string, TestState>>({});
  const [pendingType, setPendingType] = useState<Record<string, ProviderType>>({});
  const saveStatus = useSaveStatus();

  const cfgRef = useRef<AppConfig | null>(null);
  cfgRef.current = cfg;

  useEffect(() => { ipc.getConfig().then(setCfg).catch(console.error); }, []);

  if (!cfg) return <div className="page">Lade…</div>;
  const showTips = cfg.general.show_tooltips !== false;

  const save = (next: AppConfig) => { cfgRef.current = next; setCfg(next); saveStatus.track(ipc.saveConfig(next)); };

  // Nach async-Abruf: Patch per ID auf den neuesten Stand anwenden, gelöschter Anbieter -> nichts speichern.
  const setModels = (id: string, models: string[]) => {
    const c = cfgRef.current;
    if (!c || !c.providers.some(p => p.id === id)) return;
    save({ ...c, providers: c.providers.map(p => p.id === id ? { ...p, models } : p) });
  };

  const add = () => {
    const preset = PROVIDER_PRESETS.open_router!;
    const pr: LlmProviderConfig = {
      id: crypto.randomUUID(),
      name: "Neuer Anbieter",
      type: "open_router",
      base_url: preset.base_url,
      default_model: "",
    };
    save({ ...cfg, providers: [...cfg.providers, pr] });
  };

  const update = (i: number, patch: Partial<LlmProviderConfig>) => {
    const providers = cfg.providers.map((p, idx) => idx === i ? { ...p, ...patch } : p);
    save({ ...cfg, providers });
  };

  const aboCleanup = (id: string) => { ipc.aboLogout(id).catch(console.error); };

  const changeType = (i: number, t: ProviderType) => {
    const current = cfg.providers[i];
    if (current.type === "chatgpt_abo" && t !== "chatgpt_abo") aboCleanup(current.id);
    const preset = PROVIDER_PRESETS[t];
    const currentPreset = PROVIDER_PRESETS[current.type];
    const patch: Partial<LlmProviderConfig> = { type: t };
    // Only overwrite a base_url that still holds the previous preset default.
    // The model is never replaced by a preset value.
    if (preset && (!currentPreset || current.base_url === currentPreset.base_url)) {
      patch.base_url = preset.base_url;
    }
    if (t === "chatgpt_abo") { patch.base_url = ""; patch.default_model = ""; }
    update(i, patch);
  };

  const usedBy = (id: string) => cfg.profiles.filter(pf =>
    pf.llm_transcription.llm_provider_id === id || pf.post_processing.llm_provider_id === id);

  // Wird der Anbieter von Profilen benutzt, erst in der Karte nachfragen.
  const requestType = (i: number, t: ProviderType) => {
    const current = cfg.providers[i];
    if (t === current.type) { clearPending(current.id); return; }
    if (usedBy(current.id).length > 0) {
      setPendingType(s => ({ ...s, [current.id]: t }));
      return;
    }
    changeType(i, t);
  };

  const clearPending = (id: string) =>
    setPendingType(s => { const { [id]: _, ...rest } = s; return rest; });

  const remove = (i: number) => {
    if (cfg.providers[i].type === "chatgpt_abo") aboCleanup(cfg.providers[i].id);
    save({ ...cfg, providers: cfg.providers.filter((_, idx) => idx !== i) });
  };

  const saveApiKey = async (id: string) => {
    const k = apiKeyInputs[id];
    if (!k) return;
    await ipc.setApiKey(id, k);
    setApiKeyInputs({ ...apiKeyInputs, [id]: "" });
    setTestState(s => ({ ...s, [id]: { status: "idle" } }));
    alert("API-Key gespeichert.");
  };

  const testKey = async (id: string) => {
    setTestState(s => ({ ...s, [id]: { status: "running" } }));
    try {
      const reply = await ipc.testLlmProvider(id);
      setTestState(s => ({ ...s, [id]: { status: "ok", message: reply } }));
    } catch (e) {
      setTestState(s => ({ ...s, [id]: { status: "error", message: String(e) } }));
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <h1>KI-Anbieter</h1>
        <SaveStatus state={saveStatus.state} />
      </div>
      <p className="page-intro">
        Zugänge zu KI-Diensten für die Nachbearbeitung und für die Spracherkennung per
        Chat-Audio. Ein Profil wählt aus, welchen es benutzt
        (unter <Link className="text-link" to="/profile">Profile</Link>).
      </p>
      <div className="page-actions">
        <button onClick={add}>Anbieter hinzufügen</button>
      </div>
      {cfg.providers.length === 0 && (
        <p>Noch keine KI-Anbieter angelegt. Legen Sie über „Anbieter hinzufügen“ einen an.</p>
      )}
      {cfg.providers.map((p, i) => {
        const preset = PROVIDER_PRESETS[p.type];
        const ts = testState[p.id] ?? { status: "idle" as const };
        const pending = pendingType[p.id];
        return (
          <section className="card" key={p.id}>
            <h2 className="card-title">{p.name || "(ohne Namen)"}</h2>
            <label>Name<input value={p.name} onChange={e => update(i, { name: e.target.value })} /></label>
            <label>Typ<InfoTip enabled={showTips} text="Art des Zugangs. OpenAI-kompatibel (Groq, LiteLLM, Ollama, OpenRouter) nutzt /v1/chat/completions mit Bearer-Auth. Anthropic hat eine eigene API-Form. ChatGPT (Abo) meldet sich mit Ihrem ChatGPT-Konto an statt mit einem API-Key." />
              <select value={p.type} onChange={e => requestType(i, e.target.value as ProviderType)}>
                <option value="openai">{TYPE_LABELS.openai}</option>
                <option value="open_router">{TYPE_LABELS.open_router}</option>
                <option value="anthropic">{TYPE_LABELS.anthropic}</option>
                <option value="ollama">{TYPE_LABELS.ollama}</option>
                <option value="chatgpt_abo">{TYPE_LABELS.chatgpt_abo}</option>
                <option value="openai_compatible">{TYPE_LABELS.openai_compatible}</option>
              </select>
            </label>
            {pending && (() => {
              const users = usedBy(p.id);
              return (
                <div className="box box-warnung">
                  <p>
                    Dieser Anbieter wird von {users.length} Profil(en) benutzt
                    ({users.map(u => u.name).join(", ")}). Typ trotzdem ändern?
                    <br />Neuer Typ: {TYPE_LABELS[pending]}
                  </p>
                  <div className="actions" style={{ marginBottom: 0 }}>
                    <button onClick={() => { clearPending(p.id); changeType(i, pending); }}>Typ ändern</button>
                    <button className="ghost" onClick={() => clearPending(p.id)}>Abbrechen</button>
                  </div>
                </div>
              );
            })()}
            {p.type === "chatgpt_abo" ? (
              <AboSection id={p.id} ts={ts} onTest={() => testKey(p.id)}
                onModels={setModels} />
            ) : (
              <>
                <label>Base-URL<InfoTip enabled={showTips} text="Root-URL der API, ohne Pfad. Dictatr hängt /v1/chat/completions und /v1/audio/transcriptions selbst an. Beispiel: https://openrouter.ai/api oder http://localhost:11434 für Ollama." />
                  <input value={p.base_url} onChange={e => update(i, { base_url: e.target.value })} />
                </label>
                <label>Standardmodell<InfoTip enabled={showTips} text="Wird für die Spracherkennung per Chat-Audio benutzt, wenn das Profil kein Modell angibt. Bei OpenRouter im Format vendor/model (z. B. google/gemini-2.5-flash)." />
                  <input value={p.default_model} placeholder={preset?.placeholder}
                    onChange={e => update(i, { default_model: e.target.value })} />
                </label>
                {preset?.model_hint && <p className="hint">{preset.model_hint}</p>}
                <label>API-Key<InfoTip enabled={showTips} text="Wird im OS-Keyring gespeichert (Windows Credential Manager bzw. macOS Keychain), nicht in der config.json." />
                  <input type="password" value={apiKeyInputs[p.id] ?? ""}
                    onChange={e => setApiKeyInputs({ ...apiKeyInputs, [p.id]: e.target.value })} />
                </label>
                <div className="actions">
                  <button className={apiKeyInputs[p.id] ? "primary" : undefined}
                    onClick={() => saveApiKey(p.id)} disabled={!apiKeyInputs[p.id]}>API-Key speichern</button>
                  <button onClick={() => testKey(p.id)} disabled={ts.status === "running"}>
                    {ts.status === "running" ? "Teste…" : "API-Key testen"}
                  </button>
                </div>
              </>
            )}
            {ts.status === "ok" && (
              <p className="status-ok">Verbindung in Ordnung. Antwort: {ts.message}</p>
            )}
            {ts.status === "error" && (
              <p className="status-fehler">Fehler: {ts.message}</p>
            )}
            <div className="card-footer">
              <button className="danger" onClick={() => remove(i)}>Anbieter löschen</button>
            </div>
          </section>
        );
      })}
    </div>
  );
}
