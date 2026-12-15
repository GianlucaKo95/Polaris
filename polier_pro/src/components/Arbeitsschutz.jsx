// Bausteine für den Arbeitsschutz (2.32): Gefährdungsbeurteilung bearbeiten,
// Unterweisung mit Unterschriften durchführen, Nachweise drucken.
// Genutzt in views/ArbeitsschutzView.jsx (Büro) und views/BaustelleArbeitsschutzView.jsx.
import { useState } from "react";
import { Plus, Trash2, Check, Printer, PenLine } from "lucide-react";
import { UnterschriftPad } from "./UnterschriftPad.jsx";
import {
  STOP, RISIKO, GB_VORLAGEN, UNTERWEISUNG_VORLAGEN, taetigkeitAusVorlage, neueTaetigkeit, neueGefaehrdung, neueMassnahme, gbPruefen,
  unterweisungAusVorlage, unterweisungHtml, gbHtml, normName,
} from "../lib/arbeitsschutz.js";

export const zahl = { fontFamily: "var(--font-zahl)", fontVariantNumeric: "tabular-nums" };
export const feld = { boxSizing: "border-box", width: "100%", height: 40, padding: "0 10px", background: "var(--surface)", color: "var(--text)",
  border: "1px solid var(--border2)", borderRadius: 8, fontFamily: "inherit", fontSize: 15 };
export const knopf = (haupt = false) => ({ height: 40, padding: "0 14px", borderRadius: 8, fontFamily: "inherit", fontSize: 14, cursor: "pointer",
  display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, whiteSpace: "nowrap", fontWeight: haupt ? 500 : 400,
  border: haupt ? "none" : "1px solid var(--border2)", background: haupt ? "var(--text)" : "var(--surface)", color: haupt ? "var(--surface)" : "var(--text)" });
export const karte = { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, padding: 16 };
export const heuteIso = () => new Date().toLocaleDateString("sv-SE");
export const datumDe = s => (s ? String(s).slice(0, 10).split("-").reverse().join(".") : "–");
const RISIKO_FARBE = { hoch: "var(--red)", mittel: "var(--akzent)", gering: "var(--green)" };

export async function drucken(html, name) {
  const { druckePDF } = await import("../lib/pdf.jsx");
  await druckePDF(html, name);
}

