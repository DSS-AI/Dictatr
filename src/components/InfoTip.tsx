import { useEffect, useRef, useState } from "react";

interface Props { text: string; enabled: boolean; }

export default function InfoTip({ text, enabled }: Props) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!open || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    setPos({ left: r.left + r.width / 2, top: r.bottom + 6 });
  }, [open]);

  if (!enabled) return null;

  return (
    <span
      ref={ref}
      className="infotip"
      tabIndex={0}
      aria-label="Hilfe"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      ?
      {open && pos && (
        <span className="infotip-pop" style={{ left: pos.left, top: pos.top }}>
          {text}
        </span>
      )}
    </span>
  );
}
