// Bestellung bis Rechnungsprüfung (2.30): Bestellungen beim Lieferanten,
// Lieferungen mit Lieferschein, Drei-Wege-Abgleich der Rechnung, Übergabe an
// die Finanzen. Logik in lib/kalk/bestellung.js.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Trash2, Printer, Mail, Truck, FileText, Check, X, Upload, Paperclip, Ban, Send } from "lucide-react";
import { Knopf, Feld, Dialog, Meldung, Leer, euro, menge as mengeFmt, datum, zahlLesen } from "./ui.jsx";
import { useStammdaten } from "./stammdaten.js";
import {
  BESTELL_STATUS, neueBestellung, neuePosition, bestellungAusVergabe, summen, geliefert, offeneMengen, status as statusVon, ueberfaellig,
  neueLieferung, berechnet, rechnungAusLieferungen, rechnungAusERechnung, rechnungPruefen, rechnungFreigeben, eingangsrechnungAus,
  uebersicht, bestellNr, bestellungHtml, bestellText, pruefText, epNetto, BESTELL_KOSTENARTEN,
} from "../lib/kalk/bestellung.js";

const STATUS_FARBE = { entwurf: "var(--muted)", bestellt: "var(--akzent, #b45309)", teilgeliefert: "var(--akzent, #b45309)", geliefert: "var(--text2)", abgerechnet: "var(--green)", storniert: "var(--muted)" };
const heute = () => new Date().toLocaleDateString("sv-SE");
const mailto = (an, { betreff, text }) => `mailto:${encodeURIComponent(an || "")}?subject=${encodeURIComponent(betreff)}&body=${encodeURIComponent(text)}`;
const dateiName = s => String(s || "").replace(/[^\wäöüÄÖÜß-]+/g, "_").slice(0, 40);

export function BestellungenBereich({ speicher, projekt, darf, onFehler }) {
  const sd = useStammdaten();
  const firma = sd.eigeneFirma || {};
  const [liste, setListe] = useState(null);
  const [vergaben, setVergaben] = useState([]);
  const [aktivId, setAktivId] = useState(null);
  const [neu, setNeu] = useState(false);
  const timer = useRef({});
  const fehler = useCallback(e => onFehler(e.nutzerText || e.message), [onFehler]);

  const laden = useCallback(async () => {
    try {
      const [b, v] = await Promise.all([speicher.bestellungenLaden(projekt.id), speicher.vergabenLaden(projekt.id).catch(() => [])]);
      setListe(b); setVergaben(v);
      setAktivId(id => id && b.some(x => x.id === id) ? id : b[0]?.id || null);
    } catch (e) { fehler(e); setListe([]); }
  }, [speicher, projekt.id, fehler]);
  useEffect(() => { laden(); }, [laden]);

  // Speichern: Felder verzögert, Aktionen sofort; der Server prüft Freigaben
  const speichern = useCallback(async (b, { sofort = false } = {}) => {
    setListe(l => l.map(x => (x.id === b.id ? b : x)));
    clearTimeout(timer.current[b.id]);
    const los = async () => {
      try { const g = await speicher.bestellungSpeichern(projekt.id, b); setListe(l => l.map(x => (x.id === g.id ? { ...g } : x))); }
      catch (e) { fehler(e); laden(); }
    };
    if (sofort) await los(); else timer.current[b.id] = setTimeout(los, 600);
  }, [speicher, projekt.id, fehler, laden]);

  const anlegen = async b => {
    try {
      const g = await speicher.bestellungSpeichern(projekt.id, { ...b, lieferadresse: b.lieferadresse || [projekt.name, projekt.ort].filter(Boolean).join(", ") });
      setListe(l => [...l, g]); setAktivId(g.id); setNeu(false);
    } catch (e) { fehler(e); }
  };
  const loeschen = async b => {
    if (!window.confirm("Den Entwurf löschen?")) return;
    try { await speicher.bestellungLoeschen(b.id); setListe(l => l.filter(x => x.id !== b.id)); setAktivId(null); } catch (e) { fehler(e); }
  };

  if (!liste) return <div style={{ padding: 24, color: "var(--text2)" }}>Lädt …</div>;
  const ue = uebersicht(liste, heute());
  const aktiv = liste.find(b => b.id === aktivId) || null;
  const offeneVergaben = vergaben.filter(v => v.status === "vergeben" && !liste.some(b => b.vergabe_id === v.id && !b.storniert));

  return (
    <div style={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: "280px 1fr" }}>
      <aside style={{ borderRight: "1px solid var(--border)", display: "flex", flexDirection: "column", minHeight: 0, background: "var(--surface)" }}>
        <div style={{ padding: 16, borderBottom: "1px solid var(--border)", display: "grid", gap: 4, fontSize: 13 }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--text2)" }}>Offen bestellt</span><span className="kb-zahl">{euro(ue.offenBestellt)}</span></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--text2)" }}>Lieferung überfällig</span>
            <span className="kb-zahl" style={{ color: ue.ueberfaellig ? "var(--red)" : undefined }}>{ue.ueberfaellig}</span></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--text2)" }}>Rechnungen zu prüfen</span>
            <span className="kb-zahl" style={{ color: ue.zuPruefen ? "var(--text)" : undefined, fontWeight: ue.zuPruefen ? 500 : 400 }}>{ue.zuPruefen}</span></div>
          <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: "var(--text2)" }}>Durch Prüfung gekürzt</span><span className="kb-zahl">{euro(ue.gekuerzt)}</span></div>
        </div>
        <div style={{ flex: 1, overflowY: "auto", padding: 8 }}>
          {liste.map(b => {
            const st = statusVon(b), spaet = ueberfaellig(b);
            const offen = (b.rechnungen || []).filter(r => r.status === "offen").length;
            return (
              <button key={b.id} onClick={() => setAktivId(b.id)} className="vg-paket" aria-current={b.id === aktivId}>
                <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 4, background: spaet ? "var(--red)" : STATUS_FARBE[st], flex: "none" }} />
                  <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{b.lieferant?.name || "Lieferant fehlt"}</span>
                  <span className="kb-zahl" style={{ color: "var(--muted)", fontSize: 12 }}>{bestellNr(b)}</span>
                </span>
                <span style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: spaet ? "var(--red)" : "var(--text2)", paddingLeft: 16 }}>
                  <span>{spaet ? "Lieferung überfällig" : offen ? `${offen} Rechnung${offen > 1 ? "en" : ""} prüfen` : BESTELL_STATUS[st]}</span>
                  <span className="kb-zahl">{euro(summen(b).netto)}</span>
                </span>
              </button>
            );
          })}
          {!liste.length && <div style={{ color: "var(--muted)", fontSize: 13, padding: 8 }}>Noch keine Bestellungen.</div>}
        </div>
        {darf && <div style={{ padding: 12, borderTop: "1px solid var(--border)" }}><Knopf Icon={Plus} onClick={() => setNeu(true)} style={{ width: "100%" }}>Neue Bestellung</Knopf></div>}
      </aside>
      <main style={{ minWidth: 0, minHeight: 0, overflow: "auto" }}>
        {aktiv
          ? <BestellungDetail key={aktiv.id} b={aktiv} alle={liste} darf={darf} speicher={speicher} projekt={projekt} firma={firma}
              onAendern={speichern} onLoeschen={() => loeschen(aktiv)} onFehler={fehler} />
          : <div style={{ padding: 24 }}><Leer titel="Bestellungen" text="Material bei Lieferanten bestellen, Lieferungen mit Lieferschein erfassen und jede Rechnung gegen Bestellung und Lieferung prüfen, bevor sie in die Finanzen geht.">
              {darf && <Knopf haupt Icon={Plus} onClick={() => setNeu(true)}>Erste Bestellung anlegen</Knopf>}</Leer></div>}
      </main>
      {neu && <NeuDialog vergaben={offeneVergaben} onAnlegen={anlegen} onSchliessen={() => setNeu(false)} onFehler={fehler} />}
    </div>
  );
}

