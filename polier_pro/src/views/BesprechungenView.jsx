// Besprechungsprotokolle einer Baustelle (Büro und App). Liste, Entwurf mit
// Teilnehmern und Punkten, Diktat per KI in Punkte gliedern, Abschließen legt
// Aufgaben an, PDF und Versand per E-Mail an die Teilnehmer.
import { useEffect, useRef, useState } from "react";
import { FileText, Plus, Trash2, ArrowUp, ArrowDown, Sparkles, FileDown, Mail, ChevronLeft } from "lucide-react";
import { KARTE, Zeile } from "../components/app/AppHuelle.jsx";
import { DiktierFeld } from "../components/DiktierFeld.jsx";
import { inputStyle } from "../components/Label.jsx";
import { PUNKT_ARTEN, neuerPunkt, neuerTeilnehmer, naechstesProtokoll, protokollPruefen, neueAufgabenPunkte,
  besprechungenLaden, besprechungAnlegen, besprechungSpeichern, besprechungLoeschen, protokollVersenden, protokollHtml } from "../lib/besprechungen.js";
import { nuZugaengeLaden } from "../lib/nachunternehmer.js";

const LEITUNG = ["geschaeftsfuehrer", "bauleiter", "polier", "administrator"];
const datumDe = iso => (iso ? new Date(`${String(iso).slice(0, 10)}T12:00:00`).toLocaleDateString("de-DE", { day: "numeric", month: "short", year: "numeric" }) : "");
const knopf = (haupt = false) => ({ display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 44, padding: "0 16px",
  borderRadius: 8, cursor: "pointer", fontFamily: "inherit", fontSize: 16, fontWeight: 500, border: haupt ? "none" : "1px solid var(--border2)",
  background: haupt ? "var(--text)" : "var(--surface)", color: haupt ? "var(--surface)" : "var(--text)" });
const klein = { width: 44, height: 44, display: "inline-flex", alignItems: "center", justifyContent: "center", border: "none", background: "none", color: "var(--text2)", cursor: "pointer", flexShrink: 0 };

export function BesprechungenView({ projekt, session, rolle, firma, aufgaben = [], kolonnen = [], onAufgabenAnlegen }) {
  const [liste, setListe] = useState(null);
  const [fehler, setFehler] = useState("");
  const [offen, setOffen] = useState(null);
  const [nu, setNu] = useState([]);
  const darf = LEITUNG.includes(rolle);

  useEffect(() => {
    if (!projekt?.id || !session?.access_token) return;
    besprechungenLaden(projekt.id, session).then(setListe).catch(e => { setFehler(e.message); setListe([]); });
    nuZugaengeLaden(projekt.id, session).then(setNu).catch(() => {});
  }, [projekt?.id, session?.access_token]); // eslint-disable-line react-hooks/exhaustive-deps

  async function neu() {
    setFehler("");
    try {
      const status = new Map(aufgaben.map(a => [a.id, a.status]));
      const b = await besprechungAnlegen(naechstesProtokoll(liste?.[0], status), projekt.id, firma?.id, session);
      setListe(l => [b, ...(l || [])]);
      setOffen(b);
    } catch (e) { setFehler(e.message); }
  }

  if (offen) {
    return <Protokoll start={offen} projekt={projekt} session={session} firma={firma} darf={darf} nu={nu} kolonnen={kolonnen}
      onAufgabenAnlegen={onAufgabenAnlegen}
      onZurueck={b => { if (b) setListe(l => (l || []).map(x => (x.id === b.id ? b : x))); setOffen(null); }}
      onGeloescht={id => { setListe(l => (l || []).filter(x => x.id !== id)); setOffen(null); }} />;
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 880 }}>
      {fehler && <div role="alert" style={{ padding: "12px 16px", borderRadius: 12, background: "var(--rbg)", color: "var(--red)", fontSize: 14 }}>{fehler}</div>}
      {darf && <button style={knopf(true)} onClick={neu} disabled={liste === null}><Plus size={20} strokeWidth={1.5} /> Neue Besprechung</button>}
      {darf && liste?.length > 0 && <div style={{ fontSize: 14, color: "var(--text2)" }}>Teilnehmer und offene Aufgaben aus Nr. {liste[0].nummer} werden übernommen.</div>}
      {liste === null && <div style={{ color: "var(--text2)", fontSize: 14 }}>Wird geladen …</div>}
      {liste?.length === 0 && !fehler && <div style={{ fontSize: 14, color: "var(--text2)" }}>Noch keine Besprechungen protokolliert.</div>}
      {liste?.length > 0 && (
        <div style={{ ...KARTE, overflow: "hidden" }}>
          {liste.map((b, i) => (
            <Zeile key={b.id} erste={i === 0} Icon={FileText} titel={`${b.titel} Nr. ${b.nummer}`}
              unter={[datumDe(b.datum), b.status === "abgeschlossen" ? (b.versendet_am ? "versendet" : "abgeschlossen") : "Entwurf",
                `${(b.punkte || []).filter(p => p.text).length} Punkte`].join(" · ")} onClick={() => setOffen(b)} />
          ))}
        </div>
      )}
    </div>
  );
}

