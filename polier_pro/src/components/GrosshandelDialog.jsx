import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ExternalLink, Plus, Trash2, X } from "lucide-react";
import { neuesToken, hookUrl, idsAufruf, ociAufruf, idsWarenkorbXml, shopOeffnen, rueckgabeAbholen, rueckgabeLesen, zugaengeLaden, zugaengeSpeichern } from "../lib/grosshandel.js";

import { linkBasis } from "../lib/plattform.js";
// Großhandels-Shop über IDS-Connect oder OCI öffnen.
// modus "preise":    Warenkorb im Shop zusammenstellen, Nettopreise in die Kalkulationspreise übernehmen
// modus "bestellen": Positionen mit Artikelnummer an den Shop senden; der Händler zeigt Preise
//                    und Verfügbarkeit, bestellt wird im Shop. Der zurückgegebene Warenkorb geht an onRueckgabe.

const zahl = { fontFamily: "var(--font-zahl)", fontVariantNumeric: "tabular-nums" };
const eur = n => n == null ? "–" : n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const knopf = (haupt = false) => ({ height: 36, padding: "0 12px", borderRadius: 8, fontFamily: "inherit", fontSize: 14, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 8,
  border: haupt ? "none" : "1px solid var(--border2)", background: haupt ? "var(--text)" : "var(--surface)", color: haupt ? "var(--surface)" : "var(--text)", fontWeight: haupt ? 500 : 400 });
const feld = { height: 36, padding: "0 12px", borderRadius: 8, border: "1px solid var(--border2)", background: "var(--surface)", color: "var(--text)", fontFamily: "inherit", fontSize: 14, boxSizing: "border-box", width: "100%" };
const LEER = { name: "", art: "ids", url: "", kundennummer: "", benutzer: "", passwort: "" };

