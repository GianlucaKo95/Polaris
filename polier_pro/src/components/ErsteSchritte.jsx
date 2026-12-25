import { useEffect, useState } from "react";
import { Check, ChevronDown, ChevronUp, X } from "lucide-react";
import { checkliste, umschalten, zustandLesen, zustandSchreiben } from "../lib/ersteSchritte.js";
import { oeffneHilfe, hilfeKontextSetzen } from "../lib/hilfeStore.js";

// Geführter Start beim ersten Anmelden: Checkliste aus dem Schnellstart der
// Rolle. Erkennt eingerichtete Dinge selbst, den Rest hakt die Person ab.
// Ausblenden merkt sich das Gerät; in der Hilfe lässt sie sich wieder einblenden.
export function ErsteSchritte({ rolle, profilId, kontext, onZiel }) {
  const [zustand, setZustand] = useState(() => zustandLesen(profilId));

  useEffect(() => { setZustand(zustandLesen(profilId)); }, [profilId]);
  useEffect(() => {
    hilfeKontextSetzen({ ersteSchritteZeigen: () => { const z = { ...zustandLesen(profilId), ausgeblendet: false }; zustandSchreiben(profilId, z); setZustand(z); } });
  }, [profilId]);

  const aendern = z => { setZustand(z); zustandSchreiben(profilId, z); };
  if (!rolle || zustand.ausgeblendet) return null;
  const c = checkliste(rolle, kontext, zustand);
  const zu = !!zustand.zu;

  return (
    <section aria-label="Erste Schritte" style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 8, marginBottom: 16, color: "var(--text)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 12px 12px 16px" }}>
        <div style={{ flexGrow: 1, minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 600 }}>{c.komplett ? "Alles eingerichtet" : "Erste Schritte"}</div>
          <div style={{ fontSize: 13, color: "var(--text2)" }}>
            {c.komplett ? "Ihr könnt diese Liste jetzt ausblenden. Der Schnellstart bleibt in der Hilfe." : `${c.fertig} von ${c.gesamt} erledigt · ${c.intro}`}
          </div>
          <div aria-hidden="true" style={{ height: 4, borderRadius: 2, background: "var(--surface2)", marginTop: 8, overflow: "hidden" }}>
            <div style={{ width: `${(c.fertig / c.gesamt) * 100}%`, height: "100%", background: "var(--green)", transition: "width .3s" }} />
          </div>
        </div>
        <button onClick={() => aendern({ ...zustand, zu: !zu })} aria-label={zu ? "Liste aufklappen" : "Liste zuklappen"} aria-expanded={!zu} style={symbol}>
          {zu ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
        </button>
        <button onClick={() => aendern({ ...zustand, ausgeblendet: true })} aria-label="Erste Schritte ausblenden" title="Ausblenden" style={symbol}><X size={18} /></button>
      </div>

      {!zu && (
        <ol style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {c.schritte.map(s => (
            <li key={s.id} style={{ display: "flex", gap: 12, padding: "12px 16px", borderTop: "1px solid var(--border)", alignItems: "flex-start" }}>
              <button onClick={() => !s.automatisch && aendern(umschalten(zustand, s.id))} disabled={s.automatisch}
                aria-label={s.erledigt ? `${s.titel}: erledigt` : `${s.titel} als erledigt markieren`} aria-pressed={s.erledigt}
                title={s.automatisch ? "Von Polaris erkannt" : s.erledigt ? "Wieder öffnen" : "Als erledigt markieren"}
                style={{ flexShrink: 0, width: 44, height: 44, margin: "-8px -8px -8px -8px", padding: 0, border: "none", background: "none",
                  display: "flex", alignItems: "center", justifyContent: "center", cursor: s.automatisch ? "default" : "pointer" }}>
                {/* Sichtbarer Kreis 28, Tippfläche 44 */}
                <span style={{ width: 28, height: 28, borderRadius: 14, boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "center",
                  border: s.erledigt ? "none" : "1.5px solid var(--border2)", background: s.erledigt ? "var(--green)" : "var(--bg)", color: "#fff" }}>
                  {s.erledigt && <Check size={16} strokeWidth={2.5} />}
                </span>
              </button>
              <div style={{ flexGrow: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: s.erledigt ? "var(--text2)" : "var(--text)", textDecoration: s.erledigt ? "line-through" : "none" }}>{s.titel}</div>
                {!s.erledigt && <div style={{ fontSize: 14, color: "var(--text2)", marginTop: 2, lineHeight: "19px" }}>{s.text}</div>}
                {!s.erledigt && (
                  <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                    {s.ziel && onZiel && <button onClick={() => onZiel(s.ziel)} style={knopf(true)}>Dorthin</button>}
                    {s.kapitel && <button onClick={() => oeffneHilfe(s.kapitel)} style={knopf(false)}>Anleitung</button>}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

const symbol = { flexShrink: 0, width: 44, height: 44, margin: -4, display: "flex", alignItems: "center", justifyContent: "center", border: "none", borderRadius: 8,
  background: "none", color: "var(--text2)", cursor: "pointer" };
const knopf = haupt => ({ height: 36, padding: "0 12px", borderRadius: 8, fontFamily: "inherit", fontSize: 14, fontWeight: 500, cursor: "pointer",
  border: haupt ? "none" : "1px solid var(--border2)", background: haupt ? "var(--text)" : "var(--surface)", color: haupt ? "var(--surface)" : "var(--text)" });
