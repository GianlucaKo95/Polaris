// Planmanagement (2.28): Planliste mit Index und Revision, Freigabe,
// Verteilung an Nachunternehmer mit Empfangsnachweis. Logik in lib/kalk/plaene.js.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Upload, Send, Printer, Search, FileText, Copy, Mail, AlertTriangle, Check, Trash2, GitCompare, Plus, Layers } from "lucide-react";
import { PlanVergleich } from "../components/PlanVergleich.jsx";
import { Knopf, Feld, Dialog, Meldung, Leer, datum, zeitpunkt } from "./ui.jsx";
import { useStammdaten } from "./stammdaten.js";
import {
  PLANARTEN, PLANART_LABEL, PLANSTATUS, dateinameLesen, dateiEinordnen, aktuellerStand, juengsterStand, staendeVon, freigabeAenderungen,
  empfaengerAusVergaben, empfaengerSchluessel, verteilerMatrix, verteilungJePlan, nachzuschicken, versandPruefen, versandText, mailtoLink,
  planLink, indexText, groesseText, planlisteHtml,
} from "../lib/kalk/plaene.js";

const VERGLEICHBAR = /\.(pdf|dxf|dwg|ifc)$/i;
// Stände, die sich als Bild übereinanderlegen lassen (components/PlanVergleich.jsx)
const UEBERLAGERBAR = /\.(pdf|png|jpe?g)$/i;
const STATUS_FARBE = { freigegeben: "var(--green)", vorabzug: "var(--muted)", ueberholt: "var(--red)" };

function StatusText({ status }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}>
      <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: 4, background: STATUS_FARBE[status] || "var(--muted)" }} />
      {PLANSTATUS[status] || status}
    </span>
  );
}

