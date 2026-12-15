// Arbeitsfläche eines Kalkulationsprojekts: Übersicht, LV & Kalkulation, Protokoll.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Plus, FolderPlus, MessageSquareText, Trash2, Undo2, Redo2, ListOrdered, Upload, Download, Lock, Copy, Search, AlertTriangle, ChevronLeft, Printer, Sparkles, Box, Wand2,
} from "lucide-react";
import { BimDialog } from "./Bim.jsx";
const LvAusPlanDialog = lazy(() => import("./LvAusPlan.jsx").then(m => ({ default: m.LvAusPlanDialog })));
import { bimInsLv } from "../lib/kalk/bim.js";
import { KiPanel } from "./KiPanel.jsx";
import { BefehlZeile } from "./BefehlZeile.jsx";
import { AnsatzPanel, Variablen } from "./AnsatzPanel.jsx";
import { Schlussblatt } from "./Schlussblatt.jsx";
import { Auswertung } from "./Auswertung.jsx";
import { VergabeBereich } from "./Vergabe.jsx";
import { aenderungText, wasText } from "../lib/kalk/protokoll.js";
import { AbrechnungBereich } from "./Abrechnung.jsx";
import { ControllingBereich } from "./Controlling.jsx";
import { TermineBereich } from "./Termine.jsx";
import { PlaeneBereich } from "./Plaene.jsx";
import { BestellungenBereich } from "./Bestellungen.jsx";
import { SchriftverkehrBereich } from "./Schriftverkehr.jsx";
import { Kosten276Bereich } from "./Kosten276.jsx";
import { useStammdaten } from "./stammdaten.js";
import { standBerechnen, zuschlaegeNormalisieren, variablenKontext } from "../lib/kalk/rechenkern.js";
import { angebotHtml } from "../lib/kalk/angebotDruck.js";
import { useLvStand } from "./useLvStand.js";
import { useAussenklick } from "../lib/useAussenklick.js";
import { LvEditor } from "./LvEditor.jsx";
import { Knopf, Feld, Dialog, Meldung, StatusPunkt, PROJEKT_STATUS, STAND_ARTEN, STAND_LABEL, euro, datum, zeitpunkt, zahlLesen, Taste } from "./ui.jsx";
import { baumIndex, ozNeuVergeben, ozFehlendeVergeben, aenderungenAnwenden, pruefen, summen, ARTEN } from "../lib/kalk/lvBaum.js";
import { gaebZuKnoten, knotenZuFlach } from "../lib/kalk/lvFlach.js";
import { parseGaebXml, gaebXmlDateiLesen } from "../lib/gaebXml.js";
import { parseGaeb90, gaeb90DateiLesen } from "../lib/gaeb90.js";
import { gaebX84Schreiben } from "../lib/gaebX84.js";
import { gaebLesen, gaebInKnoten, preiseUebernehmen, zuschlaegeNachziehen, x84Schreiben } from "../lib/kalk/gaeb33.js";

const REITER = [["uebersicht", "Übersicht"], ["lv", "LV & Kalkulation"], ["zuschlaege", "Zuschläge"], ["auswertung", "Auswertung"], ["vergabe", "Vergabe"], ["bestellungen", "Bestellungen"], ["plaene", "Pläne"], ["abrechnung", "Abrechnung"], ["controlling", "Controlling"], ["din276", "DIN 276"], ["termine", "Termine"], ["schriftverkehr", "Schriftverkehr"], ["protokoll", "Protokoll"]];

function herunterladen(name, inhalt, typ = "application/xml") {
  const blob = inhalt instanceof Blob ? inhalt : new Blob([inhalt], { type: typ });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const dateiName = s => String(s || "LV").replace(/[^\wäöüÄÖÜß.-]+/g, "_").slice(0, 60);

export function ProjektArbeitsflaeche({ speicher, projektId, onZurueck, onProjektGeaendert, recht, kiAktiv = true, baustellen = [], startReiter = null }) {
  const [projekt, setProjekt] = useState(null);
  const [staende, setStaende] = useState([]);
  const [standId, setStandId] = useState(null);
  const [reiter, setReiter] = useState(startReiter || "lv");
  const [planVglDatei, setPlanVglDatei] = useState(null);   // Plan aus der Planliste für den LV-Vergleich
  const [fehler, setFehler] = useState(null);

  const ladeProjekt = useCallback(async () => {
    try {
      const alle = await speicher.projekteLaden();
      const p = alle.find(x => x.id === projektId);
      setProjekt(p || null);
      const st = await speicher.staendeLaden(projektId);
      setStaende(st);
      setStandId(id => (id && st.some(s => s.id === id) ? id : (p?.aktueller_stand && st.some(s => s.id === p.aktueller_stand) ? p.aktueller_stand : st.at(-1)?.id || null)));
    } catch (e) { setFehler(e.nutzerText || e.message); }
  }, [speicher, projektId]);

  useEffect(() => { ladeProjekt(); }, [ladeProjekt]);

  const stand = staende.find(s => s.id === standId) || null;

  if (!projekt) {
    return <div style={{ padding: 32, color: "var(--text2)" }}>{fehler ? <Meldung art="fehler">{fehler}</Meldung> : "Lädt …"}</div>;
  }

  const projektAendern = async felder => {
    try { const p = await speicher.projektAendern(projekt.id, felder); setProjekt(x => ({ ...x, ...p })); onProjektGeaendert?.(); }
    catch (e) { setFehler(e.nutzerText || e.message); }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <header style={{ padding: "16px 24px 0", borderBottom: "1px solid var(--border)", background: "var(--surface)" }}>
        <button onClick={onZurueck} className="kb-knopf leise klein" style={{ marginLeft: -10 }}><ChevronLeft size={14} /> Projekte</button>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 16, marginTop: 4, flexWrap: "wrap" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 style={{ margin: 0, fontSize: 24, lineHeight: "32px", fontWeight: 500 }}>{projekt.name}</h1>
            <div style={{ color: "var(--text2)", fontSize: 13, marginTop: 2, display: "flex", gap: 12, flexWrap: "wrap" }}>
              <StatusPunkt status={projekt.status} />
              {[projekt.nummer, projekt.auftraggeber, projekt.ort, projekt.abgabe_am && `Abgabe ${datum(projekt.abgabe_am)}`].filter(Boolean).map(t => <span key={t}>{t}</span>)}
            </div>
          </div>
          {stand && (
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--text2)" }}>
              Stand
              <select className="kb-eingabe" value={standId || ""} onChange={e => setStandId(e.target.value)} style={{ height: 32, width: "auto", maxWidth: 320 }} aria-label="Stand wählen">
                {staende.map(s => <option key={s.id} value={s.id}>{s.nummer} · {s.bezeichnung || STAND_LABEL[s.art]}{s.gesperrt ? " (gesperrt)" : ""}</option>)}
              </select>
            </label>
          )}
        </div>
        <div role="tablist" style={{ display: "flex", gap: 2, marginTop: 12, overflowX: "auto", scrollbarWidth: "thin" }}>
          {REITER.map(([id, label]) => (
            <button key={id} role="tab" aria-selected={reiter === id} onClick={() => setReiter(id)} className="desk-reiter"
              style={{ height: 40, padding: "0 10px", border: "none", background: "none", font: "inherit", fontSize: 14, cursor: "pointer", marginBottom: -1, whiteSpace: "nowrap", flexShrink: 0,
                color: reiter === id ? "var(--text)" : "var(--text2)", fontWeight: reiter === id ? 500 : 400, boxShadow: reiter === id ? "inset 0 -2px 0 var(--text)" : "none" }}>{label}</button>
          ))}
        </div>
      </header>
      {fehler && <div style={{ padding: "12px 24px 0" }}><Meldung art="fehler" onSchliessen={() => setFehler(null)}>{fehler}</Meldung></div>}
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        {reiter === "uebersicht" && <Uebersicht projekt={projekt} staende={staende} onAendern={projektAendern} baustellen={baustellen} darf={recht >= 2} onStand={id => { setStandId(id); setReiter("lv"); }}
          team={recht >= 4 && speicher.projektTeamLaden ? <ProjektTeam speicher={speicher} projekt={projekt} onAendern={projektAendern} /> : null} />}
        {["lv", "zuschlaege", "auswertung"].includes(reiter) && stand && (
          <LvBereich onProjektAendern={projektAendern} key={stand.id} ansicht={reiter} staende={staende} speicher={speicher} projekt={projekt} stand={stand} darf={recht >= 2} kiAktiv={kiAktiv}
            onStandGeaendert={async neuId => { await ladeProjekt(); if (neuId) setStandId(neuId); onProjektGeaendert?.(); }} onFehler={setFehler} />
        )}
        {reiter === "vergabe" && stand && (
          <VergabeBereich key={stand.id} speicher={speicher} projekt={projekt} stand={stand} darf={recht >= 2} kiAktiv={kiAktiv} onFehler={setFehler} />
        )}
        {reiter === "bestellungen" && <BestellungenBereich key={projekt.id} speicher={speicher} projekt={projekt} darf={recht >= 2} onFehler={setFehler} />}
        {reiter === "plaene" && <PlaeneBereich key={projekt.id} speicher={speicher} projekt={projekt} staende={staende} darf={recht >= 2} onFehler={setFehler}
          onVergleich={f => { setPlanVglDatei(f); setReiter("abrechnung"); }} />}
        {reiter === "abrechnung" && (
          <AbrechnungBereich speicher={speicher} projekt={projekt} staende={staende} darf={recht >= 2} kiAktiv={kiAktiv} onFehler={setFehler}
            planDatei={planVglDatei} onPlanDateiErledigt={() => setPlanVglDatei(null)}
            onStandGeaendert={async neuId => { await ladeProjekt(); if (neuId) setStandId(neuId); onProjektGeaendert?.(); }}
            onProjektAendern={projektAendern}
            onStandOeffnen={id => { setStandId(id); setReiter("lv"); }} />
        )}
        {reiter === "controlling" && (
          <ControllingBereich speicher={speicher} projekt={projekt} staende={staende} darf={recht >= 2} onFehler={setFehler} onProjektAendern={projektAendern}
            onStandGeaendert={async () => { await ladeProjekt(); onProjektGeaendert?.(); }}
            onStandOeffnen={id => { setStandId(id); setReiter("lv"); }} />
        )}
        {reiter === "din276" && <Kosten276Bereich key={projekt.id} speicher={speicher} projekt={projekt} staende={staende} darf={recht >= 2} kiAktiv={kiAktiv} onFehler={setFehler} onProjektAendern={projektAendern} />}
        {reiter === "termine" && <TermineBereich key={projekt.id} speicher={speicher} projekt={projekt} staende={staende} darf={recht >= 2} onFehler={setFehler} onProjektAendern={projektAendern} />}
        {reiter === "schriftverkehr" && <SchriftverkehrBereich key={projekt.id} speicher={speicher} projekt={projekt} darf={recht >= 2} kiAktiv={kiAktiv} onFehler={setFehler} />}
        {reiter === "protokoll" && <Protokoll speicher={speicher} projektId={projekt.id} staende={staende} />}
      </div>
    </div>
  );
}

