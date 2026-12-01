import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ipc } from "../ipc";
import type { AboStatus, AppConfig, DeviceStart, LlmProviderConfig, ProviderType } from "../types";
import InfoTip from "../components/InfoTip";

type TestState = { status: "idle" | "running" | "ok" | "error"; message?: string };

const PROVIDER_PRESETS: Partial<Record<ProviderType, { base_url: string; default_model: string; model_hint?: string }>> = {
  openai:            { base_url: "https://api.openai.com",         default_model: "gpt-4o-mini" },
  openai_compatible: { base_url: "http://localhost:11434",         default_model: "llama3.1" },
  open_router:       { base_url: "https://openrouter.ai/api",      default_model: "anthropic/claude-3.5-sonnet",
                       model_hint: "Format: vendor/model — z. B. anthropic/claude-3.5-sonnet, openai/gpt-4o, google/gemini-2.5-pro" },
  anthropic:         { base_url: "https://api.anthropic.com",      default_model: "claude-3-5-sonnet-latest" },
  ollama:            { base_url: "http://localhost:11434",         default_model: "llama3.1" },
  chatgpt_abo:       { base_url: "",                               default_model: "" },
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
  const run = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const stopPolling = () => { run.current++; clearTimeout(timer.current); setLogin(null); };
  const mounted = useRef(true);
  const refresh = () => ipc.aboStatus(id)
    .then(st => { if (mounted.current) setStatus(st); })
    .catch(() => { if (mounted.current) setStatus({ logged_in: false, email: null }); });

  useEffect(() => { mounted.current = true; refresh(); return () => { mounted.current = false; run.current++; clearTimeout(timer.current); }; }, [id]);

  const startLogin = async () => {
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
    stopPolling();
    try { await ipc.aboLogout(id); } catch (e) { setError(String(e)); }
    refresh();
  };

  const updateModels = async () => {
    setModelsBusy(true);
    setModelsError(null);
    try { onModels(id, await ipc.aboListModels(id)); }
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
          : <button className="primary" onClick={startLogin}>Anmelden</button>}
        <button onClick={logout}>Abmelden</button>
        <button onClick={updateModels} disabled={modelsBusy}>
          {modelsBusy ? "Lade…" : "Modelle aktualisieren"}
        </button>
        <button onClick={async () => { await onTest(); refresh(); }} disabled={ts.status === "running"}>
          {ts.status === "running" ? "Teste…" : "Verbindung testen"}
        </button>
      </div>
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

  const cfgRef = useRef<AppConfig | null>(null);
  cfgRef.current = cfg;

  useEffect(() => { ipc.getConfig().then(setCfg).catch(console.error); }, []);

  if (!cfg) return <div className="page">Lade…</div>;
  const showTips = cfg.general.show_tooltips !== false;

  const save = (next: AppConfig) => { cfgRef.current = next; setCfg(next); ipc.saveConfig(next); };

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
      default_model: preset.default_model,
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
    // Only overwrite fields that still hold the previous preset default — if
    // the user customized base_url / default_model, keep their value.
    if (preset) {
      if (!currentPreset || current.base_url === currentPreset.base_url) {
        patch.base_url = preset.base_url;
      }
      if (!currentPreset || current.default_model === currentPreset.default_model) {
        patch.default_model = preset.default_model;
      }
    }
    if (t === "chatgpt_abo") { patch.base_url = ""; patch.default_model = ""; }
    update(i, patch);
  };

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
      <h1>KI-Anbieter</h1>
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
        return (
          <section className="card" key={p.id}>
            <h2 className="card-title">{p.name || "(ohne Namen)"}</h2>
            <label>Name<input value={p.name} onChange={e => update(i, { name: e.target.value })} /></label>
            <label>Typ<InfoTip enabled={showTips} text="Art des Zugangs. OpenAI-kompatibel (Groq, LiteLLM, Ollama, OpenRouter) nutzt /v1/chat/completions mit Bearer-Auth. Anthropic hat eine eigene API-Form. ChatGPT (Abo) meldet sich mit Ihrem ChatGPT-Konto an statt mit einem API-Key." />
              <select value={p.type} onChange={e => changeType(i, e.target.value as ProviderType)}>
                <option value="openai">OpenAI</option>
                <option value="open_router">OpenRouter</option>
                <option value="anthropic">Anthropic</option>
                <option value="ollama">Ollama</option>
                <option value="chatgpt_abo">ChatGPT (Abo)</option>
                <option value="openai_compatible">OpenAI-kompatibel (Groq, LiteLLM, Custom)</option>
              </select>
            </label>
            {p.type === "chatgpt_abo" ? (
              <AboSection id={p.id} ts={ts} onTest={() => testKey(p.id)}
                onModels={setModels} />
            ) : (
              <>
                <label>Base-URL<InfoTip enabled={showTips} text="Root-URL der API, ohne Pfad. Dictatr hängt /v1/chat/completions und /v1/audio/transcriptions selbst an. Beispiel: https://openrouter.ai/api oder http://localhost:11434 für Ollama." />
                  <input value={p.base_url} onChange={e => update(i, { base_url: e.target.value })} />
                </label>
                <label>Standardmodell<InfoTip enabled={showTips} text="Wird benutzt, wenn im Profil kein anderes Modell eingetragen ist. Bei OpenRouter im Format vendor/model (z. B. google/gemini-2.5-flash)." />
                  <input value={p.default_model} onChange={e => update(i, { default_model: e.target.value })} />
                </label>
                {preset?.model_hint && <p className="hint">{preset.model_hint}</p>}
                <label>API-Key<InfoTip enabled={showTips} text="Wird im OS-Keyring gespeichert (Windows Credential Manager bzw. macOS Keychain), nicht in der config.json." />
                  <input type="password" value={apiKeyInputs[p.id] ?? ""}
                    onChange={e => setApiKeyInputs({ ...apiKeyInputs, [p.id]: e.target.value })} />
                </label>
                <div className="actions">
                  <button className="primary" onClick={() => saveApiKey(p.id)}>API-Key speichern</button>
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
