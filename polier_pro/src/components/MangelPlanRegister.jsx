// Mangel auf einem Plan aus dem Planregister verorten und bei einem neuen
// freigegebenen Stand die Markierung mitnehmen (gleiche Lage in Prozent,
// danach bitte prüfen).
import { useEffect, useState } from "react";
import { FileText, RefreshCw } from "lucide-react";
import { baustellePlaeneLaden, planDateiHolen } from "../lib/baustellePlaene.js";

export function MangelPlanRegister({ a, setA, projektId, session, onPruefen, nurLesen = false }) {
  const [plaene, setPlaene] = useState(null);
  const [waehlen, setWaehlen] = useState(false);
  const [laeuft, setLaeuft] = useState("");
  const [fehler, setFehler] = useState("");

  useEffect(() => {
    if (!projektId || !session?.access_token) return;
    baustellePlaeneLaden(projektId, session).then(setPlaene).catch(() => setPlaene([]));
  }, [projektId, session?.access_token]);

  const aktuell = a.plan_id ? (plaene || []).find(p => p.plan_id === a.plan_id) : null;
  const neuerStand = aktuell && a.plan_stand_id && aktuell.stand_id !== a.plan_stand_id ? aktuell : null;

  async function uebernehmen(stand, behalten) {
    setLaeuft(stand.stand_id); setFehler("");
    try {
      const { planAlsBild } = await import("../lib/planVergleich.js");
      const bild = await planAlsBild(await planDateiHolen(projektId, stand, session), stand.datei_name);
      setA(p => ({ ...p, plan_bild_url: bild, plan_id: stand.plan_id, plan_stand_id: stand.stand_id, plan_index: stand.index || "",
        ...(behalten ? {} : { plan_x: null, plan_y: null }) }));
      setWaehlen(false);
      onPruefen?.();
    } catch (e) { setFehler(e.message || "Plan konnte nicht geladen werden."); }
    finally { setLaeuft(""); }
  }

  const knopf = { display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44, padding: "0 14px", borderRadius: 8, cursor: "pointer",
    border: "1px solid var(--border2)", background: "var(--surface)", color: "var(--text)", fontFamily: "inherit", fontSize: 14, fontWeight: 500 };

  if (nurLesen) return a.plan_index ? <div style={{ fontSize: 13, color: "var(--text2)", marginTop: 4 }}>Plan Index {a.plan_index}</div> : null;
  if (!plaene?.length && !a.plan_id) return null;

  return (
    <div style={{ marginTop: 8, display: "grid", gap: 8 }}>
      {a.plan_id && a.plan_index && !neuerStand && <div style={{ fontSize: 13, color: "var(--text2)" }}>Aus dem Planregister, Index {a.plan_index}</div>}
      {neuerStand && (
        <div role="status" style={{ padding: "10px 12px", borderRadius: 8, background: "var(--surface2)", fontSize: 14, lineHeight: "20px", display: "grid", gap: 8 }}>
          <span>Für diesen Plan gibt es einen neuen Stand: Index {neuerStand.index || "neu"} statt {a.plan_index || "bisher"}.</span>
          <button type="button" style={knopf} disabled={!!laeuft} onClick={() => uebernehmen(neuerStand, true)}>
            <RefreshCw size={16} strokeWidth={1.5} /> {laeuft ? "Wird übertragen …" : `Markierung auf Index ${neuerStand.index || "neu"} übertragen`}
          </button>
        </div>
      )}
      {!a.plan_bild_url && plaene?.length > 0 && !waehlen && (
        <button type="button" style={knopf} onClick={() => setWaehlen(true)}><FileText size={16} strokeWidth={1.5} /> Plan aus dem Planregister</button>
      )}
      {waehlen && (
        <div style={{ border: "1px solid var(--border)", borderRadius: 12, overflow: "hidden" }}>
          {plaene.map((p, i) => (
            <button key={p.stand_id} type="button" onClick={() => uebernehmen(p, false)} disabled={!!laeuft}
              style={{ all: "unset", boxSizing: "border-box", width: "100%", cursor: "pointer", padding: "12px 16px", minHeight: 48, borderTop: i ? "1px solid var(--border)" : "none", fontSize: 14 }}>
              <span style={{ fontWeight: 500 }}>{p.nummer}</span> {p.titel} <span style={{ color: "var(--text2)" }}>{p.index ? `· Index ${p.index}` : ""}{laeuft === p.stand_id ? " · wird geladen …" : ""}</span>
            </button>
          ))}
        </div>
      )}
      {fehler && <div role="alert" style={{ fontSize: 13, color: "var(--red)" }}>{fehler}</div>}
    </div>
  );
}