function NeuDialog({ vergaben, onAnlegen, onSchliessen, onFehler }) {
  const [quelle, setQuelle] = useState(vergaben[0]?.id || "frei");
  const [name, setName] = useState("");
  const anlegen = () => {
    try {
      if (quelle === "frei") return onAnlegen(neueBestellung({ lieferant: { name: name.trim(), email: "" }, positionen: [neuePosition()] }));
      onAnlegen(bestellungAusVergabe(vergaben.find(v => v.id === quelle)));
    } catch (e) { onFehler(e); }
  };
  return (
    <Dialog titel="Neue Bestellung" onSchliessen={onSchliessen}
      fuss={<><Knopf leise onClick={onSchliessen}>Abbrechen</Knopf><Knopf haupt disabled={quelle === "frei" && !name.trim()} onClick={anlegen}>Anlegen</Knopf></>}>
      <Feld label="Grundlage">
        <select className="kb-eingabe" value={quelle} onChange={e => setQuelle(e.target.value)}>
          {vergaben.map(v => { const b = (v.bieter || []).find(x => x.id === v.vergeben_an); return <option key={v.id} value={v.id}>Vergabe {v.titel || "ohne Titel"} · {b?.name || ""}</option>; })}
          <option value="frei">Freie Bestellung</option>
        </select>
      </Feld>
      {quelle === "frei"
        ? <Feld label="Lieferant"><input className="kb-eingabe" value={name} onChange={e => setName(e.target.value)} placeholder="z. B. Baustoffhandel Nord" /></Feld>
        : <p style={{ margin: 0, fontSize: 13, color: "var(--text2)" }}>Positionen, Mengen und Preise kommen aus dem vergebenen Angebot, ebenso Nachlass und Skonto.</p>}
      {!vergaben.length && <p style={{ margin: 0, fontSize: 13, color: "var(--muted)" }}>Vergebene Lieferanten- oder Nachunternehmer-Pakete ohne Bestellung erscheinen hier als Grundlage.</p>}
    </Dialog>
  );
}

