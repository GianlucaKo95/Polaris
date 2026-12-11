import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Upload, X } from "lucide-react";
import { datanormLesen, datanormDekodieren, artikelSuchen, einkaufspreis, inKalkulationspreise, preiseAktualisieren } from "../lib/datanorm.js";

// Großhandelspreise aus Datanorm-Dateien in die Kalkulationspreise übernehmen.
// Kataloge haben oft zehntausende Artikel; übernommen wird nur, was gebraucht
// wird. Mit einer neuen Preisliste lassen sich alle schon übernommenen
// Artikel desselben Lieferanten auf einmal aktualisieren.

const zahl = { fontFamily: "var(--font-zahl)", fontVariantNumeric: "tabular-nums" };
const eur = n => n == null ? "–" : n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const knopf = (haupt = false) => ({ height: 36, padding: "0 12px", borderRadius: 8, fontFamily: "inherit", fontSize: 14, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 8,
  border: haupt ? "none" : "1px solid var(--border2)", background: haupt ? "var(--text)" : "var(--surface)", color: haupt ? "var(--surface)" : "var(--text)", fontWeight: haupt ? 500 : 400 });
const feld = { height: 36, padding: "0 10px", borderRadius: 8, border: "1px solid var(--border2)", background: "var(--surface)", color: "var(--text)", fontFamily: "inherit", fontSize: 14, boxSizing: "border-box" };

