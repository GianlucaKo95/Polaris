import { useEffect, useRef } from "react";

// Schließt ein Ausklappmenü bei Klick außerhalb oder Escape. Gibt den Ref für
// den umschließenden Container (Knopf + Menü) zurück.
export function useAussenklick(offen, schliessen) {
  const ref = useRef(null);
  const zu = useRef(schliessen);
  zu.current = schliessen;
  useEffect(() => {
    if (!offen) return;
    const klick = e => { if (ref.current && !ref.current.contains(e.target)) zu.current(); };
    const taste = e => { if (e.key === "Escape") zu.current(); };
    document.addEventListener("mousedown", klick);
    document.addEventListener("touchstart", klick);
    document.addEventListener("keydown", taste);
    return () => {
      document.removeEventListener("mousedown", klick);
      document.removeEventListener("touchstart", klick);
      document.removeEventListener("keydown", taste);
    };
  }, [offen]);
  return ref;
}
