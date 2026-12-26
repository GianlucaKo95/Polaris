// Lasermessgerät verbinden (Profil) und kurze Bestätigung jeder Messung
// (überall). Siehe lib/laser.js.
import { useEffect, useState } from "react";
import { Ruler, Bluetooth } from "lucide-react";
import { aufLaser, laserVerbinden, laserTrennen, laserWiederverbinden } from "../lib/laser.js";
import { istNativ } from "../lib/plattform.js";

// Nur in der App auf dem Handy oder Tablet: am Desktop wird nicht vor Ort gemessen
const unterstuetzt = () => istNativ();

export function LaserGeraet() {
  const [z, setZ] = useState({ verbunden: false, name: "" });
  const [laedt, setLaedt] = useState(false);
  const [fehler, setFehler] = useState("");
  useEffect(() => aufLaser(setZ), []);
  if (!unterstuetzt()) return null;

  async function verbinden() {
    setLaedt(true); setFehler("");
    try { await laserVerbinden(); }
    catch (e) {
      const m = e?.message || "";
      if (!/cancel|abgebrochen|User cancelled|chooser/i.test(m)) setFehler(/nicht unterstützt/.test(m) ? m : "Verbindung hat nicht geklappt. Ist Bluetooth am Gerät an und das Gerät in der Nähe?");
    } finally { setLaedt(false); }
  }

  return (
    <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 16, marginTop: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <Ruler size={20} strokeWidth={1.5} color="var(--text2)" style={{ flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 500 }}>Lasermessgerät</div>
          <div style={{ fontSize: 14, lineHeight: "18px", color: "var(--text2)" }}>
            {z.verbunden ? `${z.name} verbunden. Tippe in ein Zahlenfeld und miss am Gerät, der Wert wird eingetragen.` : "Bosch GLM (C-Modelle) oder Leica DISTO mit Bluetooth"}
          </div>
        </div>
      </div>
      <button onClick={z.verbunden ? laserTrennen : verbinden} disabled={laedt} className="tipp"
        style={{ marginTop: 12, width: "100%", minHeight: 44, borderRadius: 10, border: "1px solid var(--border2)", background: "var(--surface)",
          color: "var(--text)", fontFamily: "inherit", fontSize: 14, fontWeight: 500, cursor: laedt ? "default" : "pointer",
          display: "flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
        <Bluetooth size={18} strokeWidth={1.5} /> {laedt ? "Suche Geräte" : z.verbunden ? "Trennen" : "Verbinden"}
      </button>
      {fehler && <div role="alert" style={{ marginTop: 8, fontSize: 14, color: "var(--red)" }}>{fehler}</div>}
    </div>
  );
}

// Kurze Meldung unten bei jeder Messung; auf dem Handy außerdem das zuletzt
// genutzte Gerät beim Start still wieder verbinden.
export function LaserHinweis() {
  const [m, setM] = useState(null);
  useEffect(() => {
    if (istNativ()) laserWiederverbinden();
    let t;
    const f = e => { setM(e.detail); clearTimeout(t); t = setTimeout(() => setM(null), 2600); };
    window.addEventListener("polaris-laser-messung", f);
    return () => { window.removeEventListener("polaris-laser-messung", f); clearTimeout(t); };
  }, []);
  if (!m) return null;
  const wert = String(m.meter).replace(".", ",");
  return (
    <div role="status" style={{ position: "fixed", left: "50%", transform: "translateX(-50%)", bottom: "calc(96px + env(safe-area-inset-bottom))", zIndex: 400,
      padding: "8px 16px", borderRadius: 20, background: "var(--text)", color: "var(--bg)", fontSize: 14, fontWeight: 500, whiteSpace: "nowrap",
      boxShadow: "0 4px 16px rgba(22,24,29,0.2)" }}>
      <span className="num">{wert} m</span>{m.uebernommen ? " eingetragen" : " gemessen, tippe zuerst in ein Zahlenfeld"}
    </div>
  );
}