// ── Übersicht ──────────────────────────────────────────────────────────────
function Uebersicht({ projekt, staende, onAendern, darf, onStand, team, baustellen = [] }) {
  const [f, setF] = useState({ name: projekt.name, nummer: projekt.nummer || "", auftraggeber: projekt.auftraggeber || "", ort: projekt.ort || "",
    status: projekt.status, abgabe_am: projekt.abgabe_am || "", notiz: projekt.notiz || "", projekt_id: projekt.projekt_id ?? "" });
  const geaendert = Object.keys(f).some(k => String(f[k] ?? "") !== String(projekt[k] ?? ""));
  return (
    <div style={{ padding: 24, overflowY: "auto", display: "grid", gridTemplateColumns: "minmax(320px, 480px) 1fr", gap: 32, alignItems: "start" }}>
      <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 500 }}>Projekt</h2>
        <Feld label="Name"><input className="kb-eingabe" value={f.name} disabled={!darf} onChange={e => setF({ ...f, name: e.target.value })} /></Feld>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Feld label="Nummer"><input className="kb-eingabe" value={f.nummer} disabled={!darf} onChange={e => setF({ ...f, nummer: e.target.value })} /></Feld>
          <Feld label="Status">
            <select className="kb-eingabe" value={f.status} disabled={!darf} onChange={e => setF({ ...f, status: e.target.value })}>
              {PROJEKT_STATUS.map(([w, l]) => <option key={w} value={w}>{l}</option>)}
            </select>
          </Feld>
        </div>
        <Feld label="Auftraggeber"><input className="kb-eingabe" value={f.auftraggeber} disabled={!darf} onChange={e => setF({ ...f, auftraggeber: e.target.value })} /></Feld>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Feld label="Ort"><input className="kb-eingabe" value={f.ort} disabled={!darf} onChange={e => setF({ ...f, ort: e.target.value })} /></Feld>
          <Feld label="Abgabe am"><input type="date" className="kb-eingabe" value={f.abgabe_am || ""} disabled={!darf} onChange={e => setF({ ...f, abgabe_am: e.target.value })} /></Feld>
        </div>
        {baustellen.length > 0 && <Feld label="Baustelle" hinweis="Verknüpft Aufmaß, Zeiterfassung und Terminplan mit der Baustelle; die Plantafel zeigt dann den Bedarf.">
          <select className="kb-eingabe" value={f.projekt_id} disabled={!darf} onChange={e => setF({ ...f, projekt_id: e.target.value })}>
            <option value="">Keine</option>
            {baustellen.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </Feld>}
        <Feld label="Notiz"><textarea className="kb-eingabe" rows={4} value={f.notiz} disabled={!darf} onChange={e => setF({ ...f, notiz: e.target.value })} /></Feld>
        {darf && <div><Knopf haupt disabled={!geaendert || !f.name.trim()} onClick={() => onAendern({ ...f, abgabe_am: f.abgabe_am || null,
          projekt_id: f.projekt_id === "" ? null : (Number(f.projekt_id) || f.projekt_id) })}>Speichern</Knopf></div>}
        <Rechnungsempfaenger projekt={projekt} darf={darf} onAendern={onAendern} />
        {team}
      </section>
      <section>
        <h2 style={{ margin: "0 0 12px", fontSize: 16, fontWeight: 500 }}>Stände</h2>
        <table className="kb-tabelle">
          <thead><tr><th>Nr.</th><th>Bezeichnung</th><th>Art</th><th>Status</th><th>Angelegt</th><th className="r">Netto</th></tr></thead>
          <tbody>
            {staende.map(s => (
              <tr key={s.id} onClick={() => onStand(s.id)}>
                <td className="kb-zahl">{s.nummer}</td>
                <td>{s.bezeichnung || STAND_LABEL[s.art]}</td>
                <td>{STAND_LABEL[s.art]}</td>
                <td>{s.gesperrt ? <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}><Lock size={13} /> gesperrt {datum(s.gesperrt_am)}</span> : "in Arbeit"}</td>
                <td>{datum(s.created_at)}</td>
                <td className="r kb-zahl">{euro(s.summe)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

// Rechnungsempfänger für die E-Rechnung (XRechnung). Getrennt vom
// Auftraggeber-Feld, weil Rechnungen oft an eine andere Stelle gehen.
const EMPFAENGER_FELDER = [
  ["name", "Name", 2], ["strasse", "Straße und Nr.", 2], ["plz", "PLZ", 1], ["ort", "Ort", 1],
  ["email", "E-Mail für E-Rechnungen", 2], ["ust_id", "USt-IdNr. (nötig bei § 13b)", 1], ["leitweg_id", "Leitweg-ID (öffentliche AG)", 1],
  ["bestellnummer", "Bestellnummer", 1], ["vertragsnummer", "Vertragsnummer", 1],
];
// Projektteam (2.20): einzelne Nutzer bekommen Rechte nur für dieses Projekt.
// Vertraulich: nur Team und wer die Gesellschaft verwaltet sieht das Projekt.
function ProjektTeam({ speicher, projekt, onAendern }) {
  const [offen, setOffen] = useState(false);
  const [nutzer, setNutzer] = useState([]);
  const [team, setTeam] = useState([]);
  const [neu, setNeu] = useState({ profil: "", stufe: "2" });
  const [fehler, setFehler] = useState(null);
  const laden = () => Promise.all([speicher.nutzerLaden(), speicher.projektTeamLaden(projekt.id)]).then(([n, t]) => { setNutzer(n); setTeam(t); }).catch(e => setFehler(e.nutzerText || e.message));
  useEffect(() => { if (offen) laden(); }, [offen, projekt.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const name = id => { const n = nutzer.find(x => x.id === id); return n ? [n.vorname, n.nachname].filter(Boolean).join(" ") : "Unbekannt"; };
  const setzen = async (profil, stufe) => {
    try { await speicher.projektRechtSetzen(projekt.id, profil, stufe ? Number(stufe) : null); await laden(); setNeu({ profil: "", stufe: "2" }); }
    catch (e) { setFehler(e.nutzerText || e.message); }
  };
  return (
    <div style={{ marginTop: 12, borderTop: "1px solid var(--border)", paddingTop: 16 }}>
      <button type="button" onClick={() => setOffen(o => !o)} aria-expanded={offen} style={{ all: "unset", cursor: "pointer", display: "flex", gap: 8, alignItems: "baseline", width: "100%" }}>
        <span style={{ fontSize: 16, fontWeight: 500 }}>Projektteam</span>
        <span style={{ fontSize: 13, color: "var(--text2)" }}>{projekt.vertraulich ? "vertraulich" : "Rechte nur für dieses Projekt"}</span>
      </button>
      {offen && <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 12 }}>
        {fehler && <Meldung art="fehler" onSchliessen={() => setFehler(null)}>{fehler}</Meldung>}
        <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 14 }}>
          <input type="checkbox" checked={!!projekt.vertraulich} onChange={e => onAendern({ vertraulich: e.target.checked })} style={{ marginTop: 3 }} />
          <span>Vertraulich<div style={{ fontSize: 13, color: "var(--text2)" }}>Nur das Projektteam und wer die Gesellschaft verwaltet sieht dieses Projekt.</div></span>
        </label>
        {team.length > 0 && <table className="kb-tabelle"><tbody>{team.map(r => (
          <tr key={r.id} style={{ cursor: "default" }}><td>{name(r.profil_id)}</td><td style={{ width: 170 }}>
            <select className="kb-eingabe" style={{ height: 30 }} value={r.stufe} aria-label={`Recht ${name(r.profil_id)}`} onChange={e => setzen(r.profil_id, e.target.value)}>
              <option value="">entfernen</option>{STUFEN_TEAM.map(([w, l]) => <option key={w} value={w}>{l}</option>)}</select></td></tr>
        ))}</tbody></table>}
        <div style={{ display: "flex", gap: 8 }}>
          <select className="kb-eingabe" value={neu.profil} onChange={e => setNeu({ ...neu, profil: e.target.value })} aria-label="Nutzer fürs Projektteam">
            <option value="">Nutzer wählen</option>{nutzer.filter(n => !team.some(t => t.profil_id === n.id)).map(n => <option key={n.id} value={n.id}>{[n.vorname, n.nachname].filter(Boolean).join(" ")}</option>)}</select>
          <select className="kb-eingabe" style={{ width: 180 }} value={neu.stufe} onChange={e => setNeu({ ...neu, stufe: e.target.value })} aria-label="Recht im Projekt">
            {STUFEN_TEAM.map(([w, l]) => <option key={w} value={w}>{l}</option>)}</select>
          <Knopf disabled={!neu.profil} onClick={() => setzen(neu.profil, neu.stufe)}>Hinzufügen</Knopf>
        </div>
      </div>}
    </div>
  );
}
const STUFEN_TEAM = [[1, "Lesen"], [2, "Kalkulieren"], [3, "Freigeben"], [4, "Verwalten"]];

function Rechnungsempfaenger({ projekt, darf, onAendern }) {
  const start = () => ({ name: projekt.auftraggeber || "", ...(projekt.rechnungsempfaenger || {}) });
  const [e, setE] = useState(start);
  const [offen, setOffen] = useState(false);
  useEffect(() => { setE(start()); }, [projekt.rechnungsempfaenger, projekt.auftraggeber]); // eslint-disable-line react-hooks/exhaustive-deps
  const vorher = start();
  const geaendert = EMPFAENGER_FELDER.some(([k]) => (e[k] || "") !== (vorher[k] || ""));
  const vollstaendig = ["name", "plz", "ort", "email"].every(k => String(e[k] || "").trim());
  return (
    <div style={{ marginTop: 12, borderTop: "1px solid var(--border)", paddingTop: 16 }}>
      <button type="button" onClick={() => setOffen(o => !o)} aria-expanded={offen}
        style={{ all: "unset", cursor: "pointer", display: "flex", gap: 8, alignItems: "baseline", width: "100%" }}>
        <span style={{ fontSize: 16, fontWeight: 500 }}>Rechnungsempfänger</span>
        <span style={{ fontSize: 13, color: vollstaendig ? "var(--text2)" : "var(--muted)" }}>{vollstaendig ? "bereit für E-Rechnung" : "für E-Rechnung noch unvollständig"}</span>
        <span style={{ marginLeft: "auto", fontSize: 13, color: "var(--text2)" }}>{offen ? "Schließen" : "Bearbeiten"}</span>
      </button>
      {offen && <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 12 }}>
        {EMPFAENGER_FELDER.map(([k, l, breite]) => (
          <div key={k} style={{ gridColumn: breite === 2 ? "1 / -1" : "auto" }}>
            <Feld label={l}><input className="kb-eingabe" value={e[k] || ""} disabled={!darf} onChange={ev => setE({ ...e, [k]: ev.target.value })} /></Feld>
          </div>))}
        {darf && <div><Knopf haupt disabled={!geaendert} onClick={() => onAendern({ rechnungsempfaenger: Object.fromEntries(EMPFAENGER_FELDER.map(([k]) => [k, String(e[k] || "").trim()])) })}>Speichern</Knopf></div>}
      </div>}
    </div>
  );
}

