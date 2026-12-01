import { useEffect, useState } from "react";
import { ipc } from "../ipc";
import type { AppConfig, TextBlock } from "../types";
import InfoTip from "../components/InfoTip";
import HotkeyRecorder from "../components/HotkeyRecorder";
import { SaveStatus, useSaveStatus } from "../components/SaveStatus";

export default function TextBlocks() {
  const [cfg, setCfg] = useState<AppConfig | null>(null);
  const saveStatus = useSaveStatus();

  useEffect(() => { ipc.getConfig().then(setCfg).catch(console.error); }, []);

  if (!cfg) return <div className="page">Lade…</div>;

  const blocks = cfg.text_blocks ?? [];
  const save = (next: AppConfig) => { setCfg(next); saveStatus.track(ipc.saveConfig(next)); };

  // Distinct categories already in use — fed into the datalist for quick reuse.
  const categories = Array.from(
    new Set(blocks.map(b => b.category.trim()).filter(Boolean)),
  );

  const add = () => {
    const b: TextBlock = {
      id: crypto.randomUUID(),
      category: categories[0] ?? "Prompts",
      title: "Neuer Textblock",
      content: "",
    };
    save({ ...cfg, text_blocks: [...blocks, b] });
  };

  const update = (i: number, patch: Partial<TextBlock>) => {
    const text_blocks = blocks.map((b, idx) => idx === i ? { ...b, ...patch } : b);
    save({ ...cfg, text_blocks });
  };

  const remove = (i: number) =>
    save({ ...cfg, text_blocks: blocks.filter((_, idx) => idx !== i) });

  const showTips = cfg.general.show_tooltips !== false;

  return (
    <div className="page">
      <div className="page-head">
        <h1>Prompt-Manager</h1>
        <SaveStatus state={saveStatus.state} />
      </div>
      <p className="page-intro">
        Textblöcke für wiederkehrende Texte und Prompts, nach frei wählbaren Kategorien geordnet. Sie
        rufen sie per Hotkey im Prompt-Manager-Fenster ab und fügen sie mit einem Klick ins aktive Fenster ein.
      </p>
      <section className="card">
        <h2 className="card-title">Hotkey</h2>
        <label>Hotkey zum Öffnen<InfoTip enabled={showTips} text="Globaler Hotkey, der das Prompt-Manager-Fenster öffnet: Kategorie wählen, Textblock anklicken, der Text wird ins aktive Fenster eingefügt und liegt in der Zwischenablage. Leer lassen = ausgeschaltet." />
          <HotkeyRecorder
            value={cfg.general.prompt_manager_hotkey ?? ""}
            onChange={v => save({ ...cfg, general: { ...cfg.general, prompt_manager_hotkey: v } })}
          />
        </label>
        {cfg.general.prompt_manager_hotkey && (
          <button onClick={() => save({ ...cfg, general: { ...cfg.general, prompt_manager_hotkey: "" } })}>
            Hotkey entfernen
          </button>
        )}
      </section>

      <div className="page-actions">
        <button onClick={add}>Textblock hinzufügen</button>
      </div>
      {blocks.length === 0 && (
        <p>Noch keine Textblöcke angelegt. Legen Sie über „Textblock hinzufügen“ einen an.</p>
      )}

      <datalist id="tb-categories">
        {categories.map(c => <option key={c} value={c} />)}
      </datalist>

      {blocks.map((b, i) => (
        <section className="card" key={b.id}>
          <h2 className="card-title">{b.title || "(ohne Titel)"}</h2>
          <label>Titel<input value={b.title} onChange={e => update(i, { title: e.target.value })} /></label>
          <label>Kategorie<InfoTip enabled={showTips} text="Frei wählbar (z. B. Prompts, Emails, Sonstiges). Blöcke mit gleicher Kategorie erscheinen im Prompt-Manager unter demselben Reiter." />
            <input list="tb-categories" value={b.category}
              onChange={e => update(i, { category: e.target.value })}
              placeholder="z. B. Prompts" />
          </label>
          <label>Inhalt<textarea className="mono" value={b.content}
            style={{ minHeight: 120 }}
            onChange={e => update(i, { content: e.target.value })} /></label>
          <div className="card-footer">
            <button className="danger" onClick={() => remove(i)}>Textblock löschen</button>
          </div>
        </section>
      ))}
    </div>
  );
}
