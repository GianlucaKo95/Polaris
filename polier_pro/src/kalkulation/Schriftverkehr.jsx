// Schriftverkehr nach VOB (2.33): Ein- und Ausgangsbuch je Projekt mit
// Vorlagen, Versandnachweis und Fristen; dazu die Fristen aller Projekte.
// Logik in lib/kalk/schriftverkehr.js.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Trash2, Printer, Mail, Send, Check, Ban, Paperclip, RotateCcw, Sparkles, ArrowUpRight, ArrowDownLeft, CornerDownRight, Upload } from "lucide-react";
import { Knopf, Feld, Dialog, Meldung, Leer, zahlLesen } from "./ui.jsx";
import { useStammdaten } from "./stammdaten.js";
import {
  ARTEN, ART, artLabel, nr, neuesSchreiben, textEntwurf, fristBerechnen, fristStand, naechsterSchritt, hinweise, uebersicht, fristenListe,
  folgeVon, istErledigt, verlaengerung, schreibenHtml, mailText, schreibenKi, VERSANDARTEN, versandLabel, STATUS_LABEL, MEHRKOSTEN_GRUENDE,
  datumText, tageZwischen,
} from "../lib/kalk/schriftverkehr.js";

const heute = () => new Date().toLocaleDateString("sv-SE");
const mailto = (an, { betreff, text }) => `mailto:${encodeURIComponent(an || "")}?subject=${encodeURIComponent(betreff)}&body=${encodeURIComponent(text)}`;
const dateiName = s => String(s || "").replace(/[^\wäöüÄÖÜß-]+/g, "_").slice(0, 50);
// Beträge: „4.850“ ist hier ein Tausenderpunkt, kein Komma
const betragLesen = t => (/^\d{1,3}(\.\d{3})+$/.test(String(t).trim()) ? Number(String(t).trim().replace(/\./g, "")) : zahlLesen(t));
const STUFE_FARBE = { rot: "var(--red)", gelb: "var(--akzent, #b45309)", info: "var(--text2)" };
const STAND_FARBE = { abgelaufen: "var(--red)", bald: "var(--akzent, #b45309)", offen: "var(--text2)", laufend: "var(--akzent, #b45309)", entwurf: "var(--muted)" };

function restText(rest) {
  if (rest == null) return "";
  if (rest < 0) return `seit ${-rest} ${-rest === 1 ? "Tag" : "Tagen"} abgelaufen`;
  if (rest === 0) return "heute";
  return rest === 1 ? "morgen" : `in ${rest} Tagen`;
}