// ── Gefährdungsbeurteilung ────────────────────────────────────────────────
export function GbEditor({ gb, darfBearbeiten, darfAbhaken, baustelle, firma, onSpeichern, onFreigeben, onNeueFassung, onLoeschen }) {
  const [g, setG] = useState(gb);
  const [geaendert, setGeaendert] = useState(false);
  const frei = gb.status === "freigegeben";
  const edit = darfBearbeiten && !frei;
  const pruefung = gbPruefen(g);
  const setze = taetigkeiten => { setG(x => ({ ...x, taetigkeiten })); setGeaendert(true); };
  const t = g.taetigkeiten || [];
  const setT = (i, felder) => setze(t.map((x, j) => (j === i ? { ...x, ...felder } : x)));
  const setGef = (i, k, felder) => setT(i, { gefaehrdungen: t[i].gefaehrdungen.map((x, j) => (j === k ? { ...x, ...felder } : x)) });
  const setM = (i, k, m, felder) => setGef(i, k, { massnahmen: t[i].gefaehrdungen[k].massnahmen.map((x, j) => (j === m ? { ...x, ...felder } : x)) });
  const abhaken = async (i, k, m, wert) => {
    const neu = t.map((x, a) => (a !== i ? x : { ...x, gefaehrdungen: x.gefaehrdungen.map((y, b) => (b !== k ? y : { ...y, massnahmen: y.massnahmen.map((z, c) => (c !== m ? z : { ...z, erledigt: wert })) })) }));
    setG(x => ({ ...x, taetigkeiten: neu }));
    await onSpeichern({ ...g, taetigkeiten: neu });
  };
  const vorhanden = new Set(t.map(x => x.taetigkeit));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <span style={{ fontSize: 13, color: frei ? "var(--green)" : "var(--text2)" }}>{frei ? `Freigegeben am ${datumDe(gb.freigegeben_am)}${gb.freigegeben_name ? ` von ${gb.freigegeben_name}` : ""}` : "Entwurf"} · Stand {datumDe(gb.datum)}</span>
        <span style={{ flex: 1 }} />
        <button style={knopf()} onClick={() => drucken(gbHtml(g, { baustelle, firma }), `Gefaehrdungsbeurteilung_${String(baustelle).replace(/[^\wäöüÄÖÜß-]+/g, "_")}.pdf`)}><Printer size={16} aria-hidden="true" /> PDF</button>
        {edit && geaendert && <button style={knopf(true)} onClick={async () => { await onSpeichern(g); setGeaendert(false); }}>Speichern</button>}
        {edit && !geaendert && <button style={knopf(true)} disabled={!t.length} onClick={() => onFreigeben(g)}><Check size={16} aria-hidden="true" /> Freigeben</button>}
        {darfBearbeiten && frei && <button style={knopf()} onClick={() => onNeueFassung(g)}>Neue Fassung</button>}
        {edit && onLoeschen && <button style={knopf()} onClick={onLoeschen} aria-label="Entwurf löschen"><Trash2 size={16} aria-hidden="true" /></button>}
      </div>
      {pruefung.hinweise.length > 0 && <div role="status" style={{ padding: "10px 12px", borderRadius: 8, background: "var(--surface2)", fontSize: 13.5, color: "var(--text2)" }}>{pruefung.hinweise.map(h => <div key={h}>{h}</div>)}</div>}
      {t.map((x, i) => (
        <div key={x.id} style={karte}>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {edit ? <input style={{ ...feld, fontWeight: 500 }} value={x.taetigkeit} onChange={e => setT(i, { taetigkeit: e.target.value })} aria-label="Tätigkeit" placeholder="Tätigkeit" />
              : <div style={{ fontWeight: 500, fontSize: 15, flex: 1 }}>{x.taetigkeit}</div>}
            {edit && <button style={{ ...knopf(), width: 40, padding: 0 }} aria-label={`${x.taetigkeit} entfernen`} onClick={() => setze(t.filter((_, j) => j !== i))}><Trash2 size={16} /></button>}
          </div>
          {x.gefaehrdungen.map((y, k) => (
            <div key={y.id} style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--border)" }}>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                {edit ? <input style={{ ...feld, flex: "1 1 240px", width: "auto" }} value={y.gefaehrdung} onChange={e => setGef(i, k, { gefaehrdung: e.target.value })} aria-label="Gefährdung" placeholder="Gefährdung" />
                  : <span style={{ flex: 1, fontSize: 14 }}>{y.gefaehrdung}</span>}
                {edit ? <select style={{ ...feld, width: 120 }} value={y.risiko} aria-label={`Risiko ${y.gefaehrdung}`} onChange={e => setGef(i, k, { risiko: e.target.value })}>
                  {Object.entries(RISIKO).map(([w, l]) => <option key={w} value={w}>{l}</option>)}</select>
                  : <span style={{ fontSize: 13, color: RISIKO_FARBE[y.risiko] }}>Risiko {RISIKO[y.risiko]}</span>}
                {edit && <button style={{ ...knopf(), width: 40, padding: 0 }} aria-label="Gefährdung entfernen" onClick={() => setT(i, { gefaehrdungen: x.gefaehrdungen.filter((_, j) => j !== k) })}><Trash2 size={16} /></button>}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8, paddingLeft: 12 }}>
                {y.massnahmen.map((m, c) => (
                  <div key={m.id} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    {frei && (darfAbhaken || darfBearbeiten)
                      ? <input type="checkbox" checked={!!m.erledigt} onChange={e => abhaken(i, k, c, e.target.checked)} aria-label={`Umgesetzt: ${m.text}`} style={{ width: 18, height: 18 }} />
                      : frei ? (m.erledigt ? <Check size={16} aria-label="umgesetzt" style={{ color: "var(--green)" }} /> : <span aria-label="offen" style={{ width: 14, height: 14, borderRadius: 7, border: "1.5px solid var(--muted)", display: "inline-block" }} />) : null}
                    {edit ? <>
                      <select style={{ ...feld, width: 180 }} value={m.art} aria-label="Art der Maßnahme" onChange={e => setM(i, k, c, { art: e.target.value })}>
                        {Object.entries(STOP).map(([w, l]) => <option key={w} value={w}>{w} · {l}</option>)}</select>
                      <input style={{ ...feld, flex: "2 1 260px", width: "auto" }} value={m.text} placeholder="Maßnahme" aria-label="Maßnahme" onChange={e => setM(i, k, c, { text: e.target.value })} />
                      <input style={{ ...feld, flex: "1 1 140px", width: "auto" }} value={m.verantwortlich} placeholder="Verantwortlich" aria-label="Verantwortlich" onChange={e => setM(i, k, c, { verantwortlich: e.target.value })} />
                      <button style={{ ...knopf(), width: 40, padding: 0 }} aria-label="Maßnahme entfernen" onClick={() => setGef(i, k, { massnahmen: y.massnahmen.filter((_, j) => j !== c) })}><Trash2 size={16} /></button>
                    </> : <span style={{ fontSize: 14, color: m.erledigt ? "var(--text2)" : "var(--text)" }}><span style={{ color: "var(--muted)", ...zahl }}>{m.art}</span> {m.text}{m.verantwortlich ? <span style={{ color: "var(--muted)" }}> · {m.verantwortlich}</span> : null}</span>}
                  </div>
                ))}
                {edit && <button style={{ ...knopf(), height: 32, alignSelf: "flex-start" }} onClick={() => setGef(i, k, { massnahmen: [...y.massnahmen, neueMassnahme()] })}><Plus size={14} /> Maßnahme</button>}
              </div>
            </div>
          ))}
          {edit && <button style={{ ...knopf(), height: 32, marginTop: 12 }} onClick={() => setT(i, { gefaehrdungen: [...x.gefaehrdungen, neueGefaehrdung()] })}><Plus size={14} /> Gefährdung</button>}
        </div>
      ))}
      {edit && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <select style={{ ...feld, width: "auto", minWidth: 280 }} value="" aria-label="Tätigkeit aus Vorlage" onChange={e => { const v = GB_VORLAGEN[Number(e.target.value)]; if (v) setze([...t, taetigkeitAusVorlage(v)]); }}>
          <option value="">Tätigkeit aus Vorlage hinzufügen …</option>
          {GB_VORLAGEN.map((v, n) => <option key={n} value={n} disabled={vorhanden.has(v.taetigkeit)}>{v.taetigkeit}</option>)}
        </select>
        <button style={knopf()} onClick={() => setze([...t, neueTaetigkeit("")])}><Plus size={16} /> Eigene Tätigkeit</button>
      </div>}
      <div style={{ fontSize: 12.5, color: "var(--muted)" }}>Vorlagen sind Vorschläge. Maßnahmen nach STOP: Ersatz vor technischen vor organisatorischen vor persönlichen. Fachkraft für Arbeitssicherheit einbeziehen.</div>
    </div>
  );
}

