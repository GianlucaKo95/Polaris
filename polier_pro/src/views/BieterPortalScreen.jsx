// Öffentliche Seite für Nachunternehmer und Lieferanten: Angebot ohne Konto
// abgeben. Erreicht über ?bieter=<token> (App.jsx). Daten kommen nur über
// kalk_bieterportal_daten (ohne Budget und interne Felder); Logik in
// lib/kalk/bieterportal.js.
import { useEffect, useMemo, useRef, useState } from "react";
import { sbBieterportalDaten, sbBieterportalAbgeben } from "../lib/supabase.js";
import { leereAbgabe, abgabePruefen, abgabeBereinigen, gaebPreiseLesen, portalX83, demoPortalDaten, demoPortalAbgeben } from "../lib/kalk/bieterportal.js";

const eur = n => (Number(n) || 0).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
const mng = n => (Number(n) || 0).toLocaleString("de-DE", { maximumFractionDigits: 3 });
const datumDe = s => (s ? new Date(String(s).length <= 10 ? `${s}T12:00:00` : s).toLocaleDateString("de-DE") : "–");
const zeitDe = s => (s ? new Date(s).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }) : "");
const zahl = { fontFamily: "var(--font-zahl)", fontVariantNumeric: "tabular-nums" };
const feld = { boxSizing: "border-box", width: "100%", height: 40, padding: "0 12px", background: "var(--surface)", color: "var(--text)",
  border: "1px solid var(--border2)", borderRadius: 8, fontFamily: "inherit", fontSize: 15 };
const knopf = (haupt = false) => ({ height: 40, padding: "0 18px", borderRadius: 8, fontFamily: "inherit", fontSize: 15, cursor: "pointer",
  fontWeight: haupt ? 500 : 400, border: haupt ? "none" : "1px solid var(--border2)",
  background: haupt ? "var(--text)" : "var(--surface)", color: haupt ? "var(--surface)" : "var(--text)" });
const th = { textAlign: "left", fontWeight: 400, color: "var(--text2)", fontSize: 13, padding: "8px", borderBottom: "1px solid var(--border2)", position: "sticky", top: 0, background: "var(--bg)" };
const td = { padding: "8px", borderBottom: "1px solid var(--border)", verticalAlign: "top" };
const lies = t => { const n = Number(String(t).trim().replace(/\./g, "").replace(",", ".")); return String(t).trim() === "" || !Number.isFinite(n) ? null : n; };
const alsText = n => (n == null ? "" : String(n).replace(".", ","));