// ── Eine Bestellung ───────────────────────────────────────────────────────
function BestellungDetail({ b, alle, darf, speicher, projekt, firma, onAendern, onLoeschen, onFehler }) {
  const [lieferung, setLieferung] = useState(null);
  const [rechnung, setRechnung] = useState(null);      // { r, neu }
  const eRechnung = useRef(null);
  const st = statusVon(b);
  const bestellt = !!b.bestellt_am;
  const gesperrtPos = bestellt && (b.rechnungen || []).length > 0;
  const s = summen(b);
  const g = geliefert(b), be = berechnet(b);
  const setze = felder => onAendern({ ...b, ...felder });
  const setPos = (key, felder) => setze({ positionen: b.positionen.map(p => (p.key === key ? { ...p, ...felder } : p)) });

  const bestellen = async () => {
    if (!b.lieferant?.name?.trim()) return onFehler(new Error("Bitte den Lieferanten angeben."));
    if (!b.positionen.some(p => Number(p.menge) > 0)) return onFehler(new Error("Die Bestellung hat keine Mengen."));
    const nummer = b.nummer || Math.max(0, ...alle.map(x => x.nummer || 0)) + 1;
    await onAendern({ ...b, nummer, bestellt_am: heute() }, { sofort: true });
  };
  const drucken = async () => {
    try { const { druckePDF } = await import("../lib/pdf.jsx"); await druckePDF(bestellungHtml(b, { projekt, firma }), `Bestellung_${bestellNr(b)}_${dateiName(b.lieferant?.name)}.pdf`); }
    catch (e) { onFehler(e); }
  };
  const belegOeffnen = async pfad => { try { const u = await speicher.belegUrl(pfad); if (u) window.open(u, "_blank", "noopener"); } catch (e) { onFehler(e); } };
  const eRechnungLaden = async f => {
    try {
      const { eRechnungAusDatei } = await import("../lib/eRechnungLesen.js");
      const e = await eRechnungAusDatei(f);
      setRechnung({ r: rechnungAusERechnung(b, e), neu: true, datei: f });
    } catch (e) { onFehler(new Error(`${f.name}: ${e.message || "keine E-Rechnung (XRechnung oder ZUGFeRD) erkannt"}`)); }
    finally { if (eRechnung.current) eRechnung.current.value = ""; }
  };

  return (
    <div style={{ padding: 24, display: "flex", flexDirection: "column", gap: 20, maxWidth: 1240 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 500 }}>{bestellNr(b)} · {b.lieferant?.name || "Lieferant"}</h2>
        <span style={{ fontSize: 13, color: ueberfaellig(b) ? "var(--red)" : "var(--text2)" }}>{BESTELL_STATUS[st]}{ueberfaellig(b) ? ", Lieferung überfällig" : ""}{bestellt ? ` · bestellt am ${datum(b.bestellt_am)}` : ""}</span>
        <span style={{ flex: 1 }} />
        <Knopf klein leise Icon={Printer} onClick={drucken}>PDF</Knopf>
        {b.lieferant?.email && <a className="kb-knopf leise klein" href={mailto(b.lieferant.email, bestellText(b, { projekt, firma }))}><Mail size={16} strokeWidth={1.5} aria-hidden="true" /> E-Mail</a>}
        {darf && !bestellt && <Knopf klein haupt Icon={Send} onClick={bestellen}>Als bestellt markieren</Knopf>}
        {darf && !bestellt && <Knopf klein leise Icon={Trash2} onClick={onLoeschen}>Löschen</Knopf>}
        {darf && bestellt && !b.storniert && !(b.lieferungen || []).length && <Knopf klein leise Icon={Ban} onClick={() => window.confirm("Die Bestellung stornieren?") && onAendern({ ...b, storniert: true }, { sofort: true })}>Stornieren</Knopf>}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12 }}>
        <Feld label="Lieferant"><input className="kb-eingabe" disabled={!darf || bestellt} value={b.lieferant?.name || ""} onChange={e => setze({ lieferant: { ...b.lieferant, name: e.target.value } })} /></Feld>
        <Feld label="E-Mail"><input className="kb-eingabe" type="email" disabled={!darf} value={b.lieferant?.email || ""} onChange={e => setze({ lieferant: { ...b.lieferant, email: e.target.value } })} /></Feld>
        <Feld label="Liefertermin"><input className="kb-eingabe" type="date" disabled={!darf} value={b.liefertermin || ""} onChange={e => setze({ liefertermin: e.target.value || null })} /></Feld>
        <Feld label="Lieferanschrift"><input className="kb-eingabe" disabled={!darf} value={b.lieferadresse || ""} onChange={e => setze({ lieferadresse: e.target.value })} /></Feld>
      </div>

      <section>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 500, flex: 1 }}>Positionen</h3>
          {gesperrtPos && <span style={{ fontSize: 12.5, color: "var(--muted)" }}>Nach der ersten Rechnung fest; Änderungen als Nachbestellung</span>}
          {darf && !gesperrtPos && <Knopf klein leise Icon={Plus} onClick={() => setze({ positionen: [...b.positionen, neuePosition()] })}>Position</Knopf>}
        </div>
        <table className="kb-tabelle" style={{ width: "100%" }}>
          <thead><tr><th style={{ width: 120 }}>Artikel-Nr.</th><th>Bezeichnung</th><th className="r" style={{ width: 96 }}>Menge</th><th style={{ width: 70 }}>ME</th><th className="r" style={{ width: 100 }}>EP €</th>
            <th className="r" style={{ width: 110 }}>GP €</th><th style={{ width: 110 }}>Kostenart</th><th className="r" style={{ width: 96 }}>Geliefert</th><th className="r" style={{ width: 96 }} title="Anerkannt berechnete Menge, offene Rechnungen eingeschlossen">Abgerechnet</th>{darf && !gesperrtPos && <th style={{ width: 36 }} />}</tr></thead>
          <tbody>{b.positionen.map(p => {
            const geli = g.get(p.key) || 0, ber = be.get(p.key) || 0, offen = (Number(p.menge) || 0) - geli;
            const edit = darf && !gesperrtPos;
            return <tr key={p.key}>
              <td>{edit ? <input className="kb-eingabe kb-zahl" style={{ height: 30 }} value={p.artikelnummer || ""} aria-label="Artikelnummer" onChange={e => setPos(p.key, { artikelnummer: e.target.value })} /> : <span className="kb-zahl">{p.artikelnummer}</span>}</td>
              <td>{edit ? <input className="kb-eingabe" style={{ height: 30 }} value={p.text} aria-label="Bezeichnung" onChange={e => setPos(p.key, { text: e.target.value })} /> : p.text}</td>
              <td className="r">{edit ? <input className="kb-eingabe kb-zahl" style={{ height: 30, textAlign: "right" }} defaultValue={mengeFmt(p.menge)} aria-label={`Menge ${p.text}`}
                onBlur={e => { const n = zahlLesen(e.target.value); if (n != null) setPos(p.key, { menge: n }); }} /> : <span className="kb-zahl">{mengeFmt(p.menge)}</span>}</td>
              <td>{edit ? <input className="kb-eingabe" style={{ height: 30 }} value={p.einheit || ""} aria-label="Einheit" onChange={e => setPos(p.key, { einheit: e.target.value })} /> : p.einheit}</td>
              <td className="r">{edit ? <input className="kb-eingabe kb-zahl" style={{ height: 30, textAlign: "right" }} defaultValue={euro(p.ep).replace(/\s?€/, "")} aria-label={`EP ${p.text}`}
                onBlur={e => { const n = zahlLesen(e.target.value); if (n != null) setPos(p.key, { ep: n }); }} /> : <span className="kb-zahl">{euro(p.ep)}</span>}</td>
              <td className="r kb-zahl">{euro(Math.round((Number(p.menge) || 0) * (Number(p.ep) || 0) * 100) / 100)}</td>
              <td>{p.kostenart === "fremd" ? <span style={{ color: "var(--text2)" }}>Nachunternehmer</span> : edit
                ? <select className="kb-eingabe" style={{ height: 30 }} aria-label={`Kostenart ${p.text}`} value={p.kostenart || "material"}
                  onChange={e => setPos(p.key, { kostenart: e.target.value })}>{BESTELL_KOSTENARTEN.map(([w, l]) => <option key={w} value={w}>{l}</option>)}</select>
                : BESTELL_KOSTENARTEN.find(([w]) => w === (p.kostenart || "material"))?.[1]}</td>
              <td className="r kb-zahl" style={{ color: geli > (Number(p.menge) || 0) + 0.001 ? "var(--red)" : offen > 0.001 && bestellt ? "var(--text2)" : undefined }}>{bestellt ? mengeFmt(geli) : "–"}</td>
              <td className="r kb-zahl" style={{ color: ber > geli + 0.001 ? "var(--red)" : undefined }}>{bestellt ? mengeFmt(ber) : "–"}</td>
              {edit && <td><button className="kb-symbol" aria-label={`${p.text || "Position"} entfernen`} onClick={() => setze({ positionen: b.positionen.filter(x => x.key !== p.key) })}><Trash2 size={14} /></button></td>}
            </tr>;
          })}</tbody>
        </table>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 24, fontSize: 13, marginTop: 8, alignItems: "center" }}>
          <label style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--text2)" }}>Nachlass %
            <input className="kb-eingabe kb-zahl" style={{ width: 64, height: 28, textAlign: "right" }} disabled={!darf || gesperrtPos} defaultValue={String(b.nachlass || 0).replace(".", ",")}
              onBlur={e => { const n = zahlLesen(e.target.value); if (n != null) setze({ nachlass: n }); }} /></label>
          <label style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--text2)" }}>Skonto %
            <input className="kb-eingabe kb-zahl" style={{ width: 64, height: 28, textAlign: "right" }} disabled={!darf} defaultValue={String(b.skonto || 0).replace(".", ",")}
              onBlur={e => { const n = zahlLesen(e.target.value); if (n != null) setze({ skonto: n }); }} /></label>
          <span>Bestellwert netto <b className="kb-zahl" style={{ fontWeight: 500 }}>{euro(s.netto)}</b></span>
        </div>
        {darf && <Feld label="Hinweis an den Lieferanten"><textarea className="kb-eingabe" rows={2} value={b.bemerkung || ""} onChange={e => setze({ bemerkung: e.target.value })} placeholder="z. B. Anlieferung mit Kran, Ansprechpartner Baustelle" /></Feld>}
      </section>

      {bestellt && <section>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 500, flex: 1 }}>Lieferungen</h3>
          {darf && !b.storniert && <Knopf klein Icon={Truck} onClick={() => setLieferung(neueLieferung(b))}>Lieferung erfassen</Knopf>}
        </div>
        {!(b.lieferungen || []).length ? <div style={{ fontSize: 13, color: "var(--muted)" }}>Noch nichts geliefert{b.liefertermin ? `; Liefertermin ${datum(b.liefertermin)}` : ""}.</div> : (
          <table className="kb-tabelle" style={{ width: "100%" }}>
            <thead><tr><th style={{ width: 100 }}>Datum</th><th style={{ width: 160 }}>Lieferschein</th><th>Geliefert</th><th style={{ width: 200 }}>Beleg</th></tr></thead>
            <tbody>{b.lieferungen.map(l => <tr key={l.id}>
              <td>{datum(l.datum)}</td><td className="kb-zahl">{l.lieferschein || "–"}</td>
              <td style={{ fontSize: 13 }}>{b.positionen.filter(p => Number(l.mengen?.[p.key]) > 0).map(p => `${mengeFmt(l.mengen[p.key])} ${p.einheit} ${p.text}`).join(" · ")}
                {l.quelle === "baustelle" && <div style={{ color: "var(--text2)" }}>auf der Baustelle erfasst{l.erfasst_name ? ` von ${l.erfasst_name}` : ""}</div>}
                {l.notiz ? <div style={{ color: "var(--text2)" }}>{l.notiz}</div> : null}</td>
              <td>{l.datei_pfad ? <button className="kb-knopf leise klein" onClick={() => belegOeffnen(l.datei_pfad)}><Paperclip size={14} aria-hidden="true" /> {l.datei_name || "Beleg"}</button> : <span style={{ color: "var(--muted)" }}>kein Beleg</span>}</td>
            </tr>)}</tbody>
          </table>
        )}
      </section>}

      {bestellt && <section>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 500, flex: 1 }}>Rechnungen</h3>
          {darf && <Knopf klein leise Icon={Upload} onClick={() => eRechnung.current?.click()} title="XRechnung oder ZUGFeRD-PDF: Positionen werden gelesen und zugeordnet">E-Rechnung einlesen</Knopf>}
          {darf && <Knopf klein Icon={FileText} onClick={() => setRechnung({ r: rechnungAusLieferungen(b), neu: true })}>Rechnung erfassen</Knopf>}
          <input ref={eRechnung} type="file" hidden accept=".xml,.pdf" onChange={e => e.target.files?.[0] && eRechnungLaden(e.target.files[0])} />
        </div>
        {!(b.rechnungen || []).length ? <div style={{ fontSize: 13, color: "var(--muted)" }}>Noch keine Rechnung.</div> : (
          <table className="kb-tabelle" style={{ width: "100%" }}>
            <thead><tr><th style={{ width: 140 }}>Rechnung</th><th style={{ width: 100 }}>Datum</th><th className="r" style={{ width: 130 }}>Gefordert</th><th className="r" style={{ width: 130 }}>Anerkannt</th><th>Prüfung</th><th style={{ width: 120 }} /></tr></thead>
            <tbody>{b.rechnungen.map(r => {
              const p = r.status === "offen" ? rechnungPruefen(b, r) : null;
              return <tr key={r.id} style={{ cursor: "pointer" }} onClick={() => setRechnung({ r, neu: false })}>
                <td className="kb-zahl">{r.nummer || "ohne Nr."}</td><td>{datum(r.datum)}</td>
                <td className="r kb-zahl">{euro(p ? p.gefordert : r.netto)}</td>
                <td className="r kb-zahl">{euro(p ? p.anerkannt : r.anerkannt ?? 0)}</td>
                <td style={{ fontSize: 13 }}>{r.status === "freigegeben" ? <span style={{ color: "var(--green)" }}>Freigegeben {datum(r.freigegeben_am)}{r.kuerzung > 0 ? `, gekürzt um ${euro(r.kuerzung)}` : ""}{r.eingang_id ? " · in den Finanzen" : ""}</span>
                  : r.status === "zurueckgewiesen" ? <span style={{ color: "var(--muted)" }}>Zurückgewiesen</span>
                  : p.stimmt ? <span>Stimmt mit Bestellung und Lieferung überein</span> : <span style={{ color: "var(--red)" }}>{p.abweichend + p.hinweise.length} Abweichung{p.abweichend + p.hinweise.length > 1 ? "en" : ""}{p.kuerzung > 0 ? `, ${euro(p.kuerzung)} zu viel` : ""}</span>}</td>
                <td className="r">{r.status === "offen" && <Knopf klein leise>Prüfen</Knopf>}</td>
              </tr>;
            })}</tbody>
          </table>
        )}
      </section>}

      {lieferung && <LieferungDialog b={b} l={lieferung} setL={setLieferung} speicher={speicher} projekt={projekt} onFehler={onFehler}
        onSpeichern={async l => { await onAendern({ ...b, lieferungen: [...(b.lieferungen || []), l] }, { sofort: true }); setLieferung(null); }} />}
      {rechnung && <RechnungDialog b={b} start={rechnung} darf={darf} speicher={speicher} projekt={projekt} firma={firma} onFehler={onFehler}
        onSchliessen={() => setRechnung(null)}
        onSpeichern={async (r, { freigeben = false, zurueck = false, anerkannt = null, finanzen = false } = {}) => {
          let neu = { ...b, rechnungen: rechnung.neu ? [...(b.rechnungen || []), r] : b.rechnungen.map(x => (x.id === r.id ? r : x)) };
          if (zurueck) neu = { ...neu, rechnungen: neu.rechnungen.map(x => (x.id === r.id ? { ...x, status: "zurueckgewiesen" } : x)) };
          if (freigeben) {
            neu = rechnungFreigeben(neu, r.id, { anerkannt });
            if (finanzen) {
              try {
                const fr = neu.rechnungen.find(x => x.id === r.id);
                const e = await speicher.eingangsrechnungAnlegen(eingangsrechnungAus(neu, fr, { baustelleId: projekt.projekt_id ?? null }));
                neu = { ...neu, rechnungen: neu.rechnungen.map(x => (x.id === r.id ? { ...x, eingang_id: e.id } : x)) };
              } catch (e) { onFehler(e); }
            }
          }
          await onAendern(neu, { sofort: true });
          setRechnung(null);
        }} />}
    </div>
  );
}

