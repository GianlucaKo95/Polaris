// Kosten und Termine (5D light): Vorgänge mit LV-Positionen, Plankosten über die Zeit,
// Fertigstellungswert aus dem Aufmaß, Ist-Kosten aus Controlling, Prognose von Endtermin
// und Kosten. Logik: lib/kalk/termine5d.js. Gespeichert in projekt.controlling.terminplan.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Trash2, Wand2, ListChecks } from "lucide-react";
import { Knopf, Feld, Dialog, Meldung, Leer, euro, datum } from "./ui.jsx";
import { Kz } from "./Controlling.jsx";
import { controlling, nuKostenAusRechnungen, stundenAusZeitbuchungen, monatsErster, monatsEnde, STANDARD_EINSTELLUNGEN } from "../lib/kalk/controlling.js";
import { istBeauftragt } from "../lib/kalk/abrechnung.js";
import { auswertung5d, terminplanVorschlag, neuerVorgang, STANDARD_TERMINPLAN, zuordnen } from "../lib/kalk/termine5d.js";
import { vorgangKolonnen, ausfuehrungVorschlagen, geraeteListe } from "../lib/disposition.js";
import { kostenAusBestellungen } from "../lib/kalk/bestellung.js";

const heute = () => new Date().toLocaleDateString("sv-SE");
const pz = x => (x == null ? "—" : `${Math.round(x * 100)} %`);
const kz2 = x => (x == null ? "—" : x.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const STATUS = { fertig: ["Fertig", "var(--green)"], verzug: ["Verzug", "var(--red)"], voraus: ["Voraus", "var(--green)"], laeuft: ["Läuft", "var(--text2)"], offen: ["Offen", "var(--muted)"] };

export function TermineBereich({ speicher, projekt, staende, darf, onFehler, onProjektAendern }) {
  const [d, setD] = useState(null);
  const [stichtag, setStichtag] = useState(heute());
  const [positionenVon, setPositionenVon] = useState(null);
  const einstellungen = { ...STANDARD_EINSTELLUNGEN, ...(projekt.controlling || {}) };
  const [plan, setPlanLokal] = useState(() => ({ ...STANDARD_TERMINPLAN, ...(projekt.controlling?.terminplan || {}) }));
  const timer = useRef(null);
  const auftrag = useMemo(() => staende.filter(s => s.art === "auftrag").sort((a, b) => b.nummer - a.nummer)[0] || null, [staende]);
  const arbeit = useMemo(() => staende.filter(s => s.art === "arbeitskalkulation").sort((a, b) => b.nummer - a.nummer)[0] || null, [staende]);

  const laden = useCallback(async () => {
    if (!auftrag) return;
    try {
      const [nachtraege, aufmass, nuRechnungen, meldungen, zeit, vergaben, bestellungen] = await Promise.all([
        speicher.nachtraegeLaden(projekt.id), speicher.aufmassLaden(projekt.id), speicher.nuRechnungenLaden(projekt.id),
        speicher.leistungsmeldungenLaden(projekt.id), projekt.projekt_id && speicher.istStundenLaden ? speicher.istStundenLaden(projekt.projekt_id).catch(() => []) : [],
        speicher.vergabenLaden ? speicher.vergabenLaden(projekt.id).catch(() => []) : [],
        speicher.bestellungenLaden ? speicher.bestellungenLaden(projekt.id).catch(() => []) : []]);
      const ids = [auftrag.id, arbeit?.id, ...nachtraege.map(n => n.stand_id)].filter(Boolean);
      const lv = new Map(await Promise.all(ids.map(async id => [id, { knoten: await speicher.knotenLaden(id), ansaetze: await speicher.ansaetzeLaden(id) }])));
      setD({ nachtraege, aufmass, nuRechnungen, meldungen, zeit, lv, vergaben, bestellungen });
    } catch (e) { onFehler(e.nutzerText || e.message); setD({ fehler: true }); }
  }, [speicher, projekt.id, projekt.projekt_id, auftrag?.id, arbeit?.id, onFehler]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { laden(); }, [laden]);

  const setPlan = neu => {
    setPlanLokal(neu);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => onProjektAendern({ controlling: { ...einstellungen, ...(projekt.controlling || {}), terminplan: neu } }), 500);
  };
  const vorgangAendern = (id, felder) => setPlan({ ...plan, vorgaenge: plan.vorgaenge.map(v => (v.id === id ? { ...v, ...felder } : v)) });
  const vorgangLoeschen = id => setPlan({ ...plan, vorgaenge: plan.vorgaenge.filter(v => v.id !== id).map(v => ({ ...v, nach: (v.nach || []).filter(x => x !== id) })) });

  // Controlling zum Stichtag (Ist wie im Reiter Controlling: Meldung des Monats, sonst Zeiterfassung/NU-Rechnungen)
  const nachtragStaende = useMemo(() => {
    if (!d || d.fehler) return [];
    const nachId = new Map(staende.map(s => [s.id, s]));
    return d.nachtraege.filter(n => n.stand_id && nachId.has(n.stand_id)).map(n => ({ nachtrag: n, stand: nachId.get(n.stand_id), ...(d.lv.get(n.stand_id) || { knoten: [], ansaetze: [] }) }));
  }, [d, staende]);
  const c = useMemo(() => {
    if (!d || d.fehler || !auftrag) return null;
    const teil = s => ({ stand: s, ...(d.lv.get(s.id) || { knoten: [], ansaetze: [] }) });
    const m = d.meldungen.find(x => x.monat === monatsErster(stichtag));
    const best = kostenAusBestellungen(d.bestellungen, { bis: stichtag });
    const ist = { stunden: stundenAusZeitbuchungen(d.zeit, { bis: stichtag }).summe || undefined, fremd: nuKostenAusRechnungen(d.nuRechnungen, { bis: stichtag }) || undefined,
      material: best?.material || undefined, geraet: best?.geraet || undefined, sonstiges: best?.sonstiges || undefined, ...(m?.ist || {}) };
    for (const k of Object.keys(ist)) if (ist[k] == null) delete ist[k];
    return controlling({ auftrag: teil(auftrag), arbeit: arbeit ? teil(arbeit) : null, nachtraege: nachtragStaende,
      aufmass: d.aufmass.filter(a => !a.datum || a.datum <= stichtag), ist, einstellungen });
  }, [d, auftrag, arbeit, nachtragStaende, stichtag, JSON.stringify(einstellungen)]); // eslint-disable-line react-hooks/exhaustive-deps
  const auftragKnoten = d?.lv?.get(auftrag?.id)?.knoten || [];
  const alleKnoten = useMemo(() => [...auftragKnoten, ...nachtragStaende.filter(n => istBeauftragt(n.nachtrag)).flatMap(n => n.knoten)], [auftragKnoten, nachtragStaende]);
  const a = useMemo(() => (c && plan.vorgaenge.length ? auswertung5d({ plan, c, alleKnoten, aufmass: d.aufmass, meldungen: d.meldungen, stichtag, monatsEnde }) : null), [c, plan, alleKnoten, d, stichtag]);

  const vorschlagen = () => {
    if (plan.vorgaenge.length && !window.confirm("Den bestehenden Terminplan durch einen Vorschlag aus dem LV ersetzen?")) return;
    setPlan(terminplanVorschlag(auftragKnoten, c, { start: plan.start || heute(), kolonne: plan.kolonne, stundenProTag: plan.stundenProTag }));
  };

  if (!auftrag) return <div style={{ padding: 24 }}><Leer titel="Noch kein Auftragsstand" text="Der Terminplan hängt am beauftragten LV. Lege im Reiter Abrechnung den Auftragsstand an." /></div>;
  if (!d) return <div style={{ padding: 24, color: "var(--text2)" }}>Lädt …</div>;
  if (d.fehler || !c) return null;

  return (
    <div style={{ flex: 1, minHeight: 0, overflow: "auto", padding: 24, display: "flex", flexDirection: "column", gap: 20 }}>
      <div style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
        <Feld label="Baubeginn"><input type="date" className="kb-eingabe" style={{ width: 160 }} value={plan.start || ""} disabled={!darf} onChange={e => setPlan({ ...plan, start: e.target.value || null })} /></Feld>
        <Feld label="Kolonne"><input type="number" min="1" className="kb-eingabe kb-zahl" style={{ width: 80 }} value={plan.kolonne} disabled={!darf} onChange={e => setPlan({ ...plan, kolonne: Math.max(1, Number(e.target.value) || 1) })} /></Feld>
        <Feld label="Stunden je Tag"><input type="number" min="1" max="12" className="kb-eingabe kb-zahl" style={{ width: 80 }} value={plan.stundenProTag} disabled={!darf} onChange={e => setPlan({ ...plan, stundenProTag: Math.max(1, Number(e.target.value) || 8) })} /></Feld>
        <Feld label="Stichtag"><input type="date" className="kb-eingabe" style={{ width: 160 }} value={stichtag} onChange={e => setStichtag(e.target.value || heute())} /></Feld>
        <span style={{ flex: 1 }} />
        {darf && <Knopf leise Icon={Wand2} onClick={vorschlagen} title="Ein Vorgang je Titel, Dauer aus den Soll-Stunden und der Kolonne">Aus LV vorschlagen</Knopf>}
        {darf && <Knopf Icon={Plus} onClick={() => setPlan({ ...plan, start: plan.start || heute(), vorgaenge: [...plan.vorgaenge, neuerVorgang(plan)] })}>Vorgang</Knopf>}
      </div>

      {!plan.vorgaenge.length ? <Leer titel="Noch kein Terminplan" text="Lass Polaris die Vorgänge aus dem LV vorschlagen: ein Vorgang je Titel, Dauer aus den Soll-Stunden. Danach Dauern, Reihenfolge und Zuordnung anpassen.">
        {darf && <Knopf haupt Icon={Wand2} onClick={vorschlagen}>Aus LV vorschlagen</Knopf>}</Leer> : a && <>
        {a.istAngenommen.length > 0 && a.begonnen && <Meldung>Für {a.istAngenommen.length} Kostenarten fehlen Ist-Kosten (Reiter Controlling); dort gilt Ist = Soll. Der Kostenindex ist dann zu günstig.</Meldung>}
        <div className="co-kennzahlen">
          <Kz label="Plan-Ende" wert={datum(a.ende)} unter={`${a.dauer} Arbeitstage ab ${datum(a.start)}`} />
          <Kz label="Prognose Ende" gross wert={a.prognose.ende ? datum(a.prognose.ende) : "—"}
            unter={!a.begonnen ? "Bau noch nicht begonnen" : a.prognose.verzug == null ? "Noch keine Leistung aufgemessen" : `${a.prognose.verzug > 0 ? `${a.prognose.verzug} AT Verzug` : a.prognose.verzug < 0 ? `${-a.prognose.verzug} AT früher` : "im Plan"}${a.prognose.unsicher ? " · unsicher, unter 10 % erbracht" : ""}`}
            farbe={a.prognose.verzug > 0 ? "var(--red)" : a.prognose.verzug < 0 ? "var(--green)" : undefined} />
          <Kz label="Fertigstellung" wert={pz(a.fertigAnteil)} unter={`geplant ${pz(a.sollAnteil)} zum ${datum(a.stichtag)}`} />
          <Kz label="Termin- und Kostenindex" wert={`${kz2(a.spi)} · ${kz2(a.cpi)}`} unter="SPI(t) · CPI, unter 1 = schlechter als Plan" />
          <Kz label="Kosten Prognose" wert={euro(a.prognose.kosten)} unter={`Budget ${euro(a.bac)}${a.prognose.kostenCpi ? ` · nach CPI ${euro(a.prognose.kostenCpi)}` : ""}`}
            farbe={a.prognose.kosten > a.bac + 0.5 ? "var(--red)" : undefined} />
        </div>

        <section className="co-karte">
          <h2>Terminplan</h2>
          <Gantt a={a} plan={plan} darf={darf} onAendern={vorgangAendern} onLoeschen={vorgangLoeschen} onPositionen={setPositionenVon} />
          {a.nichtEingeplant.length > 0 && <div style={{ marginTop: 12, fontSize: 13, color: "var(--text2)" }}>
            {a.nichtEingeplant.length} Positionen mit {euro(a.nichtEingeplant.reduce((s, x) => s + x.budget, 0))} Soll-Kosten sind keinem Vorgang zugeordnet und laufen gleichmäßig über die Bauzeit
            {a.nichtEingeplant.some(x => x.nachtrag) ? ", darunter beauftragte Nachträge" : ""}.</div>}
        </section>

        <section className="co-karte">
          <h2>Ausführung und Ressourcen</h2>
          <Ressourcen a={a} plan={plan} darf={darf} vergaben={d.vergaben || []} alleKnoten={alleKnoten} verknuepft={projekt.projekt_id != null}
            onAendern={vorgangAendern} onPlan={setPlan} />
        </section>

        <section className="co-karte">
          <h2>Kosten über die Zeit</h2>
          <SKurve a={a} />
          <div style={{ display: "flex", gap: 20, flexWrap: "wrap", fontSize: 13, color: "var(--text2)", marginTop: 8 }}>
            <Legende farbe="var(--muted)" strich="4 4">Plankosten {euro(a.pv)}</Legende>
            <Legende farbe="var(--text)">Fertigstellungswert {euro(a.ev)}</Legende>
            <Legende farbe="var(--akzent, #b45309)" punkt>Ist-Kosten {euro(a.ac)}</Legende>
            <Legende farbe="var(--akzent, #b45309)" strich="2 4">Prognose</Legende>
          </div>
          <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 8 }}>Fertigstellungswert = aufgemessene Menge × Soll-Kosten je Einheit, inklusive übernommener Abschnittsmeldungen der Baustelle. Ist-Kosten aus den gemeldeten Monaten und dem aktuellen Controlling.</div>
        </section>
      </>}

      {positionenVon && <PositionenDialog vorgang={plan.vorgaenge.find(v => v.id === positionenVon)} plan={plan} knoten={alleKnoten}
        onSetzen={kn => vorgangAendern(positionenVon, { knoten: kn })} onSchliessen={() => setPositionenVon(null)} />}
    </div>
  );
}

