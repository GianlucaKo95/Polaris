// Öffentliche Seite für Planempfänger (Nachunternehmer, Planer): Pläne ohne
// Konto ansehen, herunterladen und den Empfang bestätigen. Erreicht über
// ?plaene=<token> (App.jsx). Daten nur über kalk_planportal_daten.
import { useEffect, useState } from "react";
import { sbPlanportalDaten, sbPlanportalBestaetigen } from "../lib/supabase.js";
import { demoPlanVersand, demoPlanPortalDaten, demoPlanPortalBestaetigen } from "../lib/kalk/planPortal.js";
import { indexText, PLANART_LABEL, groesseText } from "../lib/kalk/plaene.js";

const datumDe = s => (s ? new Date(String(s).length <= 10 ? `${s}T12:00:00` : s).toLocaleDateString("de-DE") : "");
const zeitDe = s => (s ? new Date(s).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }) : "");
const feld = { boxSizing: "border-box", width: "100%", maxWidth: 320, height: 40, padding: "0 12px", background: "var(--surface)", color: "var(--text)",
  border: "1px solid var(--border2)", borderRadius: 8, fontFamily: "inherit", fontSize: 15 };
const knopf = haupt => ({ height: 40, padding: "0 18px", borderRadius: 8, fontFamily: "inherit", fontSize: 15, cursor: "pointer", fontWeight: haupt ? 500 : 400,
  border: haupt ? "none" : "1px solid var(--border2)", background: haupt ? "var(--text)" : "var(--surface)", color: haupt ? "var(--surface)" : "var(--text)",
  display: "inline-flex", alignItems: "center", textDecoration: "none" });
const th = { textAlign: "left", fontWeight: 400, color: "var(--text2)", fontSize: 13, padding: "8px", borderBottom: "1px solid var(--border2)" };
const td = { padding: "10px 8px", borderBottom: "1px solid var(--border)", verticalAlign: "top" };