// ── Lieferung erfassen ────────────────────────────────────────────────────
function LieferungDialog({ b, l, setL, speicher, projekt, onFehler, onSpeichern }) {
  const [laeuft, setLaeuft] = useState(false);
  const [datei, setDatei] = useState(null);
  const offen = offeneMengen(b);
  const speichern = async () => {
    setLaeuft(true);
    try {
      let beleg = {};
      if (datei) { const x = await speicher.belegHochladen(projekt.id, b.id, datei); beleg = { datei_pfad: x.pfad, datei_name: x.name }; }
      const mengen = Object.fromEntries(Object.entries(l.mengen).filter(([, m]) => Number(m) > 0));
      await onSpeichern({ ...l, ...beleg, mengen });
    } catch (e) { onFehler(e); setLaeuft(false); }
  };
  const leer = !Object.values(l.mengen).some(m => Number(m) > 0);
  return (
    <Dialog titel={`Lieferung zu ${bestellNr(b)}`} breite={760} onSchliessen={() => !laeuft && setL(null)}
      fuss={<><Knopf leise disabled={laeuft} onClick={() => setL(null)}>Abbrechen</Knopf><Knopf haupt disabled={laeuft || leer} onClick={speichern}>{laeuft ? "Wird gespeichert" : "Speichern"}</Knopf></>}>
      <div style={{ display: "grid", gridTemplateColumns: "160px 1fr 1fr", gap: 12 }}>
        <Feld label="Datum"><input type="date" className="kb-eingabe" value={l.datum} onChange={e => setL({ ...l, datum: e.target.value })} /></Feld>
        <Feld label="Lieferschein-Nr."><input className="kb-eingabe" value={l.lieferschein} onChange={e => setL({ ...l, lieferschein: e.target.value })} /></Feld>
        <Feld label="Lieferschein (Foto oder PDF)"><input type="file" accept="image/*,.pdf" capture="environment" className="kb-eingabe" style={{ paddingTop: 6 }} onChange={e => setDatei(e.target.files?.[0] || null)} /></Feld>
      </div>
      <table className="kb-tabelle" style={{ width: "100%" }}>
        <thead><tr><th>Position</th><th className="r" style={{ width: 110 }}>Noch offen</th><th className="r" style={{ width: 130 }}>Geliefert</th></tr></thead>
        <tbody>{b.positionen.map(p => <tr key={p.key}>
          <td>{p.text}</td><td className="r kb-zahl">{mengeFmt(offen[p.key])} {p.einheit}</td>
          <td className="r"><input className="kb-eingabe kb-zahl" style={{ height: 30, width: 110, textAlign: "right" }} aria-label={`Geliefert ${p.text}`}
            defaultValue={mengeFmt(l.mengen[p.key] || 0)} onBlur={e => { const n = zahlLesen(e.target.value); setL(x => ({ ...x, mengen: { ...x.mengen, [p.key]: n ?? 0 } })); }} /></td>
        </tr>)}</tbody>
      </table>
      <div style={{ display: "flex", gap: 8 }}>
        <Knopf klein leise onClick={() => setL(x => ({ ...x, mengen: { ...offen } }))}>Alles Offene geliefert</Knopf>
        <Knopf klein leise onClick={() => setL(x => ({ ...x, mengen: Object.fromEntries(Object.keys(offen).map(k => [k, 0])) }))}>Alles auf 0</Knopf>
      </div>
      <Feld label="Bemerkung"><input className="kb-eingabe" value={l.notiz} onChange={e => setL({ ...l, notiz: e.target.value })} placeholder="z. B. 2 Paletten beschädigt, Rücknahme vereinbart" /></Feld>
    </Dialog>
  );
}

