// Vertrags- und Nachtragsprüfung (Logik: lib/kalk/vertragPruefung.js).
// VertragKarte: Hauptvertrag (rolle "an") oder NU-Vertrag (rolle "ag"). Kennwerte aus dem
// Dokument (KI) oder von Hand, Regeln laufen sofort; Ergebnis speichert der Aufrufer.
import { useEffect, useMemo, useRef, useState } from "react";
import { FileSearch, Sparkles } from "lucide-react";
import { Knopf, Meldung, datum } from "./ui.jsx";
import { KENNWERTE, SCHWERE, vertragErgebnis, vertragKiPruefen, nachtragRegeln, nachtragKiPruefen, sortieren } from "../lib/kalk/vertragPruefung.js";

const FARBE = { hoch: "var(--red)", mittel: "var(--akzent, #b45309)", niedrig: "var(--text2)" };
export const HINWEIS_RECHT = "Automatische Prüfung nach VOB/B, BGB und Rechtsprechung. Ersetzt keine Rechtsberatung.";

export function BefundListe({ befunde, leer = "Keine Auffälligkeiten." }) {
  if (!befunde.length) return <div style={{ fontSize: 14, color: "var(--text2)" }}>{leer}</div>;
  return (
    <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 12 }}>
      {befunde.map(x => (
        <li key={x.id} style={{ display: "grid", gridTemplateColumns: "72px 1fr", gap: 12, paddingBottom: 12, borderBottom: "1px solid var(--border)" }}>
          <span style={{ fontSize: 13, color: FARBE[x.schwere], fontWeight: 500 }}>{SCHWERE[x.schwere]}</span>
          <div style={{ fontSize: 14, display: "flex", flexDirection: "column", gap: 2 }}>
            <div><span style={{ fontWeight: 500 }}>{x.thema}</span>{x.fundstelle ? <span style={{ color: "var(--muted)" }}> · {x.fundstelle}</span> : null}
              {x.quelle === "ki" ? <span style={{ color: "var(--muted)", fontSize: 12 }}> · KI</span> : null}</div>
            {x.zitat && <div style={{ color: "var(--text2)", fontStyle: "normal", borderLeft: "2px solid var(--border2, #d6d3d1)", paddingLeft: 8 }}>„{x.zitat}“</div>}
            <div>{x.text}</div>
            {x.empfehlung && <div style={{ color: "var(--text2)" }}>{x.empfehlung}</div>}
          </div>
        </li>
      ))}
    </ul>
  );
}

function KennwertFeld({ k, wert, gesperrt, onSetzen }) {
  if (k.art === "ja") return (
    <select className="kb-eingabe" style={{ height: 30, width: 110 }} disabled={gesperrt} aria-label={k.label}
      value={wert === true ? "ja" : wert === false ? "nein" : ""} onChange={e => onSetzen(e.target.value === "" ? null : e.target.value === "ja")}>
      <option value="">—</option><option value="ja">ja</option><option value="nein">nein</option>
    </select>);
  if (k.art === "datum") return <input type="date" className="kb-eingabe" style={{ height: 30, width: 150 }} disabled={gesperrt} aria-label={k.label} value={wert || ""} onChange={e => onSetzen(e.target.value || null)} />;
  return <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
    <input className="kb-eingabe kb-zahl" inputMode="decimal" style={{ height: 30, width: 80, textAlign: "right" }} disabled={gesperrt} aria-label={k.label}
      value={wert == null ? "" : String(wert).replace(".", ",")} onChange={e => { const t = e.target.value.trim().replace(",", "."); onSetzen(t === "" ? null : Number.isFinite(Number(t)) ? Number(t) : wert); }} />
    <span style={{ fontSize: 13, color: "var(--text2)" }}>{k.einheit}</span></span>;
}