// ── Unterweisung durchführen ──────────────────────────────────────────────
// Ablauf auf dem Handy: Thema wählen, Punkte vortragen, jeder Teilnehmer unterschreibt, abschließen.
export function UnterweisungDurchfuehren({ start = null, teilnehmerVorschlag = [], durchgefuehrtVon = "", onSpeichern, onAbbrechen }) {
  const [u, setU] = useState(() => start || unterweisungAusVorlage("allgemein", { durchgefuehrt_von: durchgefuehrtVon, datum: heuteIso() }));
  const [neu, setNeu] = useState("");
  const [unterschreibt, setUnterschreibt] = useState(null);   // Name
  const [laeuft, setLaeuft] = useState(false);
  const namen = new Set(u.teilnehmer.map(t => normName(t.name)));
  const hinzu = name => { const n = String(name).trim(); if (!n || namen.has(normName(n))) return; setU(x => ({ ...x, teilnehmer: [...x.teilnehmer, { name: n }] })); };
  const unterschrieben = u.teilnehmer.filter(t => t.unterschrift).length;
  const speichern = async abschliessen => {
    setLaeuft(true);
    try { await onSpeichern({ ...u, teilnehmer: u.teilnehmer.filter(t => t.unterschrift || !abschliessen), abgeschlossen: abschliessen }); }
    finally { setLaeuft(false); }
  };
  if (unterschreibt) {
    return (
      <div style={karte}>
        <div style={{ fontWeight: 500, fontSize: 16 }}>{unterschreibt}</div>
        <div style={{ fontSize: 13.5, color: "var(--text2)", margin: "4px 0 12px" }}>Ich habe an der Unterweisung „{u.thema}“ teilgenommen und den Inhalt verstanden.</div>
        <UnterschriftPad label="Unterschrift" hoehe={160} onSave={bild => { setU(x => ({ ...x, teilnehmer: x.teilnehmer.map(t => (t.name === unterschreibt ? { ...t, unterschrift: bild, zeit: new Date().toISOString() } : t)) })); setUnterschreibt(null); }} />
        <button style={{ ...knopf(), width: "100%", marginTop: 8 }} onClick={() => setUnterschreibt(null)}>Zurück</button>
      </div>
    );
  }
  return (
    <div style={{ ...karte, display: "flex", flexDirection: "column", gap: 12 }}>
      <label style={{ fontSize: 13, color: "var(--text2)" }}>Thema
        <select style={{ ...feld, marginTop: 4 }} value={u.vorlage} onChange={e => setU(x => ({ ...unterweisungAusVorlage(e.target.value), teilnehmer: x.teilnehmer, datum: x.datum, durchgefuehrt_von: x.durchgefuehrt_von, projekt_id: x.projekt_id, id: x.id }))}>
          {UNTERWEISUNG_VORLAGEN.map(v => <option key={v.id} value={v.id}>{v.thema}{v.jaehrlich ? " (jährlich)" : ""}</option>)}
        </select>
      </label>
      <div>
        <div style={{ fontSize: 13, color: "var(--text2)", marginBottom: 6 }}>Inhalt (vortragen und besprechen)</div>
        <ol style={{ margin: 0, paddingLeft: 20, display: "grid", gap: 4, fontSize: 14.5, lineHeight: 1.45 }}>{u.punkte.map((p, i) => <li key={i}>{p}</li>)}</ol>
        <input style={{ ...feld, marginTop: 8 }} placeholder="Weiteren Punkt ergänzen (Enter)" aria-label="Weiterer Punkt"
          onKeyDown={e => { if (e.key === "Enter" && e.currentTarget.value.trim()) { const v = e.currentTarget.value.trim(); setU(x => ({ ...x, punkte: [...x.punkte, v] })); e.currentTarget.value = ""; } }} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <label style={{ fontSize: 13, color: "var(--text2)" }}>Datum<input type="date" style={{ ...feld, marginTop: 4 }} value={u.datum || ""} onChange={e => setU(x => ({ ...x, datum: e.target.value }))} /></label>
        <label style={{ fontSize: 13, color: "var(--text2)" }}>Durchgeführt von<input style={{ ...feld, marginTop: 4 }} value={u.durchgefuehrt_von} onChange={e => setU(x => ({ ...x, durchgefuehrt_von: e.target.value }))} /></label>
      </div>
      <div>
        <div style={{ fontSize: 13, color: "var(--text2)", marginBottom: 6 }}>Teilnehmer · {unterschrieben} von {u.teilnehmer.length} unterschrieben</div>
        {u.teilnehmer.map(t => (
          <div key={t.name} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 0", borderTop: "1px solid var(--border)" }}>
            <span style={{ flex: 1 }}>{t.name}</span>
            {t.unterschrift ? <span style={{ color: "var(--green)", display: "inline-flex", gap: 4, alignItems: "center", fontSize: 13.5 }}><Check size={16} aria-hidden="true" /> unterschrieben</span>
              : <button style={{ ...knopf(true), height: 36 }} onClick={() => setUnterschreibt(t.name)}><PenLine size={16} aria-hidden="true" /> Unterschreiben</button>}
            <button style={{ ...knopf(), width: 36, height: 36, padding: 0 }} aria-label={`${t.name} entfernen`} onClick={() => setU(x => ({ ...x, teilnehmer: x.teilnehmer.filter(y => y.name !== t.name) }))}><Trash2 size={15} /></button>
          </div>
        ))}
        {teilnehmerVorschlag.filter(n => !namen.has(normName(n))).length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
            {teilnehmerVorschlag.filter(n => !namen.has(normName(n))).map(n => <button key={n} style={{ ...knopf(), height: 32, fontSize: 13.5 }} onClick={() => hinzu(n)}><Plus size={14} /> {n}</button>)}
            <button style={{ ...knopf(), height: 32, fontSize: 13.5 }} onClick={() => teilnehmerVorschlag.forEach(hinzu)}>Alle aus den Kolonnen</button>
          </div>
        )}
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <input style={feld} placeholder="Name (z. B. Nachunternehmer)" aria-label="Teilnehmer hinzufügen" value={neu} onChange={e => setNeu(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { hinzu(neu); setNeu(""); } }} />
          <button style={knopf()} disabled={!neu.trim()} onClick={() => { hinzu(neu); setNeu(""); }}>Hinzufügen</button>
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button style={{ ...knopf(), flex: 1 }} disabled={laeuft} onClick={onAbbrechen}>Abbrechen</button>
        <button style={{ ...knopf(), flex: 1 }} disabled={laeuft} onClick={() => speichern(false)}>Zwischenspeichern</button>
        <button style={{ ...knopf(true), flex: 2 }} disabled={laeuft || !unterschrieben || !u.datum} onClick={() => speichern(true)}>Abschließen ({unterschrieben})</button>
      </div>
      {u.teilnehmer.length > unterschrieben && unterschrieben > 0 && <div style={{ fontSize: 12.5, color: "var(--muted)" }}>Beim Abschließen zählen nur Teilnehmer mit Unterschrift.</div>}
    </div>
  );
}

