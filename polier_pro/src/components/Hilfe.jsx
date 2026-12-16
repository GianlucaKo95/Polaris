import React, { useEffect } from "react";
import { CircleHelp } from "lucide-react";
import { useHilfe, oeffneHilfe, schliesseHilfe, hilfeZustand } from "../lib/hilfeStore.js";

// Das Handbuch ist ein eigener Baustein: geladen beim ersten Öffnen, vorher
// schon im Leerlauf vorgeladen, damit es der Service Worker auch offline hat.
const laden = () => import("./HilfeFenster.jsx");
const HilfeFenster = React.lazy(() => laden().then(m => ({ default: m.HilfeFenster })));

// Einmal in main.jsx eingehängt: zeigt die Hilfe, wo immer sie geöffnet wird.
// F1 öffnet sie von überall.
export function HilfeHost() {
  const z = useHilfe();

  useEffect(() => {
    const vorladen = () => { laden().catch(() => {}); };
    const id = "requestIdleCallback" in window ? window.requestIdleCallback(vorladen, { timeout: 8000 }) : setTimeout(vorladen, 4000);
    const taste = e => { if (e.key === "F1") { e.preventDefault(); hilfeZustand().offen ? schliesseHilfe() : oeffneHilfe(); } };
    window.addEventListener("keydown", taste);
    return () => {
      window.removeEventListener("keydown", taste);
      if ("cancelIdleCallback" in window) window.cancelIdleCallback(id); else clearTimeout(id);
    };
  }, []);

  if (!z.offen) return null;
  return (
    <React.Suspense fallback={null}>
      <HilfeFenster key={JSON.stringify(z.ziel)} rolle={z.rolle} startZiel={z.ziel} onSchliessen={schliesseHilfe}
        onZiel={z.zielOeffnen} onErsteSchritte={z.ersteSchritteZeigen} />
    </React.Suspense>
  );
}

// Fragezeichen-Knopf für Kopfzeilen; hell = auf dunklem Grund
export function HilfeKnopf({ ziel = null, hell = false, groesse = 40, style }) {
  return (
    <button type="button" onClick={() => oeffneHilfe(ziel)} aria-label="Hilfe" title="Hilfe (F1)" data-navigation-frei
      style={{ width: groesse, height: groesse, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", border: "none", cursor: "pointer",
        background: hell ? "rgba(255,255,255,.08)" : "none", color: hell ? "#fff" : "var(--text2)", borderRadius: hell ? 0 : 8, ...style }}>
      <CircleHelp size={hell ? 18 : 16} strokeWidth={hell ? 2 : 1.5} />
    </button>
  );
}
