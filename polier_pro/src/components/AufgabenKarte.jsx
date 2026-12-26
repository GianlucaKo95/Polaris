import { useState } from "react";
import { Camera, Check, X } from "lucide-react";
import { AUFGABEN_STATUS } from "../config/konstanten.js";
import { SwipeToDelete } from "./SwipeToDelete.jsx";
import { MangelBehebenDialog } from "./MangelBehebenDialog.jsx";
import { istWartend } from "../lib/offline.js";

export function AufgabenKarte({ aufgabe, onClick, kolonnen, onDelete, onToggleErledigt, onVorschlagen, onEntscheiden, istStunden = 0 }) {
  const [zeigeMangelDialog, setZeigeMangelDialog] = useState(false);
  const status = AUFGABEN_STATUS[aufgabe.status] || AUFGABEN_STATUS.offen;
  const erledigt = aufgabe.status === "abgeschlossen";
  const wartetAufBestaetigung = aufgabe.status === "zur_pruefung";

  // Produktivität: Ist-Stunden aus zugeordneten Zeitbuchungen gegen die an
  // der Aufgabe hinterlegten Soll-Stunden. >15% drüber gilt als kritisch,
  // >0% als Vorwarnung — willkürliche, aber nachvollziehbare Schwellen.
  const sollStunden = aufgabe.soll_stunden;
  const abweichungProzent = sollStunden > 0 ? Math.round(((istStunden - sollStunden) / sollStunden) * 100) : null;
  const produktivitaet = abweichungProzent === null ? null
    : abweichungProzent > 15 ? { farbe:"var(--red)", label:`${abweichungProzent}% über Plan` }
    : abweichungProzent > 0  ? { farbe:"var(--akzent)", label:`${abweichungProzent}% über Plan` }
    : { farbe:"var(--green)", label:"im Plan" };
  const ueberfaellig = aufgabe.faellig_am &&
    String(aufgabe.faellig_am).slice(0, 10) < new Date().toLocaleDateString("sv-SE") &&
    !erledigt && !wartetAufBestaetigung;

  // Facharbeiter dürfen eine offene Aufgabe nur zur Bestätigung vorschlagen
  // (kein direktes "erledigt"); wer voll bearbeiten darf, schaltet wie bisher direkt um.
  const istVorschlagenFlow = !onToggleErledigt && onVorschlagen && !erledigt && !wartetAufBestaetigung;
  // Bei einem Mangel erzwingt der Vorschlagen-Weg zusätzlich ein Nachweis-
  // Foto über den Dialog, statt wie bisher mit einem einzigen Tap komplett
  // ohne Beleg "erledigt" zu melden — der direkte Weg (onToggleErledigt,
  // für Rollen mit vollem Bearbeitungsrecht) bleibt bewusst unverändert,
  // da diese Rollen das Nachweisfoto alternativ im vollen Formular pflegen können.
  const checkboxKlick = onToggleErledigt
    ? () => onToggleErledigt(aufgabe)
    : istVorschlagenFlow
      ? (aufgabe.ist_mangel ? () => setZeigeMangelDialog(true) : () => onVorschlagen(aufgabe))
      : undefined;

  // Desktop: eine Tabellenzeile (siehe AufgabenTabellenKopf) statt Karte
  if (typeof document !== "undefined" && document.documentElement.dataset.layout === "desktop") {
    const statusFarbe = { offen:"var(--muted)", in_arbeit:"var(--akzent)", zur_pruefung:"var(--blue)", abgeschlossen:"var(--green)", blockiert:"var(--red)" }[aufgabe.status] || "var(--muted)";
    const marke = (text, farbe) => <span style={{ fontSize:12, color:farbe, whiteSpace:"nowrap" }}>{text}</span>;
    return (
      <>
      <div onClick={onClick} role={onClick ? "button" : undefined} tabIndex={onClick ? 0 : undefined}
        onKeyDown={onClick ? e => { if (e.key === "Enter") onClick(); } : undefined}
        style={{ display:"grid", gridTemplateColumns: AUFGABEN_SPALTEN, gap:16, alignItems:"center", cursor: onClick ? "pointer" : "default", minHeight:24 }}>
        {wartetAufBestaetigung && onEntscheiden ? (
          <span onClick={e => e.stopPropagation()} style={{ display:"flex", gap:2, marginLeft:-8 }}>
            <button className="zeilen-knopf" onClick={() => onEntscheiden(aufgabe, true)} title="Bestätigen" aria-label="Bestätigen"
              style={{ color:"var(--green)" }}><Check size={16} strokeWidth={1.5} /></button>
            <button className="zeilen-knopf loeschen" onClick={() => onEntscheiden(aufgabe, false)} title="Ablehnen, zurück auf Offen" aria-label="Ablehnen"><X size={16} strokeWidth={1.5} /></button>
          </span>
        ) : (
          <span onClick={checkboxKlick ? e => { e.stopPropagation(); checkboxKlick(); } : undefined}
            role={checkboxKlick ? "checkbox" : undefined} aria-checked={checkboxKlick ? erledigt : undefined}
            title={istVorschlagenFlow ? "Als erledigt vorschlagen" : erledigt ? "Wieder öffnen" : "Erledigt"}
            style={{ width:16, height:16, borderRadius:4, boxSizing:"border-box", cursor: checkboxKlick ? "pointer" : "default",
              border:`1px solid ${erledigt ? "var(--text2)" : "var(--border2)"}`, background: erledigt ? "var(--text2)" : "var(--surface)",
              color:"var(--surface)", display:"flex", alignItems:"center", justifyContent:"center" }}>
            {erledigt && <Check size={12} strokeWidth={2} />}
          </span>
        )}
        <span style={{ minWidth:0 }}>
          <span style={{ display:"flex", alignItems:"baseline", gap:8, minWidth:0 }}>
            <span style={{ overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", color: erledigt ? "var(--muted)" : "var(--text)" }}>
              {aufgabe.titel || "Unbenannte Aufgabe"}
            </span>
            {aufgabe.prioritaet === "kritisch" && !erledigt && marke("Kritisch", "var(--red)")}
            {aufgabe.ist_mangel && marke("Mangel", "var(--red)")}
            {aufgabe.gemeldet_von_kunde && marke("vom Kunden", "var(--blue)")}
            {istWartend(aufgabe.id) && marke("Noch nicht übertragen", "var(--muted)")}
            {aufgabe.fotos?.length > 0 && <span style={{ display:"inline-flex", alignItems:"center", gap:4, fontSize:12, color:"var(--muted)" }}><Camera size={12} strokeWidth={1.5} />{aufgabe.fotos.length}</span>}
          </span>
          {aufgabe.beschreibung && !erledigt && (
            <span style={{ display:"block", fontSize: 14, color:"var(--muted)", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{aufgabe.beschreibung}</span>
          )}
        </span>
        <span style={{ color:"var(--text2)", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{aufgabe.zustaendig || "–"}</span>
        <span className="num" style={{ fontFamily:"var(--font-zahl)", fontSize: 14, color: ueberfaellig ? "var(--red)" : "var(--text2)" }}>
          {aufgabe.faellig_am ? new Date(aufgabe.faellig_am).toLocaleDateString("de-DE", { day:"2-digit", month:"2-digit", year:"numeric" }) : "–"}
        </span>
        <span className="num" title={produktivitaet ? produktivitaet.label : undefined}
          style={{ fontFamily:"var(--font-zahl)", fontSize: 14, textAlign:"right",
            color: produktivitaet && abweichungProzent > 15 ? "var(--red)" : produktivitaet && abweichungProzent > 0 ? "var(--akzent)" : "var(--text2)" }}>
          {sollStunden > 0 ? `${istStunden.toLocaleString("de-DE", { maximumFractionDigits:1 })} / ${sollStunden} h` : "–"}
        </span>
        <span style={{ display:"inline-flex", alignItems:"center", gap:8, fontSize: 14, color:"var(--text2)", whiteSpace:"nowrap" }}>
          <span aria-hidden="true" style={{ width:6, height:6, borderRadius:3, background: statusFarbe, flexShrink:0 }} />{status.label}
        </span>
      </div>
      {zeigeMangelDialog && (
        <MangelBehebenDialog
          onAbbrechen={() => setZeigeMangelDialog(false)}
          onBestaetigen={fotos => { setZeigeMangelDialog(false); onVorschlagen(aufgabe, fotos); }}
        />
      )}
      </>
    );
  }

  // Handy-App: eine Zeile in der Aufgabenkarte. Links das Häkchen (44 px
  // Tippfläche), rechts Titel und eine ruhige Infozeile; Farbe nur für
  // Überfällig, Mangel und Abweichung vom Plan.
  const tag = d => new Date(d).toLocaleDateString("de-DE", { day:"numeric", month:"short" });
  const infos = [
    aufgabe.ist_mangel && { text:"Mangel", farbe:"var(--red)" },
    aufgabe.prioritaet === "kritisch" && !erledigt && { text:"Kritisch", farbe:"var(--red)" },
    !erledigt && aufgabe.faellig_am && { text: ueberfaellig ? `Überfällig seit ${tag(aufgabe.faellig_am)}` : `Fällig ${tag(aufgabe.faellig_am)}`, farbe: ueberfaellig ? "var(--red)" : undefined },
    !erledigt && aufgabe.zustaendig && { text: aufgabe.zustaendig },
    !erledigt && aufgabe.m2 > 0 && { text: `${aufgabe.m2} m²` },
    aufgabe.gemeldet_von_kunde && { text:"vom Kunden" },
    wartetAufBestaetigung && { text:"Fertig gemeldet, wartet auf Bestätigung" },
    erledigt && { text:"Erledigt" },
    istWartend(aufgabe.id) && { text:"Noch nicht übertragen" },
  ].filter(Boolean);
  const rund = haupt => ({ width:44, height:44, borderRadius:22, flexShrink:0, cursor:"pointer",
    display:"flex", alignItems:"center", justifyContent:"center",
    border: haupt ? "none" : "1px solid var(--border2)", background: haupt ? "var(--text)" : "var(--surface)",
    color: haupt ? "var(--surface)" : "var(--text)" });
  const haekchenText = istVorschlagenFlow ? "Als fertig melden" : erledigt ? "Wieder öffnen" : "Als erledigt markieren";

  return (
    <>
    <SwipeToDelete onDelete={onDelete ? () => onDelete(aufgabe) : undefined} onClick={onClick}>
      <div className="tipp" style={{ background:"var(--surface)", minHeight:64, padding:"8px 16px 8px 4px",
        cursor: onClick ? "pointer" : "default", display:"flex", alignItems:"center", gap:4 }}>
        {checkboxKlick ? (
          <button onClick={e => { e.stopPropagation(); checkboxKlick(); }} role="checkbox" aria-checked={erledigt}
            aria-label={`${aufgabe.titel || "Aufgabe"}: ${haekchenText}`}
            style={{ width:44, height:44, flexShrink:0, border:"none", background:"none", cursor:"pointer",
              display:"flex", alignItems:"center", justifyContent:"center" }}>
            <span style={{ width:24, height:24, borderRadius:6, boxSizing:"border-box",
              border:`1.5px solid ${erledigt ? "var(--text)" : "var(--border2)"}`, background: erledigt ? "var(--text)" : "var(--surface)",
              color:"var(--surface)", display:"flex", alignItems:"center", justifyContent:"center" }}>
              {erledigt && <Check size={16} strokeWidth={2} />}
            </span>
          </button>
        ) : <span style={{ width:12, flexShrink:0 }} />}
        <div style={{ flex:1, minWidth:0, paddingLeft: checkboxKlick ? 0 : 4 }}>
          <div style={{ fontSize:16, lineHeight:"20px", color: erledigt ? "var(--muted)" : "var(--text)",
            textDecoration: erledigt ? "line-through" : "none", overflow:"hidden", display:"-webkit-box",
            WebkitLineClamp:2, WebkitBoxOrient:"vertical" }}>
            {aufgabe.titel || "Unbenannte Aufgabe"}
          </div>
          {infos.length > 0 && (
            <div style={{ fontSize:14, lineHeight:"20px", color:"var(--text2)", marginTop:2 }}>
              {infos.map((x, i) => <span key={i} style={{ color: x.farbe }}>{i ? " · " : ""}{x.text}</span>)}
            </div>
          )}
          {produktivitaet && !erledigt && (
            <div className="num" style={{ fontSize:14, lineHeight:"20px", color: abweichungProzent > 15 ? "var(--red)" : abweichungProzent > 0 ? "var(--ydark)" : "var(--text2)" }}>
              {istStunden.toLocaleString("de-DE", { maximumFractionDigits:1 })} von {sollStunden} Std. · {produktivitaet.label}
            </div>
          )}
          {aufgabe.fotos?.length > 0 && (
            <div style={{ display:"flex", alignItems:"center", gap:4, fontSize:14, lineHeight:"20px", color:"var(--text2)" }}>
              <Camera size={14} strokeWidth={1.5} /> {aufgabe.fotos.length} {aufgabe.fotos.length === 1 ? "Foto" : "Fotos"}
            </div>
          )}
        </div>
        {wartetAufBestaetigung && onEntscheiden && (
          <span onClick={e => e.stopPropagation()} style={{ display:"flex", gap:8, flexShrink:0 }}>
            <button className="tipp" onClick={() => onEntscheiden(aufgabe, false)} aria-label="Zurück auf offen" title="Zurück auf offen" style={rund(false)}>
              <X size={20} strokeWidth={1.5} />
            </button>
            <button className="tipp" onClick={() => onEntscheiden(aufgabe, true)} aria-label="Als erledigt bestätigen" title="Als erledigt bestätigen" style={rund(true)}>
              <Check size={20} strokeWidth={1.5} />
            </button>
          </span>
        )}
      </div>
    </SwipeToDelete>
    {zeigeMangelDialog && (
      <MangelBehebenDialog
        onAbbrechen={() => setZeigeMangelDialog(false)}
        onBestaetigen={fotos => { setZeigeMangelDialog(false); onVorschlagen(aufgabe, fotos); }}
      />
    )}
    </>
  );
}

// Desktop-Spalten: Erledigt · Aufgabe · Zuständig · Fällig · Stunden Ist/Soll · Status
export const AUFGABEN_SPALTEN = "40px minmax(0, 1fr) 200px 96px 112px 104px";
export function AufgabenTabellenKopf() {
  return (
    <div aria-hidden="true" style={{ display:"grid", gridTemplateColumns: AUFGABEN_SPALTEN, gap:16, fontSize: 14, color:"var(--text2)" }}>
      <span /><span>Aufgabe</span><span>Zuständig</span><span>Fällig</span><span style={{ textAlign:"right" }}>Ist / Soll</span><span>Status</span>
    </div>
  );
}