function Protokoll({ start, projekt, session, firma, darf, nu, kolonnen, onAufgabenAnlegen, onZurueck, onGeloescht }) {
  const [b, setB] = useState(start);
  const [fehler, setFehler] = useState([]);
  const [info, setInfo] = useState("");
  const [laeuft, setLaeuft] = useState("");
  const [diktat, setDiktat] = useState("");
  const zu = b.status === "abgeschlossen";
  const nurLesen = zu || !darf;
  const timer = useRef(null);
  const gespeichert = useRef(start);
  const nuNamen = new Map(nu.map(z => [z.id, z.name]));

  // Laufend speichern
  useEffect(() => {
    if (nurLesen || b === gespeichert.current) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try { await besprechungSpeichern(b, felder(b), session); gespeichert.current = b; setInfo("gespeichert"); }
      catch (e) { setFehler([e.message]); }
    }, 1500);
    return () => clearTimeout(timer.current);
  }, [b]); // eslint-disable-line react-hooks/exhaustive-deps
  const felder = x => ({ titel: x.titel, datum: x.datum, ort: x.ort, teilnehmer: x.teilnehmer, punkte: x.punkte });
  const jetzt = async () => { clearTimeout(timer.current); if (!nurLesen && b !== gespeichert.current) { await besprechungSpeichern(b, felder(b), session); gespeichert.current = b; } return b; };

  const tn = (i, aend) => setB(x => ({ ...x, teilnehmer: x.teilnehmer.map((t, j) => (j === i ? { ...t, ...aend } : t)) }));
  const pk = (i, aend) => setB(x => ({ ...x, punkte: x.punkte.map((p, j) => (j === i ? { ...p, ...aend } : p)) }));
  const schieben = (i, d) => setB(x => { const l = [...x.punkte]; const [p] = l.splice(i, 1); l.splice(i + d, 0, p); return { ...x, punkte: l }; });

  async function gliedern() {
    if (!diktat.trim()) return;
    setLaeuft("ki"); setFehler([]);
    try {
      const { kiProtokollPunkte } = await import("../lib/ai.js");
      const namen = [...(b.teilnehmer || []).flatMap(t => [t.name, t.firma]), ...nu.map(z => z.name), ...kolonnen.map(k => k.name)].filter(Boolean);
      const punkte = await kiProtokollPunkte(diktat, [...new Set(namen)], session);
      if (!punkte.length) throw new Error("Im Diktat wurden keine Punkte erkannt.");
      setB(x => ({ ...x, punkte: [...x.punkte.filter(p => p.text), ...punkte.map(p => ({ ...neuerPunkt(p.art), ...p,
        nu_zugang_id: nu.find(z => z.name === p.verantwortlich)?.id || null }))] }));
      setDiktat("");
      setInfo(`${punkte.length} Punkte übernommen, bitte prüfen`);
    } catch (e) { setFehler([e.message]); }
    finally { setLaeuft(""); }
  }

  async function abschliessen() {
    const f = protokollPruefen(b);
    setFehler(f);
    if (f.length) return;
    const offen = neueAufgabenPunkte(b);
    if (!window.confirm(`Protokoll abschließen?${offen.length ? ` ${offen.length} ${offen.length === 1 ? "Aufgabe wird" : "Aufgaben werden"} angelegt.` : ""} Danach lässt es sich nicht mehr ändern.`)) return;
    setLaeuft("abschliessen");
    try {
      await jetzt();
      const ids = offen.length && onAufgabenAnlegen ? await onAufgabenAnlegen(offen, b) : {};
      const punkte = b.punkte.filter(p => String(p.text || "").trim()).map(p => (ids[p.id] ? { ...p, aufgabe_id: ids[p.id] } : p));
      await besprechungSpeichern(b, { punkte }, session);
      const n = await besprechungSpeichern({ ...b, punkte }, { status: "abgeschlossen" }, session);
      const neu = { ...b, ...n, punkte, status: "abgeschlossen" };
      gespeichert.current = neu; setB(neu);
      setInfo("abgeschlossen");
    } catch (e) { setFehler([e.message]); }
    finally { setLaeuft(""); }
  }

  const dateiname = `${b.titel} Nr. ${b.nummer} ${projekt?.name || ""}.pdf`.replace(/[\\/:*?"<>|]/g, "-");
  async function pdf() {
    setLaeuft("pdf");
    try { const { druckePDF } = await import("../lib/pdf.jsx"); await druckePDF(protokollHtml(b, projekt, firma, nuNamen), dateiname); }
    finally { setLaeuft(""); }
  }
  async function versenden() {
    setLaeuft("mail"); setFehler([]);
    try {
      const { pdfDatenUrl } = await import("../lib/pdf.jsx");
      const r = await protokollVersenden(b, await pdfDatenUrl(protokollHtml(b, projekt, firma, nuNamen)), dateiname, session);
      setB(x => ({ ...x, versendet_am: new Date().toISOString() }));
      setInfo(`an ${r.gesendet} ${r.gesendet === 1 ? "Teilnehmer" : "Teilnehmer"} versendet`);
    } catch (e) { setFehler([e.message]); }
    finally { setLaeuft(""); }
  }
  async function loeschen() {
    if (!window.confirm("Entwurf löschen?")) return;
    try { await besprechungLoeschen(b.id, session); onGeloescht(b.id); } catch (e) { setFehler([e.message]); }
  }

  const feld = { ...inputStyle(), fontSize: 16, minWidth: 0, maxWidth: "100%", boxSizing: "border-box" };
  const verantwortliche = [...new Set([...(b.teilnehmer || []).map(t => t.firma ? `${t.name} (${t.firma})` : t.name), ...kolonnen.map(k => k.name)].filter(Boolean))];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, maxWidth: 880, paddingBottom: 24 }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <button onClick={async () => { try { onZurueck(await jetzt()); } catch (e) { setFehler([e.message]); } }} aria-label="Zurück zur Liste" style={{ ...klein, marginLeft: -12, color: "var(--text)" }}>
          <ChevronLeft size={24} strokeWidth={1.5} />
        </button>
        <div>
          <div style={{ fontSize: 18, fontWeight: 600 }}>{b.titel} Nr. {b.nummer}</div>
          <div style={{ fontSize: 14, color: "var(--text2)" }}>{[datumDe(b.datum), zu ? "abgeschlossen" : "Entwurf", b.versendet_am ? "versendet" : null, info].filter(Boolean).join(" · ")}</div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(160px, 100%), 1fr))", gap: 8 }}>
        <label style={{ fontSize: 13, color: "var(--text2)" }}>Titel<input value={b.titel} readOnly={nurLesen} onChange={e => setB({ ...b, titel: e.target.value })} style={{ ...feld, marginTop: 4 }} /></label>
        <label style={{ fontSize: 13, color: "var(--text2)" }}>Datum<input type="date" value={b.datum || ""} readOnly={nurLesen} onChange={e => setB({ ...b, datum: e.target.value })} style={{ ...feld, marginTop: 4 }} /></label>
        <label style={{ fontSize: 13, color: "var(--text2)" }}>Ort<input value={b.ort || ""} readOnly={nurLesen} onChange={e => setB({ ...b, ort: e.target.value })} placeholder="Baucontainer" style={{ ...feld, marginTop: 4 }} /></label>
      </div>

      <section style={{ ...KARTE, padding: 16, display: "grid", gap: 8 }}>
        <div style={{ fontWeight: 600 }}>Teilnehmer</div>
        {(b.teilnehmer || []).map((t, i) => (
          <div key={i} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 8, paddingBottom: 8, borderBottom: "1px solid var(--border)" }}>
            <input value={t.name} readOnly={nurLesen} onChange={e => tn(i, { name: e.target.value })} placeholder="Name" aria-label={`Teilnehmer ${i + 1}: Name`} style={feld} />
            <input value={t.firma} readOnly={nurLesen} onChange={e => tn(i, { firma: e.target.value })} placeholder="Firma" aria-label={`Teilnehmer ${i + 1}: Firma`} style={feld} />
            <input type="email" value={t.email} readOnly={nurLesen} onChange={e => tn(i, { email: e.target.value })} placeholder="E-Mail für den Versand" aria-label={`Teilnehmer ${i + 1}: E-Mail`} style={feld} />
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 14, flexGrow: 1 }}>
                <input type="checkbox" checked={!!t.anwesend} disabled={nurLesen} onChange={e => tn(i, { anwesend: e.target.checked })} /> anwesend
              </label>
              {!nurLesen && <button style={klein} onClick={() => setB({ ...b, teilnehmer: b.teilnehmer.filter((_, j) => j !== i) })} aria-label={`Teilnehmer ${i + 1} entfernen`}><Trash2 size={18} strokeWidth={1.5} /></button>}
            </div>
          </div>
        ))}
        {!nurLesen && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button style={knopf()} onClick={() => setB({ ...b, teilnehmer: [...b.teilnehmer, neuerTeilnehmer()] })}><Plus size={16} strokeWidth={1.5} /> Teilnehmer</button>
            {nu.filter(z => !b.teilnehmer.some(t => t.firma === z.name)).slice(0, 6).map(z => (
              <button key={z.id} style={knopf()} onClick={() => setB({ ...b, teilnehmer: [...b.teilnehmer, { name: z.kontakt || "", firma: z.name, email: z.email || "", anwesend: true }] })}>
                <Plus size={16} strokeWidth={1.5} /> {z.name}
              </button>
            ))}
          </div>
        )}
      </section>

      {!nurLesen && (
        <section style={{ ...KARTE, padding: 16, display: "grid", gap: 8 }}>
          <div style={{ fontWeight: 600 }}>Diktat oder Notizen</div>
          <div style={{ fontSize: 14, color: "var(--text2)" }}>Einfach erzählen, was besprochen wurde. Die KI gliedert es in Punkte mit Verantwortlichen und Fristen.</div>
          <DiktierFeld value={diktat} onChange={setDiktat} rows={4} placeholder="z. B. Gerüst Nordseite bleibt bis 15. Januar, Schulte bessert die Attika bis Freitag nach …" />
          <button style={knopf()} onClick={gliedern} disabled={!diktat.trim() || laeuft === "ki"}><Sparkles size={16} strokeWidth={1.5} /> {laeuft === "ki" ? "Wird gegliedert …" : "In Punkte gliedern"}</button>
        </section>
      )}

      <section style={{ display: "grid", gap: 8 }}>
        <div style={{ fontWeight: 600 }}>Punkte</div>
        {(b.punkte || []).map((p, i) => (
          <div key={p.id} style={{ ...KARTE, padding: 12, display: "grid", gap: 8 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span className="num" style={{ fontSize: 14, color: "var(--muted)", width: 20 }}>{i + 1}</span>
              <select value={p.art} disabled={nurLesen} onChange={e => pk(i, { art: e.target.value })} aria-label={`Punkt ${i + 1}: Art`} style={{ ...feld, flex: "1 1 auto", minWidth: 0, maxWidth: 220, padding: "12px 12px" }}>
                {Object.entries(PUNKT_ARTEN).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
              </select>
              <span style={{ flexGrow: 1 }} />
              {!nurLesen && <>
                <button style={klein} disabled={i === 0} onClick={() => schieben(i, -1)} aria-label={`Punkt ${i + 1} nach oben`}><ArrowUp size={18} strokeWidth={1.5} /></button>
                <button style={klein} disabled={i === b.punkte.length - 1} onClick={() => schieben(i, 1)} aria-label={`Punkt ${i + 1} nach unten`}><ArrowDown size={18} strokeWidth={1.5} /></button>
                <button style={klein} onClick={() => setB({ ...b, punkte: b.punkte.filter((_, j) => j !== i) })} aria-label={`Punkt ${i + 1} entfernen`}><Trash2 size={18} strokeWidth={1.5} /></button>
              </>}
            </div>
            <textarea value={p.text} readOnly={nurLesen} onChange={e => pk(i, { text: e.target.value })} rows={2} aria-label={`Punkt ${i + 1}: Inhalt`} style={{ ...feld, resize: "vertical" }} />
            {p.aus_nummer && <div style={{ fontSize: 13, color: "var(--text2)" }}>Offen aus Protokoll Nr. {p.aus_nummer}</div>}
            {p.art === "aufgabe" && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(150px, 100%), 1fr))", gap: 8 }}>
                <select value={p.nu_zugang_id || ""} disabled={nurLesen} onChange={e => pk(i, { nu_zugang_id: e.target.value || null, verantwortlich: e.target.value ? nu.find(z => z.id === e.target.value)?.name || "" : p.verantwortlich })}
                  aria-label={`Punkt ${i + 1}: Nachunternehmer`} style={{ ...feld, padding: "12px 12px" }}>
                  <option value="">Eigene Leute</option>
                  {nu.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
                </select>
                {!p.nu_zugang_id && <input list={`verantw-${b.id}`} value={p.verantwortlich} readOnly={nurLesen} onChange={e => pk(i, { verantwortlich: e.target.value })}
                  placeholder="Verantwortlich" aria-label={`Punkt ${i + 1}: Verantwortlich`} style={feld} />}
                <input type="date" value={p.frist || ""} readOnly={nurLesen} onChange={e => pk(i, { frist: e.target.value })} aria-label={`Punkt ${i + 1}: Frist`} style={feld} />
              </div>
            )}
            {p.aufgabe_id && <div style={{ fontSize: 13, color: "var(--text2)" }}>Als Aufgabe angelegt</div>}
          </div>
        ))}
        <datalist id={`verantw-${b.id}`}>{verantwortliche.map(v => <option key={v} value={v} />)}</datalist>
        {!nurLesen && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {Object.entries(PUNKT_ARTEN).map(([k, t]) => <button key={k} style={knopf()} onClick={() => setB({ ...b, punkte: [...b.punkte, neuerPunkt(k)] })}><Plus size={16} strokeWidth={1.5} /> {t}</button>)}
          </div>
        )}
      </section>

      {fehler.length > 0 && <div role="alert" style={{ padding: "12px 16px", borderRadius: 12, background: "var(--rbg)", color: "var(--red)", fontSize: 14 }}>{fehler.map((f, i) => <div key={i}>{f}</div>)}</div>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {!nurLesen && <button style={knopf(true)} onClick={abschliessen} disabled={!!laeuft}>{laeuft === "abschliessen" ? "Wird abgeschlossen …" : "Abschließen"}</button>}
        <button style={knopf()} onClick={pdf} disabled={!!laeuft}><FileDown size={18} strokeWidth={1.5} /> {laeuft === "pdf" ? "PDF wird erstellt …" : "Als PDF"}</button>
        {zu && darf && <button style={knopf()} onClick={versenden} disabled={!!laeuft}><Mail size={18} strokeWidth={1.5} /> {laeuft === "mail" ? "Wird versendet …" : b.versendet_am ? "Erneut versenden" : "An Teilnehmer senden"}</button>}
        {!zu && darf && <button style={{ ...knopf(), color: "var(--red)" }} onClick={loeschen}><Trash2 size={18} strokeWidth={1.5} /> Entwurf löschen</button>}
      </div>
    </div>
  );
}
