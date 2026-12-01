import { useEffect, useRef, useState } from "react";

type State = "idle" | "saved" | "error";

/// Sichtbare Rückmeldung fürs automatische Speichern: „Gespeichert“ für
/// ~1,5 s, bei Fehler „Speichern fehlgeschlagen“, bis erneut gespeichert wird.
export function useSaveStatus() {
  const [state, setState] = useState<State>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const seq = useRef(0);

  useEffect(() => () => clearTimeout(timer.current), []);

  const track = (p: Promise<unknown>) => {
    const me = ++seq.current;
    p.then(
      () => {
        if (me !== seq.current) return;
        setState("saved");
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setState("idle"), 1500);
      },
      (e) => {
        console.error("saveConfig failed", e);
        if (me !== seq.current) return;
        clearTimeout(timer.current);
        setState("error");
      },
    );
  };

  return { state, track };
}

export function SaveStatus({ state }: { state: State }) {
  return (
    <span className={state === "error" ? "save-status status-fehler" : "save-status"} aria-live="polite">
      {state === "saved" ? "Gespeichert" : state === "error" ? "Speichern fehlgeschlagen" : ""}
    </span>
  );
}