// daten: { kennwerte, kiBefunde, datei, geprueft_am, partner }
export function VertragKarte({ rolle, daten, haupt = null, paket = null, darf, kiAktiv, sd, onSpeichern, onFehler }) {
  const d = { kennwerte: {}, kiBefunde: [], ...(daten || {}) };
  const [laeuft, setLaeuft] = useState(false);
  const eingabe = useRef(null);
  const ergebnis = useMemo(() => vertragErgebnis({ rolle, kennwerte: d.kennwerte, haupt, kiBefunde: d.kiBefunde }), [rolle, JSON.stringify(d.kennwerte), JSON.stringify(haupt), d.kiBefunde]); // eslint-disable-line react-hooks/exhaustive-deps
  const setzen = (id, v) => { const kw = { ...d.kennwerte }; if (v == null) delete kw[id]; else kw[id] = v; onSpeichern({ ...d, kennwerte: kw }); };
  const kiDa = kiAktiv && sd?.rufeKi;

  const pruefen = async file => {
    if (!file) return;
    setLaeuft(true);
    try {
      const { anhangAusDatei } = await import("../lib/anhaenge.js");
      const { dokumentInhalt } = await import("../lib/angebotEinlesen.js");
      const anhang = await anhangAusDatei(file);
      const r = await vertragKiPruefen({ rolle, anhang, rufeKi: sd.rufeKi, dokumentInhalt, haupt, paket });
      // Von Hand gesetzte Kennwerte bleiben, die KI füllt nur Lücken
      onSpeichern({ ...d, kennwerte: { ...r.kennwerte, ...d.kennwerte }, kiBefunde: r.befunde, datei: file.name, geprueft_am: new Date().toISOString(), partner: r.partner || d.partner || "" });
    } catch (e) { onFehler?.(`Vertrag konnte nicht geprüft werden: ${e.message}`); }
    finally { setLaeuft(false); if (eingabe.current) eingabe.current.value = ""; }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        {darf && kiDa && <>
          <input ref={eingabe} type="file" accept=".pdf,.docx,.txt,application/pdf" style={{ display: "none" }} onChange={e => pruefen(e.target.files?.[0])} aria-label="Vertrag hochladen" />
          <Knopf haupt Icon={laeuft ? Sparkles : FileSearch} disabled={laeuft} onClick={() => eingabe.current?.click()}>{laeuft ? "KI prüft den Vertrag …" : d.datei ? "Neue Fassung prüfen" : "Vertrag prüfen"}</Knopf></>}
        {d.datei && <span style={{ fontSize: 13, color: "var(--text2)" }}>{d.datei}{d.partner ? ` · ${d.partner}` : ""} · geprüft {datum(d.geprueft_am)}</span>}
        {!kiDa && <span style={{ fontSize: 13, color: "var(--text2)" }}>Ohne KI die Kennwerte von Hand eintragen; die Regeln prüfen sofort.</span>}
        <span style={{ flex: 1 }} />
        {ergebnis.befunde.length > 0 && <span style={{ fontSize: 14 }}><span style={{ color: FARBE.hoch }}>{ergebnis.anzahl.hoch} hoch</span> · {ergebnis.anzahl.mittel} mittel · {ergebnis.anzahl.niedrig} Hinweise</span>}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "flex-start" }}>
        <table className="vg-spiegel" style={{ flex: "0 0 auto", width: "auto" }}>
          <thead><tr><th>Kennwert</th><th>Vertrag</th>{haupt && <th style={{ color: "var(--muted)" }}>Hauptvertrag</th>}</tr></thead>
          <tbody>{KENNWERTE.map(k => <tr key={k.id}>
            <td style={{ fontSize: 13 }}>{k.label}</td>
            <td><KennwertFeld k={k} wert={d.kennwerte[k.id]} gesperrt={!darf} onSetzen={v => setzen(k.id, v)} /></td>
            {haupt && <td className="kb-zahl" style={{ fontSize: 13, color: "var(--muted)" }}>{haupt[k.id] == null ? "—" : k.art === "ja" ? (haupt[k.id] ? "ja" : "nein") : k.art === "datum" ? datum(haupt[k.id]) : `${String(haupt[k.id]).replace(".", ",")} ${k.einheit}`}</td>}
          </tr>)}</tbody>
        </table>
        <div style={{ flex: "1 1 380px", minWidth: 0 }}>
          <BefundListe befunde={ergebnis.befunde} leer={Object.keys(d.kennwerte).length ? "Keine Auffälligkeiten in den Kennwerten." : "Noch nichts geprüft. Vertrag hochladen oder Kennwerte eintragen."} />
          <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 12 }}>{HINWEIS_RECHT}</div>
        </div>
      </div>
    </div>
  );
}

// Nachtrag: Regeln immer, KI auf Knopfdruck (Befunde + überarbeitete Begründung)
export function NachtragPruefung({ speicher, n, knoten, auftrag, kw, gruendeLabel, darf, kiAktiv, sd, onBegruendung, onFehler }) {
  const [ansaetze, setAnsaetze] = useState(null);
  const [ki, setKi] = useState(null);
  useEffect(() => {
    let weg = false;
    setAnsaetze(null); setKi(null);
    if (n.stand_id) speicher.ansaetzeLaden(n.stand_id).then(a => !weg && setAnsaetze(a)).catch(() => !weg && setAnsaetze([]));
    else setAnsaetze([]);
    return () => { weg = true; };
  }, [speicher, n.id, n.stand_id]);
  const regeln = useMemo(() => (ansaetze ? nachtragRegeln(n, { knoten, ansaetze, auftrag, kw }) : []), [n, knoten, ansaetze, auftrag, kw]);
  const alle = sortieren([...regeln, ...(ki?.befunde || [])]);
  const kiStarten = async () => {
    setKi({ laeuft: true });
    try { setKi(await nachtragKiPruefen({ n, knoten, auftrag, kw, gruendeLabel, rufeKi: sd.rufeKi })); }
    catch (e) { setKi(null); onFehler?.(`KI-Prüfung fehlgeschlagen: ${e.message}`); }
  };
  if (!ansaetze) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, borderTop: "1px solid var(--border)", paddingTop: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 500 }}>Prüfung vor dem Versand</h3>
        <span style={{ flex: 1 }} />
        {darf && kiAktiv && sd?.rufeKi && <Knopf leise klein Icon={Sparkles} disabled={ki?.laeuft} onClick={kiStarten}>{ki?.laeuft ? "KI prüft …" : "KI-Prüfung"}</Knopf>}
      </div>
      <BefundListe befunde={alle} leer="Keine Auffälligkeiten nach den festen Regeln." />
      {ki?.begruendung && <Meldung onSchliessen={() => setKi({ ...ki, begruendung: "" })}>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ fontWeight: 500 }}>Vorschlag der KI für die Begründung</div>
          <div style={{ whiteSpace: "pre-wrap", fontSize: 13 }}>{ki.begruendung}</div>
          {darf && <div><Knopf klein onClick={() => { onBegruendung(ki.begruendung); setKi({ ...ki, begruendung: "" }); }}>Übernehmen</Knopf></div>}
        </div>
      </Meldung>}
      <div style={{ fontSize: 12, color: "var(--muted)" }}>{HINWEIS_RECHT}</div>
    </div>
  );
}
