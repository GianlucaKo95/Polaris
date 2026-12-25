import { useEffect, useId, useRef } from "react";
// Beschriftung über einem Feld. Verknüpft sich selbst mit dem nächsten
// Eingabefeld dahinter (aria-labelledby), damit Screenreader und Sprach-
// steuerung das Feld beim Namen kennen, ohne dass jede Stelle eine id braucht.
export function Label({ children }) {
  const id = useId();
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const FELD = "input:not([type=hidden]), select, textarea";
    let feld = null;
    for (let n = el.nextElementSibling; n && !feld; n = n.nextElementSibling) {
      if (n.classList?.contains("feld-label")) break; // nächste Beschriftung: Schluss
      feld = n.matches(FELD) ? n : n.querySelector(FELD);
    }
    if (feld && !feld.getAttribute("aria-label") && !feld.getAttribute("aria-labelledby") && !feld.labels?.length) feld.setAttribute("aria-labelledby", id);
  });
  return <div id={id} ref={ref} className="feld-label" style={{ color: "var(--muted)", fontSize:12, marginBottom:8, fontWeight: 600 }}>{children}</div>;
}

export function inputStyle() {
  return { width:"100%", background: "var(--surface)", color: "var(--text)",
    border:`1.5px solid ${'var(--border2)'}`,
    padding:"12px 16px", fontSize:16, boxSizing:"border-box", marginTop:4 };
}
