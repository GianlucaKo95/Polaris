// Startbildschirm, solange eine gespeicherte Sitzung da ist, das Profil aber
// noch vom Server kommt. Statt des Anmeldebildschirms; nach 8 Sekunden ein
// Hinweis mit der Möglichkeit, sich neu anzumelden.
import { useEffect, useState } from "react";
import { PolarisMarke } from "./PolarisMarke.jsx";

export function AppStart({ onNeuAnmelden }) {
  const [lange, setLange] = useState(false);
  useEffect(() => { const t = setTimeout(() => setLange(true), 8000); return () => clearTimeout(t); }, []);
  return (
    <div role="status" aria-live="polite" aria-label="Polaris startet"
      style={{ minHeight: "100dvh", background: "var(--bg)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 24, padding: 24 }}>
      <PolarisMarke groesse={40} wortGroesse={24} />
      {lange && (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, maxWidth: 320, textAlign: "center" }}>
          <div style={{ fontSize: 14, lineHeight: "20px", color: "var(--text2)" }}>Die Anmeldung dauert länger als üblich. Vermutlich ist die Verbindung gerade schwach.</div>
          <button onClick={onNeuAnmelden} style={{ minHeight: 44, padding: "0 16px", borderRadius: 8, border: "1px solid var(--border2)", background: "var(--surface)",
            color: "var(--text)", fontFamily: "inherit", fontSize: 14, fontWeight: 500, cursor: "pointer" }}>Neu anmelden</button>
        </div>
      )}
    </div>
  );
}
