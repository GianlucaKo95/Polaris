import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Upload, X } from "lucide-react";
import { dateiLesen, spaltenErkennen, tabelleZuEintraegen, inStammpositionen, FELDER } from "../lib/stammImport.js";

// Stammpositionsverzeichnis aus einem anderen Programm übernehmen (GAEB, Excel, CSV).
// Logik: lib/stammImport.js. Vorschau mit dem EP, den Polaris mit den eigenen Zuschlägen rechnet.

const zahl = { fontFamily: "var(--font-zahl)", fontVariantNumeric: "tabular-nums" };
const eur = n => (n == null ? "–" : Number(n).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const knopf = (haupt = false) => ({ height: 36, padding: "0 12px", borderRadius: 8, fontFamily: "inherit", fontSize: 14, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 8,
  border: haupt ? "none" : "1px solid var(--border2)", background: haupt ? "var(--text)" : "var(--surface)", color: haupt ? "var(--surface)" : "var(--text)", fontWeight: haupt ? 500 : 400 });
const feld = { height: 32, padding: "0 8px", borderRadius: 8, border: "1px solid var(--border2)", background: "var(--surface)", color: "var(--text)", fontFamily: "inherit", fontSize: 13, boxSizing: "border-box" };
const VORSCHAU = 60;

export function StammpositionenImport({ stammpositionen, setStammpositionen, kalkulationspreise, setKalkulationspreise, standardZuschlaege, mittellohn, onSchliessen }) {
  const datei = useRef(null);
  const [quelle, setQuelle] = useState(null);     // { name, art, eintraege?, zeilen?, hinweise }
  const [kopf, setKopf] = useState(0);
  const [zuordnung, setZuordnung] = useState({});
  const [werteSind, setWerteSind] = useState("kosten");
  const [modus, setModus] = useState("ergaenzen");
  const [fehler, setFehler] = useState("");
  const [fertig, setFertig] = useState(null);

  const laden = async f => {
    setFehler(""); setFertig(null);
    try {
      const d = await dateiLesen(f);
      if (d.art === "tabelle") {
        if (!d.zeilen.length) throw new Error("Die Datei ist leer");
        const s = spaltenErkennen(d.zeilen);
        setKopf(s.kopf); setZuordnung(s.zuordnung); setWerteSind("kosten");
      } else {
        if (!d.eintraege.length) throw new Error("Keine Positionen mit Text gefunden. D84/D86 enthalten nur Preise; bitte die Datei mit Texten (X83/X84 oder D83) nehmen.");
        setWerteSind("preisanteile");
      }
      setQuelle({ name: f.name, ...d });
    } catch (e) { setQuelle(null); setFehler(`${f.name}: ${e.message}`); }
  };

  const eintraege = useMemo(() => {
    if (!quelle) return [];
    if (quelle.art === "gaeb") return quelle.eintraege;
    return zuordnung.kurztext == null && zuordnung.langtext == null ? [] : tabelleZuEintraegen(quelle.zeilen, zuordnung, kopf);
  }, [quelle, zuordnung, kopf]);

  const ergebnis = useMemo(() => (eintraege.length ? inStammpositionen(eintraege, { bestehend: stammpositionen, kalkulationspreise, standardZuschlaege, mittellohn, werteSind, modus }) : null),
    [eintraege, stammpositionen, kalkulationspreise, standardZuschlaege, mittellohn, werteSind, modus]);
  const vorschau = useMemo(() => {
    if (!ergebnis) return [];
    const abw = new Map(ergebnis.bericht.abweichungen.map(a => [`${a.nummer}|${a.kurztext}`, a.polaris]));
    return eintraege.slice(0, VORSCHAU).map(e => ({ ...e, polaris: abw.get(`${e.nummer}|${e.kurztext}`) }));
  }, [ergebnis, eintraege]);

  const uebernehmen = () => {
    if (!ergebnis) return;
    if (ergebnis.neuePreise.length) setKalkulationspreise(ergebnis.kalkulationspreise);
    setStammpositionen(ergebnis.stammpositionen);
    setFertig(ergebnis.bericht);
  };

  const hatAnteile = eintraege.some(e => Object.keys(e.anteile || {}).length);
  const b = ergebnis?.bericht;
  const spalten = quelle?.art === "tabelle" ? Math.max(...quelle.zeilen.slice(0, 50).map(z => z.length)) : 0;
  const kopfText = i => String(quelle?.zeilen?.[kopf]?.[i] ?? "").trim() || `Spalte ${i + 1}`;

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Stammpositionen importieren" onClick={e => e.target === e.currentTarget && onSchliessen()}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.4)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: "var(--bg, var(--surface))", color: "var(--text)", borderRadius: 14, width: "min(1080px, 100%)", maxHeight: "92vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", padding: "16px 20px", borderBottom: "1px solid var(--border)" }}>
          <div style={{ fontSize: 16, fontWeight: 500, flex: 1 }}>Stammpositionen importieren</div>
          <button onClick={onSchliessen} aria-label="Schließen" style={{ ...knopf(), border: "none", background: "none" }}><X size={18} strokeWidth={1.5} /></button>
        </div>
        <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 16, overflow: "auto" }}>
          <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            <button style={knopf(!quelle)} onClick={() => datei.current?.click()}><Upload size={16} strokeWidth={1.5} /> Datei wählen</button>
            <input ref={datei} type="file" aria-label="Importdatei" accept=".x81,.x82,.x83,.x84,.x85,.x86,.x31,.xml,.d81,.d83,.d84,.d86,.p81,.p83,.p84,.p86,.xlsx,.xls,.csv,.txt,.tsv" style={{ display: "none" }}
              onChange={e => { const f = e.target.files?.[0]; if (f) laden(f); e.target.value = ""; }} />
            <span style={{ fontSize: 13, color: "var(--text2)" }}>{quelle ? `${quelle.name} · ${eintraege.length.toLocaleString("de-DE")} Positionen erkannt` : "GAEB (X81–X86, D81–D86), Excel (.xlsx) oder CSV aus dem bisherigen Programm"}</span>
          </div>
          {!quelle && !fehler && <div style={{ fontSize: 13, color: "var(--text2)", lineHeight: 1.5, maxWidth: 760 }}>
            Im bisherigen Programm (z. B. Nevaris, iTWO, Sidoun, ORCA, California, BRZ oder eine Excel-Liste) das Stamm- oder Leistungsverzeichnis
            als GAEB-Datei oder Excel-Tabelle exportieren. Übernommen werden Texte, Einheit und Preis, und wenn vorhanden die Aufteilung in Lohn, Stoffe, Geräte, Sonstiges und Nachunternehmer.
            Materialpreise des Händlers kommen weiter über Datanorm in die Kalkulationspreise.
          </div>}
          {fehler && <div role="alert" style={{ color: "var(--red)", fontSize: 14 }}>{fehler}</div>}
          {fertig && <div role="status" style={{ fontSize: 14, background: "var(--surface2)", padding: "12px 12px", borderRadius: 8 }}>
            {fertig.neu} Stammpositionen neu angelegt{fertig.aktualisiert ? `, ${fertig.aktualisiert} aktualisiert` : ""}{fertig.uebersprungen ? `, ${fertig.uebersprungen} übersprungen (schon vorhanden oder doppelt)` : ""}.
          </div>}

          {quelle?.art === "tabelle" && <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", fontSize: 13, color: "var(--text2)" }}>
              <label>Kopfzeile <select style={{ ...feld, marginLeft: 8 }} value={kopf} onChange={e => setKopf(Number(e.target.value))}>
                {quelle.zeilen.slice(0, 20).map((z, i) => <option key={i} value={i}>Zeile {i + 1}: {z.filter(Boolean).slice(0, 3).join(" · ").slice(0, 50)}</option>)}</select></label>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: 8 }}>
              {FELDER.map(([f, l]) => (
                <label key={f} style={{ fontSize: 13, color: "var(--text2)", display: "flex", flexDirection: "column", gap: 4 }}>{l}
                  <select style={{ ...feld, width: "100%" }} value={zuordnung[f] ?? ""} aria-label={`Spalte für ${l}`}
                    onChange={e => setZuordnung(z => { const n = { ...z }; if (e.target.value === "") delete n[f]; else n[f] = Number(e.target.value); return n; })}>
                    <option value="">—</option>
                    {Array.from({ length: spalten }, (_, i) => <option key={i} value={i}>{kopfText(i)}</option>)}
                  </select></label>
              ))}
            </div>
            {zuordnung.kurztext == null && zuordnung.langtext == null && <div style={{ fontSize: 13, color: "var(--red)" }}>Bitte die Spalte mit dem Kurztext wählen.</div>}
          </div>}

          {ergebnis && !fertig && <>
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 13, color: "var(--text2)", alignItems: "center" }}>
              {hatAnteile && <label>Beträge für Lohn, Stoffe … sind <select style={{ ...feld, marginLeft: 8 }} value={werteSind} onChange={e => setWerteSind(e.target.value)}>
                <option value="kosten">Kosten ohne Zuschläge</option><option value="preisanteile">Preisanteile mit Zuschlägen</option></select></label>}
              <label>Gleiche Positionen <select style={{ ...feld, marginLeft: 8 }} value={modus} onChange={e => setModus(e.target.value)}>
                <option value="ergaenzen">behalten, nur neue ergänzen</option><option value="aktualisieren">mit der Datei aktualisieren</option></select></label>
            </div>
            <div style={{ fontSize: 13, lineHeight: 1.5 }}>
              <strong style={{ fontWeight: 500 }}>{b.neu} neu</strong>{b.aktualisiert ? ` · ${b.aktualisiert} aktualisiert` : ""}{b.uebersprungen ? ` · ${b.uebersprungen} übersprungen` : ""}
              {b.ohneAufschluesselung ? <span style={{ color: "var(--text2)" }}> · {b.ohneAufschluesselung} nur mit EP (als Stoffkosten pauschal, so dass der EP gleich bleibt)</span> : null}
              {b.ohnePreis ? <span style={{ color: "var(--text2)" }}> · {b.ohnePreis} ohne Preis (nur Text)</span> : null}
              {ergebnis.neuePreise.length ? <span style={{ color: "var(--text2)" }}> · neu in den Kalkulationspreisen: {ergebnis.neuePreise.map(p => p.bez).join(", ")}</span> : null}
              {b.abweichungen.length ? <div style={{ color: "var(--ydark, var(--text2))" }}>{b.abweichungen.length === 1 ? "1 Position ergibt" : `${b.abweichungen.length} Positionen ergeben`} mit den eigenen Zuschlägen einen anderen EP als in der Quelle. Dann die Zuschläge unter „Lohn & Geräte“ oder die Einstellung „Kosten / Preisanteile“ prüfen.</div> : null}
            </div>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead><tr style={{ color: "var(--text2)", textAlign: "left" }}>
                <th style={{ padding: "4px 8px 4px 0" }}>Nr.</th><th>Kurztext</th><th>Gewerk</th><th>Einheit</th><th style={{ textAlign: "right" }}>Std.</th>
                <th style={{ textAlign: "right" }}>Lohn</th><th style={{ textAlign: "right" }}>Stoffe</th><th style={{ textAlign: "right" }}>Geräte</th><th style={{ textAlign: "right" }}>NU</th>
                <th style={{ textAlign: "right" }}>EP Quelle</th><th style={{ textAlign: "right", paddingRight: 0 }}>EP Polaris</th></tr></thead>
              <tbody>{vorschau.map((e, i) => (
                <tr key={i} style={{ borderTop: "1px solid var(--border)" }}>
                  <td style={{ ...zahl, color: "var(--text2)", padding: "4px 8px 4px 0", whiteSpace: "nowrap" }}>{e.nummer}</td>
                  <td style={{ padding: "4px 8px 4px 0" }}>{e.kurztext}</td>
                  <td style={{ color: "var(--text2)", padding: "4px 8px 4px 0" }}>{e.gewerk}</td>
                  <td style={{ color: "var(--text2)" }}>{e.einheit}</td>
                  <td style={{ ...zahl, textAlign: "right" }}>{e.stunden != null ? e.stunden.toLocaleString("de-DE", { maximumFractionDigits: 3 }) : ""}</td>
                  {["lohn", "stoffe", "geraete", "nu"].map(f => <td key={f} style={{ ...zahl, textAlign: "right", paddingLeft: 8 }}>{e.anteile?.[f] ? eur(e.anteile[f]) : ""}</td>)}
                  <td style={{ ...zahl, textAlign: "right", paddingLeft: 8 }}>{e.ep != null ? eur(e.ep) : ""}</td>
                  <td style={{ ...zahl, textAlign: "right", paddingLeft: 8, color: e.polaris != null ? "var(--ydark, var(--red))" : "var(--text2)" }} title={e.polaris != null ? "Abweichung zum EP der Quelle" : "wie in der Quelle"}>{e.polaris != null ? eur(e.polaris) : e.ep != null ? "=" : ""}</td>
                </tr>))}</tbody>
            </table>
            {eintraege.length > VORSCHAU && <div style={{ fontSize: 12, color: "var(--muted)" }}>Vorschau der ersten {VORSCHAU} von {eintraege.length.toLocaleString("de-DE")} Positionen.</div>}
          </>}
        </div>
        {ergebnis && !fertig && <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", padding: "12px 20px", borderTop: "1px solid var(--border)" }}>
          <button style={knopf()} onClick={onSchliessen}>Abbrechen</button>
          <button style={{ ...knopf(true), opacity: b.neu + b.aktualisiert ? 1 : 0.5 }} disabled={!(b.neu + b.aktualisiert)} onClick={uebernehmen}>
            {b.neu + b.aktualisiert ? `${(b.neu + b.aktualisiert).toLocaleString("de-DE")} Stammpositionen übernehmen` : "Nichts zu übernehmen"}</button>
        </div>}
        {fertig && <div style={{ display: "flex", justifyContent: "flex-end", padding: "12px 20px", borderTop: "1px solid var(--border)" }}><button style={knopf(true)} onClick={onSchliessen}>Fertig</button></div>}
      </div>
    </div>, document.body);
}