export function PlanPortalScreen({ token }) {
  const [daten, setDaten] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [demo, setDemo] = useState(false);
  const [name, setName] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState(null);

  useEffect(() => {
    if (typeof localStorage !== "undefined" && demoPlanVersand(token)) {
      setDemo(true);
      demoPlanPortalDaten(token).then(setDaten).catch(e => setFehler(e.message));
      return;
    }
    sbPlanportalDaten(token).then(d => (d ? setDaten(d) : setFehler("ungültig"))).catch(e => setFehler(e.message));
  }, [token]);

  const rahmen = inhalt => (
    <div style={{ minHeight: "100dvh", background: "var(--bg)", color: "var(--text)" }}>
      <div style={{ maxWidth: 960, margin: "0 auto", padding: "32px 24px 64px", boxSizing: "border-box" }}>{inhalt}</div>
    </div>
  );
  if (!daten && !fehler) return rahmen(<div style={{ color: "var(--text2)" }}>Pläne werden geladen</div>);
  if (!daten) return rahmen(
    <div style={{ paddingTop: "15vh" }}>
      <h1 style={{ fontSize: 22, fontWeight: 500, margin: "0 0 8px" }}>Link nicht gültig</h1>
      <p style={{ color: "var(--text2)", margin: 0, lineHeight: 1.5 }}>Der Link stimmt nicht oder wurde zurückgezogen. Bitte beim Absender einen neuen Link anfordern.</p>
    </div>
  );

  const { firma, projekt, plaene, abgelaufen } = daten;
  const ueberholt = plaene.filter(p => p.status === "ueberholt");
  const bestaetigen = async () => {
    setLaeuft(true); setMeldung(null);
    try {
      const t = demo ? demoPlanPortalBestaetigen(token, name) : await sbPlanportalBestaetigen(token, name);
      setDaten(d => ({ ...d, bestaetigt_am: t, bestaetigt_name: name.trim() }));
    } catch (e) { setMeldung(e.message); }
    finally { setLaeuft(false); }
  };

  return rahmen(<>
    <div style={{ fontSize: 13, color: "var(--text2)", marginBottom: 4 }}>{firma?.name}{demo ? " · Demo" : ""}</div>
    <h1 style={{ fontSize: 26, fontWeight: 500, margin: "0 0 6px" }}>Planlieferung{projekt?.name ? ` · ${projekt.name}` : ""}</h1>
    <p style={{ color: "var(--text2)", margin: "0 0 24px", lineHeight: 1.5 }}>
      {[projekt?.ort, daten.empfaenger?.name ? `für ${daten.empfaenger.name}` : null, `verschickt am ${datumDe(daten.versendet_am)}`, daten.gueltig_bis && !abgelaufen ? `Link gültig bis ${datumDe(daten.gueltig_bis)}` : null].filter(Boolean).join(" · ")}
    </p>
    {daten.nachricht && <p style={{ whiteSpace: "pre-wrap", lineHeight: 1.5, margin: "0 0 24px", padding: 16, background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 8 }}>{daten.nachricht}</p>}
    {abgelaufen && <p role="alert" style={{ margin: "0 0 16px", color: "var(--red)" }}>Der Link ist abgelaufen. Die Dateien sind nicht mehr abrufbar; bitte beim Absender neu anfordern.</p>}
    {ueberholt.length > 0 && <p role="alert" style={{ margin: "0 0 16px", padding: "12px 16px", borderRadius: 8, background: "var(--red-bg, #fdecea)", color: "var(--red)" }}>
      {ueberholt.length === 1 ? "Ein Plan dieser Lieferung ist" : `${ueberholt.length} Pläne dieser Lieferung sind`} inzwischen überholt: {ueberholt.map(p => `${p.nummer} Index ${indexText(p.index)}`).join(", ")}. Bitte nicht mehr danach bauen.
    </p>}

    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
        <thead><tr><th style={th}>Plan-Nr.</th><th style={th}>Titel</th><th style={th}>Index</th><th style={th}>Datum</th><th style={th}>Änderung</th><th style={{ ...th, textAlign: "right" }}>Datei</th></tr></thead>
        <tbody>{plaene.map(p => (
          <tr key={p.stand_id} style={{ opacity: p.status === "ueberholt" ? 0.55 : 1 }}>
            <td style={{ ...td, fontFamily: "var(--font-zahl)", whiteSpace: "nowrap" }}>{p.nummer}</td>
            <td style={td}>{p.titel}<div style={{ fontSize: 12.5, color: "var(--text2)" }}>{[PLANART_LABEL[p.art], p.geschoss, p.massstab].filter(Boolean).join(" · ")}</div></td>
            <td style={{ ...td, fontFamily: "var(--font-zahl)" }}>{indexText(p.index)}{p.status === "ueberholt" ? <div style={{ fontSize: 12.5, color: "var(--red)" }}>überholt</div> : p.status === "vorabzug" ? <div style={{ fontSize: 12.5, color: "var(--text2)" }}>Vorabzug</div> : null}</td>
            <td style={td}>{datumDe(p.datum)}</td>
            <td style={{ ...td, color: "var(--text2)" }}>{p.aenderung || ""}</td>
            <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>{p.url
              ? <a href={p.url} target="_blank" rel="noopener noreferrer" download={p.datei_name || undefined} style={knopf(false)}>Öffnen</a>
              : <span style={{ color: "var(--muted)" }}>nicht verfügbar</span>}
              {p.datei_groesse ? <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>{groesseText(p.datei_groesse)}</div> : null}</td>
          </tr>))}</tbody>
      </table>
    </div>

    <section style={{ marginTop: 32, padding: 20, background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12 }}>
      {daten.bestaetigt_am
        ? <div><div style={{ fontWeight: 500, marginBottom: 4 }}>Empfang bestätigt</div><div style={{ color: "var(--text2)" }}>von {daten.bestaetigt_name} am {zeitDe(daten.bestaetigt_am)}. Vielen Dank.</div></div>
        : <>
          <div style={{ fontWeight: 500, marginBottom: 4 }}>Empfang bestätigen</div>
          <p style={{ color: "var(--text2)", margin: "0 0 12px", lineHeight: 1.5 }}>Mit der Bestätigung gelten diese Stände als erhalten; ältere Stände derselben Pläne sind überholt.</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <input style={feld} value={name} onChange={e => setName(e.target.value)} placeholder="Ihr Name" aria-label="Ihr Name" autoComplete="name"
              onKeyDown={e => { if (e.key === "Enter" && name.trim().length >= 2) bestaetigen(); }} />
            <button type="button" style={knopf(true)} disabled={laeuft || name.trim().length < 2} onClick={bestaetigen}>{laeuft ? "Wird bestätigt" : "Empfang bestätigen"}</button>
          </div>
          {meldung && <p role="alert" style={{ color: "var(--red)", margin: "10px 0 0" }}>{meldung}</p>}
        </>}
    </section>
    <p style={{ color: "var(--muted)", fontSize: 12.5, marginTop: 24 }}>Fragen zu den Plänen: {[firma?.name, firma?.email, firma?.telefon].filter(Boolean).join(" · ")}</p>
  </>);
}
