// Akquise (2.35): Pipeline mit Terminen und Go/No-Go, Ergebnis mit Grund und
// Preisabstand, Auswertung der Trefferquote. Logik in lib/kalk/akquise.js.
import { useMemo, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Knopf, Feld, Dialog, Meldung, Leer, StatusPunkt, euro, datum, zahlLesen } from "./ui.jsx";
import {
  QUELLEN, VERGABEARTEN, AUSGAENGE, GRUENDE, KRITERIEN, EMPFEHLUNG_LABEL, bewertung, pipeline, auswertung, statusFuerAusgang,
  labelVon, wahrscheinlichkeit, preisabstand,
} from "../lib/kalk/akquise.js";

const heute = () => new Date().toLocaleDateString("sv-SE");
const betragLesen = t => (/^\d{1,3}(\.\d{3})+$/.test(String(t).trim()) ? Number(String(t).trim().replace(/\./g, "")) : zahlLesen(t));
const prozent = (x, n = 0) => (x == null ? "–" : `${(x * 100).toLocaleString("de-DE", { maximumFractionDigits: n, minimumFractionDigits: n })} %`);
const EMPF_FARBE = { ja: "var(--green, #15803d)", pruefen: "var(--akzent, #b45309)", nein: "var(--red)" };
const sichererLink = u => (/^https?:\/\//i.test(String(u || "").trim()) ? String(u).trim() : null);
const ZEITRAEUME = [["12", "Letzte 12 Monate"], ["jahr", "Dieses Jahr"], ["alle", "Alles"]];

function Kachel({ label, wert, zusatz, farbe }) {
  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: 12, padding: "12px 16px", background: "var(--surface)", minWidth: 180, flex: 1 }}>
      <div style={{ fontSize: 12.5, color: "var(--text2)" }}>{label}</div>
      <div className="kb-zahl" style={{ fontSize: 22, lineHeight: "30px", fontWeight: 500, color: farbe }}>{wert}</div>
      {zusatz && <div style={{ fontSize: 12.5, color: "var(--muted)" }}>{zusatz}</div>}
    </div>
  );
}