// ── Rechnung prüfen ───────────────────────────────────────────────────────
function RechnungDialog({ b, start, darf, speicher, projekt, firma, onFehler, onSchliessen, onSpeichern }) {
  const [r, setR] = useState(start.r);
  const [anerkannt, setAnerkannt] = useState(null);
  const [finanzen, setFinanzen] = useState(true);
  const [laeuft, setLaeuft] = useState(false);
  const offen = r.status === "offen" && darf;
  const probe = useMemo(() => ({ ...b, rechnungen: start.neu ? [...(b.rechnungen || []), r] : b.rechnungen.map(x => (x.id === r.id ? r : x)) }), [b, r, start.neu]);
  const p = useMemo(() => rechnungPruefen(probe, r), [probe, r]);
  const setPos = (i, felder) => setR(x => ({ ...x, positionen: x.positionen.map((q, j) => (j === i ? { ...q, ...felder } : q)) }));
  const los = async opt => {
    setLaeuft(true);
    try {
      let datei = {};
      if (start.datei && start.neu) { const x = await speicher.belegHochladen(projekt.id, b.id, start.datei); datei = { datei_pfad: x.pfad, datei_name: x.name }; }
      await onSpeichern({ ...r, ...datei }, opt);
    } catch (e) { onFehler(e); setLaeuft(false); }
  };
  const nachKey = new Map(b.positionen.map(q => [q.key, q]));
  return (
    <Dialog titel={`Rechnung ${r.nummer || ""} zu ${bestellNr(b)}`} breite={1080} onSchliessen={() => !laeuft && onSchliessen()}
      fuss={offen ? <>
        <a className="kb-knopf leise" style={{ marginRight: "auto" }} href={mailto(b.lieferant?.email, pruefText(b, r, p, { firma }))} aria-disabled={p.stimmt}><Mail size={16} strokeWidth={1.5} aria-hidden="true" /> Rückfrage an Lieferanten</a>
        {!start.neu && <Knopf leise gefahr Icon={X} disabled={laeuft} onClick={() => window.confirm("Rechnung zurückweisen? Sie zählt dann nicht mehr als berechnet.") && los({ zurueck: true })}>Zurückweisen</Knopf>}
        <Knopf disabled={laeuft || !r.positionen.length} onClick={() => los({})}>Speichern</Knopf>
        <Knopf haupt Icon={Check} disabled={laeuft || !r.positionen.length || !r.nummer?.trim()} onClick={() => los({ freigeben: true, anerkannt: anerkannt ?? p.anerkannt, finanzen })}>
          {`${euro(anerkannt ?? p.anerkannt)} freigeben`}</Knopf>
      </> : <Knopf haupt onClick={onSchliessen}>Schließen</Knopf>}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 140px 140px 100px 140px", gap: 12 }}>
        <Feld label="Rechnungs-Nr."><input className="kb-eingabe kb-zahl" disabled={!offen} value={r.nummer} onChange={e => setR({ ...r, nummer: e.target.value })} /></Feld>
        <Feld label="Datum"><input type="date" className="kb-eingabe" disabled={!offen} value={r.datum || ""} onChange={e => setR({ ...r, datum: e.target.value })} /></Feld>
        <Feld label="Netto laut Rechnung"><input className="kb-eingabe kb-zahl" disabled={!offen} defaultValue={r.netto == null ? "" : String(r.netto).replace(".", ",")} style={{ textAlign: "right" }}
          onBlur={e => setR(x => ({ ...x, netto: zahlLesen(e.target.value) }))} /></Feld>
        <Feld label="USt %"><input className="kb-eingabe kb-zahl" disabled={!offen} defaultValue={String(r.ust_satz ?? 19)} style={{ textAlign: "right" }}
          onBlur={e => setR(x => ({ ...x, ust_satz: zahlLesen(e.target.value) ?? 19 }))} /></Feld>
        <Feld label="Brutto"><input className="kb-eingabe kb-zahl" disabled={!offen} defaultValue={r.brutto == null ? "" : String(r.brutto).replace(".", ",")} style={{ textAlign: "right" }}
          onBlur={e => setR(x => ({ ...x, brutto: zahlLesen(e.target.value) }))} /></Feld>
      </div>
      {r.quelle === "e-rechnung" && <Meldung>Aus der E-Rechnung gelesen{r.bestellnummer ? `, Bestellbezug ${r.bestellnummer}` : ""}. Nicht zugeordnete Positionen bitte einer Bestellposition zuweisen oder als nicht bestellt stehen lassen.</Meldung>}

      <table className="kb-tabelle" style={{ width: "100%" }}>
        <thead><tr><th>Rechnungsposition</th><th style={{ width: 230 }}>Bestellposition</th><th className="r" style={{ width: 92 }}>Bestellt</th><th className="r" style={{ width: 92 }}>Geliefert</th>
          <th className="r" style={{ width: 92 }}>Schon ber.</th><th className="r" style={{ width: 100 }}>Berechnet</th><th className="r" style={{ width: 100 }}>EP</th><th className="r" style={{ width: 100 }}>Bestell-EP</th>{offen && <th style={{ width: 32 }} />}</tr></thead>
        <tbody>{r.positionen.map((x, i) => {
          const q = x.key && nachKey.get(x.key);
          const z = p.zeilen.find(y => y.key === x.key && x.key) || null;
          const abw = z?.abweichungen?.length ? z.abweichungen : !q ? ["nicht bestellt"] : [];
          return [
            <tr key={i}>
              <td>{offen ? <input className="kb-eingabe" style={{ height: 30 }} value={x.text || ""} aria-label="Text der Rechnungsposition" onChange={e => setPos(i, { text: e.target.value })} /> : x.text}</td>
              <td>{offen ? <select className="kb-eingabe" style={{ height: 30 }} value={x.key || ""} aria-label="Bestellposition" onChange={e => setPos(i, { key: e.target.value || null })}>
                <option value="">Nicht bestellt</option>{b.positionen.map(o => <option key={o.key} value={o.key}>{o.text}</option>)}</select> : q?.text || "nicht bestellt"}</td>
              <td className="r kb-zahl">{q ? mengeFmt(q.menge) : "–"}</td>
              <td className="r kb-zahl">{q ? mengeFmt(z?.geliefert ?? 0) : "–"}</td>
              <td className="r kb-zahl">{q ? mengeFmt(z?.vorher ?? 0) : "–"}</td>
              <td className="r">{offen ? <input className="kb-eingabe kb-zahl" style={{ height: 30, width: 90, textAlign: "right" }} defaultValue={mengeFmt(x.menge)} aria-label={`Berechnete Menge ${x.text}`}
                onBlur={e => setPos(i, { menge: zahlLesen(e.target.value) ?? 0 })} /> : <span className="kb-zahl">{mengeFmt(x.menge)}</span>}</td>
              <td className="r">{offen ? <input className="kb-eingabe kb-zahl" style={{ height: 30, width: 90, textAlign: "right" }} defaultValue={String(x.ep).replace(".", ",")} aria-label={`Berechneter EP ${x.text}`}
                onBlur={e => setPos(i, { ep: zahlLesen(e.target.value) ?? 0 })} /> : <span className="kb-zahl">{euro(x.ep)}</span>}</td>
              <td className="r kb-zahl" style={{ color: "var(--text2)" }}>{q ? euro(epNetto(b, q)) : "–"}</td>
              {offen && <td><button className="kb-symbol" aria-label="Rechnungsposition entfernen" onClick={() => setR(y => ({ ...y, positionen: y.positionen.filter((_, j) => j !== i) }))}><Trash2 size={14} /></button></td>}
            </tr>,
            abw.length > 0 && <tr key={i + "a"}><td colSpan={offen ? 9 : 8} style={{ paddingTop: 0, color: "var(--red)", fontSize: 12.5, borderTop: "none" }}>{abw.join(" · ")}</td></tr>,
          ];
        })}</tbody>
      </table>
      {offen && <div><Knopf klein leise Icon={Plus} onClick={() => setR(y => ({ ...y, positionen: [...y.positionen, { key: null, text: "", menge: 1, ep: 0 }] }))}>Rechnungsposition</Knopf></div>}

      <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 16, alignItems: "start" }}>
        <div>{p.hinweise.map(h => <Meldung key={h} art="fehler">{h}</Meldung>)}
          {p.stimmt && <Meldung art="ok">Rechnung, Bestellung und Lieferung stimmen überein.</Meldung>}</div>
        <div style={{ display: "grid", gridTemplateColumns: "auto auto", gap: "4px 16px", fontSize: 14, justifyItems: "end" }}>
          <span style={{ color: "var(--text2)" }}>Gefordert netto</span><span className="kb-zahl">{euro(p.gefordert)}</span>
          <span style={{ color: "var(--text2)" }}>Anerkannt netto</span>
          {offen ? <input className="kb-eingabe kb-zahl" style={{ width: 130, height: 30, textAlign: "right" }} key={p.anerkannt} defaultValue={String(anerkannt ?? p.anerkannt).replace(".", ",")} aria-label="Anerkannter Betrag"
            title="Vorschlag aus der Prüfung; änderbar, wenn du etwas anders bewertest" onBlur={e => { const n = zahlLesen(e.target.value); setAnerkannt(n == null || Math.abs(n - p.anerkannt) < 0.005 ? null : n); }} />
            : <span className="kb-zahl">{euro(r.anerkannt ?? 0)}</span>}
          <span style={{ color: "var(--text2)" }}>Kürzung</span><span className="kb-zahl" style={{ color: (p.gefordert - (anerkannt ?? p.anerkannt)) > 0.005 ? "var(--red)" : undefined }}>{euro(Math.max(0, p.gefordert - (anerkannt ?? p.anerkannt)))}</span>
        </div>
      </div>
      {offen && <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
        <input type="checkbox" checked={finanzen} onChange={e => setFinanzen(e.target.checked)} />
        Bei Freigabe als Eingangsrechnung in die Finanzen übernehmen{projekt.projekt_id == null ? " (ohne Baustelle, das Projekt ist mit keiner verknüpft)" : ""}
      </label>}
    </Dialog>
  );
}