export function SchriftverkehrBereich({ speicher, projekt, darf, kiAktiv, onFehler }) {
  const sd = useStammdaten();
  const firma = sd.eigeneFirma || {};
  const land = sd.bundesland || "NW";
  const [liste, setListe] = useState(null);
  const [nachtraege, setNachtraege] = useState([]);
  const [aktivId, setAktivId] = useState(null);
  const [neu, setNeu] = useState(null);         // { art?, nachtragId? }
  const [filter, setFilter] = useState("alle");
  const timer = useRef({});
  const fehler = useCallback(e => onFehler(e.nutzerText || e.message), [onFehler]);
  const tag = heute();

  const laden = useCallback(async () => {
    try {
      const [s, n] = await Promise.all([speicher.schriftverkehrLaden(projekt.id), speicher.nachtraegeLaden ? speicher.nachtraegeLaden(projekt.id).catch(() => []) : []]);
      setListe(s); setNachtraege(n);
      setAktivId(id => id && s.some(x => x.id === id) ? id : s.at(-1)?.id || null);
    } catch (e) { fehler(e); setListe([]); }
  }, [speicher, projekt.id, fehler]);
  useEffect(() => { laden(); }, [laden]);

  const speichern = useCallback(async (s, { sofort = false } = {}) => {
    setListe(l => l.map(x => (x.id === s.id ? s : x)));
    clearTimeout(timer.current[s.id]);
    const los = async () => {
      try { const g = await speicher.schreibenSpeichern(projekt.id, s); setListe(l => l.map(x => (x.id === g.id ? { ...g } : x))); return g; }
      catch (e) { fehler(e); laden(); return null; }
    };
    if (sofort) return los();
    timer.current[s.id] = setTimeout(los, 600);
    return s;
  }, [speicher, projekt.id, fehler, laden]);

  const anlegen = async s => {
    try {
      const bezug = liste.find(x => x.id === s.bezug_id) || null;
      const mitText = s.richtung === "aus" && s.art !== "frei" ? { ...s, text: textEntwurf(s, { projekt, bezug, land, heute: tag }) } : s;
      const g = await speicher.schreibenSpeichern(projekt.id, mitText);
      setListe(l => [...l, g]); setAktivId(g.id); setNeu(null); setFilter("alle");
    } catch (e) { fehler(e); }
  };
  const loeschen = async s => {
    if (!window.confirm("Den Entwurf löschen?")) return;
    try { await speicher.schreibenLoeschen(s.id); setListe(l => l.filter(x => x.id !== s.id)); setAktivId(null); } catch (e) { fehler(e); }
  };
  // Nach dem Versand einer Mehrkostenanzeige gilt der verknüpfte Nachtrag als angemeldet
  const nachtragAnmelden = async s => {
    const n = nachtraege.find(x => x.id === s.nachtrag_id);
    if (!n || n.angemeldet_am || !speicher.nachtragSpeichern) return;
    try {
      const g = await speicher.nachtragSpeichern(projekt.id, { ...n, angemeldet_am: s.versand.am, ...(n.status === "entwurf" ? { status: "angemeldet" } : {}) });
      setNachtraege(l => l.map(x => (x.id === g.id ? g : x)));
    } catch (e) { fehler(e); }
  };

  if (!liste) return <div style={{ padding: 24, color: "var(--text2)" }}>Lädt …</div>;
  const ue = uebersicht(liste, tag, { land });
  const hw = hinweise({ schreiben: liste, nachtraege, heute: tag, land });
  const aktiv = liste.find(s => s.id === aktivId) || null;
  const gefiltert = [...liste].reverse().filter(s => filter === "alle" || (filter === "aus" && s.richtung === "aus") || (filter === "ein" && s.richtung === "ein")
    || (filter === "offen" && ["offen", "bald", "abgelaufen", "laufend"].includes(fristStand(s, tag, { alle: liste, land }))));

  return (
    <div style={{ flex: 1, minHeight: 0, display: "grid", gridTemplateColumns: "320px 1fr" }}>
      <aside style={{ borderRight: "1px solid var(--border)", display: "flex", flexDirection: "column", minHeight: 0, background: "var(--surface)" }}>
        <div style={{ padding: 16, borderBottom: "1px solid var(--border)", display: "grid", gap: 4, fontSize: 13 }}>
          <Kennzahl label="Eure Fristen offen" wert={ue.eigeneOffen} rot={ue.eigeneAbgelaufen > 0} zusatz={ue.eigeneAbgelaufen ? `${ue.eigeneAbgelaufen} abgelaufen` : ""} />
          <Kennzahl label="Fristen des Auftraggebers" wert={ue.agOffen} />
          <Kennzahl label="Laufende Behinderungen" wert={ue.behinderungen} />
          <Kennzahl label="Entwürfe" wert={ue.entwuerfe} />
          {darf && <div style={{ marginTop: 8 }}><Knopf haupt klein Icon={Plus} onClick={() => setNeu({})}>Schreiben oder Eingang</Knopf></div>}
        </div>
        {hw.length > 0 && (
          <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--border)", display: "grid", gap: 6, maxHeight: 220, overflowY: "auto" }}>
            {hw.map((h, i) => (
              <button key={i} onClick={() => (h.id ? setAktivId(h.id) : darf && setNeu({ art: h.art, nachtragId: h.nachtrag }))}
                style={{ display: "flex", gap: 8, alignItems: "flex-start", textAlign: "left", background: "none", border: "none", padding: 0, font: "inherit", fontSize: 12.5, lineHeight: "17px", color: "var(--text)", cursor: "pointer" }}>
                <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: 3, background: STUFE_FARBE[h.stufe], marginTop: 6, flexShrink: 0 }} />
                <span>{h.text}</span>
              </button>
            ))}
          </div>
        )}
        <div role="tablist" aria-label="Filter" style={{ display: "flex", gap: 4, padding: "8px 12px", borderBottom: "1px solid var(--border)" }}>
          {[["alle", "Alle"], ["offen", "Offen"], ["aus", "Ausgang"], ["ein", "Eingang"]].map(([k, l]) => (
            <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className="kb-knopf leise klein"
              style={{ background: filter === k ? "var(--surface2)" : "transparent", boxShadow: filter === k ? "inset 0 0 0 1px var(--border)" : "none" }}>{l}</button>
          ))}
        </div>
        <div style={{ flex: 1, overflowY: "auto", padding: 8 }}>
          {gefiltert.map(s => {
            const st = fristStand(s, tag, { alle: liste, land });
            const f = st && st !== "laufend" && st !== "entwurf" ? fristBerechnen(s, { land, heute: tag }) : null;
            const Pfeil = s.richtung === "ein" ? ArrowDownLeft : ArrowUpRight;
            return (
              <button key={s.id} onClick={() => setAktivId(s.id)} aria-current={s.id === aktivId}
                style={{ display: "flex", gap: 8, width: "100%", textAlign: "left", padding: "8px 10px", borderRadius: 8, border: "none", font: "inherit", cursor: "pointer",
                  background: s.id === aktivId ? "var(--surface2)" : "transparent", boxShadow: s.id === aktivId ? "inset 0 0 0 1px var(--border)" : "none", color: "var(--text)" }}>
                <Pfeil size={16} strokeWidth={1.5} aria-hidden="true" style={{ color: "var(--muted)", marginTop: 2, flexShrink: 0 }} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: 13.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", textDecoration: s.status === "storniert" ? "line-through" : "none" }}>
                    <span className="kb-zahl" style={{ color: "var(--muted)" }}>{nr(s)}</span> {artLabel(s.art)}</span>
                  <span style={{ display: "block", fontSize: 12, color: STAND_FARBE[st] || "var(--muted)" }}>
                    {s.status === "entwurf" ? "Entwurf" : datumText(s.versand?.am || s.datum)}
                    {f ? ` · ${f.wer === "wir" ? "eure Frist" : "AG"} ${datumText(f.datum)}` : st === "laufend" ? " · läuft" : istErledigt(s, liste) && s.status !== "storniert" ? " · erledigt" : ""}
                  </span>
                </span>
              </button>
            );
          })}
          {!gefiltert.length && <div style={{ padding: 16, fontSize: 13, color: "var(--muted)" }}>Keine Schreiben</div>}
        </div>
      </aside>
      <main style={{ overflowY: "auto", minWidth: 0 }}>
        {aktiv
          ? <SchreibenDetail key={aktiv.id} s={aktiv} alle={liste} nachtraege={nachtraege} darf={darf} kiAktiv={kiAktiv} speicher={speicher} projekt={projekt} firma={firma} land={land} tag={tag}
              onAendern={speichern} onLoeschen={() => loeschen(aktiv)} onAnlegen={anlegen} onOeffnen={setAktivId} onVersendet={nachtragAnmelden} onFehler={fehler} />
          : <div style={{ padding: 24 }}><Leer titel="Noch kein Schriftverkehr" text="Bedenken, Behinderungen, Mehrkosten und Abnahme schriftlich festhalten, Eingänge des Auftraggebers mit ihren Fristen erfassen.">
              {darf && <Knopf haupt Icon={Plus} onClick={() => setNeu({})}>Erstes Schreiben</Knopf>}</Leer></div>}
      </main>
      {neu && <NeuDialog start={neu} alle={liste} nachtraege={nachtraege} tag={tag}
        onAnlegen={(art, { bezug, nachtrag }) => anlegen(neuesSchreiben(art, { heute: tag, projekt, bezug, nachtrag }))} onSchliessen={() => setNeu(null)} />}
    </div>
  );
}