export function GrosshandelDialog({ modus = "preise", positionen = [], onPreiseUebernehmen, onRueckgabe, onSchliessen }) {
  const [zugaenge, setZugaenge] = useState(() => zugaengeLaden());
  const [wahl, setWahl] = useState(() => zugaengeLaden()[0]?.id || null);
  const [bearbeiten, setBearbeiten] = useState(null);
  const [warten, setWarten] = useState(false);
  const [korb, setKorb] = useState(null);
  const [auswahl, setAuswahl] = useState(() => new Set());
  const [fehler, setFehler] = useState("");
  const abbruch = useRef(null);
  useEffect(() => () => abbruch.current?.abort(), []);
  const zugang = zugaenge.find(z => z.id === wahl) || null;
  const mitNummer = positionen.filter(p => p.artikelnummer && p.menge > 0);
  const ohneNummer = positionen.filter(p => !p.artikelnummer);

  const speichern = liste => { setZugaenge(liste); zugaengeSpeichern(liste); };
  const zugangSichern = () => {
    const z = { ...bearbeiten, name: bearbeiten.name.trim(), url: bearbeiten.url.trim() };
    if (!z.name || !/^https:\/\//i.test(z.url)) { setFehler("Name und Shop-Adresse (https://…) sind nötig."); return; }
    const liste = z.id ? zugaenge.map(x => (x.id === z.id ? z : x)) : [...zugaenge, { ...z, id: Date.now() }];
    speichern(liste); setWahl(z.id || liste.at(-1).id); setBearbeiten(null); setFehler("");
  };

  const oeffnen = async () => {
    if (!zugang) return;
    setFehler(""); setKorb(null);
    const token = neuesToken();
    const hook = hookUrl(linkBasis(), token);
    const aufruf = zugang.art === "oci" ? ociAufruf(zugang, { hook })
      : idsAufruf(zugang, modus === "bestellen" ? { aktion: "WKS", hook, warenkorb: idsWarenkorbXml(mitNummer) } : { aktion: "WKE", hook });
    shopOeffnen(aufruf);
    setWarten(true);
    abbruch.current?.abort();
    abbruch.current = new AbortController();
    try {
      const r = rueckgabeLesen(await rueckgabeAbholen(token, { signal: abbruch.current.signal }));
      setKorb({ ...r, lieferant: r.lieferant || zugang.name });
      setAuswahl(new Set(r.positionen.map((_, i) => i)));
      if (modus === "bestellen") onRueckgabe?.({ ...r, lieferant: zugang.name });
    } catch (e) { if (e.message !== "abgebrochen" && e.name !== "AbortError") setFehler(e.message); }
    setWarten(false);
  };

  const uebernehmen = () => {
    const gew = korb.positionen.filter((p, i) => auswahl.has(i) && p.preisNetto != null);
    onPreiseUebernehmen?.(gew.map(p => ({ artikelnummer: p.artikelnummer, bezeichnung: p.bezeichnung, einheit: p.einheit, preis: p.preisNetto, preisart: "netto", ean: p.ean })), zugang.name);
  };

  const summe = useMemo(() => korb?.positionen.reduce((s, p) => s + (p.preisNetto || 0) * (p.menge || 0), 0) || 0, [korb]);

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Großhandel" onClick={e => e.target === e.currentTarget && onSchliessen()}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.4)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ background: "var(--bg, var(--surface))", color: "var(--text)", borderRadius: 14, width: "min(900px, 100%)", maxHeight: "90vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", padding: "16px 20px", borderBottom: "1px solid var(--border)" }}>
          <div style={{ fontSize: 16, fontWeight: 500, flex: 1 }}>{modus === "bestellen" ? "Beim Großhandel anfragen und bestellen" : "Preise aus dem Großhandels-Shop"}</div>
          <button onClick={onSchliessen} aria-label="Schließen" style={{ ...knopf(), border: "none", background: "none" }}><X size={18} strokeWidth={1.5} /></button>
        </div>
        <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 16, overflow: "auto" }}>
          {fehler && <div role="alert" style={{ color: "var(--red)", fontSize: 14 }}>{fehler}</div>}

          {!bearbeiten && <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            {zugaenge.length > 0 && <select style={{ ...feld, width: "auto", minWidth: 220 }} value={wahl ?? ""} onChange={e => setWahl(Number(e.target.value))} aria-label="Händler">
              {zugaenge.map(z => <option key={z.id} value={z.id}>{z.name} · {z.art === "oci" ? "OCI" : "IDS-Connect"}</option>)}</select>}
            {zugang && <button style={knopf()} onClick={() => setBearbeiten({ ...zugang })}>Zugang bearbeiten</button>}
            <button style={knopf(!zugaenge.length)} onClick={() => setBearbeiten({ ...LEER })}><Plus size={16} strokeWidth={1.5} /> Händler anlegen</button>
          </div>}

          {bearbeiten && <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <label style={{ fontSize: 13, color: "var(--text2)" }}>Name<input style={{ ...feld, marginTop: 4 }} value={bearbeiten.name} onChange={e => setBearbeiten({ ...bearbeiten, name: e.target.value })} placeholder="z. B. Dachfachhandel Muster" /></label>
            <label style={{ fontSize: 13, color: "var(--text2)" }}>Schnittstelle<select style={{ ...feld, marginTop: 4 }} value={bearbeiten.art} onChange={e => setBearbeiten({ ...bearbeiten, art: e.target.value })}><option value="ids">IDS-Connect</option><option value="oci">OCI</option></select></label>
            <label style={{ fontSize: 13, color: "var(--text2)", gridColumn: "1 / -1" }}>Shop-Adresse für die Schnittstelle (vom Händler)<input style={{ ...feld, marginTop: 4 }} value={bearbeiten.url} onChange={e => setBearbeiten({ ...bearbeiten, url: e.target.value })} placeholder="https://shop.haendler.de/ids" /></label>
            <label style={{ fontSize: 13, color: "var(--text2)" }}>Kundennummer<input style={{ ...feld, marginTop: 4, ...zahl }} value={bearbeiten.kundennummer} onChange={e => setBearbeiten({ ...bearbeiten, kundennummer: e.target.value })} /></label>
            <label style={{ fontSize: 13, color: "var(--text2)" }}>Benutzer oder E-Mail<input style={{ ...feld, marginTop: 4 }} value={bearbeiten.benutzer} onChange={e => setBearbeiten({ ...bearbeiten, benutzer: e.target.value })} autoComplete="off" /></label>
            <label style={{ fontSize: 13, color: "var(--text2)" }}>Passwort (optional)<input type="password" style={{ ...feld, marginTop: 4 }} value={bearbeiten.passwort} onChange={e => setBearbeiten({ ...bearbeiten, passwort: e.target.value })} autoComplete="new-password" /></label>
            <div style={{ fontSize: 12, color: "var(--muted)", alignSelf: "end" }}>Zugänge bleiben nur auf diesem Gerät gespeichert. Ohne Passwort meldest du dich im Shop selbst an.</div>
            <div style={{ gridColumn: "1 / -1", display: "flex", gap: 8 }}>
              <button style={knopf(true)} onClick={zugangSichern}>Speichern</button>
              <button style={knopf()} onClick={() => { setBearbeiten(null); setFehler(""); }}>Abbrechen</button>
              {bearbeiten.id && <button style={{ ...knopf(), marginLeft: "auto", color: "var(--red)" }} onClick={() => { speichern(zugaenge.filter(z => z.id !== bearbeiten.id)); setWahl(null); setBearbeiten(null); }}><Trash2 size={16} strokeWidth={1.5} /> Entfernen</button>}
            </div>
          </div>}

          {!bearbeiten && zugang && !korb && <>
            {modus === "bestellen" && <div style={{ fontSize: 14 }}>
              {mitNummer.length} {mitNummer.length === 1 ? "Position geht" : "Positionen gehen"} mit Artikelnummer an den Shop.
              {ohneNummer.length > 0 && <div style={{ fontSize: 13, color: "var(--text2)", marginTop: 4 }}>Ohne Artikelnummer (im Shop selbst suchen): {ohneNummer.map(p => p.bezeichnung).join(", ")}</div>}
            </div>}
            <div style={{ fontSize: 13, color: "var(--text2)" }}>{modus === "bestellen"
              ? "Der Shop öffnet sich in einem neuen Fenster mit dem Warenkorb. Dort siehst du deine Preise und bestellst. Mit „Warenkorb übertragen“ kommen die Preise zurück in die Vergabe."
              : "Der Shop öffnet sich in einem neuen Fenster. Lege die Artikel in den Warenkorb und klicke dort auf „Warenkorb übertragen“ (IDS) bzw. „An Einkauf übergeben“ (OCI)."}</div>
            <div><button style={knopf(true)} disabled={warten || (modus === "bestellen" && !mitNummer.length && zugang.art === "ids")} onClick={oeffnen}><ExternalLink size={16} strokeWidth={1.5} /> {warten ? "Warte auf den Warenkorb …" : "Shop öffnen"}</button>
              {warten && <button style={{ ...knopf(), marginLeft: 8, border: "none" }} onClick={() => { abbruch.current?.abort(); setWarten(false); }}>Abbrechen</button>}</div>
          </>}

          {korb && <>
            <div style={{ fontSize: 14 }}>{korb.positionen.length} Artikel von {korb.lieferant} ({korb.format}) · Summe netto <span style={zahl}>{eur(summe)}</span> €</div>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
              <thead><tr style={{ color: "var(--text2)", fontSize: 13, textAlign: "left" }}>{modus === "preise" && <th style={{ width: 32 }}></th>}<th>Artikel</th><th>Bezeichnung</th><th style={{ textAlign: "right" }}>Menge</th><th style={{ textAlign: "right" }}>Netto je Einheit</th></tr></thead>
              <tbody>{korb.positionen.map((p, i) => (
                <tr key={i} style={{ borderTop: "1px solid var(--border)" }}>
                  {modus === "preise" && <td><input type="checkbox" aria-label={`${p.artikelnummer || p.bezeichnung} übernehmen`} checked={auswahl.has(i)} disabled={p.preisNetto == null} onChange={e => setAuswahl(s => { const n = new Set(s); e.target.checked ? n.add(i) : n.delete(i); return n; })} /></td>}
                  <td style={{ ...zahl, color: "var(--text2)", padding: "8px 8px 8px 0", whiteSpace: "nowrap" }}>{p.artikelnummer}</td>
                  <td style={{ padding: "8px 8px 8px 0" }}>{p.bezeichnung}</td>
                  <td style={{ ...zahl, textAlign: "right", whiteSpace: "nowrap" }}>{p.menge} {p.einheit}</td>
                  <td style={{ ...zahl, textAlign: "right" }}>{eur(p.preisNetto)}</td>
                </tr>))}</tbody>
            </table>
          </>}
        </div>
        {korb && <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", padding: "12px 20px", borderTop: "1px solid var(--border)" }}>
          <button style={knopf()} onClick={() => setKorb(null)}>Shop erneut öffnen</button>
          {modus === "preise" ? <button style={{ ...knopf(true), opacity: auswahl.size ? 1 : 0.5 }} disabled={!auswahl.size} onClick={() => { uebernehmen(); onSchliessen(); }}>{auswahl.size} Preise übernehmen</button>
            : <button style={knopf(true)} onClick={onSchliessen}>Fertig</button>}
        </div>}
      </div>
    </div>, document.body);
}