export function PlaeneBereich({ speicher, projekt, staende: lvStaende = [], darf, onFehler, onVergleich }) {
  const sd = useStammdaten();
  const firma = sd.eigeneFirma || {};
  const [d, setD] = useState(null);
  const [vergaben, setVergaben] = useState([]);
  const [ansicht, setAnsicht] = useState("liste");
  const [suche, setSuche] = useState("");
  const [art, setArt] = useState("");
  const [auswahl, setAuswahl] = useState(() => new Set());
  const [detailId, setDetailId] = useState(null);
  const [standVergleich, setStandVergleich] = useState(null);
  const [upload, setUpload] = useState(null);          // { zeilen, status, zielPlanId }
  const [versand, setVersand] = useState(null);        // { pakete: [{ empfaenger, staende }], nachricht, tage }
  const [ergebnis, setErgebnis] = useState(null);      // [{ versand, link, mail }]
  const [meldung, setMeldung] = useState(null);
  const datei = useRef(null);
  const hatAuftrag = lvStaende.some(s => s.art === "auftrag");

  const laden = useCallback(async () => {
    try {
      const [p, v] = await Promise.all([speicher.plaeneLaden(projekt.id), speicher.vergabenLaden(projekt.id).catch(() => [])]);
      setD(p); setVergaben(v);
    } catch (e) { onFehler(e.nutzerText || e.message); setD({ plaene: [], staende: [], versand: [], fehler: true }); }
  }, [speicher, projekt.id, onFehler]);
  useEffect(() => { laden(); }, [laden]);

  const plaene = d?.plaene || [], staende = d?.staende || [], gesendet = d?.versand || [];
  const jePlan = useMemo(() => verteilungJePlan(plaene, staende, gesendet), [plaene, staende, gesendet]);
  const matrix = useMemo(() => verteilerMatrix(plaene, staende, gesendet), [plaene, staende, gesendet]);
  const nachholen = useMemo(() => nachzuschicken(plaene, staende, gesendet), [plaene, staende, gesendet]);
  const sichtbar = useMemo(() => {
    const q = suche.trim().toLowerCase();
    return [...plaene]
      .filter(p => (!art || p.art === art) && (!q || `${p.nummer} ${p.titel} ${p.geschoss} ${p.verfasser}`.toLowerCase().includes(q)))
      .sort((a, b) => String(a.nummer).localeCompare(String(b.nummer), "de", { numeric: true }));
  }, [plaene, suche, art]);

  if (!d) return <div style={{ padding: 24, color: "var(--text2)" }}>Lädt …</div>;

  const fehler = e => onFehler(e.nutzerText || e.message);
  const dateienGewaehlt = (liste, zielPlanId = null) => {
    const dateien = [...(liste || [])];
    if (!dateien.length) return;
    const ziel = zielPlanId && plaene.find(p => p.id === zielPlanId);
    const zeilen = dateien.map((f, i) => {
      const info = dateinameLesen(f.name);
      if (ziel) { info.nummer = ziel.nummer; info.titel = ziel.titel; info.art = ziel.art; info.geschoss = ziel.geschoss; }
      return { key: `${i}-${f.name}`, datei: f, nummer: info.nummer, index: info.index, titel: info.titel, art: info.art, geschoss: info.geschoss, aenderung: "" };
    });
    setUpload({ zeilen, status: "vorabzug" });
    if (datei.current) datei.current.value = "";
  };

  const oeffnen = async s => {
    const fenster = window.open("", "_blank");
    try {
      const url = await speicher.planDateiUrl(s);
      if (!url) throw new Error("Zu diesem Stand gibt es keine Datei.");
      if (fenster) fenster.location.href = url; else window.open(url, "_blank");
    } catch (e) { fenster?.close(); fehler(e); }
  };

  const freigeben = async standId => {
    try {
      await speicher.planstaendeAendern(freigabeAenderungen(staende, standId));
      await laden();
    } catch (e) { fehler(e); }
  };

  const versandStarten = (planIds = [...auswahl]) => {
    const ids = planIds.map(id => aktuellerStand(staende, id)?.id).filter(Boolean);
    if (!ids.length) { setMeldung("Die gewählten Pläne haben noch keinen Stand."); return; }
    setVersand({ staende: ids, empfaenger: [], nachricht: "", tage: 180 });
  };
  const nachholenStarten = () => setVersand({ pakete: nachholen, nachricht: "", tage: 180 });

  const drucken = async () => {
    try {
      const { druckePDF } = await import("../lib/pdf.jsx");
      await druckePDF(planlisteHtml({ plaene, staende, versand: gesendet, projekt, firma }), `Planliste_${String(projekt.name || "Projekt").replace(/[^\wäöüÄÖÜß-]+/g, "_")}.pdf`);
    } catch (e) { fehler(e); }
  };

  const alleGewaehlt = sichtbar.length > 0 && sichtbar.every(p => auswahl.has(p.id));
  const toggle = id => setAuswahl(a => { const n = new Set(a); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "12px 24px", borderBottom: "1px solid var(--border)", flexWrap: "wrap" }}>
        {["liste", "verteiler"].map(id => (
          <button key={id} className="kb-knopf klein" aria-pressed={ansicht === id} onClick={() => setAnsicht(id)}
            style={{ background: ansicht === id ? "var(--surface2)" : "none", border: "none", fontWeight: ansicht === id ? 500 : 400 }}>{id === "liste" ? "Planliste" : "Verteiler"}</button>
        ))}
        <span style={{ width: 1, height: 20, background: "var(--border)", margin: "0 4px" }} />
        {darf && <Knopf klein haupt Icon={Upload} onClick={() => datei.current?.click()}>Pläne hochladen</Knopf>}
        {darf && <Knopf klein Icon={Send} disabled={!auswahl.size} onClick={() => versandStarten()}>{auswahl.size ? `${auswahl.size} versenden` : "Versenden"}</Knopf>}
        <Knopf klein leise Icon={Printer} disabled={!plaene.length} onClick={drucken}>Planliste drucken</Knopf>
        <div style={{ flex: 1 }} />
        <select className="kb-eingabe" value={art} onChange={e => setArt(e.target.value)} aria-label="Planart" style={{ width: 140, height: 28 }}>
          <option value="">Alle Arten</option>
          {PLANARTEN.map(([id, l]) => <option key={id} value={id}>{l}</option>)}
        </select>
        <label style={{ display: "flex", alignItems: "center", gap: 6, height: 28, padding: "0 8px", border: "1px solid var(--border2)", borderRadius: 8, color: "var(--muted)" }}>
          <Search size={14} />
          <input value={suche} onChange={e => setSuche(e.target.value)} placeholder="Plan suchen" aria-label="Plan suchen"
            style={{ border: "none", outline: "none", background: "transparent", font: "inherit", fontSize: 13, width: 120, color: "var(--text)" }} />
        </label>
        <input ref={datei} type="file" multiple hidden accept=".pdf,.dwg,.dxf,.ifc,.png,.jpg,.jpeg,.tif,.tiff,.zip" onChange={e => dateienGewaehlt(e.target.files)} />
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: "auto", padding: "16px 24px 32px", display: "flex", flexDirection: "column", gap: 12 }}>
        {meldung && <Meldung onSchliessen={() => setMeldung(null)}>{meldung}</Meldung>}
        {nachholen.length > 0 && (
          <div role="status" style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: 8, background: "var(--rbg)", color: "var(--red)", fontSize: 13 }}>
            <AlertTriangle size={16} aria-hidden="true" />
            <span style={{ flex: 1 }}>{nachholen.length === 1 ? `${nachholen[0].empfaenger.name} arbeitet` : `${nachholen.length} Empfänger arbeiten`} noch mit überholten Ständen: {nachholen.map(n => n.empfaenger.name).join(", ")}.</span>
            {darf && <Knopf klein onClick={nachholenStarten}>Gültige Stände nachschicken</Knopf>}
          </div>
        )}

        {!plaene.length ? (
          <Leer titel="Noch keine Pläne" text="Lade Pläne als PDF, DWG, DXF oder IFC hoch. Plannummer und Index liest Polaris aus dem Dateinamen, zum Beispiel „A-101_c_Grundriss EG.pdf“.">
            {darf && <Knopf haupt Icon={Upload} onClick={() => datei.current?.click()}>Pläne hochladen</Knopf>}
          </Leer>
        ) : ansicht === "liste" ? (
          <table className="kb-tabelle" style={{ width: "100%" }}>
            <thead><tr>
              <th style={{ width: 32 }}><input type="checkbox" aria-label="Alle Pläne wählen" checked={alleGewaehlt}
                onChange={() => setAuswahl(alleGewaehlt ? new Set() : new Set(sichtbar.map(p => p.id)))} /></th>
              <th style={{ width: 120 }}>Plan-Nr.</th><th>Titel</th><th style={{ width: 110 }}>Art</th><th style={{ width: 80 }}>Geschoss</th>
              <th style={{ width: 64 }}>Index</th><th style={{ width: 130 }}>Status</th><th style={{ width: 96 }}>Datum</th><th style={{ width: 170 }}>Verteilt</th>
            </tr></thead>
            <tbody>{sichtbar.map(p => {
              const s = aktuellerStand(staende, p.id), j = juengsterStand(staende, p.id), v = jePlan[p.id];
              const neuerVorabzug = j && s && j.id !== s.id && j.status === "vorabzug";
              return (
                <tr key={p.id} onClick={() => setDetailId(p.id)} style={{ cursor: "pointer" }} aria-selected={auswahl.has(p.id)}>
                  <td onClick={e => e.stopPropagation()}><input type="checkbox" aria-label={`${p.nummer} wählen`} checked={auswahl.has(p.id)} onChange={() => toggle(p.id)} /></td>
                  <td className="kb-zahl">{p.nummer}</td>
                  <td>{p.titel}{p.verfasser ? <span style={{ color: "var(--muted)" }}> · {p.verfasser}</span> : null}</td>
                  <td>{PLANART_LABEL[p.art] || ""}</td>
                  <td>{p.geschoss}</td>
                  <td className="kb-zahl">{indexText(s?.plan_index)}</td>
                  <td>{s ? <StatusText status={s.status} /> : ""}{neuerVorabzug && <div style={{ fontSize: 12, color: "var(--text2)" }}>Index {indexText(j.plan_index)} als Vorabzug</div>}</td>
                  <td>{datum(s?.datum)}</td>
                  <td style={{ fontSize: 13 }}>
                    {v.erhalten ? <span>{v.bestaetigt} von {v.erhalten} bestätigt</span> : <span style={{ color: "var(--muted)" }}>nicht verteilt</span>}
                    {v.veraltet > 0 && <div style={{ color: "var(--red)" }}>{v.veraltet} mit altem Stand</div>}
                  </td>
                </tr>
              );
            })}</tbody>
          </table>
        ) : (
          <Verteiler plaene={sichtbar} matrix={matrix} />
        )}
      </div>

      {detailId && plaene.some(p => p.id === detailId) && (
        <PlanDetail plan={plaene.find(p => p.id === detailId)} staende={staendeVon(staende, detailId)} matrix={matrix} darf={darf} hatAuftrag={hatAuftrag}
          speicher={speicher} projekt={projekt} onFehler={fehler} onLaden={laden} onSchliessen={() => setDetailId(null)} onOeffnen={oeffnen} onFreigeben={freigeben}
          onNeuerIndex={() => { const input = document.createElement("input"); input.type = "file"; input.accept = ".pdf,.dwg,.dxf,.ifc,.png,.jpg,.jpeg,.tif,.tiff,.zip";
            input.onchange = () => dateienGewaehlt(input.files, detailId); input.click(); }}
          onVersenden={() => { setDetailId(null); versandStarten([detailId]); }}
          onStaendeVergleichen={(alt, neu) => setStandVergleich({ alt, neu, plan: plaene.find(p => p.id === detailId) })}
          onVergleich={async s => {
            try {
              const url = await speicher.planDateiUrl(s);
              const blob = await (await fetch(url)).blob();
              setDetailId(null);
              onVergleich?.(new File([blob], s.datei_name || "plan.pdf", { type: s.datei_typ || blob.type }));
            } catch (e) { fehler(e); }
          }} />
      )}
      {upload && <UploadDialog upload={upload} setUpload={setUpload} plaene={plaene} staende={staende} speicher={speicher} projekt={projekt}
        onFehler={fehler} onFertig={async n => { setUpload(null); await laden(); setMeldung(`${n} ${n === 1 ? "Planstand" : "Planstände"} gespeichert.`); }} />}
      {versand && <VersandDialog versand={versand} setVersand={setVersand} plaene={plaene} staende={staende} vergaben={vergaben} gesendet={gesendet}
        speicher={speicher} projekt={projekt} firma={firma} onFehler={fehler}
        onFertig={async erg => { setVersand(null); setAuswahl(new Set()); await laden(); setErgebnis(erg); }} />}
      {ergebnis && <VersandErgebnis ergebnis={ergebnis} onSchliessen={() => setErgebnis(null)} />}
      {standVergleich && <PlanVergleich titel={`${standVergleich.plan?.nummer || ""} ${standVergleich.plan?.titel || ""}`.trim()}
        altText={`Index ${indexText(standVergleich.alt.plan_index)}`} neuText={`Index ${indexText(standVergleich.neu.plan_index)}`}
        altName={standVergleich.alt.datei_name} neuName={standVergleich.neu.datei_name}
        altLaden={async () => (await fetch(await speicher.planDateiUrl(standVergleich.alt))).blob()}
        neuLaden={async () => (await fetch(await speicher.planDateiUrl(standVergleich.neu))).blob()}
        onSchliessen={() => setStandVergleich(null)} />}
    </div>
  );
}