export function AkquiseBereich({ speicher, projekte, projektRecht, onOeffnen, onGeaendert, onFehler }) {
  const [ansicht, setAnsicht] = useState("pipeline");
  const [zeitraum, setZeitraum] = useState("12");
  const [offen, setOffen] = useState(null);
  const tag = heute();
  const pl = useMemo(() => pipeline(projekte, tag), [projekte, tag]);
  const von = zeitraum === "alle" ? null : zeitraum === "jahr" ? `${tag.slice(0, 4)}-01-01` : `${Number(tag.slice(0, 4)) - 1}${tag.slice(4)}`;
  const aw = useMemo(() => auswertung(projekte, { von }), [projekte, von]);
  const aw12 = useMemo(() => auswertung(projekte, { von: `${Number(tag.slice(0, 4)) - 1}${tag.slice(4)}` }), [projekte, tag]);
  const aktiv = projekte.find(p => p.id === offen) || null;

  const speichern = async (p, felder) => {
    try { await speicher.projektAendern(p.id, felder); await onGeaendert(); return true; }
    catch (e) { onFehler(e.nutzerText || e.message); return false; }
  };

  return (
    <div style={{ padding: "24px 32px", maxWidth: 1320, display: "grid", gap: 16, alignContent: "start" }}>
      <div>
        <h1 style={{ margin: 0, fontSize: 28, lineHeight: "36px", fontWeight: 500 }}>Akquise</h1>
        <div style={{ color: "var(--text2)", marginTop: 4 }}>Ausschreibungen und Angebote bis zur Entscheidung, Trefferquote und Gründe</div>
      </div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Kachel label="Offene Angebote" wert={pl.zeilen.length} zusatz={euro(pl.volumen)} />
        <Kachel label="Gewichtete Pipeline" wert={euro(pl.gewichtet)} zusatz="Volumen × Wahrscheinlichkeit" />
        <Kachel label="Trefferquote, 12 Monate" wert={prozent(aw12.quote)} zusatz={`${aw12.gewonnen} von ${aw12.angebote} entschiedenen Angeboten`} />
        <Kachel label="Abstand zum Bestbieter, 12 Monate" wert={aw12.preisabstand.median == null ? "–" : `${aw12.preisabstand.median > 0 ? "+" : ""}${prozent(aw12.preisabstand.median, 1)}`} zusatz={aw12.preisabstand.anzahl ? `Median aus ${aw12.preisabstand.anzahl} verlorenen Angeboten` : "Bestpreise bei Absagen eintragen"} farbe={aw12.preisabstand.median > 0.05 ? "var(--red)" : undefined} />
      </div>
      {(pl.abgabeUeberfaellig.length > 0 || pl.ohneEntscheidung.length > 0) && (
        <Meldung>
          {pl.abgabeUeberfaellig.length > 0 && <>Abgabetermin vorbei, aber nicht als abgegeben markiert: {pl.abgabeUeberfaellig.map(z => z.p.name).join(", ")}. </>}
          {pl.ohneEntscheidung.length > 0 && <>Bindefrist abgelaufen ohne Ergebnis: {pl.ohneEntscheidung.map(z => z.p.name).join(", ")}; beim Auftraggeber nachfragen und Ergebnis eintragen.</>}
        </Meldung>
      )}
      <div role="tablist" style={{ display: "flex", gap: 4 }}>
        {[["pipeline", "Pipeline"], ["auswertung", "Auswertung"]].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={ansicht === k} onClick={() => setAnsicht(k)} className="kb-knopf leise klein"
            style={{ background: ansicht === k ? "var(--surface2)" : "transparent", boxShadow: ansicht === k ? "inset 0 0 0 1px var(--border)" : "none" }}>{l}</button>
        ))}
        {ansicht === "auswertung" && <select className="kb-eingabe" aria-label="Zeitraum" value={zeitraum} onChange={e => setZeitraum(e.target.value)} style={{ width: "auto", height: 30, marginLeft: "auto" }}>
          {ZEITRAEUME.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
      </div>

      {ansicht === "pipeline" ? (pl.zeilen.length === 0
        ? <Leer titel="Keine offenen Ausschreibungen" text="Neue Anfragen als Projekt anlegen; hier erscheinen sie mit Terminen und Bewertung." />
        : (
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, overflow: "hidden" }}>
            <table className="kb-tabelle">
              <thead><tr><th>Projekt</th><th>Auftraggeber</th><th>Status</th><th>Nächster Termin</th><th>Bewertung</th><th className="r">Volumen</th><th className="r">Wahrsch.</th><th className="r">Gewichtet</th></tr></thead>
              <tbody>{pl.zeilen.map(z => (
                <tr key={z.p.id} onClick={() => setOffen(z.p.id)} tabIndex={0} onKeyDown={e => { if (e.key === "Enter") setOffen(z.p.id); }}>
                  <td style={{ fontWeight: 500 }}>{z.p.name}<div style={{ fontSize: 12, color: "var(--muted)", fontWeight: 400 }}>{labelVon(QUELLEN, z.p.akquise?.quelle) || "Quelle offen"}</div></td>
                  <td style={{ color: "var(--text2)" }}>{z.p.auftraggeber}</td>
                  <td><StatusPunkt status={z.p.status} /></td>
                  <td style={{ color: z.termin?.rest <= 3 ? "var(--red)" : z.termin?.rest <= 7 ? "var(--akzent, #b45309)" : "var(--text2)" }}>
                    {z.termin ? <>{z.termin.label} <span className="kb-zahl">{datum(z.termin.datum)}</span>{z.termin.rest <= 7 ? ` · ${z.termin.rest === 0 ? "heute" : `in ${z.termin.rest} T.`}` : ""}</> : "–"}</td>
                  <td>{z.bewertung ? <span style={{ color: EMPF_FARBE[z.bewertung.empfehlung] }}>{EMPFEHLUNG_LABEL[z.bewertung.empfehlung]} <span className="kb-zahl">{z.bewertung.punkte}</span></span> : <span style={{ color: "var(--muted)" }}>offen</span>}</td>
                  <td className="r kb-zahl">{z.volumen ? euro(z.volumen) : "–"}</td>
                  <td className="r kb-zahl">{z.wahrscheinlichkeit} %</td>
                  <td className="r kb-zahl">{euro(z.gewichtet)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )) : <Auswertung aw={aw} onOeffnen={setOffen} />}

      {aktiv && <AkquiseDialog p={aktiv} darf={projektRecht(aktiv.id) >= 2} onSchliessen={() => setOffen(null)} onOeffnen={() => onOeffnen(aktiv.id)}
        onSpeichern={async felder => { if (await speichern(aktiv, felder)) setOffen(null); }} />}
    </div>
  );
}

function Balken({ anteil }) {
  return <span aria-hidden="true" style={{ display: "inline-block", width: 120, height: 6, borderRadius: 3, background: "var(--surface2)", verticalAlign: "middle", marginRight: 8 }}>
    <span style={{ display: "block", width: `${Math.round((anteil || 0) * 100)}%`, height: 6, borderRadius: 3, background: "var(--text2)" }} /></span>;
}

function Auswertung({ aw, onOeffnen }) {
  const gruppenTabelle = (titel, liste) => (
    <section style={{ display: "grid", gap: 8 }}>
      <h3 style={{ margin: 0, fontSize: 15, fontWeight: 500 }}>{titel}</h3>
      <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, overflow: "hidden" }}>
        <table className="kb-tabelle"><thead><tr><th>{titel.replace("Nach ", "")}</th><th className="r">Angebote</th><th className="r">Erhalten</th><th>Quote</th><th className="r">Volumen erhalten</th></tr></thead>
          <tbody>{liste.map(g => <tr key={g.name}><td>{g.name}</td><td className="r kb-zahl">{g.angebote}</td><td className="r kb-zahl">{g.gewonnen}</td>
            <td className="kb-zahl"><Balken anteil={g.quote} />{prozent(g.quote)}</td><td className="r kb-zahl">{euro(g.volumenGewonnen)}</td></tr>)}</tbody></table>
      </div>
    </section>
  );
  const gruende = (titel, liste) => liste.length > 0 && (
    <section style={{ display: "grid", gap: 6, border: "1px solid var(--border)", borderRadius: 12, padding: 16, background: "var(--surface)" }}>
      <h3 style={{ margin: 0, fontSize: 15, fontWeight: 500 }}>{titel}</h3>
      {liste.map(g => { const max = liste[0].anzahl; return <div key={g.grund} style={{ display: "flex", alignItems: "center", fontSize: 13 }}><Balken anteil={g.anzahl / max} /><span style={{ flex: 1 }}>{g.label}</span><span className="kb-zahl">{g.anzahl}</span></div>; })}
    </section>
  );
  if (!aw.entschieden) return <Leer titel="Noch keine Entscheidungen" text="Sobald ihr bei Angeboten das Ergebnis eintragt, entsteht hier die Trefferquote mit Gründen und Preisabstand." />;
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <Kachel label="Trefferquote nach Anzahl" wert={prozent(aw.quote)} zusatz={`${aw.gewonnen} von ${aw.angebote} abgegebenen Angeboten`} />
        <Kachel label="Trefferquote nach Volumen" wert={prozent(aw.quoteVolumen)} zusatz={`${euro(aw.volumenGewonnen)} erhalten`} />
        <Kachel label="Nicht angeboten" wert={aw.nichtAbgegeben} zusatz={aw.aufgehoben ? `${aw.aufgehoben} aufgehoben` : "bewusst abgesagt"} />
      </div>
      {aw.hinweis && <Meldung>{aw.hinweis}</Meldung>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 12 }}>
        {gruende("Gründe für Absagen", aw.gruendeVerloren)}{gruende("Gründe für Zusagen", aw.gruendeGewonnen)}{gruende("Warum nicht angeboten", aw.gruendeNicht)}
      </div>
      {aw.preisabstand.liste.length > 0 && (
        <section style={{ display: "grid", gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 500 }}>Abstand zum Bestbieter</h3>
          <div style={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 12, overflow: "hidden" }}>
            <table className="kb-tabelle"><thead><tr><th>Projekt</th><th>Auftraggeber</th><th className="r">Unser Preis</th><th className="r">Bestpreis</th><th className="r">Abstand</th><th className="r">Rang</th></tr></thead>
              <tbody>{aw.preisabstand.liste.map(({ p, abstand, rang }) => (
                <tr key={p.id} onClick={() => onOeffnen(p.id)}><td>{p.name}</td><td style={{ color: "var(--text2)" }}>{p.auftraggeber}</td>
                  <td className="r kb-zahl">{euro(Number(p.akquise?.ergebnis?.unser_preis) || p.summe)}</td><td className="r kb-zahl">{euro(p.akquise?.ergebnis?.bester_preis)}</td>
                  <td className="r kb-zahl" style={{ color: abstand > 0.05 ? "var(--red)" : undefined }}>{abstand > 0 ? "+" : ""}{prozent(abstand, 1)}</td>
                  <td className="r kb-zahl">{rang ? `${rang}${p.akquise?.ergebnis?.bieter ? ` von ${p.akquise.ergebnis.bieter}` : ""}` : "–"}</td></tr>
              ))}</tbody></table>
          </div>
        </section>
      )}
      {gruppenTabelle("Nach Auftraggeber", aw.nachAuftraggeber)}
      {gruppenTabelle("Nach Quelle", aw.nachQuelle)}
    </div>
  );
}