function Kennzahl({ label, wert, rot, zusatz }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
      <span style={{ color: "var(--text2)" }}>{label}</span>
      <span className="kb-zahl" style={{ color: rot ? "var(--red)" : undefined }}>{wert}{zusatz ? ` · ${zusatz}` : ""}</span>
    </div>
  );
}

function NeuDialog({ start, alle, nachtraege, tag, onAnlegen, onSchliessen }) {
  const [art, setArt] = useState(start.art || "behinderung");
  const [nachtragId, setNachtragId] = useState(start.nachtragId || "");
  const a = ART[art];
  const bezugListe = a.bezugArt ? alle.filter(s => s.art === a.bezugArt && s.status !== "storniert" && s.status !== "entwurf" && !istErledigt(s, alle)) : [];
  const [bezugId, setBezugId] = useState("");
  useEffect(() => { setBezugId(bezugListe[0]?.id || ""); }, [art]); // eslint-disable-line react-hooks/exhaustive-deps
  const mitNachtrag = art === "mehrkosten" || art === "behinderung";
  const fehltBezug = art === "behinderung_ende" && !bezugId;
  const gruppe = r => ARTEN.filter(x => x.richtung === r);
  return (
    <Dialog titel="Neuer Eintrag im Schriftverkehr" onSchliessen={onSchliessen} breite={640}
      fuss={<><Knopf onClick={onSchliessen}>Abbrechen</Knopf>
        <Knopf haupt disabled={fehltBezug} onClick={() => onAnlegen(art, { bezug: alle.find(s => s.id === bezugId) || null, nachtrag: nachtraege.find(n => n.id === nachtragId) || null })}>
          {a.richtung === "ein" ? "Eingang erfassen" : "Entwurf anlegen"}</Knopf></>}>
      <div style={{ display: "grid", gap: 16 }}>
        <Feld label="Art">
          <select className="kb-eingabe" value={art} onChange={e => setArt(e.target.value)} aria-label="Art des Schreibens">
            <optgroup label="Schreiben an den Auftraggeber">{gruppe("aus").map(x => <option key={x.art} value={x.art}>{x.label}{x.vob ? ` (${x.vob})` : ""}</option>)}</optgroup>
            <optgroup label="Eingang vom Auftraggeber">{gruppe("ein").map(x => <option key={x.art} value={x.art}>{x.label}</option>)}</optgroup>
          </select>
        </Feld>
        {a.hinweis && <Meldung>{a.hinweis}</Meldung>}
        {a.bezugArt && (
          <Feld label={art === "behinderung_ende" ? "Zu welcher Behinderungsanzeige" : "Zu welcher Mitteilung über die Schlusszahlung (optional)"}>
            <select className="kb-eingabe" value={bezugId} onChange={e => setBezugId(e.target.value)}>
              {art !== "behinderung_ende" && <option value="">Ohne Bezug</option>}
              {bezugListe.map(s => <option key={s.id} value={s.id}>{nr(s)} vom {datumText(s.versand?.am || s.datum)}{s.felder?.ursache ? ` · ${s.felder.ursache.slice(0, 60)}` : ""}</option>)}
            </select>
            {fehltBezug && <span style={{ fontSize: 12, color: "var(--red)" }}>Es gibt keine versendete, laufende Behinderungsanzeige.</span>}
          </Feld>
        )}
        {mitNachtrag && nachtraege.length > 0 && (
          <Feld label="Nachtrag (optional)" hinweis="Verknüpft die Anzeige mit dem Nachtrag in der Abrechnung; nach dem Versand gilt er als angemeldet.">
            <select className="kb-eingabe" value={nachtragId} onChange={e => setNachtragId(e.target.value)}>
              <option value="">Ohne Nachtrag</option>
              {nachtraege.map(n => <option key={n.id} value={n.id}>Nachtrag {n.nummer}: {n.titel}</option>)}
            </select>
          </Feld>
        )}
        {a.richtung === "ein" && <span style={{ fontSize: 12.5, color: "var(--muted)" }}>Eingangsdatum ist heute ({datumText(tag)}); im Eintrag änderbar.</span>}
      </div>
    </Dialog>
  );
}