// ── LV & Kalkulation ───────────────────────────────────────────────────────
function LvBereich({ ansicht, staende, speicher, projekt, stand, darf, kiAktiv, onStandGeaendert, onFehler, onProjektAendern }) {
  const sd = useStammdaten();
  const gesperrt = stand.gesperrt || !darf;
  const [zLokal, setZLokal] = useState(() => zuschlaegeNormalisieren(stand.zuschlaege));
  const lv = useLvStand(speicher, stand.id, { zuschlaege: zLokal, gesperrt });
  const zuschlaegeSetzen = async z => {
    setZLokal(z);
    lv.neuBerechnen(z);
    try { await speicher.standAendern(stand.id, { zuschlaege: z }); onStandGeaendert(); } catch (e) { onFehler(e.nutzerText || e.message); }
  };
  const [fokusId, setFokusId] = useState(null);
  const [suche, setSuche] = useState("");
  const [pruefungOffen, setPruefungOffen] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [gaebMenue, setGaebMenue] = useState(false);
  const gaebRef = useAussenklick(gaebMenue, () => setGaebMenue(false));
  const pruefungRef = useAussenklick(pruefungOffen, () => setPruefungOffen(false));
  const [auswahl, setAuswahl] = useState(null);
  const [kiOffen, setKiOffen] = useState(false);
  const [bimOffen, setBimOffen] = useState(false);
  const [ausPlanOffen, setAusPlanOffen] = useState(false);
  const datei = useRef(null);

  useEffect(() => {
    const h = e => setAuswahl(e.detail?.knoten?.id || null);
    window.addEventListener("lv-auswahl", h);
    return () => window.removeEventListener("lv-auswahl", h);
  }, []);
  useEffect(() => { if (lv.fehler) onFehler(lv.fehler); }, [lv.fehler]); // eslint-disable-line react-hooks/exhaustive-deps

  const knoten = lv.knoten;
  const index = useMemo(() => (knoten ? baumIndex(knoten) : null), [knoten]);
  const hinweise = useMemo(() => (knoten ? pruefen(knoten) : []), [knoten]);
  const ergebnis = useMemo(() => (knoten ? standBerechnen(knoten, lv.ansaetze, zLokal) : null), [knoten, lv.ansaetze, zLokal]);
  const varsVon = useMemo(() => variablenKontext(knoten || [], zLokal), [knoten, zLokal]);
  const kalkStatus = useMemo(() => {
    const m = new Map();
    if (ergebnis) for (const [id, e] of ergebnis.je) if (e.ansaetze) m.set(id, e.kalkuliert ? "kalk" : "manuell");
    return m;
  }, [ergebnis]);

  if (lv.ladeFehler) return <div style={{ padding: 24 }}><Meldung art="fehler">{lv.ladeFehler}</Meldung></div>;
  if (!knoten) return <div style={{ padding: 24, color: "var(--text2)" }}>LV wird geladen …</div>;
  const standMitZ = { ...stand, zuschlaege: zLokal };
  if (ansicht === "zuschlaege") {
    return <Schlussblatt stand={standMitZ} projekt={projekt} knoten={knoten} ansaetze={lv.ansaetze} gesperrt={gesperrt}
      onZuschlaege={zuschlaegeSetzen} anwenden={lv.anwenden} onFehler={onFehler} />;
  }
  if (ansicht === "auswertung") {
    return <Auswertung speicher={speicher} stand={standMitZ} staende={staende} knoten={knoten} ansaetze={lv.ansaetze} />;
  }

  const aktion = (a, felder) => window.dispatchEvent(new CustomEvent("lv-aktion", { detail: { aktion: a, felder } }));
  const gewaehlt = auswahl ? index.nachId.get(auswahl) : null;

  const sucheWeiter = () => {
    const q = suche.trim().toLowerCase();
    if (!q) return;
    const liste = knoten.filter(k => `${k.oz} ${k.kurztext} ${k.langtext}`.toLowerCase().includes(q));
    if (!liste.length) return;
    const reihenfolge = [];
    const lauf = p => { for (const k of index.kinderVon(p)) { reihenfolge.push(k.id); lauf(k.id); } };
    lauf(null);
    const treffer = reihenfolge.filter(id => liste.some(k => k.id === id));
    const ab = treffer.findIndex(id => reihenfolge.indexOf(id) > reihenfolge.indexOf(auswahl));
    setFokusId(treffer[ab >= 0 ? ab : 0]);
  };

  const importieren = async file => {
    if (!file) return;
    try {
      const name = file.name.toLowerCase();
      let parsed;
      if (/\.(x8\d|xml)$/.test(name)) {
        // GAEB DA XML 3.x: vollständiger Leser mit IDs, Index, Bieterangaben, Zuschlägen (lib/kalk/gaeb33.js)
        let g = null;
        try { g = gaebLesen(await gaebXmlDateiLesen(file)); } catch { g = null; }
        if (g) {
          const mitGaeb = knoten.some(k => k.extra?.gaeb?.id);
          if (mitGaeb && (g.kopf.dp === 84 || g.kopf.dp === 86)) {
            const r = preiseUebernehmen(knoten, g);
            if (!r.gefunden) { onFehler("Die Datei passt zu keiner Position dieses LV."); return; }
            if (!window.confirm(`${r.gefunden} Preise aus ${file.name} (X${g.kopf.dp}) in dieses LV übernehmen?`)) return;
            const ae = { neu: [], loeschen: [], aendern: r.aendern };
            const z = zuschlaegeNachziehen(aenderungenAnwenden(knoten, ae));
            lv.anwenden({ ...ae, aendern: [...ae.aendern, ...z.aendern] });
            setDialog({ art: "info", text: `${r.gefunden} Positionen mit Preisen aus ${file.name} übernommen.` });
            return;
          }
          let { knoten: neu, kopf } = gaebInKnoten(g);
          if (!neu.some(k => k.typ === "position")) { onFehler("In der Datei wurden keine Positionen gefunden."); return; }
          if (knoten.length) {
            if (!window.confirm(`Das LV enthält schon ${knoten.length} Zeilen. Die ${neu.length} importierten Zeilen werden am Ende angehängt.`)) return;
            const max = Math.max(0, ...index.kinderVon(null).map(k => k.sort));
            neu = neu.map(k => (k.parent_id ? k : { ...k, sort: k.sort + max }));
          }
          // Kopf der Ausschreibung (Vergabenummer, BoQ-ID, Gliederung) für die Angebotsabgabe merken
          if (!knoten.length || !projekt.controlling?.gaeb) onProjektAendern?.({ controlling: { ...(projekt.controlling || {}), gaeb: { ...kopf, datei: file.name } } });
          neu = aenderungenAnwenden(neu, zuschlaegeNachziehen(neu));
          await lv.importieren(neu, `GAEB-Import ${file.name}`);
          const pos = neu.filter(k => k.typ === "position");
          const bieter = pos.filter(k => k.extra?.gaeb?.bieter?.length).length, zuschlag = pos.filter(k => k.extra?.gaeb?.markup).length;
          setDialog({ art: "info", text: `${pos.length} Positionen und ${neu.filter(k => k.typ === "titel").length} Titel aus GAEB X${g.kopf.dp} importiert.`
            + (bieter ? ` ${bieter} Positionen verlangen Bieterangaben.` : "") + (zuschlag ? ` ${zuschlag} Zuschlagspositionen brauchen einen Prozentsatz.` : "")
            + (bieter || zuschlag ? " Beides steht rechts bei der Position." : "") });
          onStandGeaendert();
          return;
        }
        parsed = parseGaebXml(await gaebXmlDateiLesen(file));
      }
      else if (/\.(d8\d|p8\d)$/.test(name)) parsed = parseGaeb90(await gaeb90DateiLesen(file));
      else { onFehler("Bitte eine GAEB-Datei wählen (X81–X86, D81–D86)."); return; }
      let neu = gaebZuKnoten(parsed);
      if (!neu.length) { onFehler("In der Datei wurden keine Positionen gefunden."); return; }
      if (knoten.length) {
        if (!window.confirm(`Das LV enthält schon ${knoten.length} Zeilen. Die ${neu.length} importierten Zeilen werden am Ende angehängt.`)) return;
        const max = Math.max(0, ...index.kinderVon(null).map(k => k.sort));
        neu = neu.map(k => (k.parent_id ? k : { ...k, sort: k.sort + max }));
      }
      await lv.importieren(neu, `GAEB-Import ${file.name}`);
      setDialog({ art: "info", text: `${neu.filter(k => k.typ === "position").length} Positionen und ${neu.filter(k => k.typ === "titel").length} Titel importiert.${parsed.warnungen?.length ? ` ${parsed.warnungen.length} Hinweise beim Einlesen.` : ""}` });
      onStandGeaendert();
    } catch (e) { onFehler(e.nutzerText || `Import fehlgeschlagen: ${e.message}`); }
    finally { if (datei.current) datei.current.value = ""; }
  };

  const exportieren = art => {
    setGaebMenue(false);
    // GAEB braucht für jede Position eine OZ: fehlende vorher vergeben (im offenen Stand dauerhaft)
    const fehlend = ozFehlendeVergeben(knoten);
    let exportKnoten = knoten;
    if (fehlend.aendern.length) {
      exportKnoten = aenderungenAnwenden(knoten, fehlend);
      if (!gesperrt) lv.anwenden(fehlend);
    }
    const titel = projekt.name;
    const phase = art === "x83" ? 83 : 84;
    let r;
    if (phase === 84) {
      // Angebotsabgabe nach GAEB 3.3: Struktur und IDs der Ausschreibung, nur Preise und Bieterangaben
      const kopf = projekt.controlling?.gaeb || { lblPrj: titel, namePrj: titel };
      const f = sd.eigeneFirma || {};
      r = x84Schreiben(exportKnoten, exportKnoten.some(k => k.extra?.gaeb?.id) ? kopf : { lblPrj: titel, namePrj: titel },
        { bieter: { name: f.name || f.firmenname, strasse: f.strasse, plz: f.plz, ort: f.ort }, mwst: Number(stand.mwst ?? 19), nachlass: Number(stand.nachlass) || 0 });
      r.anzahl = r.positionen;
    } else r = gaebX84Schreiben(knotenZuFlach(exportKnoten), { projektTitel: titel, phase });
    herunterladen(`${dateiName(titel)}_Stand${stand.nummer}.X${phase}`, r.text);
    const teile = [];
    if (fehlend.aendern.length) teile.push(`${fehlend.aendern.length} Positionen ohne OZ ${gesperrt ? "wurden für den Export nummeriert" : "haben eine OZ bekommen"}.`);
    if (r.warnungen.length) teile.push(`${r.warnungen.length} Hinweise: ${r.warnungen.slice(0, 3).join(" · ")}`);
    if (teile.length) setDialog({ art: "info", text: `${r.anzahl} Positionen exportiert. ${teile.join(" ")}` });
  };

  const drucken = async () => {
    try {
      const { druckePDF } = await import("../lib/pdf.jsx");
      const html = angebotHtml(knoten, { stand, projekt, firma: sd.eigeneFirma || {} });
      await druckePDF(html, `${dateiName(projekt.name)}_${dateiName(stand.bezeichnung || "Angebot")}.pdf`);
    } catch (e) { onFehler(`Drucken fehlgeschlagen: ${e.message}`); }
  };

  const sperren = async () => {
    await lv.speichernJetzt();
    if (!window.confirm(`Stand ${stand.nummer} sperren? Danach ist er unveränderlich; Änderungen gehen nur noch über einen neuen Stand. Die Summe ${euro(summen(knoten).gesamt)} wird eingefroren.`)) return;
    try { await speicher.standSperren(stand.id); onStandGeaendert(); } catch (e) { onFehler(e.nutzerText || e.message); }
  };

  const neuerStand = async (art, bezeichnung) => {
    await lv.speichernJetzt();
    try { const s = await speicher.standKopieren(stand.id, art, bezeichnung); setDialog(null); onStandGeaendert(s.id); }
    catch (e) { onFehler(e.nutzerText || e.message); }
  };

  const statusText = { gespeichert: "Gespeichert", offen: "Nicht gespeichert", speichert: "Speichert …", fehler: "Nicht gespeichert" }[lv.status];
  const titelListe = knoten.filter(k => k.typ === "titel");

  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", padding: "12px 24px 16px", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
        {!gesperrt && <>
          <Knopf klein leise Icon={Plus} onClick={() => aktion("position")} title="Neue Position (Strg+Enter)">Position</Knopf>
          <Knopf klein leise Icon={FolderPlus} onClick={() => aktion("titel")} title="Neuer Titel (Strg+Umschalt+Enter)">Titel</Knopf>
          <Knopf klein leise Icon={MessageSquareText} onClick={() => aktion("hinweis")}>Hinweis</Knopf>
          <Knopf klein leise Icon={Trash2} onClick={() => aktion("loeschen")} title="Löschen (Strg+Entf)" disabled={!auswahl}>Löschen</Knopf>
          <span style={{ width: 1, height: 20, background: "var(--border2)", margin: "0 4px" }} />
          <button className="kb-symbol" onClick={lv.rueckgaengig} disabled={!lv.kannZurueck} aria-label="Rückgängig" title="Rückgängig (Strg+Z)"><Undo2 size={16} /></button>
          <button className="kb-symbol" onClick={lv.wiederholen} disabled={!lv.kannVor} aria-label="Wiederholen" title="Wiederholen (Strg+Y)"><Redo2 size={16} /></button>
          <Knopf klein leise Icon={ListOrdered} onClick={() => { if (window.confirm("Alle Ordnungszahlen nach der Reihenfolge neu vergeben?")) lv.anwenden(ozNeuVergeben(knoten)); }}>OZ neu</Knopf>
        </>}
        <div ref={gaebRef} style={{ position: "relative" }}>
          <Knopf klein leise Icon={Download} onClick={() => setGaebMenue(m => !m)} aria-expanded={gaebMenue}>GAEB</Knopf>
          {gaebMenue && (
            <div role="menu" style={{ position: "absolute", top: 32, left: 0, zIndex: 20, background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 8, boxShadow: "0 8px 24px rgba(22,24,29,0.12)", padding: 4, width: 260 }}>
              {!gesperrt && <button role="menuitem" className="kb-knopf leise" style={{ width: "100%", justifyContent: "flex-start" }} onClick={() => { setGaebMenue(false); datei.current?.click(); }}><Upload size={16} /> Importieren (X81–X86, D81–D86)</button>}
              <button role="menuitem" className="kb-knopf leise" style={{ width: "100%", justifyContent: "flex-start" }} onClick={() => exportieren("x84")}><Download size={16} /> X84 mit Preisen exportieren</button>
              <button role="menuitem" className="kb-knopf leise" style={{ width: "100%", justifyContent: "flex-start" }} onClick={() => exportieren("x83")}><Download size={16} /> X83 ohne Preise exportieren</button>
            </div>
          )}
          <input ref={datei} type="file" hidden accept=".x81,.x82,.x83,.x84,.x85,.x86,.d81,.d83,.d84,.d86,.p83,.p84,.xml" onChange={e => importieren(e.target.files?.[0])} />
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: 8, height: 28, padding: "0 8px", border: "1px solid var(--border2)", borderRadius: 8, color: "var(--muted)" }}>
          <Search size={14} />
          <input value={suche} onChange={e => setSuche(e.target.value)} onKeyDown={e => { if (e.key === "Enter") sucheWeiter(); }} placeholder="Im LV suchen" aria-label="Im LV suchen"
            style={{ border: "none", outline: "none", background: "transparent", font: "inherit", fontSize: 13, width: 112, color: "var(--text)" }} />
        </label>
        <div ref={pruefungRef} style={{ position: "relative" }}>
          <Knopf klein leise Icon={AlertTriangle} onClick={() => setPruefungOffen(o => !o)} disabled={!hinweise.length}
            style={{ color: hinweise.length ? "var(--akzent)" : undefined }} title={hinweise.length ? undefined : "Keine Prüfhinweise"}>{hinweise.length ? `${hinweise.length} Prüfhinweise` : "Prüfung"}</Knopf>
          {pruefungOffen && hinweise.length > 0 && (
            <div style={{ position: "absolute", top: 32, left: 0, zIndex: 20, width: 380, maxHeight: 360, overflowY: "auto", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 8, boxShadow: "0 8px 24px rgba(22,24,29,0.12)", padding: 4 }}>
              {hinweise.slice(0, 200).map((h, i) => (
                <button key={i} className="kb-knopf leise klein" style={{ width: "100%", justifyContent: "flex-start", fontWeight: 400 }} onClick={() => { setFokusId(h.id); setPruefungOffen(false); }}>{h.text}</button>
              ))}
            </div>
          )}
        </div>
        <div style={{ flex: 1 }} />
        <span role="status" style={{ fontSize: 13, color: lv.status === "fehler" ? "var(--red)" : "var(--muted)", marginRight: 8 }}>
          {stand.gesperrt ? <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }}><Lock size={13} /> Gesperrt am {datum(stand.gesperrt_am)}</span> : statusText}
          {lv.status === "fehler" && <button className="kb-knopf leise klein" onClick={lv.erneutSpeichern}>Erneut versuchen</button>}
        </span>
        {!gesperrt && <Knopf klein leise Icon={Wand2} onClick={() => setAusPlanOffen(true)} title="LV aus Plan und Leistungsbeschreibung erzeugen">Aus Plan</Knopf>}
        {!gesperrt && <Knopf klein leise Icon={Box} onClick={() => setBimOffen(true)} title="Mengen aus einem IFC-Modell">BIM</Knopf>}
        {kiAktiv && <Knopf klein Icon={Sparkles} onClick={() => setKiOffen(o => !o)} aria-pressed={kiOffen} style={{ color: "var(--akzent)" }}>KI</Knopf>}
        <button className="kb-symbol" style={{ width: 32, height: 28 }} onClick={drucken} aria-label="Angebot drucken" title="Angebot als PDF drucken"><Printer size={16} /></button>
        {darf && <Knopf klein Icon={Copy} onClick={() => setDialog({ art: "stand" })}>Neuer Stand</Knopf>}
        {darf && !stand.gesperrt && <Knopf klein Icon={Lock} onClick={sperren}>Sperren</Knopf>}
      </div>

      {ausPlanOffen && <Suspense fallback={null}><LvAusPlanDialog knoten={knoten} onSchliessen={() => setAusPlanOffen(false)}
        onUebernehmen={async (neu, raster) => {
          lv.anwenden({ neu });
          // Achsraster gleich ins Projekt: Abschnitte melden geht später ohne Einrichten
          if (raster && !(projekt.planraster?.achsen?.length)) {
            try { await onProjektAendern?.({ planraster: { ...(projekt.planraster || {}), ...raster, bezuege: projekt.planraster?.bezuege || {} } }); } catch { /* Achsen sind Komfort, kein Muss */ }
          }
          setAusPlanOffen(false);
          const n = neu.filter(k => k.typ === "position").length, offen = neu.filter(k => k.typ === "position" && !k.menge && k.art === "normal").length;
          setDialog({ art: "info", text: `${n} Positionen aus dem Plan übernommen${offen ? `, ${offen} davon noch ohne Menge` : ""}. Nächster Schritt: kalkulieren — Ansätze je Position oder „KI“ → Vorkalkulation.` });
        }} /></Suspense>}
      {bimOffen && <BimDialog knoten={knoten} ziel="lv" sd={sd} kiAktiv={kiAktiv} onSchliessen={() => setBimOffen(false)}
        onUebernehmen={({ gruppen, zuordnung, datei }) => { lv.anwenden(bimInsLv(knoten, gruppen, zuordnung, { datei })); setBimOffen(false); }} />}
      {kiAktiv && !gesperrt && (
        <BefehlZeile knoten={knoten} ansaetze={lv.ansaetze} z={zLokal} anwenden={lv.anwenden} onZuschlaege={zuschlaegeSetzen}
          onStandFelder={async felder => { try { await speicher.standAendern(stand.id, felder); onStandGeaendert(); } catch (e) { onFehler(e.nutzerText || e.message); } }} />
      )}
      <div style={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: `clamp(160px, 13vw, 220px) minmax(0, 1fr) ${kiOffen ? "clamp(320px, 24vw, 420px)" : "clamp(232px, 18vw, 300px)"}`, gap: 16 }}>
        <nav aria-label="Titel" style={{ overflowY: "auto", minHeight: 0 }}>
          <div style={{ fontSize: 12, color: "var(--muted)", padding: "4px 8px" }}>Titel</div>
          {titelListe.length === 0 && <div style={{ fontSize: 13, color: "var(--muted)", padding: "4px 8px" }}>Noch keine Titel</div>}
          <TitelBaum index={index} parent={null} tiefe={0} aktiv={auswahl} onWahl={setFokusId} />
        </nav>
        <LvEditor stand={stand} knoten={knoten} gesperrt={gesperrt} anwenden={lv.anwenden} rueckgaengig={lv.rueckgaengig} wiederholen={lv.wiederholen}
          fokusId={fokusId} onFokusErledigt={() => setFokusId(null)} sucheText={suche.trim()} kalkStatus={kalkStatus}
          unten={gewaehlt?.typ === "position" ? (
            <AnsatzPanel k={gewaehlt} ansaetze={lv.ansaetze.filter(a => a.knoten_id === gewaehlt.id)} z={zLokal} ergebnis={ergebnis?.je.get(gewaehlt.id)}
              saetze={ergebnis?.saetze} gesperrt={gesperrt} anwenden={lv.anwenden} geerbt={varsVon({ parent_id: gewaehlt.parent_id })} />
          ) : gewaehlt?.typ === "titel" ? (
            <section aria-label="Variablen des Titels" style={{ borderTop: "1px solid var(--border2)", marginTop: 10, paddingTop: 10, fontSize: 13, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
              <strong style={{ fontWeight: 500 }}>Titel {gewaehlt.oz}</strong>
              <Variablen k={gewaehlt} titel geerbt={varsVon({ parent_id: gewaehlt.parent_id })} gesperrt={gesperrt} anwenden={lv.anwenden} />
              <span style={{ color: "var(--muted)" }}>gelten in allen Formeln der Positionen darunter</span>
            </section>
          ) : null} />
        {kiOffen
          ? <KiPanel speicher={speicher} projekt={projekt} stand={stand} knoten={knoten} ansaetze={lv.ansaetze} z={zLokal} saetze={ergebnis?.saetze}
              gesperrt={gesperrt} anwenden={lv.anwenden} onFokus={setFokusId} onSchliessen={() => setKiOffen(false)} />
          : <Details k={gewaehlt} gesperrt={gesperrt} anwenden={lv.anwenden} hinweise={hinweise.filter(h => h.id === gewaehlt?.id)} stand={stand}
              speicher={speicher} onStandGeaendert={onStandGeaendert} onFehler={onFehler} darf={darf} />}
      </div>

      {dialog?.art === "info" && <Dialog titel="Hinweis" onSchliessen={() => setDialog(null)} fuss={<Knopf haupt onClick={() => setDialog(null)}>OK</Knopf>}>{dialog.text}</Dialog>}
      {dialog?.art === "stand" && <NeuerStandDialog stand={stand} onSchliessen={() => setDialog(null)} onAnlegen={neuerStand} />}
    </div>
  );
}