// ── Ausführung je Vorgang: eigene Kolonnen, Geräte oder Nachunternehmer (für die Disposition) ──
function Ressourcen({ a, plan, darf, vergaben, alleKnoten, verknuepft, onAendern, onPlan }) {
  const nus = vergaben.filter(v => v.status === "vergeben" && v.art !== "lieferant")
    .map(v => ({ vergabe_id: v.id, name: (v.bieter || []).find(b => b.id === v.vergeben_an)?.name || v.titel, titel: v.titel }));
  const vorgangOz = useMemo(() => {
    const von = zuordnen(plan, alleKnoten);
    const je = new Map();
    for (const k of alleKnoten) if (k.typ === "position") { const id = von(k.id); if (id) { if (!je.has(id)) je.set(id, []); je.get(id).push(k.oz); } }
    return v => je.get(v.id) || [];
  }, [plan, alleKnoten]);
  const vorschlagen = () => (!plan.vorgaenge.some(v => v.ausfuehrung) || window.confirm("Die Ausführung aller Vorgänge neu aus den Vergaben bestimmen?")) && onPlan({ ...plan, vorgaenge: ausfuehrungVorschlagen({ vorgaenge: plan.vorgaenge.map(v => ({ ...v, ausfuehrung: undefined })) }, vorgangOz, vergaben)
    .map((v, i) => ({ ...plan.vorgaenge[i], ausfuehrung: v.ausfuehrung, nu: v.nu || (v.ausfuehrung === "nu" ? plan.vorgaenge[i].nu : undefined) })) });
  const wert = v => v.ausfuehrung === "nu" ? (v.nu?.vergabe_id ? `nu:${v.nu.vergabe_id}` : "nu:") : "eigen";
  const setzen = (v, w) => {
    if (w === "eigen") return onAendern(v.id, { ausfuehrung: "eigen", nu: null });
    const id = w.slice(3), n = nus.find(x => x.vergabe_id === id);
    onAendern(v.id, { ausfuehrung: "nu", nu: n ? { vergabe_id: n.vergabe_id, name: n.name } : { vergabe_id: null, name: v.nu?.name || "" } });
  };
  return <>
    <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8, fontSize: 13, color: "var(--text2)" }}>
      <span style={{ flex: 1 }}>Wer führt aus, mit wie vielen Kolonnen und welchen Geräten. Die Plantafel unter „Planung“ stellt diesen Bedarf gegen die Einteilung.
        {!verknuepft && <b style={{ fontWeight: 500, color: "var(--text)" }}> Das Projekt ist noch mit keiner Baustelle verknüpft; ohne Baustelle erscheint der Bedarf dort nicht.</b>}</span>
      {darf && <Knopf klein leise Icon={Wand2} onClick={vorschlagen} title="Vorgänge, deren Positionen an einen Nachunternehmer vergeben sind, auf Nachunternehmer setzen">Ausführung vorschlagen</Knopf>}
    </div>
    <table className="vg-spiegel" style={{ width: "100%" }}>
      <thead><tr><th>Vorgang</th><th style={{ width: 210 }}>Zeitraum</th><th style={{ width: 250 }}>Ausführung</th><th className="r" style={{ width: 110 }}>Kolonnen</th><th style={{ width: 260 }}>Geräte</th></tr></thead>
      <tbody>{a.vorgaenge.map(av => {
        const v = plan.vorgaenge.find(x => x.id === av.id) || av;
        const nu = v.ausfuehrung === "nu";
        return <tr key={v.id}>
          <td>{v.name}</td>
          <td className="kb-zahl" style={{ fontSize: 13, whiteSpace: "nowrap" }}>{datum(av.start)} – {datum(av.ende)}</td>
          <td>{darf ? <>
            <select className="kb-eingabe" style={{ height: 30, width: "100%" }} aria-label={`Ausführung ${v.name}`} value={wert(v)} onChange={e => setzen(v, e.target.value)}>
              <option value="eigen">Eigene Kolonnen</option>
              {nus.map(n => <option key={n.vergabe_id} value={`nu:${n.vergabe_id}`}>NU {n.name} ({n.titel})</option>)}
              <option value="nu:">Anderer Nachunternehmer</option>
            </select>
            {nu && !v.nu?.vergabe_id && <input className="kb-eingabe" style={{ height: 30, width: "100%", marginTop: 4 }} aria-label={`Nachunternehmer ${v.name}`} placeholder="Name des Nachunternehmers"
              value={v.nu?.name || ""} onChange={e => onAendern(v.id, { nu: { vergabe_id: null, name: e.target.value } })} />}
          </> : nu ? `NU ${v.nu?.name || ""}` : "Eigene Kolonnen"}</td>
          <td className="r">{nu ? <span style={{ color: "var(--muted)" }}>–</span> : darf
            ? <input type="number" min="0.5" step="0.5" className="kb-eingabe kb-zahl" style={{ height: 30, width: 72, textAlign: "right" }} aria-label={`Kolonnen ${v.name}`}
              placeholder={String(vorgangKolonnen({ ...v, kolonnen: null }, plan)).replace(".", ",")} value={v.kolonnen ?? ""} title="Leer: aus Soll-Stunden, Dauer und Kolonnengröße"
              onChange={e => { const t = e.target.value.trim(); onAendern(v.id, { kolonnen: t === "" ? null : Math.max(0.5, Number(t.replace(",", ".")) || 1) }); }} />
            : <span className="kb-zahl">{String(vorgangKolonnen(v, plan)).replace(".", ",")}</span>}</td>
          <td>{darf ? <input className="kb-eingabe" style={{ height: 30, width: "100%" }} aria-label={`Geräte ${v.name}`} placeholder="z. B. Kran, Hubsteiger"
            value={Array.isArray(v.geraete) ? v.geraete.join(", ") : v.geraete || ""} onChange={e => onAendern(v.id, { geraete: e.target.value })}
            onBlur={e => onAendern(v.id, { geraete: geraeteListe({ geraete: e.target.value }) })} /> : geraeteListe(v).join(", ")}</td>
        </tr>;
      })}</tbody>
    </table>
  </>;
}