export function DatanormImport({ kalkulationspreise, setKalkulationspreise, onSchliessen }) {
  const datei = useRef(null);
  const [daten, setDaten] = useState(null);
  const [fehler, setFehler] = useState("");
  const [info, setInfo] = useState("");
  const [suche, setSuche] = useState("");
  const [rabatt, setRabatt] = useState("");
  const [lieferant, setLieferant] = useState("");
  const [auswahl, setAuswahl] = useState(() => new Set());

  const laden = async f => {
    setFehler(""); setInfo(""); setAuswahl(new Set());
    try {
      const d = datanormLesen(datanormDekodieren(new Uint8Array(await f.arrayBuffer())));
      if (!d.artikel.length) { setFehler("Keine Artikel gefunden. Ist das eine Datanorm-Datei (Version 4 oder 5)?"); setDaten(null); return; }
      setDaten({ ...d, datei: f.name });
      setLieferant(d.kopf.lieferant || f.name.replace(/\.[^.]+$/, ""));
    } catch (e) { setFehler(`Datei nicht lesbar: ${e.message}`); }
  };

  const treffer = useMemo(() => (daten ? artikelSuchen(daten.artikel.filter(a => !a.nurPreis), suche, 200) : []), [daten, suche]);
  const opt = { lieferant: lieferant.trim(), rabatte: daten?.rabatte || [], pauschalRabatt: Number(String(rabatt).replace(",", ".")) || 0 };
  const schonDa = useMemo(() => new Set((kalkulationspreise || []).filter(p => p.quelle === "datanorm" && (p.lieferant || "") === lieferant.trim()).map(p => p.artikelnummer)), [kalkulationspreise, lieferant]);

  const uebernehmen = () => {
    const gew = daten.artikel.filter(a => auswahl.has(a.artikelnummer));
    const r = inKalkulationspreise(kalkulationspreise, gew, opt);
    setKalkulationspreise(r.liste);
    setInfo(`${r.neu} neu übernommen, ${r.aktualisiert} aktualisiert.`);
    setAuswahl(new Set());
  };
  const aktualisieren = () => {
    const r = preiseAktualisieren(kalkulationspreise, daten.artikel, opt);
    setKalkulationspreise(r.liste);
    setInfo(r.geprueft ? `${r.aktualisiert} Preise von ${opt.lieferant} aktualisiert.` : `Noch keine Artikel von ${opt.lieferant} übernommen.`);
  };

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Großhandelspreise (Datanorm)" onClick={e => e.target === e.currentTarget && onSchliessen()}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.4)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: "var(--bg, var(--surface))", color: "var(--text)", borderRadius: 14, width: "min(960px, 100%)", maxHeight: "90vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", padding: "16px 20px", borderBottom: "1px solid var(--border)" }}>
          <div style={{ fontSize: 16, fontWeight: 500, flex: 1 }}>Großhandelspreise (Datanorm)</div>
          <button onClick={onSchliessen} aria-label="Schließen" style={{ ...knopf(), border: "none", background: "none" }}><X size={18} strokeWidth={1.5} /></button>
        </div>
        <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 12, overflow: "auto" }}>
          <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            <button style={knopf(!daten)} onClick={() => datei.current?.click()}><Upload size={16} strokeWidth={1.5} /> Datanorm-Datei wählen</button>
            <input ref={datei} type="file" style={{ display: "none" }} onChange={e => { const f = e.target.files?.[0]; if (f) laden(f); e.target.value = ""; }} />
            <span style={{ fontSize: 13, color: "var(--text2)" }}>{daten ? `${daten.datei} · ${daten.artikel.length.toLocaleString("de-DE")} Artikel${daten.rabatte.length ? ` · ${daten.rabatte.length} Rabattgruppen` : ""}` : "Datanorm 4 oder 5 vom Händler, auch Preisänderungs- und Rabattdateien"}</span>
          </div>
          {fehler && <div role="alert" style={{ color: "var(--red)", fontSize: 14 }}>{fehler}</div>}
          {info && <div role="status" style={{ fontSize: 14, background: "var(--surface2)", padding: "8px 12px", borderRadius: 8 }}>{info}</div>}
          {daten && <>
            <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 2fr", gap: 12 }}>
              <label style={{ fontSize: 13, color: "var(--text2)" }}>Lieferant<input style={{ ...feld, width: "100%", marginTop: 4 }} value={lieferant} onChange={e => setLieferant(e.target.value)} /></label>
              <label style={{ fontSize: 13, color: "var(--text2)" }}>Rabatt auf Listenpreis %<input style={{ ...feld, width: "100%", marginTop: 4, ...zahl }} inputMode="decimal" value={rabatt} onChange={e => setRabatt(e.target.value)} placeholder={daten.rabatte.length ? "aus Rabattgruppen" : "0"} /></label>
              <label style={{ fontSize: 13, color: "var(--text2)" }}>Suchen<input style={{ ...feld, width: "100%", marginTop: 4 }} value={suche} onChange={e => setSuche(e.target.value)} placeholder="Artikelnummer, Text oder EAN" autoFocus /></label>
            </div>
            <div style={{ fontSize: 12, color: "var(--muted)" }}>Listenpreise (brutto) werden um die Rabattgruppe der Datei gekürzt, sonst um den Rabatt oben. Nettopreise bleiben unverändert.</div>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
              <thead><tr style={{ color: "var(--text2)", fontSize: 13, textAlign: "left" }}>
                <th style={{ width: 32 }}></th><th>Artikel</th><th>Bezeichnung</th><th style={{ textAlign: "right" }}>Liste</th><th style={{ textAlign: "right" }}>Einkauf</th><th>Einheit</th></tr></thead>
              <tbody>
                {treffer.map(a => (
                  <tr key={a.artikelnummer} style={{ borderTop: "1px solid var(--border)" }}>
                    <td><input type="checkbox" aria-label={`${a.artikelnummer} auswählen`} checked={auswahl.has(a.artikelnummer)} onChange={e => setAuswahl(s => { const n = new Set(s); e.target.checked ? n.add(a.artikelnummer) : n.delete(a.artikelnummer); return n; })} /></td>
                    <td style={{ ...zahl, color: "var(--text2)", whiteSpace: "nowrap", padding: "6px 8px 6px 0" }}>{a.artikelnummer}</td>
                    <td style={{ padding: "6px 8px 6px 0" }}>{a.bezeichnung}{schonDa.has(a.artikelnummer) && <span style={{ fontSize: 12, color: "var(--muted)" }}> · übernommen</span>}</td>
                    <td style={{ ...zahl, textAlign: "right", color: "var(--text2)" }}>{eur(a.preis)}{a.preisart === "netto" ? " n" : ""}</td>
                    <td style={{ ...zahl, textAlign: "right" }}>{eur(einkaufspreis(a, opt))}</td>
                    <td style={{ color: "var(--text2)", paddingLeft: 8 }}>{a.einheit}</td>
                  </tr>))}
              </tbody>
            </table>
            {treffer.length === 200 && <div style={{ fontSize: 12, color: "var(--muted)" }}>Die ersten 200 Treffer. Suche eingrenzen, um mehr zu finden.</div>}
          </>}
        </div>
        {daten && <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", padding: "12px 20px", borderTop: "1px solid var(--border)" }}>
          <button style={knopf()} onClick={aktualisieren} disabled={!schonDa.size} title="Alle bereits übernommenen Artikel dieses Lieferanten auf die neuen Preise setzen">Preise aktualisieren{schonDa.size ? ` (${schonDa.size})` : ""}</button>
          <button style={{ ...knopf(true), opacity: auswahl.size ? 1 : 0.5 }} disabled={!auswahl.size} onClick={uebernehmen}>{auswahl.size ? `${auswahl.size} übernehmen` : "Artikel auswählen"}</button>
        </div>}
      </div>
    </div>, document.body);
}