function TitelBaum({ index, parent, tiefe, aktiv, onWahl }) {
  return index.kinderVon(parent).filter(k => k.typ === "titel").map(k => (
    <div key={k.id}>
      <div className={`lv-baum-eintrag${aktiv === k.id ? " aktiv" : ""}`} style={{ paddingLeft: 8 + tiefe * 14 }} onClick={() => onWahl(k.id)} title={`${k.oz} ${k.kurztext}`}>
        <span className="kb-zahl" style={{ color: "var(--muted)", fontSize: 12 }}>{k.oz}</span>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{k.kurztext || "Titel"}</span>
      </div>
      <TitelBaum index={index} parent={k.id} tiefe={tiefe + 1} aktiv={aktiv} onWahl={onWahl} />
    </div>
  ));
}

function Details({ k, gesperrt, anwenden, hinweise, stand, speicher, onStandGeaendert, onFehler, darf }) {
  const [lang, setLang] = useState("");
  const [kurz, setKurz] = useState("");
  useEffect(() => { setLang(k?.langtext || ""); }, [k?.id, k?.langtext]);
  useEffect(() => { setKurz(k?.kurztext || ""); }, [k?.id, k?.kurztext]);
  const setze = felder => anwenden({ aendern: [{ id: k.id, felder }] });
  const standFeld = async (feld, text) => {
    const n = zahlLesen(text);
    if (n == null || n === Number(stand[feld])) return;
    try { await speicher.standAendern(stand.id, { [feld]: n }); onStandGeaendert(); } catch (e) { onFehler(e.nutzerText || e.message); }
  };
  return (
    <aside style={{ overflowY: "auto", minHeight: 0, display: "flex", flexDirection: "column", gap: 16, paddingRight: 2 }}>
      {k ? (
        <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ fontSize: 12, color: "var(--muted)" }}>{k.typ === "titel" ? "Titel" : k.typ === "hinweis" ? "Hinweistext" : "Position"} {k.oz}</div>
          <Feld label="Kurztext">
            <input className="kb-eingabe" value={kurz} disabled={gesperrt} onChange={e => setKurz(e.target.value)}
              onBlur={() => { if (kurz.trim() !== (k.kurztext || "")) setze({ kurztext: kurz.trim() }); }}
              onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} />
          </Feld>
          {k.typ !== "titel" && (
            <Feld label="Langtext">
              <textarea className="kb-eingabe" rows={8} value={lang} disabled={gesperrt} onChange={e => setLang(e.target.value)}
                onBlur={() => { if (lang !== (k.langtext || "")) setze({ langtext: lang }); }} />
            </Feld>
          )}
          {k.typ === "position" && (
            <>
              <Feld label="Positionsart">
                <select className="kb-eingabe" value={k.art} disabled={gesperrt} onChange={e => setze({ art: e.target.value })}>
                  {ARTEN.map(([w, l]) => <option key={w} value={w}>{l}</option>)}
                </select>
              </Feld>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <Feld label="Rabatt %"><ZahlFeld wert={k.rabatt} disabled={gesperrt} onWert={n => setze({ rabatt: n })} /></Feld>
                <Feld label="STLK"><input className="kb-eingabe" defaultValue={k.stlk || ""} key={k.id} disabled={gesperrt} onBlur={e => { const v = e.target.value.trim() || null; if (v !== (k.stlk || null)) setze({ stlk: v }); }} /></Feld>
              </div>
              {k.extra?.altKalk && <div style={{ fontSize: 12, color: "var(--muted)" }}>Aus der bisherigen Angebotskalkulation übernommen.</div>}
              {k.extra?.ki && (
                <div style={{ fontSize: 12, color: "var(--text2)", border: "1px solid var(--border)", borderRadius: 8, padding: 8, display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={{ display: "flex", gap: 4, alignItems: "center", color: "var(--akzent)" }}><Sparkles size={12} /> KI-Vorschlag vom {datum(k.extra.ki.am)}, Sicherheit {k.extra.ki.sicherheit}</span>
                  <span>Quelle: {k.extra.ki.quelle === "rezeptur" ? "Rezeptur aus Kostenbausteinen" : k.extra.ki.quelle}</span>
                  <span>{k.extra.ki.begruendung}</span>
                  {k.extra.ki.fehlt?.length > 0 && <span style={{ color: "var(--akzent)" }}>Fehlt: {k.extra.ki.fehlt.join(", ")}</span>}
                </div>
              )}
            </>
          )}
          <GaebAngaben k={k} gesperrt={gesperrt} setze={setze} />
          {hinweise.map((h, i) => <Meldung key={i}>{h.text}</Meldung>)}
        </section>
      ) : (
        <div style={{ fontSize: 13, color: "var(--muted)", lineHeight: "20px" }}>
          Eine Zeile wählen, um Details zu sehen.
          <div style={{ marginTop: 16, display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 12px", alignItems: "center" }}>
            <span><Taste>Enter</Taste></span><span>Zelle bearbeiten</span>
            <span><Taste>Strg</Taste> <Taste>Enter</Taste></span><span>Neue Position</span>
            <span><Taste>Alt</Taste> <Taste>→</Taste> / <Taste>←</Taste></span><span>Ein- und ausrücken</span>
            <span><Taste>Alt</Taste> <Taste>↑</Taste> / <Taste>↓</Taste></span><span>Zeile verschieben</span>
            <span><Taste>Umschalt</Taste> <Taste>↓</Taste></span><span>Mehrere Zeilen wählen</span>
            <span><Taste>Strg</Taste> <Taste>C</Taste> / <Taste>V</Taste></span><span>Kopieren, auch aus Excel</span>
            <span><Taste>Strg</Taste> <Taste>Z</Taste></span><span>Rückgängig</span>
          </div>
        </div>
      )}
      <section style={{ display: "flex", flexDirection: "column", gap: 12, borderTop: "1px solid var(--border)", paddingTop: 16 }}>
        <div style={{ fontSize: 12, color: "var(--muted)" }}>Stand {stand.nummer}</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Feld label="Nachlass %"><ZahlFeld wert={stand.nachlass} disabled={stand.gesperrt || !darf} onWert={n => standFeld("nachlass", String(n))} /></Feld>
          <Feld label="MwSt %"><ZahlFeld wert={stand.mwst} disabled={stand.gesperrt || !darf} onWert={n => standFeld("mwst", String(n))} /></Feld>
        </div>
      </section>
    </aside>
  );
}

function ZahlFeld({ wert, onWert, disabled }) {
  const [t, setT] = useState(String(wert ?? 0).replace(".", ","));
  useEffect(() => { setT(String(wert ?? 0).replace(".", ",")); }, [wert]);
  return <input className="kb-eingabe kb-zahl" value={t} disabled={disabled} onChange={e => setT(e.target.value)} style={{ textAlign: "right" }}
    onBlur={() => { const n = zahlLesen(t); if (n == null) setT(String(wert ?? 0).replace(".", ",")); else if (n !== Number(wert)) onWert(n); }}
    onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }} />;
}