// ── Verteiler: wer hat welchen Stand ───────────────────────────────────────
function Verteiler({ plaene, matrix }) {
  if (!matrix.length) return <Leer titel="Noch nichts verschickt" text="Wähle in der Planliste Pläne aus und versende sie. Hier siehst du dann, wer welchen Index hat und wer den Empfang bestätigt hat." />;
  return (
    <div style={{ overflowX: "auto" }}>
      <table className="kb-tabelle" style={{ minWidth: "100%" }}>
        <thead><tr><th style={{ minWidth: 200 }}>Empfänger</th>{plaene.map(p => <th key={p.id} className="kb-zahl" style={{ minWidth: 84 }} title={p.titel}>{p.nummer}</th>)}</tr></thead>
        <tbody>{matrix.map(e => (
          <tr key={e.schluessel}>
            <td>{e.empfaenger.name}<div style={{ fontSize: 12, color: "var(--muted)" }}>{[e.empfaenger.gewerk, e.empfaenger.email].filter(Boolean).join(" · ")}</div></td>
            {plaene.map(p => {
              const z = e.plaene[p.id];
              if (!z) return <td key={p.id} style={{ color: "var(--muted)" }}>–</td>;
              return (
                <td key={p.id} title={`versendet ${zeitpunkt(z.versendet_am)}${z.geoeffnet_am ? `, geöffnet ${zeitpunkt(z.geoeffnet_am)}` : ""}${z.bestaetigt_am ? `, bestätigt ${zeitpunkt(z.bestaetigt_am)}` : ""}`}
                  style={{ color: z.veraltet ? "var(--red)" : undefined, background: z.veraltet ? "var(--rbg)" : undefined }}>
                  <span className="kb-zahl">{indexText(z.index)}</span>{" "}
                  {z.bestaetigt_am ? <Check size={13} aria-label="bestätigt" style={{ color: z.veraltet ? "var(--red)" : "var(--green)", verticalAlign: -2 }} />
                    : <span style={{ fontSize: 12, color: z.veraltet ? "var(--red)" : "var(--muted)" }}>{z.geoeffnet_am ? "geöffnet" : "offen"}</span>}
                  {z.veraltet && <div style={{ fontSize: 12 }}>veraltet</div>}
                </td>
              );
            })}
          </tr>
        ))}</tbody>
      </table>
      <p style={{ fontSize: 12.5, color: "var(--text2)", marginTop: 8 }}>Index je Plan, den der Empfänger zuletzt bekommen hat. Rot: Es gibt einen neueren freigegebenen Stand.</p>
    </div>
  );
}

