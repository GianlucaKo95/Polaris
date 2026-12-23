// Freigaben der Handy-App für Bauleitung und Geschäftsführung: alles, was
// auf eine Entscheidung wartet, an einem Ort, mit Ja/Nein direkt in der Zeile.
import { useState } from "react";
import { Check, X, Palmtree, CircleCheckBig, Grid3x3, ChevronRight } from "lucide-react";
import { KARTE, SeitenKopf } from "../components/app/AppHuelle.jsx";
import { sbUrlaubEntscheiden, sbAufgabeVorschlagEntscheiden } from "../lib/supabase.js";

const tag = s => s ? new Date(s).toLocaleDateString("de-DE", { day: "numeric", month: "short" }) : "";
const zeitraum = a => a.von_datum === a.bis_datum ? tag(a.von_datum) : `${tag(a.von_datum)} bis ${tag(a.bis_datum)}`;

function Gruppe({ Icon, titel, anzahl, children }) {
  if (!anzahl) return null;
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <h2 style={{ margin: 0, display: "flex", alignItems: "center", gap: 8, fontSize: 16, lineHeight: "24px", fontWeight: 500 }}>
        <Icon size={18} strokeWidth={1.5} color="var(--text2)" /> {titel}
        <span className="num" style={{ color: "var(--muted)", fontWeight: 400 }}>{anzahl}</span>
      </h2>
      <div style={{ ...KARTE, overflow: "hidden" }}>{children}</div>
    </section>
  );
}

// Zeile mit zwei runden Entscheidungsknöpfen (je 44 px)
function EntscheidZeile({ titel, unter, erste, laeuft, onJa, onNein, jaText, neinText }) {
  const rund = (haupt) => ({ width: 44, height: 44, borderRadius: 22, flexShrink: 0, cursor: laeuft ? "default" : "pointer",
    display: "flex", alignItems: "center", justifyContent: "center", opacity: laeuft ? 0.5 : 1,
    border: haupt ? "none" : "1px solid var(--border2)", background: haupt ? "var(--text)" : "var(--surface)",
    color: haupt ? "var(--surface)" : "var(--text)" });
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 64, padding: "8px 12px 8px 16px",
      borderTop: erste ? "none" : "1px solid var(--border)" }}>
      <div style={{ flexGrow: 1, minWidth: 0 }}>
        <div style={{ fontSize: 16, lineHeight: "20px", overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical" }}>{titel}</div>
        {unter && <div style={{ fontSize: 14, lineHeight: "20px", color: "var(--text2)" }}>{unter}</div>}
      </div>
      <button className="tipp" disabled={laeuft} onClick={onNein} aria-label={neinText} title={neinText} style={rund(false)}>
        <X size={20} strokeWidth={1.5} />
      </button>
      <button className="tipp" disabled={laeuft} onClick={onJa} aria-label={jaText} title={jaText} style={rund(true)}>
        <Check size={20} strokeWidth={1.5} />
      </button>
    </div>
  );
}