function AkquiseDialog({ p, darf, onSchliessen, onSpeichern, onOeffnen }) {
  const [a, setA] = useState(() => ({ bewertung: {}, ergebnis: {}, ...(p.akquise || {}) }));
  const [abgabe, setAbgabe] = useState(p.abgabe_am || "");
  const [status, setStatus] = useState(p.status);
  const set = f => setA(x => ({ ...x, ...f }));
  const setE = f => setA(x => ({ ...x, ergebnis: { ...x.ergebnis, ...f } }));
  const b = bewertung(a.bewertung);
  const aus = a.ergebnis?.ausgang || "";
  const link = sichererLink(a.link);
  const zahlFeld = (label, wert, onWert, breite) => (
    <Feld label={label}><input className="kb-eingabe kb-zahl" inputMode="decimal" disabled={!darf} defaultValue={wert ?? ""} style={breite ? { width: breite } : undefined}
      onBlur={e => onWert(e.target.value.trim() === "" ? null : betragLesen(e.target.value))} /></Feld>
  );
  const speichern = () => {
    const ergebnis = aus ? { ...a.ergebnis, am: a.ergebnis.am || heute(), unser_preis: a.ergebnis.unser_preis ?? (Number(p.summe) || null) } : {};
    const neuStatus = aus ? statusFuerAusgang(aus) : a.entscheidung === "nicht_bieten" ? "verloren" : status;
    onSpeichern({ akquise: { ...a, ergebnis }, abgabe_am: abgabe || null, status: neuStatus });
  };
  return (
    <Dialog titel={p.name} breite={760} onSchliessen={onSchliessen}
      fuss={<><Knopf leise onClick={onOeffnen}>Projekt öffnen</Knopf><span style={{ flex: 1 }} /><Knopf onClick={onSchliessen}>Abbrechen</Knopf>{darf && <Knopf haupt onClick={speichern}>Speichern</Knopf>}</>}>
      <div style={{ display: "grid", gap: 20 }}>
        <section style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
          <Feld label="Quelle"><select className="kb-eingabe" disabled={!darf} value={a.quelle || ""} onChange={e => set({ quelle: e.target.value || null })}>
            <option value="">offen</option>{QUELLEN.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Feld>
          <Feld label="Vergabeart"><select className="kb-eingabe" disabled={!darf} value={a.vergabeart || ""} onChange={e => set({ vergabeart: e.target.value || null })}>
            <option value="">offen</option>{VERGABEARTEN.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Feld>
          <Feld label="Status"><select className="kb-eingabe" disabled={!darf || !!aus} value={status} onChange={e => setStatus(e.target.value)}>
            <option value="anfrage">Anfrage</option><option value="in_bearbeitung">In Bearbeitung</option><option value="abgegeben">Abgegeben</option></select></Feld>
          <Feld label="Vergabenummer"><input className="kb-eingabe" disabled={!darf} value={a.vergabenummer || ""} onChange={e => set({ vergabenummer: e.target.value })} /></Feld>
          <div style={{ gridColumn: "span 2" }}><Feld label="Link zur Vergabeplattform">
            <div style={{ display: "flex", gap: 8 }}><input className="kb-eingabe" disabled={!darf} value={a.link || ""} placeholder="https://" onChange={e => set({ link: e.target.value })} />
              {link && <a className="kb-knopf leise klein" href={link} target="_blank" rel="noopener noreferrer" aria-label="Plattform öffnen"><ExternalLink size={16} strokeWidth={1.5} /></a>}</div></Feld></div>
          <Feld label="Bieterfragen bis"><input type="date" className="kb-eingabe" disabled={!darf} value={a.bieterfragen_bis || ""} onChange={e => set({ bieterfragen_bis: e.target.value || null })} /></Feld>
          <Feld label="Ortsbesichtigung"><input type="date" className="kb-eingabe" disabled={!darf} value={a.besichtigung_am || ""} onChange={e => set({ besichtigung_am: e.target.value || null })} /></Feld>
          <Feld label="Abgabe am"><input type="date" className="kb-eingabe" disabled={!darf} value={abgabe} onChange={e => setAbgabe(e.target.value)} /></Feld>
          <Feld label="Bindefrist bis"><input type="date" className="kb-eingabe" disabled={!darf} value={a.bindefrist_bis || ""} onChange={e => set({ bindefrist_bis: e.target.value || null })} /></Feld>
          {zahlFeld(Number(p.summe) > 0 ? `Volumen (aus LV: ${euro(p.summe)})` : "Geschätztes Volumen (€)", a.volumen, v => set({ volumen: v }))}
          {zahlFeld(`Wahrscheinlichkeit % (leer: ${wahrscheinlichkeit({ ...p, akquise: {} })} %)`, a.wahrscheinlichkeit, v => set({ wahrscheinlichkeit: v == null ? null : Math.max(0, Math.min(100, Math.round(v))) }))}
        </section>

        <section style={{ display: "grid", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 500 }}>Bieten oder nicht</h3>
            {b && <span style={{ fontSize: 13, color: EMPF_FARBE[b.empfehlung] }}>{EMPFEHLUNG_LABEL[b.empfehlung]} · {b.punkte} von 100{!b.vollstaendig ? " (noch nicht alles bewertet)" : ""}</span>}
          </div>
          {KRITERIEN.map(([k, l]) => (
            <div key={k} style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 13.5 }}>
              <span style={{ flex: 1 }}>{l}</span>
              <div role="radiogroup" aria-label={l} style={{ display: "flex", gap: 2 }}>
                {[1, 2, 3, 4, 5].map(v => <button key={v} role="radio" aria-checked={Number(a.bewertung?.[k]) === v} disabled={!darf}
                  onClick={() => set({ bewertung: { ...a.bewertung, [k]: Number(a.bewertung?.[k]) === v ? null : v } })} className="kb-knopf leise klein"
                  style={{ width: 32, justifyContent: "center", background: Number(a.bewertung?.[k]) === v ? "var(--surface2)" : "transparent", boxShadow: Number(a.bewertung?.[k]) === v ? "inset 0 0 0 1px var(--border)" : "none" }}>{v}</button>)}
              </div>
            </div>
          ))}
          <span style={{ fontSize: 12.5, color: "var(--muted)" }}>1 = schlecht, 5 = gut. Eine 1 bei einem Kriterium heißt mindestens „Prüfen“.</span>
          {b?.kritisch.length > 0 && <Meldung>Kritisch: {b.kritisch.join(", ")}</Meldung>}
        </section>

        <section style={{ display: "grid", gap: 12 }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 500 }}>Ergebnis</h3>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
            <Feld label="Ausgang"><select className="kb-eingabe" aria-label="Ausgang" disabled={!darf} value={aus} onChange={e => setE({ ausgang: e.target.value || null, grund: null })}>
              <option value="">noch offen</option>{AUSGAENGE.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Feld>
            {aus && <Feld label="Grund"><select className="kb-eingabe" aria-label="Grund" disabled={!darf} value={a.ergebnis?.grund || ""} onChange={e => setE({ grund: e.target.value || null })}>
              <option value="">bitte wählen</option>{(GRUENDE[aus] || []).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Feld>}
            {aus && <Feld label="Entschieden am"><input type="date" className="kb-eingabe" disabled={!darf} value={a.ergebnis?.am || heute()} onChange={e => setE({ am: e.target.value })} /></Feld>}
          </div>
          {(aus === "gewonnen" || aus === "verloren") && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12 }}>
              {zahlFeld("Unser Preis netto", a.ergebnis?.unser_preis ?? (Number(p.summe) || null), v => setE({ unser_preis: v }))}
              {zahlFeld("Bester Preis netto", a.ergebnis?.bester_preis, v => setE({ bester_preis: v }))}
              {zahlFeld("Unser Rang", a.ergebnis?.rang, v => setE({ rang: v }))}
              {zahlFeld("Anzahl Bieter", a.ergebnis?.bieter, v => setE({ bieter: v }))}
            </div>
          )}
          {aus === "verloren" && preisabstand({ ...p, akquise: a }) != null && <span style={{ fontSize: 13, color: "var(--text2)" }}>Abstand zum Bestbieter: {prozent(preisabstand({ ...p, akquise: a }), 1)}</span>}
          {aus && <Feld label="Wettbewerber und Notiz"><textarea className="kb-eingabe" rows={2} disabled={!darf} value={a.ergebnis?.notiz || ""} onChange={e => setE({ notiz: e.target.value })} style={{ height: "auto", padding: 8, resize: "vertical" }} /></Feld>}
          {aus && <span style={{ fontSize: 12.5, color: "var(--muted)" }}>Beim Speichern wird das Projekt auf „{aus === "gewonnen" ? "Auftrag" : "Verloren"}“ gesetzt. {aus === "verloren" ? "Den Bestpreis gibt es bei öffentlichen Vergaben im Submissionsergebnis oder auf Nachfrage." : ""}</span>}
        </section>
      </div>
    </Dialog>
  );
}