function FeldEingabe({ def, wert, disabled, onChange }) {
  const [k, label, typ] = def;
  if (typ === "lang") return <Feld label={label}><textarea className="kb-eingabe" rows={3} disabled={disabled} value={wert ?? ""} onChange={e => onChange(k, e.target.value)} style={{ resize: "vertical", height: "auto", padding: 8 }} /></Feld>;
  if (typ === "datum") return <Feld label={label}><input className="kb-eingabe" type="date" disabled={disabled} value={wert || ""} onChange={e => onChange(k, e.target.value || null)} /></Feld>;
  if (typ === "zahl") return <Feld label={label}><input className="kb-eingabe kb-zahl" inputMode="decimal" disabled={disabled} defaultValue={wert ?? ""} onBlur={e => onChange(k, e.target.value.trim() === "" ? null : betragLesen(e.target.value))} /></Feld>;
  if (typ === "grund") return <Feld label={label}><select className="kb-eingabe" disabled={disabled} value={wert || "zusaetzlich"} onChange={e => onChange(k, e.target.value)}>{MEHRKOSTEN_GRUENDE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Feld>;
  return <Feld label={label}><input className="kb-eingabe" disabled={disabled} value={wert ?? ""} onChange={e => onChange(k, e.target.value)} /></Feld>;
}

function SchreibenDetail({ s, alle, nachtraege, darf, kiAktiv, speicher, projekt, firma, land, tag, onAendern, onLoeschen, onAnlegen, onOeffnen, onVersendet, onFehler }) {
  const sd = useStammdaten();
  const [versand, setVersand] = useState(false);
  const [erledigen, setErledigen] = useState(false);
  const [ki, setKi] = useState({ laeuft: false, fehlend: [], sachverhalt: "" });
  const datei = useRef(null);
  const a = ART[s.art] || {};
  const aus = s.richtung === "aus";
  const entwurf = s.status === "entwurf";
  const storniert = s.status === "storniert";
  const erledigt = istErledigt(s, alle);
  const bearbeitbar = darf && (aus ? entwurf : !storniert && s.status !== "erledigt");
  const bezug = alle.find(x => x.id === s.bezug_id) || null;
  const folge = folgeVon(s, alle);
  const st = fristStand(s, tag, { alle, land });
  const f = fristBerechnen(s, { land, heute: tag });
  const schritt = naechsterSchritt(s, tag, { alle, land });
  const nachtrag = nachtraege.find(n => n.id === s.nachtrag_id);
  const ctx = { projekt, bezug, land, heute: tag };

  // Solange der Text dem automatischen Entwurf entspricht, folgt er den Angaben
  const setze = felder => {
    const neu = { ...s, ...felder };
    if (aus && entwurf && s.art !== "frei" && (!s.text || s.text === textEntwurf(s, ctx))) neu.text = textEntwurf(neu, ctx);
    onAendern(neu);
  };
  const setFeld = (k, v) => setze({ felder: { ...s.felder, [k]: v } });
  const setPartner = (k, v) => setze({ partner: { ...s.partner, [k]: v } });

  const drucken = async () => {
    try { const { druckePDF } = await import("../lib/pdf.jsx"); await druckePDF(schreibenHtml(s, { projekt, firma }), `${nr(s)}_${dateiName(artLabel(s.art))}.pdf`); }
    catch (e) { onFehler(e); }
  };
  const kiFormulieren = async () => {
    setKi(k => ({ ...k, laeuft: true }));
    try {
      const r = await schreibenKi({ s, projekt, sachverhalt: ki.sachverhalt, rufeKi: sd.rufeKi });
      onAendern({ ...s, text: r.text });
      setKi(k => ({ ...k, laeuft: false, fehlend: r.fehlend }));
    } catch (e) { setKi(k => ({ ...k, laeuft: false })); onFehler(e); }
  };
  const anlageHochladen = async liste => {
    try {
      const neu = [];
      for (const d of liste) neu.push({ ...(await speicher.belegHochladen(projekt.id, s.id, d)), am: tag });
      await onAendern({ ...s, anlagen: [...(s.anlagen || []), ...neu] }, { sofort: true });
    } catch (e) { onFehler(e); } finally { if (datei.current) datei.current.value = ""; }
  };
  const anlageOeffnen = async pfad => { try { const u = await speicher.belegUrl(pfad); if (u) window.open(u, "_blank", "noopener"); } catch (e) { onFehler(e); } };
  const stornieren = () => window.confirm(`${nr(s)} stornieren? Der Eintrag bleibt im Schriftverkehr sichtbar, zählt aber nicht mehr.`) && onAendern({ ...s, status: "storniert" }, { sofort: true });

  return (
    <div style={{ padding: 24, display: "flex", flexDirection: "column", gap: 20, maxWidth: 980 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 500 }}><span className="kb-zahl" style={{ color: "var(--muted)" }}>{nr(s)}</span> {artLabel(s.art)}</h2>
        <span style={{ fontSize: 13, color: "var(--text2)" }}>
          {a.vob}{a.vob ? " · " : ""}{erledigt && s.status !== "storniert" && s.status !== "erledigt" ? "Erledigt durch Folgeschreiben" : STATUS_LABEL[s.status]}
          {!entwurf && aus ? ` am ${datumText(s.versand?.am)} · ${versandLabel(s.versand?.art)}` : ""}{!aus ? ` am ${datumText(s.datum)}` : ""}
        </span>
        <span style={{ flex: 1 }} />
        {aus && <Knopf klein leise Icon={Printer} onClick={drucken}>PDF</Knopf>}
        {aus && s.partner?.email && <a className="kb-knopf leise klein" href={mailto(s.partner.email, mailText(s))}><Mail size={16} strokeWidth={1.5} aria-hidden="true" /> E-Mail</a>}
        {darf && aus && entwurf && <Knopf klein haupt Icon={Send} onClick={() => setVersand(true)}>Als versendet erfassen</Knopf>}
        {darf && !entwurf && !storniert && s.status !== "erledigt" && <Knopf klein leise Icon={Check} onClick={() => setErledigen(true)}>Erledigt</Knopf>}
        {darf && s.status === "erledigt" && <Knopf klein leise Icon={RotateCcw} onClick={() => onAendern({ ...s, status: aus ? "versendet" : "eingegangen", erledigt_am: null }, { sofort: true })}>Wieder öffnen</Knopf>}
        {darf && entwurf && <Knopf klein leise Icon={Trash2} onClick={onLoeschen}>Löschen</Knopf>}
        {darf && !entwurf && !storniert && <Knopf klein leise Icon={Ban} onClick={stornieren}>Stornieren</Knopf>}
      </div>

      {(f || st === "laufend") && !storniert && (
        <section style={{ border: "1px solid var(--border)", borderRadius: 12, padding: 16, background: "var(--surface)", display: "grid", gap: 6 }}>
          {f && <div style={{ display: "flex", gap: 12, alignItems: "baseline", flexWrap: "wrap" }}>
            <span style={{ fontSize: 13, color: "var(--text2)" }}>{f.wer === "wir" ? "Eure Frist" : "Frist des Auftraggebers"} · {f.label}</span>
            <span className="kb-zahl" style={{ fontSize: 18, fontWeight: 500, color: erledigt ? "var(--muted)" : STAND_FARBE[st] }}>{datumText(f.datum)}</span>
            {!erledigt && !f.vorschau && <span style={{ fontSize: 13, color: STAND_FARBE[st] }}>{restText(tageZwischen(tag, f.datum))}</span>}
            {f.vorschau && <span style={{ fontSize: 12.5, color: "var(--muted)" }}>Vorschau bei Versand heute; maßgeblich ist der Zugang</span>}
          </div>}
          {st === "laufend" && <div style={{ fontSize: 14 }}>Behinderung läuft seit {datumText(s.felder?.seit || s.datum)}</div>}
          {schritt && !erledigt && <div style={{ fontSize: 13, color: "var(--text2)" }}>{schritt}</div>}
          {s.status === "erledigt" && <div style={{ fontSize: 13, color: "var(--text2)" }}>Erledigt{s.erledigt_am ? ` am ${datumText(s.erledigt_am)}` : ""}{s.erledigung ? `: ${s.erledigung}` : ""}</div>}
          {darf && !erledigt && (
            <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginTop: 4, fontSize: 13 }}>
              {!a.eingabe && a.frist?.n && <label style={{ display: "flex", gap: 6, alignItems: "center", color: "var(--text2)" }}>
                <input type="checkbox" checked={!!s.frist_manuell} onChange={e => onAendern({ ...s, frist_manuell: e.target.checked, frist: e.target.checked ? f?.datum || null : s.frist }, { sofort: true })} />
                Frist aus dem Vertrag oder abweichend</label>}
              {(s.frist_manuell || a.eingabe) && <input className="kb-eingabe" type="date" aria-label="Frist" style={{ width: 160, height: 32 }} value={s.frist || ""} onChange={e => onAendern({ ...s, frist: e.target.value || null })} />}
            </div>
          )}
        </section>
      )}
      {!f && !storniert && (a.eingabe || s.art === "frei") && darf && !erledigt && (
        <div style={{ display: "flex", gap: 12, alignItems: "center", fontSize: 13, color: "var(--text2)", flexWrap: "wrap" }}>
          {s.art === "frei" ? "Frist (optional)" : a.frist?.label}
          <input className="kb-eingabe" type="date" aria-label="Frist" style={{ width: 160, height: 32 }} value={s.frist || ""} onChange={e => onAendern({ ...s, frist: e.target.value || null })} />
          {s.art === "frei" && <select className="kb-eingabe" style={{ width: "auto", height: 32 }} value={s.frist_wer || "ag"} onChange={e => onAendern({ ...s, frist_wer: e.target.value })} aria-label="Wessen Frist">
            <option value="ag">Frist für den AG</option><option value="wir">Eigene Frist</option></select>}
        </div>
      )}

      {a.hinweis && bearbeitbar && <Meldung>{a.hinweis}</Meldung>}

      {(bezug || folge.length > 0 || nachtrag) && (
        <div style={{ display: "grid", gap: 4, fontSize: 13 }}>
          {bezug && <button className="kb-knopf leise klein" style={{ justifySelf: "start" }} onClick={() => onOeffnen(bezug.id)}><CornerDownRight size={16} strokeWidth={1.5} aria-hidden="true" /> Bezug: {nr(bezug)} {artLabel(bezug.art)} vom {datumText(bezug.versand?.am || bezug.datum)}</button>}
          {folge.map(x => <button key={x.id} className="kb-knopf leise klein" style={{ justifySelf: "start" }} onClick={() => onOeffnen(x.id)}><CornerDownRight size={16} strokeWidth={1.5} aria-hidden="true" /> Folge: {nr(x)} {artLabel(x.art)} · {STATUS_LABEL[x.status]}</button>)}
          {nachtrag && <span style={{ color: "var(--text2)", padding: "0 10px" }}>Nachtrag {nachtrag.nummer}: {nachtrag.titel}{nachtrag.angemeldet_am ? ` · angemeldet am ${datumText(nachtrag.angemeldet_am)}` : ""}</span>}
        </div>
      )}
      {darf && !storniert && !erledigt && (a.folge?.length || (s.art === "behinderung" && st === "laufend")) && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {s.art === "behinderung" && <Knopf klein Icon={Plus} onClick={() => onAnlegen(neuesSchreiben("behinderung_ende", { heute: tag, projekt, bezug: s }))}>Wegfall der Behinderung anzeigen</Knopf>}
          {(a.folge || []).map(x => <Knopf key={x} klein Icon={Plus} onClick={() => onAnlegen(neuesSchreiben(x, { heute: tag, projekt, bezug: s }))}>Antwort: {ART[x].label}</Knopf>)}
        </div>
      )}

      {aus ? (
        <>
          <section style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
            <Feld label="Empfänger"><input className="kb-eingabe" disabled={!bearbeitbar} value={s.partner?.name || ""} onChange={e => setPartner("name", e.target.value)} /></Feld>
            <Feld label="z. Hd."><input className="kb-eingabe" disabled={!bearbeitbar} value={s.partner?.ansprechpartner || ""} onChange={e => setPartner("ansprechpartner", e.target.value)} /></Feld>
            <Feld label="E-Mail"><input className="kb-eingabe" type="email" disabled={!bearbeitbar} value={s.partner?.email || ""} onChange={e => setPartner("email", e.target.value)} /></Feld>
            <Feld label="Straße"><input className="kb-eingabe" disabled={!bearbeitbar} value={s.partner?.strasse || ""} onChange={e => setPartner("strasse", e.target.value)} /></Feld>
            <Feld label="PLZ"><input className="kb-eingabe" disabled={!bearbeitbar} value={s.partner?.plz || ""} onChange={e => setPartner("plz", e.target.value)} /></Feld>
            <Feld label="Ort"><input className="kb-eingabe" disabled={!bearbeitbar} value={s.partner?.ort || ""} onChange={e => setPartner("ort", e.target.value)} /></Feld>
          </section>
          <Feld label="Betreff"><input className="kb-eingabe" disabled={!bearbeitbar} value={s.betreff || ""} onChange={e => setze({ betreff: e.target.value })} /></Feld>
          {(a.felder || []).length > 0 && (
            <section style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}>
              {a.felder.map(def => <div key={def[0]} style={{ gridColumn: def[2] === "lang" ? "1 / -1" : undefined }}>
                <FeldEingabe def={def} wert={s.felder?.[def[0]]} disabled={!bearbeitbar} onChange={setFeld} /></div>)}
            </section>
          )}
          {s.art === "behinderung_ende" && (() => {
            const v = verlaengerung(bezug, s, { land });
            return v ? <Meldung art="ok">Dauer {v.dauer} Werktage + {v.zuschlag} Zuschlag = Verlängerung um {v.gesamt} Werktage{v.neuerTermin ? `, neuer Fertigstellungstermin ${datumText(v.neuerTermin)}` : ""}</Meldung> : null;
          })()}
          <section style={{ display: "grid", gap: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 500, flex: 1 }}>Text</h3>
              {bearbeitbar && s.art !== "frei" && <Knopf klein leise Icon={RotateCcw} onClick={() => onAendern({ ...s, text: textEntwurf(s, ctx) })}>Aus den Angaben neu</Knopf>}
            </div>
            {bearbeitbar && kiAktiv && sd.rufeKi && (
              <div style={{ display: "flex", gap: 8 }}>
                <input className="kb-eingabe" style={{ flex: 1 }} placeholder="Sachverhalt in Stichworten, z. B. Dachdecker konnte nicht beginnen, Attika fehlt, Kolonne steht" value={ki.sachverhalt} onChange={e => setKi(k => ({ ...k, sachverhalt: e.target.value }))} aria-label="Sachverhalt für die KI" />
                <Knopf leise Icon={Sparkles} disabled={ki.laeuft} onClick={kiFormulieren}>{ki.laeuft ? "KI schreibt …" : "Mit KI ausformulieren"}</Knopf>
              </div>
            )}
            {ki.fehlend.length > 0 && <Meldung onSchliessen={() => setKi(k => ({ ...k, fehlend: [] }))}>Noch ergänzen: {ki.fehlend.join("; ")}</Meldung>}
            {bearbeitbar
              ? <textarea className="kb-eingabe" aria-label="Brieftext" rows={16} value={s.text || ""} onChange={e => onAendern({ ...s, text: e.target.value })} style={{ height: "auto", padding: 12, lineHeight: "20px", resize: "vertical" }} />
              : <div style={{ whiteSpace: "pre-wrap", fontSize: 14, lineHeight: "21px", border: "1px solid var(--border)", borderRadius: 8, padding: 16, background: "var(--surface)" }}>{s.text}</div>}
          </section>
        </>
      ) : (
        <section style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 }}>
          <Feld label="Absender"><input className="kb-eingabe" disabled={!bearbeitbar} value={s.partner?.name || ""} onChange={e => onAendern({ ...s, partner: { ...s.partner, name: e.target.value } })} /></Feld>
          <Feld label="Eingegangen am"><input className="kb-eingabe" type="date" disabled={!bearbeitbar} value={s.datum || ""} onChange={e => e.target.value && onAendern({ ...s, datum: e.target.value })} /></Feld>
          <div style={{ gridColumn: "1 / -1" }}><Feld label="Betreff"><input className="kb-eingabe" disabled={!bearbeitbar} value={s.betreff || ""} onChange={e => onAendern({ ...s, betreff: e.target.value })} /></Feld></div>
          {(a.felder || []).map(def => <div key={def[0]} style={{ gridColumn: def[2] === "lang" ? "1 / -1" : undefined }}>
            <FeldEingabe def={def} wert={s.felder?.[def[0]]} disabled={!bearbeitbar} onChange={(k, v) => onAendern({ ...s, felder: { ...s.felder, [k]: v } })} /></div>)}
        </section>
      )}

      {aus && !entwurf && !storniert && (
        <section style={{ display: "flex", gap: 12, alignItems: "end", flexWrap: "wrap" }}>
          <Feld label="Zugang beim AG am" hinweis="Rückschein, Empfangsbestätigung oder Antwort">
            <input className="kb-eingabe" type="date" disabled={!darf} value={s.versand?.zugang_am || ""} onChange={e => onAendern({ ...s, versand: { ...s.versand, zugang_am: e.target.value || null } }, { sofort: true })} style={{ width: 180 }} />
          </Feld>
          <Feld label="Nachweis"><input className="kb-eingabe" disabled={!darf} placeholder="z. B. Sendungsnummer, Bote Herr Kaya" value={s.versand?.nachweis || ""} onChange={e => onAendern({ ...s, versand: { ...s.versand, nachweis: e.target.value } })} style={{ width: 320 }} /></Feld>
        </section>
      )}

      <section style={{ display: "grid", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 500, flex: 1 }}>Anlagen</h3>
          {darf && !storniert && <><input ref={datei} type="file" multiple hidden onChange={e => e.target.files?.length && anlageHochladen([...e.target.files])} />
            <Knopf klein leise Icon={Upload} onClick={() => datei.current?.click()}>{aus ? "Rückschein oder Anlage" : "Scan des Schreibens"}</Knopf></>}
        </div>
        {(s.anlagen || []).length ? (s.anlagen || []).map(x => (
          <button key={x.pfad} className="kb-knopf leise klein" style={{ justifySelf: "start" }} onClick={() => anlageOeffnen(x.pfad)}><Paperclip size={16} strokeWidth={1.5} aria-hidden="true" /> {x.name}</button>
        )) : <span style={{ fontSize: 13, color: "var(--muted)" }}>Keine</span>}
      </section>
      <Feld label="Interne Notiz"><textarea className="kb-eingabe" rows={2} disabled={!darf} value={s.notiz || ""} onChange={e => onAendern({ ...s, notiz: e.target.value })} style={{ height: "auto", padding: 8, resize: "vertical" }} /></Feld>

      {versand && <VersandDialog s={s} land={land} tag={tag} onSchliessen={() => setVersand(false)}
        onVersenden={async v => {
          const frist = s.frist_manuell ? s.frist : fristBerechnen(s, { land, heute: tag })?.datum ?? s.frist ?? null;
          const g = await onAendern({ ...s, status: "versendet", versand: v, frist }, { sofort: true });
          setVersand(false);
          if (g && s.art === "mehrkosten" && s.nachtrag_id) onVersendet({ ...g, versand: v });
        }} />}
      {erledigen && <ErledigenDialog s={s} tag={tag} onSchliessen={() => setErledigen(false)}
        onErledigen={async e => { await onAendern({ ...s, status: "erledigt", ...e }, { sofort: true }); setErledigen(false); }} />}
    </div>
  );
}