function NeuerStandDialog({ stand, onSchliessen, onAnlegen }) {
  const [art, setArt] = useState(stand.art === "angebot" && stand.gesperrt ? "verhandlung" : stand.art);
  const [bez, setBez] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  return (
    <Dialog titel="Neuer Stand" onSchliessen={onSchliessen} fuss={<>
      <Knopf onClick={onSchliessen}>Abbrechen</Knopf>
      <Knopf haupt disabled={laeuft} onClick={async () => { setLaeuft(true); await onAnlegen(art, bez.trim() || STAND_LABEL[art]); setLaeuft(false); }}>Anlegen</Knopf>
    </>}>
      <div style={{ color: "var(--text2)", fontSize: 13 }}>Der neue Stand ist eine Kopie von Stand {stand.nummer} mit allen Positionen. Stand {stand.nummer} bleibt unverändert.</div>
      <Feld label="Art">
        <select className="kb-eingabe" value={art} onChange={e => setArt(e.target.value)}>
          {STAND_ARTEN.map(([w, l]) => <option key={w} value={w}>{l}</option>)}
        </select>
      </Feld>
      <Feld label="Bezeichnung"><input className="kb-eingabe" value={bez} placeholder={STAND_LABEL[art]} onChange={e => setBez(e.target.value)} /></Feld>
    </Dialog>
  );
}