export function BieterPortalScreen({ token }) {
  const [daten, setDaten] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [demo, setDemo] = useState(false);
  const [a, setA] = useState(leereAbgabe());
  const [eingabe, setEingabe] = useState({});        // key → Text im Feld
  const [offenLang, setOffenLang] = useState(null);
  const [pruefen, setPruefen] = useState(false);
  const [senden, setSenden] = useState(false);
  const [meldung, setMeldung] = useState(null);
  const [gesendet, setGesendet] = useState(null);
  const datei = useRef(null);

  useEffect(() => {
    const ueber = d => {
      setDaten(d);
      if (d.abgabe) { setA({ ...leereAbgabe(), ...d.abgabe }); setEingabe(Object.fromEntries(Object.entries(d.abgabe.preise || {}).map(([k, p]) => [k, alsText(p)]))); }
      if (d.abgegeben_am) setGesendet(d.abgegeben_am);
    };
    const lokal = typeof localStorage !== "undefined" ? demoPortalDaten(token) : null;
    if (lokal) { setDemo(true); ueber(lokal); return; }
    sbBieterportalDaten(token).then(d => (d ? ueber(d) : setFehler("ungültig"))).catch(e => setFehler(e.message));
  }, [token]);

  const zeilen = daten?.zeilen || [];
  const pruefung = useMemo(() => abgabePruefen(zeilen, a), [zeilen, a]);

  const rahmen = inhalt => (
    <div style={{ minHeight: "100dvh", background: "var(--bg)", color: "var(--text)" }}>
      <div style={{ maxWidth: 1040, margin: "0 auto", padding: "32px 24px 64px", boxSizing: "border-box" }}>{inhalt}</div>
    </div>
  );
  if (!daten && !fehler) return rahmen(<div style={{ color: "var(--text2)" }}>Anfrage wird geladen</div>);
  if (!daten) return rahmen(
    <div style={{ paddingTop: "15vh" }}>
      <h1 style={{ fontSize: 22, fontWeight: 500, margin: "0 0 8px" }}>Link nicht gültig</h1>
      <p style={{ color: "var(--text2)", margin: 0, lineHeight: 1.5 }}>Der Link stimmt nicht oder wurde zurückgezogen. Bitte beim Auftraggeber einen neuen Link anfordern.</p>
    </div>
  );

  const { firma, projekt, vergabe, bieter, offen } = daten;
  const setPreis = (key, text) => {
    setEingabe(e => ({ ...e, [key]: text }));
    const n = lies(text);
    setA(x => { const preise = { ...x.preise }; if (n == null || n < 0) delete preise[key]; else preise[key] = n; return { ...x, preise }; });
  };
  const gaeb = async f => {
    setMeldung(null);
    try {
      const r = await gaebPreiseLesen(f, zeilen);
      setA(x => ({ ...x, preise: { ...x.preise, ...r.preise }, hinweise: { ...x.hinweise, ...r.hinweise } }));
      setEingabe(e => ({ ...e, ...Object.fromEntries(Object.entries(r.preise).map(([k, p]) => [k, alsText(p)])) }));
      setMeldung({ ok: true, text: `${r.zugeordnet} Preise aus ${f.name} übernommen${r.nichtZugeordnet ? `, ${r.nichtZugeordnet} Positionen der Datei passten nicht` : ""}. Bitte prüfen und absenden.` });
    } catch (e) { setMeldung({ text: e.message }); }
    finally { if (datei.current) datei.current.value = ""; }
  };
  const x83 = () => {
    const blob = new Blob([portalX83(daten)], { type: "application/xml" });
    const url = URL.createObjectURL(blob);
    Object.assign(document.createElement("a"), { href: url, download: `${(vergabe.titel || "LV").replace(/[^\w.-]+/g, "_")}.X83` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const absenden = async (absage = false) => {
    setMeldung(null);
    const sauber = abgabeBereinigen(zeilen, { ...a, absage });
    if (!absage && !Object.keys(sauber.preise).length) { setMeldung({ text: "Bitte mindestens einen Preis eintragen oder eine GAEB-Datei hochladen." }); return; }
    setSenden(true);
    try {
      const am = demo ? demoPortalAbgeben(token, sauber) : await sbBieterportalAbgeben(token, sauber);
      setGesendet(am); setA({ ...leereAbgabe(), ...sauber }); setPruefen(false);
      setMeldung({ ok: true, text: absage ? "Ihre Absage ist angekommen. Danke für die Rückmeldung." : `Ihr Angebot ist angekommen (${zeitDe(am)}). ${vergabe.frist ? `Bis ${datumDe(vergabe.frist)} können Sie es noch ändern.` : "Sie können es bis zur Vergabe noch ändern."}` });
    } catch (e) { setMeldung({ text: e.message }); }
    finally { setSenden(false); }
  };

  return rahmen(<>
    <div style={{ color: "var(--text2)", fontSize: 14 }}>{firma?.name}{demo ? " · Demo" : ""}</div>
    <h1 style={{ fontSize: 26, fontWeight: 500, margin: "4px 0 0", letterSpacing: "-0.01em" }}>Angebotsanfrage {vergabe.titel}</h1>
    <dl style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 16, margin: "24px 0 0", padding: "16px 0", borderTop: "1px solid var(--border)", borderBottom: "1px solid var(--border)" }}>
      {[["Bauvorhaben", [projekt?.name, projekt?.ort].filter(Boolean).join(", ") || "–"], ["Bieter", bieter?.name || "–"],
        ["Angebotsfrist", datumDe(vergabe.frist)], ["Ihr Angebot", gesendet ? `abgegeben ${zeitDe(gesendet)}` : "noch nicht abgegeben"]].map(([k, v]) => (
        <div key={k}><dt style={{ fontSize: 13, color: "var(--text2)" }}>{k}</dt><dd style={{ margin: "2px 0 0" }}>{v}</dd></div>
      ))}
    </dl>

    {!offen && <p role="status" style={{ marginTop: 16, padding: 16, background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 8 }}>
      {bieter?.status === "abgesagt" ? "Sie haben abgesagt." : "Die Anfrage ist abgeschlossen oder die Frist ist abgelaufen. Änderungen sind nicht mehr möglich."}</p>}

    {offen && <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginTop: 20 }}>
      <button style={knopf()} onClick={x83}>LV als GAEB X83</button>
      <button style={knopf()} onClick={() => datei.current?.click()}>GAEB-Datei mit Preisen hochladen</button>
      <input ref={datei} type="file" hidden accept=".x84,.x86,.d84,.d86,.p84" onChange={e => e.target.files?.[0] && gaeb(e.target.files[0])} />
      <span style={{ fontSize: 13, color: "var(--text2)" }}>oder die Einheitspreise unten eintragen</span>
    </div>}
    {meldung && <div role={meldung.ok ? "status" : "alert"} style={{ marginTop: 12, fontSize: 14, color: meldung.ok ? "var(--green)" : "var(--red)" }}>{meldung.text}</div>}

    <div style={{ overflowX: "auto", marginTop: 16 }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
        <thead><tr>
          <th style={{ ...th, width: 80 }}>OZ</th><th style={th}>Leistung</th><th style={{ ...th, textAlign: "right" }}>Menge</th><th style={th}>Einh.</th>
          <th style={{ ...th, textAlign: "right", width: 130 }}>EP netto</th><th style={{ ...th, textAlign: "right", width: 120 }}>GP netto</th>
        </tr></thead>
        <tbody>{zeilen.map(z => {
          const p = a.preise[z.key];
          return (
            <tr key={z.key}>
              <td style={{ ...td, ...zahl, color: "var(--text2)" }}>{z.oz}</td>
              <td style={td}>
                <div>{z.kurztext}{z.inSumme === false && <span style={{ color: "var(--text2)", fontSize: 12 }}> · Bedarfsposition, nur EP</span>}</div>
                {z.langtext && <button onClick={() => setOffenLang(offenLang === z.key ? null : z.key)} style={{ border: 0, background: "none", padding: 0, color: "var(--text2)", fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>
                  {offenLang === z.key ? "Langtext ausblenden" : "Langtext"}</button>}
                {offenLang === z.key && <div style={{ fontSize: 13, color: "var(--text2)", whiteSpace: "pre-wrap", lineHeight: 1.45, marginTop: 4 }}>{z.langtext}</div>}
                {offen && (a.hinweise[z.key] != null || pruefen && p == null) && <input value={a.hinweise[z.key] || ""} aria-label={`Hinweis ${z.oz}`}
                  onChange={e => setA(x => ({ ...x, hinweise: { ...x.hinweise, [z.key]: e.target.value } }))} placeholder="Hinweis, z. B. enthalten in Pos. …"
                  style={{ ...feld, height: 32, fontSize: 13, marginTop: 6 }} />}
              </td>
              <td style={{ ...td, ...zahl, textAlign: "right", whiteSpace: "nowrap" }}>{mng(z.menge)}</td>
              <td style={td}>{z.einheit}</td>
              <td style={{ ...td, textAlign: "right" }}>
                {offen ? <input value={eingabe[z.key] ?? ""} onChange={e => setPreis(z.key, e.target.value)} inputMode="decimal" aria-label={`EP ${z.oz}`}
                  style={{ ...feld, ...zahl, height: 34, width: 118, textAlign: "right", borderColor: pruefen && p == null && z.inSumme !== false ? "var(--red)" : undefined }} />
                  : <span style={zahl}>{p != null ? eur(p) : "–"}</span>}
              </td>
              <td style={{ ...td, ...zahl, textAlign: "right", whiteSpace: "nowrap", color: z.inSumme === false ? "var(--text2)" : undefined }}>{p != null ? eur(Math.round(p * z.menge * 100) / 100) : ""}</td>
            </tr>);
        })}</tbody>
      </table>
    </div>

    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 24, marginTop: 24 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", gap: 12 }}>
          {[["nachlass", "Nachlass %"], ["skonto", "Skonto % (14 Tage)"]].map(([k, l]) => <label key={k} style={{ flex: 1, fontSize: 13, color: "var(--text2)" }}>{l}
            <input value={alsText(a[k])} disabled={!offen} inputMode="decimal" onChange={e => setA(x => ({ ...x, [k]: lies(e.target.value) ?? 0 }))} style={{ ...feld, ...zahl, marginTop: 4 }} /></label>)}
        </div>
        <label style={{ fontSize: 13, color: "var(--text2)" }}>Vorbehalte und Bedingungen (eine pro Zeile)
          <textarea value={a.vorbehalte} disabled={!offen} rows={3} onChange={e => setA(x => ({ ...x, vorbehalte: e.target.value }))} style={{ ...feld, height: "auto", padding: "8px 12px", marginTop: 4, resize: "vertical" }} /></label>
        <label style={{ fontSize: 13, color: "var(--text2)" }}>Bemerkung, Nebenangebot
          <textarea value={a.bemerkung} disabled={!offen} rows={2} onChange={e => setA(x => ({ ...x, bemerkung: e.target.value }))} style={{ ...feld, height: "auto", padding: "8px 12px", marginTop: 4, resize: "vertical" }} /></label>
        <div style={{ display: "flex", gap: 12 }}>
          <label style={{ flex: 1, fontSize: 13, color: "var(--text2)" }}>Ansprechpartner<input value={a.ansprechpartner} disabled={!offen} onChange={e => setA(x => ({ ...x, ansprechpartner: e.target.value }))} autoComplete="name" style={{ ...feld, marginTop: 4 }} /></label>
          <label style={{ flex: 1, fontSize: 13, color: "var(--text2)" }}>Telefon<input value={a.telefon} disabled={!offen} onChange={e => setA(x => ({ ...x, telefon: e.target.value }))} autoComplete="tel" style={{ ...feld, marginTop: 4 }} /></label>
        </div>
      </div>
      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 20, alignSelf: "start" }}>
        <table style={{ width: "100%", fontSize: 14, borderCollapse: "collapse" }}><tbody>
          <tr><td style={{ padding: "3px 0", color: "var(--text2)" }}>Summe netto</td><td style={{ ...zahl, textAlign: "right" }}>{eur(pruefung.brutto)}</td></tr>
          {pruefung.nachlass > 0 && <tr><td style={{ padding: "3px 0", color: "var(--text2)" }}>Nachlass {alsText(a.nachlass)} %</td><td style={{ ...zahl, textAlign: "right" }}>−{eur(pruefung.nachlass)}</td></tr>}
          <tr style={{ borderTop: "1px solid var(--border2)" }}><td style={{ padding: "8px 0 0", fontWeight: 500 }}>Angebotssumme netto</td><td style={{ ...zahl, textAlign: "right", fontWeight: 500, fontSize: 18, paddingTop: 8 }}>{eur(pruefung.netto)}</td></tr>
          <tr><td colSpan={2} style={{ fontSize: 12, color: "var(--text2)", paddingTop: 4 }}>{zeilen.filter(z => z.inSumme !== false && a.preise[z.key] != null).length} von {zeilen.filter(z => z.inSumme !== false).length} Positionen mit Preis · zzgl. USt.</td></tr>
        </tbody></table>
        {offen && pruefen && <div style={{ marginTop: 12, fontSize: 14 }}>
          {pruefung.warnungen.length ? pruefung.warnungen.map(w => <p key={w} style={{ margin: "0 0 8px", color: "var(--red)", lineHeight: 1.45 }}>{w}</p>)
            : <p style={{ margin: "0 0 8px", color: "var(--green)" }}>Alle Positionen haben einen Preis.</p>}
        </div>}
        {offen && <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 16 }}>
          {!pruefen ? <button style={knopf(true)} onClick={() => setPruefen(true)} disabled={pruefung.leer}>Angebot prüfen</button>
            : <button style={knopf(true)} onClick={() => absenden(false)} disabled={senden}>{senden ? "Wird gesendet" : gesendet ? "Änderung absenden" : "Verbindlich absenden"}</button>}
          {pruefen && <button style={knopf()} onClick={() => setPruefen(false)}>Weiter bearbeiten</button>}
          {!pruefen && <button style={knopf()} onClick={() => { if (window.confirm("Möchten Sie für diese Anfrage absagen?")) absenden(true); }} disabled={senden}>Absagen</button>}
        </div>}
      </div>
    </div>
    <p style={{ fontSize: 12, color: "var(--text2)", marginTop: 32, lineHeight: 1.5 }}>Ihr Angebot geht nur an {firma?.name || "den Auftraggeber"}. Maßgebend ist der Einheitspreis; Gesamtbeträge werden aus Menge × Einheitspreis berechnet.</p>
  </>);
}