// ── Plan mit Revisionen ───────────────────────────────────────────────────
function PlanDetail({ plan, staende, matrix, darf, hatAuftrag, speicher, projekt, onFehler, onLaden, onSchliessen, onOeffnen, onFreigeben, onNeuerIndex, onVersenden, onVergleich, onStaendeVergleichen }) {
  const [f, setF] = useState(plan);
  const [laeuft, setLaeuft] = useState(false);
  const geaendert = ["nummer", "titel", "art", "geschoss", "massstab", "verfasser", "notiz"].some(k => (f[k] || "") !== (plan[k] || ""));
  const gesendeteIds = new Set(matrix.flatMap(e => Object.values(e.plaene).map(z => z.stand_id)));
  const empfaenger = matrix.filter(e => e.plaene[plan.id]);
  const speichern = async () => {
    setLaeuft(true);
    try { await speicher.planSpeichern(projekt.id, f); await onLaden(); } catch (e) { onFehler(e); } finally { setLaeuft(false); }
  };
  const loeschenStand = async s => {
    if (!window.confirm(`Index ${indexText(s.plan_index)} von ${plan.nummer} löschen? Die Datei wird entfernt.`)) return;
    try { await speicher.planstandLoeschen(s.id); await onLaden(); } catch (e) { onFehler(e); }
  };
  const loeschenPlan = async () => {
    if (!window.confirm(`Plan ${plan.nummer} mit allen Ständen löschen?`)) return;
    try { await speicher.planLoeschen(plan.id); onSchliessen(); await onLaden(); } catch (e) { onFehler(e); }
  };
  const juengste = staende.at(-1);
  return (
    <Dialog titel={`${plan.nummer} · ${plan.titel || "Plan"}`} breite={820} onSchliessen={onSchliessen}
      fuss={<>
        {darf && !staende.some(s => gesendeteIds.has(s.id)) && <Knopf leise gefahr Icon={Trash2} onClick={loeschenPlan}>Plan löschen</Knopf>}
        <div style={{ flex: 1 }} />
        {darf && <Knopf Icon={Upload} onClick={onNeuerIndex}>Neuer Index</Knopf>}
        {darf && staende.length > 0 && <Knopf Icon={Send} onClick={onVersenden}>Versenden</Knopf>}
        {darf && geaendert && <Knopf haupt disabled={laeuft} onClick={speichern}>Speichern</Knopf>}
      </>}>
      <div style={{ display: "grid", gridTemplateColumns: "140px 1fr 140px", gap: 12 }}>
        <Feld label="Plan-Nr."><input className="kb-eingabe kb-zahl" disabled={!darf} value={f.nummer} onChange={e => setF({ ...f, nummer: e.target.value })} /></Feld>
        <Feld label="Titel"><input className="kb-eingabe" disabled={!darf} value={f.titel || ""} onChange={e => setF({ ...f, titel: e.target.value })} /></Feld>
        <Feld label="Art"><select className="kb-eingabe" disabled={!darf} value={f.art || "sonstiges"} onChange={e => setF({ ...f, art: e.target.value })}>
          {PLANARTEN.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select></Feld>
        <Feld label="Geschoss"><input className="kb-eingabe" disabled={!darf} value={f.geschoss || ""} onChange={e => setF({ ...f, geschoss: e.target.value })} /></Feld>
        <Feld label="Planverfasser"><input className="kb-eingabe" disabled={!darf} value={f.verfasser || ""} onChange={e => setF({ ...f, verfasser: e.target.value })} placeholder="z. B. Architekturbüro, Tragwerksplaner" /></Feld>
        <Feld label="Maßstab"><input className="kb-eingabe" disabled={!darf} value={f.massstab || ""} onChange={e => setF({ ...f, massstab: e.target.value })} placeholder="1:50" /></Feld>
      </div>

      <div>
        <div style={{ fontSize: 13, fontWeight: 500, marginBottom: 6 }}>Stände</div>
        <table className="kb-tabelle" style={{ width: "100%" }}>
          <thead><tr><th style={{ width: 56 }}>Index</th><th style={{ width: 92 }}>Datum</th><th style={{ width: 120 }}>Status</th><th>Änderung</th><th style={{ width: 220 }}>Datei</th><th style={{ width: 210 }} /></tr></thead>
          <tbody>{[...staende].reverse().map(s => (
            <tr key={s.id}>
              <td className="kb-zahl">{indexText(s.plan_index)}</td>
              <td>{datum(s.datum)}</td>
              <td><StatusText status={s.status} />{s.freigegeben_am && <div style={{ fontSize: 12, color: "var(--muted)" }}>{datum(s.freigegeben_am)}</div>}</td>
              <td style={{ color: "var(--text2)" }}>{s.aenderung}</td>
              <td>{s.datei_pfad
                ? <button className="kb-knopf leise klein" style={{ maxWidth: 210, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", display: "inline-block" }} onClick={() => onOeffnen(s)} title={s.datei_name}><FileText size={14} aria-hidden="true" /> {s.datei_name}</button>
                : <span style={{ color: "var(--muted)" }}>keine Datei</span>}
                {s.datei_groesse ? <span style={{ fontSize: 12, color: "var(--muted)" }}> {groesseText(s.datei_groesse)}</span> : null}</td>
              <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                {darf && s.status !== "freigegeben" && s.status !== "ueberholt" && <Knopf klein Icon={Check} onClick={() => onFreigeben(s.id)}>Freigeben</Knopf>}
                {hatAuftrag && s.id === juengste?.id && staende.length > 1 && VERGLEICHBAR.test(s.datei_name || "") && darf &&
                  <Knopf klein leise Icon={GitCompare} onClick={() => onVergleich(s)} title="Mengen dieses Stands mit dem Auftrags-LV vergleichen und Nachtrag vorbereiten">Mit LV vergleichen</Knopf>}
                {(() => {
                  // Mit dem vorigen Stand vergleichen (überlagert, Änderungen farbig)
                  const i = staende.findIndex(x => x.id === s.id);
                  const vor = staende.slice(0, i).reverse().find(x => x.datei_pfad && UEBERLAGERBAR.test(x.datei_name || ""));
                  return vor && s.datei_pfad && UEBERLAGERBAR.test(s.datei_name || "") && onStaendeVergleichen
                    ? <Knopf klein leise Icon={Layers} onClick={() => onStaendeVergleichen(vor, s)} title={`Mit Index ${indexText(vor.plan_index)} überlagern`}>Vergleichen</Knopf> : null;
                })()}
                {darf && !gesendeteIds.has(s.id) && <button className="kb-symbol" aria-label={`Index ${indexText(s.plan_index)} löschen`} onClick={() => loeschenStand(s)}><Trash2 size={14} /></button>}
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>

      <div>
        <div style={{ fontSize: 13, fontWeight: 500, marginBottom: 6 }}>Verteilt an</div>
        {!empfaenger.length ? <div style={{ fontSize: 13, color: "var(--muted)" }}>Noch an niemanden verschickt.</div> : (
          <table className="kb-tabelle" style={{ width: "100%" }}>
            <thead><tr><th>Empfänger</th><th style={{ width: 56 }}>Index</th><th style={{ width: 140 }}>Versendet</th><th style={{ width: 140 }}>Geöffnet</th><th style={{ width: 160 }}>Bestätigt</th></tr></thead>
            <tbody>{empfaenger.map(e => { const z = e.plaene[plan.id]; return (
              <tr key={e.schluessel} style={{ color: z.veraltet ? "var(--red)" : undefined }}>
                <td>{e.empfaenger.name}{z.veraltet && <span style={{ fontSize: 12 }}> · alter Stand</span>}</td>
                <td className="kb-zahl">{indexText(z.index)}</td><td style={{ whiteSpace: "nowrap" }}>{zeitpunkt(z.versendet_am)}</td><td style={{ whiteSpace: "nowrap" }}>{zeitpunkt(z.geoeffnet_am) || "–"}</td><td style={{ whiteSpace: "nowrap" }}>{zeitpunkt(z.bestaetigt_am) || "offen"}</td>
              </tr>); })}</tbody>
          </table>
        )}
      </div>
    </Dialog>
  );
}

// ── Hochladen: Dateien zuordnen ────────────────────────────────────────────
function UploadDialog({ upload, setUpload, plaene, staende, speicher, projekt, onFehler, onFertig }) {
  const [laeuft, setLaeuft] = useState(null);
  // Index aus dem Dateinamen oder fortgeschrieben; Eingabe des Nutzers hat Vorrang
  const zeilen = upload.zeilen.map(z => dateiEinordnen(plaene, staende, z));
  const setZeile = (key, felder) => setUpload(u => ({ ...u, zeilen: u.zeilen.map(z => (z.key === key ? { ...z, ...felder } : z)) }));
  const doppelt = new Set();
  const gesehen = new Set();
  for (const z of upload.zeilen) { const k = `${String(z.nummer).toUpperCase()}|${z.index}`; if (gesehen.has(k)) doppelt.add(z.key); gesehen.add(k); }
  const fehlend = upload.zeilen.filter(z => !String(z.nummer || "").trim());

  const speichern = async () => {
    setLaeuft(0);
    let n = 0;
    try {
      const neuePlaene = new Map();
      for (const z of upload.zeilen) {
        const nummer = String(z.nummer).trim();
        const e = dateiEinordnen(plaene, staende, z);
        let plan = e.plan || neuePlaene.get(nummer.toUpperCase());
        if (!plan) {
          plan = await speicher.planSpeichern(projekt.id, { nummer, titel: z.titel, art: z.art, geschoss: z.geschoss });
          neuePlaene.set(nummer.toUpperCase(), plan);
        }
        const index = z.indexManuell ? z.index : e.plan ? e.index : z.index;
        const st = await speicher.planstandAnlegen(projekt.id, plan.id, { plan_index: index, aenderung: z.aenderung, status: upload.status }, z.datei);
        if (upload.status === "freigegeben") {
          const alle = [...staende, st];
          const ueberholt = freigabeAenderungen(alle, st.id).filter(a => a.status === "ueberholt");
          if (ueberholt.length) await speicher.planstaendeAendern(ueberholt);
        }
        setLaeuft(++n);
      }
      await onFertig(n);
    } catch (e) { onFehler(e); setLaeuft(null); }
  };

  return (
    <Dialog titel={`${upload.zeilen.length} ${upload.zeilen.length === 1 ? "Datei" : "Dateien"} hochladen`} breite={1040} onSchliessen={() => laeuft == null && setUpload(null)}
      fuss={<>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, marginRight: "auto" }}>
          Status
          <select className="kb-eingabe" aria-label="Status der neuen Stände" style={{ width: 230 }} value={upload.status} onChange={e => setUpload(u => ({ ...u, status: e.target.value }))}>
            <option value="vorabzug">Vorabzug</option><option value="freigegeben">Freigegeben zur Ausführung</option>
          </select>
        </label>
        <Knopf leise disabled={laeuft != null} onClick={() => setUpload(null)}>Abbrechen</Knopf>
        <Knopf haupt disabled={laeuft != null || fehlend.length > 0 || doppelt.size > 0} onClick={speichern}>
          {laeuft != null ? `${laeuft} von ${upload.zeilen.length} gespeichert` : "Speichern"}</Knopf>
      </>}>
      <p style={{ margin: 0, fontSize: 13, color: "var(--text2)" }}>Plannummer und Index sind aus dem Dateinamen gelesen. Gibt es die Nummer schon, wird die Datei ein neuer Index dieses Plans.{upload.status === "freigegeben" ? " Ältere Stände werden dann überholt." : ""}</p>
      <table className="kb-tabelle" style={{ width: "100%" }}>
        <thead><tr><th>Datei</th><th style={{ width: 120 }}>Plan-Nr.</th><th style={{ width: 64 }}>Index</th><th>Titel</th><th style={{ width: 150 }}>Art</th><th style={{ width: 200 }}>Änderung</th></tr></thead>
        <tbody>{upload.zeilen.map((z, i) => {
          const e = zeilen[i];
          const index = z.indexManuell ? z.index : e.plan ? e.index : z.index;
          const bisher = e.plan ? juengsterStand(staende, e.plan.id) : null;
          return (
            <tr key={z.key}>
              <td style={{ fontSize: 13, wordBreak: "break-all" }}>{z.datei.name}
                <div style={{ fontSize: 12, color: e.plan ? "var(--text2)" : "var(--muted)" }}>{e.plan ? `Neuer Index zu ${e.plan.nummer} (bisher ${indexText(bisher?.plan_index)})` : "Neuer Plan"}</div>
                {(e.warnung || doppelt.has(z.key)) && <div style={{ fontSize: 12, color: "var(--red)" }}>{doppelt.has(z.key) ? "Gleiche Nummer und gleicher Index zweimal in dieser Auswahl." : e.warnung}</div>}</td>
              <td><input className="kb-eingabe kb-zahl" aria-label={`Plannummer ${z.datei.name}`} value={z.nummer} onChange={ev => setZeile(z.key, { nummer: ev.target.value.toUpperCase() })}
                style={{ borderColor: !String(z.nummer).trim() ? "var(--red)" : undefined }} /></td>
              <td><input className="kb-eingabe kb-zahl" aria-label={`Index ${z.datei.name}`} value={index} placeholder="–" onChange={ev => setZeile(z.key, { index: ev.target.value.toLowerCase().trim(), indexManuell: true })} /></td>
              <td><input className="kb-eingabe" aria-label={`Titel ${z.datei.name}`} value={e.plan ? e.plan.titel : z.titel} disabled={!!e.plan} onChange={ev => setZeile(z.key, { titel: ev.target.value })} /></td>
              <td><select className="kb-eingabe" aria-label={`Art ${z.datei.name}`} value={e.plan ? e.plan.art : z.art} disabled={!!e.plan} onChange={ev => setZeile(z.key, { art: ev.target.value })}>
                {PLANARTEN.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select></td>
              <td><input className="kb-eingabe" aria-label={`Änderung ${z.datei.name}`} value={z.aenderung} placeholder={e.plan ? "Was ist neu?" : ""} onChange={ev => setZeile(z.key, { aenderung: ev.target.value })} /></td>
            </tr>
          );
        })}</tbody>
      </table>
      {fehlend.length > 0 && <Meldung art="fehler">Bei {fehlend.length === 1 ? "einer Datei" : `${fehlend.length} Dateien`} fehlt die Plannummer.</Meldung>}
    </Dialog>
  );
}

// ── Versenden ─────────────────────────────────────────────────────────────
function VersandDialog({ versand, setVersand, plaene, staende, vergaben, gesendet, speicher, projekt, firma, onFehler, onFertig }) {
  const [laeuft, setLaeuft] = useState(false);
  const [neu, setNeu] = useState({ name: "", email: "" });
  const nachholen = !!versand.pakete;
  const bekannt = useMemo(() => {
    const je = new Map();
    for (const e of empfaengerAusVergaben(vergaben)) je.set(empfaengerSchluessel(e), e);
    for (const v of gesendet) { const k = empfaengerSchluessel(v.empfaenger); if (k && !je.has(k)) je.set(k, v.empfaenger); }
    return [...je.values()];
  }, [vergaben, gesendet]);
  const gewaehlt = new Set((versand.empfaenger || []).map(empfaengerSchluessel));
  const toggle = e => setVersand(v => {
    const k = empfaengerSchluessel(e);
    return { ...v, empfaenger: gewaehlt.has(k) ? v.empfaenger.filter(x => empfaengerSchluessel(x) !== k) : [...v.empfaenger, e] };
  });
  const hinzufuegen = () => {
    const e = { name: neu.name.trim(), email: neu.email.trim(), firma: neu.name.trim() };
    if (!e.name) return;
    setVersand(v => ({ ...v, empfaenger: [...v.empfaenger.filter(x => empfaengerSchluessel(x) !== empfaengerSchluessel(e)), e] }));
    setNeu({ name: "", email: "" });
  };
  const pakete = nachholen ? versand.pakete : (versand.empfaenger || []).map(e => ({ empfaenger: e, staende: versand.staende }));
  const hinweise = [...new Set(pakete.flatMap(p => versandPruefen(plaene, staende, p.staende)))];
  const ohneMail = pakete.filter(p => !p.empfaenger.email).map(p => p.empfaenger.name);

  const senden = async () => {
    setLaeuft(true);
    const erg = [];
    try {
      for (const p of pakete) {
        const v = await speicher.planVersenden(projekt.id, { empfaenger: p.empfaenger, staende: p.staende, nachricht: versand.nachricht.trim(), tage: versand.tage });
        const link = planLink(v.token);
        erg.push({ versand: v, link, mail: versandText(v, link, { plaene, staende, projekt, firma }) });
      }
      await onFertig(erg);
    } catch (e) { onFehler(e); setLaeuft(false); if (erg.length) await onFertig(erg); }
  };

  return (
    <Dialog titel={nachholen ? "Gültige Stände nachschicken" : "Pläne versenden"} breite={760} onSchliessen={() => !laeuft && setVersand(null)}
      fuss={<>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, marginRight: "auto" }}>Link gültig
          <select className="kb-eingabe" style={{ width: 110 }} value={versand.tage} onChange={e => setVersand(v => ({ ...v, tage: Number(e.target.value) }))}>
            {[30, 90, 180, 365].map(t => <option key={t} value={t}>{t} Tage</option>)}</select></label>
        <Knopf leise disabled={laeuft} onClick={() => setVersand(null)}>Abbrechen</Knopf>
        <Knopf haupt Icon={Send} disabled={laeuft || !pakete.length} onClick={senden}>{laeuft ? "Wird versendet" : `An ${pakete.length} ${pakete.length === 1 ? "Empfänger" : "Empfänger"} versenden`}</Knopf>
      </>}>
      {nachholen ? (
        <table className="kb-tabelle" style={{ width: "100%" }}>
          <thead><tr><th>Empfänger</th><th>Neue Stände</th></tr></thead>
          <tbody>{pakete.map(p => <tr key={empfaengerSchluessel(p.empfaenger)}><td>{p.empfaenger.name}</td>
            <td className="kb-zahl">{p.staende.map(id => { const s = staende.find(x => x.id === id); const pl = plaene.find(x => x.id === s?.plan_id); return `${pl?.nummer} ${indexText(s?.plan_index)}`; }).join(", ")}</td></tr>)}</tbody>
        </table>
      ) : <>
        <div>
          <div style={{ fontSize: 13, fontWeight: 500, marginBottom: 6 }}>{versand.staende.length} {versand.staende.length === 1 ? "Plan" : "Pläne"}</div>
          <div style={{ fontSize: 13, color: "var(--text2)" }} className="kb-zahl">{versand.staende.map(id => { const s = staende.find(x => x.id === id); const pl = plaene.find(x => x.id === s?.plan_id); return `${pl?.nummer} Index ${indexText(s?.plan_index)}`; }).join(" · ")}</div>
        </div>
        <div>
          <div style={{ fontSize: 13, fontWeight: 500, marginBottom: 6 }}>Empfänger</div>
          {bekannt.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 2, maxHeight: 220, overflowY: "auto", border: "1px solid var(--border)", borderRadius: 8, padding: 4 }}>
              {bekannt.map(e => (
                <label key={empfaengerSchluessel(e)} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 8px", borderRadius: 6, cursor: "pointer", fontSize: 13 }}>
                  <input type="checkbox" checked={gewaehlt.has(empfaengerSchluessel(e))} onChange={() => toggle(e)} />
                  <span style={{ flex: 1 }}>{e.name}{e.beauftragt ? <span style={{ color: "var(--text2)" }}> · beauftragt</span> : null}</span>
                  <span style={{ color: "var(--muted)" }}>{[e.gewerk, e.email].filter(Boolean).join(" · ")}</span>
                </label>
              ))}
            </div>
          ) : <div style={{ fontSize: 13, color: "var(--muted)" }}>Aus den Vergaben gibt es noch keine Nachunternehmer. Trag den Empfänger unten ein.</div>}
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <input className="kb-eingabe" placeholder="Firma oder Name" aria-label="Empfänger Name" value={neu.name} onChange={e => setNeu({ ...neu, name: e.target.value })} onKeyDown={e => e.key === "Enter" && hinzufuegen()} />
            <input className="kb-eingabe" placeholder="E-Mail" aria-label="Empfänger E-Mail" type="email" value={neu.email} onChange={e => setNeu({ ...neu, email: e.target.value })} onKeyDown={e => e.key === "Enter" && hinzufuegen()} />
            <Knopf Icon={Plus} disabled={!neu.name.trim()} onClick={hinzufuegen}>Hinzufügen</Knopf>
          </div>
          {(versand.empfaenger || []).filter(e => !bekannt.some(b => empfaengerSchluessel(b) === empfaengerSchluessel(e))).map(e => (
            <div key={empfaengerSchluessel(e)} style={{ fontSize: 13, marginTop: 6 }}>{e.name}{e.email ? ` · ${e.email}` : ""} <button className="kb-knopf leise klein" onClick={() => toggle(e)}>Entfernen</button></div>
          ))}
        </div>
      </>}
      <Feld label="Nachricht (erscheint im Portal und in der E-Mail)">
        <textarea className="kb-eingabe" rows={3} value={versand.nachricht} onChange={e => setVersand(v => ({ ...v, nachricht: e.target.value }))} placeholder="z. B. Änderungen gegenüber Index b: Treppenhaus verschoben" />
      </Feld>
      {hinweise.length > 0 && <Meldung art="fehler">{hinweise.map(h => <div key={h}>{h}</div>)}</Meldung>}
      {ohneMail.length > 0 && <Meldung>Ohne E-Mail-Adresse: {ohneMail.join(", ")}. Den Link kannst du danach kopieren und selbst weitergeben.</Meldung>}
    </Dialog>
  );
}