// ── Protokoll ──────────────────────────────────────────────────────────────
function Protokoll({ speicher, projektId, staende }) {
  const [eintraege, setEintraege] = useState(null);
  const [fehler, setFehler] = useState(null);
  useEffect(() => { speicher.protokollLaden(projektId).then(setEintraege).catch(e => setFehler(e.nutzerText || e.message)); }, [speicher, projektId]);
  const standNr = id => staende.find(s => s.id === id)?.nummer;
  if (fehler) return <div style={{ padding: 24 }}><Meldung art="fehler">{fehler}</Meldung></div>;
  if (!eintraege) return <div style={{ padding: 24, color: "var(--text2)" }}>Lädt …</div>;
  return (
    <div style={{ padding: 24, overflowY: "auto" }}>
      <div style={{ color: "var(--text2)", fontSize: 13, marginBottom: 12 }}>Jede Änderung mit Zeitpunkt. Die letzten {eintraege.length} Einträge, neueste zuerst.</div>
      <table className="kb-tabelle">
        <thead><tr><th>Zeit</th><th>Stand</th><th>Was</th><th>Änderung</th></tr></thead>
        <tbody>
          {eintraege.map(e => (
            <tr key={e.id} style={{ cursor: "default" }}>
              <td className="kb-zahl" style={{ whiteSpace: "nowrap" }}>{zeitpunkt(e.zeit)}</td>
              <td className="kb-zahl">{standNr(e.stand_id) ?? ""}</td>
              <td>{wasText(e)}</td>
              <td style={{ color: "var(--text2)" }}>{aenderungText(e)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!eintraege.length && <div style={{ color: "var(--muted)", padding: 16 }}>Noch keine Einträge.</div>}
    </div>
  );
}

// Was die Ausschreibung (GAEB) vom Bieter verlangt: Bieterangaben, Prozentsatz der Zuschlagsposition,
// Nachlass oder Pauschalsumme je Titel
function GaebAngaben({ k, gesperrt, setze }) {
  const g = k.extra?.gaeb;
  if (!g) return null;
  const setzeG = teil => setze({ extra: { ...k.extra, gaeb: { ...g, ...teil } } });
  const zeilen = [];
  if (k.typ === "position" && g.bieter?.length) zeilen.push(
    <div key="b" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ fontSize: 13, fontWeight: 500 }}>Bieterangaben</div>
      {g.bieter.map((b, i) => (
        <Feld key={b.markLbl || i} label={[b.caption, b.tail].filter(Boolean).join(" … ") || `Angabe ${b.markLbl}`}>
          <input className="kb-eingabe" defaultValue={b.antwort || ""} key={`${k.id}-${b.markLbl}-${b.antwort || ""}`} disabled={gesperrt} aria-label={`Bieterangabe ${b.markLbl}`}
            onBlur={e => { const v = e.target.value.trim(); if (v !== (b.antwort || "")) setzeG({ bieter: g.bieter.map((x, j) => (j === i ? { ...x, antwort: v } : x)) }); }} />
        </Feld>
      ))}
    </div>);
  if (k.typ === "position" && g.markup) zeilen.push(
    <div key="m" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, alignItems: "end" }}>
      <Feld label="Zuschlag %"><input className="kb-eingabe kb-zahl" inputMode="decimal" defaultValue={g.markup.prozent == null ? "" : String(g.markup.prozent).replace(".", ",")} key={`${k.id}-${g.markup.prozent}`}
        disabled={gesperrt} aria-label="Zuschlag in Prozent" onBlur={e => { const n = zahlLesen(e.target.value); if (n !== g.markup.prozent) setzeG({ markup: { ...g.markup, prozent: n } }); }} /></Feld>
      <div style={{ fontSize: 12, color: "var(--text2)", paddingBottom: 8 }}>auf {euro(g.markup.basis || 0)} €
        ({g.markup.typ === "IdentAsMark" ? "gekennzeichnete Positionen" : g.markup.typ === "ListInSubQty" ? "genannte Positionen" : "vorstehende Positionen"})</div>
    </div>);
  if (k.typ === "titel") zeilen.push(
    <div key="t" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
      <Feld label="Nachlass auf den Titel %"><input className="kb-eingabe kb-zahl" inputMode="decimal" defaultValue={g.nachlass?.pcnt == null ? "" : String(g.nachlass.pcnt).replace(".", ",")} key={`${k.id}-n-${g.nachlass?.pcnt}`}
        disabled={gesperrt} aria-label="Nachlass auf den Titel" onBlur={e => { const n = zahlLesen(e.target.value); const neu = n ? { pcnt: n } : undefined; if ((neu?.pcnt ?? null) !== (g.nachlass?.pcnt ?? null)) setzeG({ nachlass: neu }); }} /></Feld>
      <Feld label="Pauschalsumme €"><input className="kb-eingabe kb-zahl" inputMode="decimal" defaultValue={g.lsum == null ? "" : String(g.lsum).replace(".", ",")} key={`${k.id}-l-${g.lsum}`}
        disabled={gesperrt} aria-label="Pauschalsumme des Titels" onBlur={e => { const n = zahlLesen(e.target.value); if ((n ?? null) !== (g.lsum ?? null)) setzeG({ lsum: n ?? undefined }); }} /></Feld>
    </div>);
  if (!zeilen.length && !g.id) return null;
  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: 8, padding: 12, display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ fontSize: 12, color: "var(--muted)" }}>Aus der Ausschreibung (GAEB){g.index ? ` · Index ${g.index}` : ""}{g.aln ? ` · Wahlgruppe ${g.aln.gruppe}${String(g.aln.ser) === "0" ? ", Grundposition" : `, Wahl ${g.aln.ser}`}` : ""}{g.provis === "WithTotal" ? " · Bedarf mit GB" : ""}{g.notAppl ? " · entfällt" : ""}</div>
      {zeilen}
    </div>
  );
}
