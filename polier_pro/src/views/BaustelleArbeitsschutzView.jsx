import { useMemo, useState } from "react";
import { PenLine, ShieldCheck } from "lucide-react";
import { personen, unterweisungsStand, qualiStand, qualiLabel, normName } from "../lib/arbeitsschutz.js";
import { UnterweisungDurchfuehren, UnterweisungZeile, knopf, karte, datumDe, heuteIso } from "../components/Arbeitsschutz.jsx";
import { GbFuerBaustelle } from "./ArbeitsschutzView.jsx";

// Arbeitsschutz auf der Baustelle (Polier, Vorarbeiter, Bauleitung): Unterweisung
// mit Unterschrift durchführen, Gefährdungsbeurteilung einsehen und umgesetzte
// Maßnahmen abhaken, Ersthelfer und fällige Unterweisungen des Teams.

const BUERO = ["administrator", "geschaeftsfuehrer", "bauleiter"];
const titel = { fontSize: 15, fontWeight: 500, margin: "20px 0 8px" };

export function BaustelleArbeitsschutzView({ projekt, kolonnen = [], api, rolle, nutzerName = "", firmaName = "" }) {
  const heute = heuteIso();
  const { quali, unter, gb } = api;
  const [durchfuehren, setDurchfuehren] = useState(null);   // null | {} | bestehende Unterweisung
  const [meldung, setMeldung] = useState(null);
  const buero = BUERO.includes(rolle);
  const team = useMemo(() => personen({ kolonnen: kolonnen.map(k => ({ ...k, projekt_id: projekt?.id })) }), [kolonnen, projekt?.id]);
  const meine = unter.zeilen.filter(u => String(u.projekt_id) === String(projekt?.id)).sort((a, b) => String(b.datum || "").localeCompare(String(a.datum || "")));
  const stand = useMemo(() => unterweisungsStand(team, unter.zeilen, heute), [team, unter.zeilen, heute]);
  const ersthelfer = quali.zeilen.filter(q => q.art === "ersthelfer" && team.some(p => p.schluessel === normName(q.person)));
  const gueltigeErsthelfer = ersthelfer.filter(q => qualiStand(q, heute) !== "abgelaufen");
  if (!projekt) return null;

  if (durchfuehren) return (
    <div style={{ padding: "16px 14px 100px", maxWidth: 760 }}>
      <div style={{ fontSize: 18, fontWeight: 500, marginBottom: 12 }}>Unterweisung · {projekt.name}</div>
      <UnterweisungDurchfuehren start={durchfuehren.id ? durchfuehren : null} durchgefuehrtVon={nutzerName}
        teilnehmerVorschlag={team.map(p => p.name)} onAbbrechen={() => setDurchfuehren(null)}
        onSpeichern={async u => {
          const r = await unter.speichern({ ...u, projekt_id: projekt.id });
          if (r) { setDurchfuehren(null); setMeldung(u.abgeschlossen ? `Unterweisung „${u.thema}“ mit ${u.teilnehmer.length} Unterschriften abgeschlossen.` : "Zwischengespeichert."); }
        }} />
      {unter.fehler && <div role="alert" style={{ marginTop: 12, color: "var(--red)" }}>{unter.fehler}</div>}
    </div>
  );

  const offen = stand.filter(p => p.stand !== "ok");
  return (
    <div style={{ padding: "16px 14px 100px", maxWidth: 900 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <ShieldCheck size={20} strokeWidth={1.5} aria-hidden="true" />
        <div className="seiten-titel" style={{ fontSize: 18, fontWeight: 500, flex: 1 }}>Arbeitsschutz</div>
        <button style={knopf(true)} onClick={() => { setMeldung(null); setDurchfuehren({}); }}><PenLine size={16} aria-hidden="true" /> Unterweisung durchführen</button>
      </div>
      {meldung && <div role="status" style={{ marginTop: 12, padding: "10px 12px", borderRadius: 8, background: "var(--gbg, var(--surface2))", color: "var(--green, var(--text))", fontSize: 14 }}>{meldung}</div>}
      {(unter.fehler || gb.fehler) && <div role="alert" style={{ marginTop: 12, padding: "10px 12px", borderRadius: 8, background: "var(--rbg)", color: "var(--red)", fontSize: 14 }}>
        {/fehlt noch|does not exist|schema cache/i.test(unter.fehler || gb.fehler) ? `Supabase findet die Tabellen für den Arbeitsschutz nicht (supabase-arbeitsschutz.sql). ${(unter.fehler || gb.fehler).split("Meldung von Supabase: ")[1] || ""}` : unter.fehler || gb.fehler}</div>}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12, marginTop: 16 }}>
        <div style={karte}>
          <div style={{ fontSize: 13, color: "var(--text2)" }}>Ersthelfer im Team</div>
          <div style={{ fontSize: 15, marginTop: 4, color: gueltigeErsthelfer.length ? "var(--text)" : "var(--red)" }}>
            {gueltigeErsthelfer.length ? gueltigeErsthelfer.map(q => q.person).join(", ") : team.length ? "kein Ersthelfer mit gültigem Nachweis" : "noch keine Kolonne"}</div>
          {ersthelfer.filter(q => qualiStand(q, heute) !== "ok").map(q => <div key={q.id} style={{ fontSize: 12.5, color: "var(--akzent)", marginTop: 4 }}>{q.person}: {qualiLabel(q.art)} bis {datumDe(q.gueltig_bis)}</div>)}
        </div>
        <div style={karte}>
          <div style={{ fontSize: 13, color: "var(--text2)" }}>Jährliche Unterweisung</div>
          <div style={{ fontSize: 15, marginTop: 4, color: offen.some(p => p.stand !== "bald") ? "var(--red)" : "var(--text)" }}>
            {team.length ? (offen.length ? `${offen.length} von ${team.length} offen` : `alle ${team.length} unterwiesen`) : "noch keine Kolonne"}</div>
          {offen.slice(0, 6).map(p => <div key={p.schluessel} style={{ fontSize: 12.5, color: "var(--text2)", marginTop: 2 }}>{p.name}: {p.stand === "fehlt" ? "fehlt" : `fällig ${datumDe(p.faellig)}`}</div>)}
        </div>
      </div>

      <div style={titel}>Unterweisungen auf dieser Baustelle</div>
      <div style={karte}>
        {!meine.length ? <div style={{ color: "var(--text2)", fontSize: 14 }}>Noch keine. Vor Arbeitsbeginn alle unterweisen, danach mindestens jährlich und bei neuen Gefährdungen.</div>
          : meine.map(u => <UnterweisungZeile key={u.id} u={u} baustelle={projekt.name} firma={firmaName} onWeiter={() => setDurchfuehren(u)} />)}
      </div>

      <div style={titel}>Gefährdungsbeurteilung</div>
      <GbFuerBaustelle projekt={projekt} gbApi={gb} darfBearbeiten={buero} darfAbhaken={!buero} firma={firmaName} />
    </div>
  );
}