export function UnterweisungZeile({ u, baustelle = "", firma = "", onWeiter }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderTop: "1px solid var(--border)", flexWrap: "wrap" }}>
      <span style={{ ...zahl, color: "var(--text2)", minWidth: 84 }}>{datumDe(u.datum)}</span>
      <span style={{ flex: "1 1 200px", minWidth: 0 }}>{u.thema}{baustelle ? <span style={{ color: "var(--muted)" }}> · {baustelle}</span> : null}
        <span style={{ display: "block", fontSize: 12.5, color: "var(--muted)" }}>{(u.teilnehmer || []).length} Teilnehmer{u.durchgefuehrt_von ? ` · ${u.durchgefuehrt_von}` : ""}{u.abgeschlossen ? "" : " · nicht abgeschlossen"}</span></span>
      {!u.abgeschlossen && onWeiter && <button style={{ ...knopf(), height: 34 }} onClick={onWeiter}>Fortsetzen</button>}
      <button style={{ ...knopf(), height: 34 }} onClick={() => drucken(unterweisungHtml(u, { baustelle, firma }), `Unterweisung_${u.datum || ""}_${String(u.thema).replace(/[^\wäöüÄÖÜß-]+/g, "_").slice(0, 30)}.pdf`)}><Printer size={15} aria-hidden="true" /> Nachweis</button>
    </div>
  );
}