function Legende({ farbe, strich, punkt, children }) {
  return <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
    <svg width="22" height="10" aria-hidden="true">{punkt ? <circle cx="11" cy="5" r="3.5" fill={farbe} /> : <line x1="0" x2="22" y1="5" y2="5" stroke={farbe} strokeWidth="2" strokeDasharray={strich} />}</svg>{children}</span>;
}

// ── Gantt ─────────────────────────────────────────────────────────────────
const tage = (von, bis) => Math.round((new Date(`${bis}T12:00:00Z`) - new Date(`${von}T12:00:00Z`)) / 864e5);
function Gantt({ a, plan, darf, onAendern, onLoeschen, onPositionen }) {
  const montag = (() => { const t = new Date(`${a.start}T12:00:00Z`); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7)); return t.toISOString().slice(0, 10); })();
  const bis = [a.ende, a.prognose.ende, a.stichtag].filter(Boolean).sort().pop();
  const spanne = Math.max(14, tage(montag, bis) + 3);
  const B = 560, px = B / spanne;
  const x = dt => tage(montag, dt) * px;
  const wochen = [];
  for (let i = 0; i < spanne; i += 7) wochen.push(i);
  const kw = i => { const t = new Date(`${montag}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + i + 3); const j = new Date(Date.UTC(t.getUTCFullYear(), 0, 4)); return 1 + Math.round(((t - j) / 864e5 - 3 + ((j.getUTCDay() + 6) % 7)) / 7); };
  const schritt = Math.max(1, Math.ceil(28 / (7 * px)));
  return (
    <div style={{ overflowX: "auto" }}>
      <table className="vg-spiegel" style={{ minWidth: 1120 }}>
        <thead><tr><th>Vorgang</th><th className="r" style={{ width: 64 }}>Dauer AT</th><th style={{ width: 150 }}>Nach</th><th style={{ width: 120 }}>Leistung</th><th className="r" style={{ width: 100 }}>Budget</th><th className="r" style={{ width: 84 }}>Fertig</th><th style={{ width: 70 }}>Status</th>
          <th style={{ width: B, padding: 0 }}><svg width={B} height="28" aria-hidden="true">{wochen.map((w, i) => i % schritt === 0 && <text key={w} x={w * px + 2} y="18" fontSize="11" fill="var(--muted)">KW {kw(w)}</text>)}</svg></th>{darf && <th style={{ width: 36 }} />}</tr></thead>
        <tbody>{a.vorgaenge.map(v => {
          const st = STATUS[v.status];
          return <tr key={v.id}>
            <td>{darf ? <input className="kb-eingabe" style={{ height: 30, width: "100%", minWidth: 160 }} value={v.name} aria-label="Name des Vorgangs" onChange={e => onAendern(v.id, { name: e.target.value })} /> : v.name}
              <div style={{ fontSize: 12, color: "var(--muted)" }}>{datum(v.start)} – {datum(v.ende)}{v.startFix ? " · fester Start" : ""}</div></td>
            <td className="r">{darf ? <input type="number" min="1" className="kb-eingabe kb-zahl" style={{ height: 30, width: 56, textAlign: "right" }} value={v.dauer} aria-label={`Dauer ${v.name}`}
              onChange={e => onAendern(v.id, { dauer: Math.max(1, Math.round(Number(e.target.value) || 1)) })} /> : <span className="kb-zahl">{v.dauer}</span>}</td>
            <td>{darf ? <select className="kb-eingabe" style={{ height: 30, width: 140 }} value={(v.nach || [])[0] || ""} aria-label={`Vorgänger ${v.name}`} onChange={e => onAendern(v.id, { nach: e.target.value ? [e.target.value] : [] })}>
              <option value="">Baubeginn</option>{plan.vorgaenge.filter(x => x.id !== v.id).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
              : plan.vorgaenge.find(x => x.id === (v.nach || [])[0])?.name || "Baubeginn"}</td>
            <td><Knopf klein leise Icon={ListChecks} onClick={() => onPositionen(v.id)}>{v.positionen} Pos.</Knopf></td>
            <td className="r kb-zahl">{euro(v.budget)}</td>
            <td className="r">{darf ? <input className="kb-eingabe kb-zahl" style={{ height: 30, width: 64, textAlign: "right" }} aria-label={`Fertig ${v.name}`}
              placeholder={pz(v.manuell ? null : v.ist).replace(" %", "")} value={v.fertig == null ? "" : Math.round(v.fertig * 100)} title="Leer: aus dem Aufmaß. Eine Zahl überschreibt den Fertigstellungsgrad."
              onChange={e => { const t = e.target.value.trim(); onAendern(v.id, { fertig: t === "" ? null : Math.min(100, Math.max(0, Number(t.replace(",", ".")) || 0)) / 100 }); }} />
              : <span className="kb-zahl">{pz(v.ist)}</span>}</td>
            <td style={{ color: st[1], fontSize: 13 }}>{st[0]}{v.status === "verzug" ? ` ${v.diffTage} AT` : ""}</td>
            <td style={{ padding: 0 }}>
              <svg width={B} height="36" role="img" aria-label={`${v.name}: ${datum(v.start)} bis ${datum(v.ende)}, ${pz(v.ist)} fertig`}>
                {wochen.map(w => <line key={w} x1={w * px} x2={w * px} y1="0" y2="36" stroke="var(--border)" />)}
                <rect x={x(v.start)} y="10" width={Math.max(3, (tage(v.start, v.ende) + 1) * px)} height="16" rx="4" fill="var(--surface2, #e7e5e4)" stroke="var(--border2, #d6d3d1)" />
                <rect x={x(v.start)} y="10" width={Math.max(0, (tage(v.start, v.ende) + 1) * px * v.ist)} height="16" rx="4" fill={v.status === "verzug" ? "var(--red)" : "var(--text)"} opacity="0.8" />
                <line x1={x(a.stichtag) + px / 2} x2={x(a.stichtag) + px / 2} y1="0" y2="36" stroke="var(--akzent, #b45309)" strokeWidth="1.5" />
              </svg>
            </td>
            {darf && <td><button className="kb-symbol" aria-label={`${v.name} löschen`} onClick={() => onLoeschen(v.id)}><Trash2 size={14} /></button></td>}
          </tr>;
        })}</tbody>
      </table>
    </div>
  );
}

// ── S-Kurve ───────────────────────────────────────────────────────────────
function SKurve({ a }) {
  const B = 960, H = 280, l = 64, r = 16, o = 12, u = 28;
  const von = a.punkte[0].datum, bis = a.punkte.at(-1).datum;
  const max = Math.max(a.bac, a.prognose.kosten || 0, ...a.istPunkte.map(p => p.ac), 1);
  const span = Math.max(1, tage(von, bis));
  const x = dt => l + Math.min(1, Math.max(0, tage(von, dt) / span)) * (B - l - r);
  const y = v => o + (1 - v / max) * (H - o - u);
  const pfad = (pts, f) => pts.filter(p => p[f] != null).map((p, i) => `${i ? "L" : "M"}${x(p.datum).toFixed(1)},${y(p[f]).toFixed(1)}`).join(" ");
  const gross = max >= 20000;
  const fmt = v => (gross ? `${Math.round(v / 1000).toLocaleString("de-DE")} T€` : euro(Math.round(v)));
  const letzteAc = a.istPunkte.at(-1);
  const monate = [];
  for (let t = new Date(`${von.slice(0, 7)}-01T12:00:00Z`); t.toISOString().slice(0, 10) <= bis; t.setUTCMonth(t.getUTCMonth() + 1)) if (t.toISOString().slice(0, 10) >= von) monate.push(t.toISOString().slice(0, 10));
  return (
    <svg viewBox={`0 0 ${B} ${H}`} style={{ width: "100%", height: "auto" }} role="img" aria-label="Plankosten, Fertigstellungswert und Ist-Kosten über die Bauzeit">
      {[0, 0.25, 0.5, 0.75, 1].map(f => <g key={f}><line x1={l} x2={B - r} y1={y(max * f)} y2={y(max * f)} stroke="var(--border)" />
        <text x={l - 8} y={y(max * f) + 4} textAnchor="end" fontSize="11" fill="var(--muted)" style={{ fontFamily: "var(--font-zahl)" }}>{fmt(max * f)}</text></g>)}
      {monate.map(m => <text key={m} x={x(m)} y={H - 8} fontSize="11" fill="var(--text2)" textAnchor="middle">{new Date(`${m}T12:00:00Z`).toLocaleDateString("de-DE", { month: "short" })}</text>)}
      <line x1={l} x2={B - r} y1={y(a.bac)} y2={y(a.bac)} stroke="var(--muted)" strokeWidth="0.75" />
      <text x={B - r} y={y(a.bac) - 4} textAnchor="end" fontSize="11" fill="var(--muted)">Budget</text>
      <path d={pfad(a.punkte, "pv")} fill="none" stroke="var(--muted)" strokeWidth="1.5" strokeDasharray="4 4" />
      <path d={pfad(a.punkte, "ev")} fill="none" stroke="var(--text)" strokeWidth="2" />
      {a.prognose.ende && letzteAc && a.prognose.kosten != null && <path d={`M${x(letzteAc.datum)},${y(letzteAc.ac)} L${x(a.prognose.ende)},${y(a.prognose.kosten)}`} fill="none" stroke="var(--akzent, #b45309)" strokeWidth="1.5" strokeDasharray="2 4" />}
      {a.istPunkte.length > 1 && <path d={pfad(a.istPunkte, "ac")} fill="none" stroke="var(--akzent, #b45309)" strokeWidth="1.5" />}
      {a.istPunkte.map(p => <circle key={p.datum} cx={x(p.datum)} cy={y(p.ac)} r="3.5" fill="var(--akzent, #b45309)" />)}
      <line x1={x(a.stichtag)} x2={x(a.stichtag)} y1={o} y2={H - u} stroke="var(--akzent, #b45309)" strokeWidth="1" opacity="0.5" />
      <line x1={x(a.ende)} x2={x(a.ende)} y1={o} y2={H - u} stroke="var(--muted)" strokeDasharray="2 3" />
    </svg>
  );
}

// ── Positionen eines Vorgangs ─────────────────────────────────────────────
function PositionenDialog({ vorgang, plan, knoten, onSetzen, onSchliessen }) {
  const [wahl, setWahl] = useState(() => new Set(vorgang?.knoten || []));
  const andere = useMemo(() => zuordnen({ vorgaenge: plan.vorgaenge.filter(v => v.id !== vorgang?.id) }, knoten), [plan, vorgang, knoten]);
  const name = id => plan.vorgaenge.find(v => v.id === id)?.name;
  const kinder = useMemo(() => {
    const m = new Map();
    for (const k of knoten) { const p = k.parent_id || null; if (!m.has(p)) m.set(p, []); m.get(p).push(k); }
    for (const l of m.values()) l.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
    return m;
  }, [knoten]);
  if (!vorgang) return null;
  const zeilen = [];
  const lauf = (p, tiefe, geerbt) => {
    for (const k of kinder.get(p) || []) {
      const drin = geerbt || wahl.has(k.id);
      zeilen.push({ k, tiefe, drin, geerbt, sonst: !drin && andere(k.id) });
      if (k.typ === "titel") lauf(k.id, tiefe + 1, drin);
    }
  };
  lauf(null, 0, false);
  const umschalten = id => setWahl(w => { const n = new Set(w); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <Dialog titel={`Leistung für „${vorgang.name}“`} breite={760} onSchliessen={onSchliessen}
      fuss={<><Knopf leise onClick={onSchliessen}>Abbrechen</Knopf><Knopf haupt onClick={() => { onSetzen([...wahl]); onSchliessen(); }}>Übernehmen</Knopf></>}>
      <div style={{ fontSize: 13, color: "var(--text2)", marginBottom: 8 }}>Ein Titel nimmt alle Positionen darunter mit. Die Soll-Kosten der gewählten Positionen sind das Budget des Vorgangs.</div>
      <div style={{ maxHeight: 460, overflowY: "auto" }}>
        {zeilen.map(({ k, tiefe, drin, geerbt, sonst }) => (
          <label key={k.id} style={{ display: "flex", gap: 8, alignItems: "center", padding: "4px 0", paddingLeft: tiefe * 20, color: sonst ? "var(--muted)" : undefined, fontWeight: k.typ === "titel" ? 500 : 400 }}>
            <input type="checkbox" checked={drin} disabled={geerbt} onChange={() => umschalten(k.id)} />
            <span className="kb-zahl" style={{ color: "var(--muted)", minWidth: 72 }}>{k.oz}</span>
            <span style={{ flex: 1 }}>{k.kurztext}</span>
            {sonst && <span style={{ fontSize: 12 }}>in {name(sonst)}</span>}
          </label>
        ))}
      </div>
    </Dialog>
  );
}