function VersandDialog({ s, tag, onSchliessen, onVersenden }) {
  const [v, setV] = useState({ art: s.partner?.email ? "email" : "einschreiben", am: tag, zugang_am: null, nachweis: "" });
  const nachweisbar = ["einschreiben", "bote", "uebergabe"].includes(v.art);
  return (
    <Dialog titel={`${nr(s)} als versendet erfassen`} onSchliessen={onSchliessen}
      fuss={<><Knopf onClick={onSchliessen}>Abbrechen</Knopf><Knopf haupt Icon={Send} disabled={!v.am || !String(s.text || "").trim()} onClick={() => onVersenden(v)}>Versendet</Knopf></>}>
      <div style={{ display: "grid", gap: 12 }}>
        <Feld label="Versandart"><select className="kb-eingabe" value={v.art} onChange={e => setV({ ...v, art: e.target.value })}>{VERSANDARTEN.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Feld>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Feld label="Versendet am"><input className="kb-eingabe" type="date" value={v.am} onChange={e => setV({ ...v, am: e.target.value })} /></Feld>
          <Feld label="Zugang am (falls bekannt)"><input className="kb-eingabe" type="date" value={v.zugang_am || ""} onChange={e => setV({ ...v, zugang_am: e.target.value || null })} /></Feld>
        </div>
        <Feld label="Nachweis"><input className="kb-eingabe" placeholder="Sendungsnummer, Name des Boten …" value={v.nachweis} onChange={e => setV({ ...v, nachweis: e.target.value })} /></Feld>
        {!String(s.text || "").trim() && <Meldung art="fehler">Das Schreiben hat noch keinen Text.</Meldung>}
        <Meldung>{nachweisbar ? "Fristen laufen ab Zugang. Rückschein oder Bestätigung später als Anlage ablegen." : "Fristen laufen ab Zugang. Bei E-Mail, Fax oder Brief ist der Zugang schwer zu beweisen; eine Empfangsbestätigung oder Antwort des AG als Anlage ablegen. Prüft, ob der Vertrag eine bestimmte Form verlangt."} Nach dem Versand bleibt das Schreiben unverändert.</Meldung>
      </div>
    </Dialog>
  );
}

const ERLEDIGT_VORSCHLAG = { fertigstellung: "Abnahme erfolgt", zahlung: "Zahlung eingegangen", sicherheit: "Sicherheit gestellt", bedenken: "Entscheidung des AG", mehrkosten: "Beauftragt", ein_maengel: "Mängel beseitigt", ein_fristsetzung: "Erfüllt", vorbehalt: "Prüfbare Rechnung eingereicht" };
function ErledigenDialog({ s, tag, onSchliessen, onErledigen }) {
  const [e, setE] = useState({ erledigt_am: tag, erledigung: ERLEDIGT_VORSCHLAG[s.art] || "" });
  return (
    <Dialog titel={`${nr(s)} erledigen`} onSchliessen={onSchliessen}
      fuss={<><Knopf onClick={onSchliessen}>Abbrechen</Knopf><Knopf haupt Icon={Check} onClick={() => onErledigen(e)}>Erledigt</Knopf></>}>
      <div style={{ display: "grid", gap: 12 }}>
        <Feld label="Wie erledigt"><input className="kb-eingabe" value={e.erledigung} onChange={x => setE({ ...e, erledigung: x.target.value })} /></Feld>
        <Feld label="Am"><input className="kb-eingabe" type="date" value={e.erledigt_am} onChange={x => setE({ ...e, erledigt_am: x.target.value })} /></Feld>
        {s.art === "fertigstellung" && <Meldung>Abnahmedatum auch in den Vertragsfristen eintragen; ab dann laufen Gewährleistung und Schlussrechnung.</Meldung>}
      </div>
    </Dialog>
  );
}

// ── Fristen aller Projekte ─────────────────────────────────────────────────
export function FristenBereich({ speicher, projekte, onOeffnen, onZahl }) {
  const sd = useStammdaten();
  const land = sd.bundesland || "NW";
  const [liste, setListe] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [filter, setFilter] = useState("wir");
  const tag = heute();
  useEffect(() => {
    if (!speicher.schriftverkehrAlleLaden) { setListe([]); return; }
    speicher.schriftverkehrAlleLaden().then(setListe).catch(e => { setFehler(e.nutzerText || e.message); setListe([]); });
  }, [speicher]);
  const zeilen = useMemo(() => (liste ? fristenListe(liste, tag, { land }) : []), [liste, tag, land]);
  useEffect(() => { if (liste) onZahl?.(zeilen.filter(z => z.frist?.wer === "wir" && (z.stand === "abgelaufen" || z.stand === "bald")).length); }, [zeilen, liste, onZahl]);
  const name = id => projekte.find(p => p.id === id)?.name || "Projekt";
  const sichtbar = zeilen.filter(z => filter === "alle" || (filter === "wir" ? z.frist?.wer === "wir" : filter === "ag" ? z.frist?.wer === "ag" : z.stand === "laufend"));

  return (
    <div style={{ padding: "24px 32px", maxWidth: 1240, display: "grid", gap: 16, alignContent: "start" }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 24, lineHeight: "32px", fontWeight: 500 }}>Fristen</h1>
        <div style={{ color: "var(--text2)", fontSize: 13 }}>Aus dem Schriftverkehr aller Projekte, Werktage nach VOB/B mit Feiertagen ({land})</div>
      </div>
      {fehler && <Meldung art="fehler">{fehler}</Meldung>}
      <div role="tablist" style={{ display: "flex", gap: 4 }}>
        {[["wir", "Eigene Fristen"], ["ag", "Fristen des Auftraggebers"], ["laufend", "Laufende Behinderungen"], ["alle", "Alle"]].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className="kb-knopf leise klein"
            style={{ background: filter === k ? "var(--surface2)" : "transparent", boxShadow: filter === k ? "inset 0 0 0 1px var(--border)" : "none" }}>
            {l} <span className="kb-zahl" style={{ color: "var(--muted)" }}>{zeilen.filter(z => k === "alle" || (k === "laufend" ? z.stand === "laufend" : z.frist?.wer === k)).length}</span></button>
        ))}
      </div>
      {!liste ? <div style={{ color: "var(--text2)" }}>Lädt …</div> : !sichtbar.length
        ? <Leer titel="Keine offenen Fristen" text="Fristen entstehen aus Schreiben im Reiter Schriftverkehr eines Projekts." />
        : (
          <table className="kb-tabelle" style={{ width: "100%" }}>
            <thead><tr><th style={{ width: 110 }}>Frist</th><th style={{ width: 170 }}>Stand</th><th>Projekt</th><th>Schreiben</th><th>Nächster Schritt</th></tr></thead>
            <tbody>{sichtbar.map(z => (
              <tr key={z.s.id} onClick={() => onOeffnen(z.s.kalk_projekt_id)} style={{ cursor: "pointer" }}>
                <td className="kb-zahl">{z.frist ? datumText(z.frist.datum) : "–"}</td>
                <td style={{ color: STAND_FARBE[z.stand] }}>{z.stand === "laufend" ? `läuft seit ${datumText(z.s.felder?.seit || z.s.datum)}` : restText(z.rest)}</td>
                <td>{name(z.s.kalk_projekt_id)}</td>
                <td><span className="kb-zahl" style={{ color: "var(--muted)" }}>{nr(z.s)}</span> {artLabel(z.s.art)}{z.frist ? <span style={{ color: "var(--muted)" }}> · {z.frist.label}</span> : null}</td>
                <td style={{ fontSize: 13, color: "var(--text2)" }}>{z.schritt || ""}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
    </div>
  );
}