function VersandErgebnis({ ergebnis, onSchliessen }) {
  const [kopiert, setKopiert] = useState(null);
  const kopieren = async (text, id) => { try { await navigator.clipboard.writeText(text); setKopiert(id); } catch { window.prompt("Link kopieren:", text); } };
  return (
    <Dialog titel="Versand vorbereitet" breite={720} onSchliessen={onSchliessen} fuss={<Knopf haupt onClick={onSchliessen}>Fertig</Knopf>}>
      <p style={{ margin: 0, fontSize: 13, color: "var(--text2)" }}>Jeder Empfänger hat einen eigenen Link. Öffnet er ihn und bestätigt den Empfang, siehst du das im Verteiler. Schick die E-Mail aus deinem Postfach ab.</p>
      {ergebnis.map(({ versand: v, link, mail }) => (
        <div key={v.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", border: "1px solid var(--border)", borderRadius: 8 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 500 }}>{v.empfaenger.name}</div>
            <div style={{ fontSize: 12, color: "var(--muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{link}</div>
          </div>
          <Knopf klein leise Icon={kopiert === v.id ? Check : Copy} onClick={() => kopieren(link, v.id)}>{kopiert === v.id ? "Kopiert" : "Link"}</Knopf>
          <Knopf klein leise Icon={Copy} onClick={() => kopieren(`${mail.betreff}\n\n${mail.text}`, `${v.id}-t`)}>{kopiert === `${v.id}-t` ? "Kopiert" : "Text"}</Knopf>
          {v.empfaenger.email && <a className="kb-knopf klein" href={mailtoLink(v.empfaenger.email, mail)}><Mail size={16} strokeWidth={1.5} aria-hidden="true" /> E-Mail</a>}
        </div>
      ))}
    </Dialog>
  );
}