export function FreigabenView({ freigaben, fehler, session, projekte, ich, onNeuLaden, onAufgabeEntschieden, onAbschnitteOeffnen }) {
  const [laeuft, setLaeuft] = useState(null);
  const [meldung, setMeldung] = useState("");
  const projektName = id => projekte.find(p => String(p.id) === String(id))?.name || "Baustelle";

  async function entscheiden(schluessel, fn) {
    setLaeuft(schluessel); setMeldung("");
    const { ok, fehler: f } = await fn();
    if (!ok) setMeldung(f || "Das hat nicht geklappt. Bitte noch einmal versuchen.");
    await onNeuLaden();
    setLaeuft(null);
  }

  const leer = freigaben && !freigaben.urlaub.length && !freigaben.aufgaben.length && !freigaben.abschnitte.length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <SeitenKopf titel="Freigaben" unter={freigaben ? (leer ? "Nichts offen" : "Wartet auf deine Entscheidung") : "Wird geladen"} rechts={ich} />
      {(fehler || meldung) && (
        <div role="alert" style={{ padding: "12px 16px", borderRadius: 8, background: "var(--rbg)", color: "var(--red)", fontSize: 14 }}>
          {meldung || fehler}
        </div>
      )}
      {leer && (
        <div style={{ ...KARTE, padding: 16, fontSize: 14, lineHeight: "20px", color: "var(--text2)" }}>
          Keine offenen Urlaubsanträge, Fertigmeldungen oder Abschnitt-Meldungen. Neue erscheinen hier, sobald die Kolonne sie schickt.
        </div>
      )}
      {freigaben && <>
        <Gruppe Icon={CircleCheckBig} titel="Fertig gemeldet" anzahl={freigaben.aufgaben.length}>
          {freigaben.aufgaben.map((a, i) => (
            <EntscheidZeile key={a.id} erste={i === 0} laeuft={laeuft === `a${a.id}`}
              titel={a.titel || "Aufgabe"} unter={[projektName(a.projekt_id), a.ist_mangel && "Mangel", a.nu?.name && `von ${a.nu.name}`, a.vorschlag_am && `gemeldet ${tag(a.vorschlag_am)}`].filter(Boolean).join(" · ")}
              jaText="Als erledigt bestätigen" neinText="Zurück auf offen"
              onJa={() => entscheiden(`a${a.id}`, async () => { const r = await sbAufgabeVorschlagEntscheiden(a.id, true, session); if (r.ok) onAufgabeEntschieden?.(a, true); return r; })}
              onNein={() => entscheiden(`a${a.id}`, async () => { const r = await sbAufgabeVorschlagEntscheiden(a.id, false, session); if (r.ok) onAufgabeEntschieden?.(a, false); return r; })} />
          ))}
        </Gruppe>
        <Gruppe Icon={Palmtree} titel="Urlaubsanträge" anzahl={freigaben.urlaub.length}>
          {freigaben.urlaub.map((a, i) => (
            <EntscheidZeile key={a.id} erste={i === 0} laeuft={laeuft === `u${a.id}`}
              titel={a.name} unter={[zeitraum(a), a.notiz].filter(Boolean).join(" · ")}
              jaText="Urlaub genehmigen" neinText="Urlaub ablehnen"
              onJa={() => entscheiden(`u${a.id}`, () => sbUrlaubEntscheiden(a.id, true, null, session))}
              onNein={() => entscheiden(`u${a.id}`, () => sbUrlaubEntscheiden(a.id, false, null, session))} />
          ))}
        </Gruppe>
        <Gruppe Icon={Grid3x3} titel="Abschnitte übernehmen" anzahl={freigaben.abschnitte.length}>
          {freigaben.abschnitte.map((m, i) => (
            <button key={m.id} className="tipp" onClick={() => onAbschnitteOeffnen(m.projekt_id)}
              style={{ all: "unset", boxSizing: "border-box", cursor: "pointer", width: "100%", display: "flex", alignItems: "center", gap: 12,
                minHeight: 64, padding: "8px 16px", borderTop: i ? "1px solid var(--border)" : "none" }}>
              <span style={{ flexGrow: 1, minWidth: 0 }}>
                <span style={{ display: "block", fontSize: 16, lineHeight: "20px" }}>{m.satz}</span>
                <span style={{ display: "block", fontSize: 14, lineHeight: "20px", color: "var(--text2)" }}>
                  {[m.projekt_name || projektName(m.projekt_id), m.gemeldet_name, tag(m.gemeldet_am)].filter(Boolean).join(" · ")}
                </span>
              </span>
              <ChevronRight size={20} strokeWidth={1.5} color="var(--muted)" />
            </button>
          ))}
        </Gruppe>
        {freigaben.abschnitte.length > 0 && (
          <div style={{ fontSize: 14, lineHeight: "20px", color: "var(--text2)", marginTop: -16 }}>
            Abschnitte prüfst du mit den Mengen aus der Kalkulation, deshalb öffnet ein Tipp die Meldung auf ihrer Baustelle.
          </div>
        )}
      </>}
    </div>
  );
}
