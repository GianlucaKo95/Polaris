// LV aus Plan: Plan laden → Mengen erkennen → Leistung beschreiben → LV-Vorschau
// → ins LV übernehmen. Kalkuliert wird danach wie gewohnt (Ansätze, KI-Vorkalkulation).

import { lazy, Suspense, useMemo, useRef, useState } from "react";
import { Upload, Wand2 } from "lucide-react";
import { Knopf, Dialog, Meldung, menge as mengeText } from "./ui.jsx";
import { PROFILE, profil as profilNach, profilVorschlagen, planErkennen } from "../lib/kalk/planAssistent.js";
import { leistungVerstehen, lvErzeugen, MERKMALE } from "../lib/kalk/lvAusPlan.js";
import { GEWERKE_BEISPIEL } from "../lib/kalk/lvGewerke.js";
import { MODELL_PROFILE, istModellProfil, modellMengen } from "../lib/modellMengen.js";

const ModellAnsicht = lazy(() => import("../components/ModellAnsicht.jsx").then(m => ({ default: m.ModellAnsicht })));
const istIfc = f => /\.ifc$/i.test(f?.name || "");
const PLAN_FUER_MODELL = "Rohbau, Ausbau und Fassade brauchen ein IFC-Modell (Wände, Decken, Räume). Bitte eine IFC-Datei laden.";
const MODELL_FUER_PLAN = "Für Flachdach, Steildach und Parkfläche einen Plan laden (PDF, DWG oder DXF).";
import { baumIndex } from "../lib/kalk/lvBaum.js";
import { planAusDatei, planQuelleText, bereichAusAchsen, ausschnittUm, PlanSvg, ErkennungOverlay } from "./planBild.jsx";

const BEISPIEL = {
  flachdach: "z. B. Umkehrdach auf WU-Beton, extensiv begrünt, XPS 24 cm, Flüssigabdichtung an den Anschlüssen, Attika mit Zinkabdeckung, Attikaabläufe mit Notüberlauf, Seilsystem",
  steildach: "z. B. Neueindeckung mit Tondachziegeln, Zwischensparrendämmung 22 cm, Zinkrinne, Dachfenster nur anschließen",
  parkflaeche: "z. B. Parkdeck kugelstrahlen, OS 8 auf den Stellplätzen, Fahrgasse OS 11a, Markierung und Nummerierung",
  ...GEWERKE_BEISPIEL,
};

export function LvAusPlanDialog({ knoten, onUebernehmen, onSchliessen }) {
  const [bild, setBild] = useState(null);
  const [modell, setModell] = useState(null);       // IFC: { datei, elemente, netze, raeume, geschosse }
  const planDaten = useRef(null);
  const datei = useRef(null);
  const [laeuft, setLaeuft] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [profilId, setProfilId] = useState(null);
  const [optWerte, setOptWerte] = useState({});
  const [erk, setErk] = useState(null);
  const [text, setText] = useState("");
  const [geaendert, setGeaendert] = useState({});    // Merkmal → vom Nutzer gesetzter Wert
  const [antworten, setAntworten] = useState({});
  const [mengeAend, setMengeAend] = useState({});   // Kurztext → eigene Menge

  const aktProfil = profilId || (modell ? "rohbau" : profilVorschlagen([], planDaten.current?.texte || []));
  const ausModell = (m, p) => (istModellProfil(p) ? modellMengen(p, m) : { fehler: MODELL_FUER_PLAN });
  const erkennen = (start, profilJetzt = aktProfil) => {
    if (modell) { setErk(ausModell(modell, profilJetzt)); return; }
    if (!planDaten.current) return;
    if (istModellProfil(profilJetzt)) { setErk({ fehler: PLAN_FUER_MODELL }); return; }
    const opt = {};
    for (const o of profilNach(profilJetzt).optionen) {
      const v = String(optWerte[`${profilJetzt}.${o.id}`] ?? "").trim();
      if (v !== "" && Number.isFinite(Number(v.replace(",", ".")))) opt[o.id] = Number(v.replace(",", "."));
    }
    const e = planErkennen(profilJetzt, planDaten.current, { start, bereich: bereichAusAchsen(bild?.achsen || planDaten.current.achsen), ...opt });
    setErk(e);
  };
  const laden = async f => {
    setLaeuft(`Lese ${f.name} …`); setFehler(null); setErk(null);
    try {
      if (istIfc(f)) {
        const { ifcModellAusDatei } = await import("../lib/ifcLaden.js");
        const m = { datei: f.name, ...(await ifcModellAusDatei(f)) };
        planDaten.current = null; setBild(null); setModell(m);
        const p = profilId && istModellProfil(profilId) ? profilId : "rohbau";
        setProfilId(p);
        setErk(ausModell(m, p));
        return;
      }
      setModell(null);
      const r = await planAusDatei(f);
      planDaten.current = { ...r.m, achsen: r.bild.achsen };
      setBild(r.bild);
      const p = profilId && !istModellProfil(profilId) ? profilId : profilVorschlagen([], r.m.texte);
      setProfilId(p);
      const e = planErkennen(p, planDaten.current, { bereich: bereichAusAchsen(r.bild.achsen) });
      setErk(e);
    } catch (e) { setFehler(e.message); }
    finally { setLaeuft(null); if (datei.current) datei.current.value = ""; }
  };

  const mengen = erk && !erk.fehler ? erk.mengen : [];
  const markiert = useMemo(() => (aktProfil === "fassade" && erk?.aussenwaende ? erk.aussenwaende : null), [aktProfil, erk]);
  const mengenZahl = useMemo(() => Object.fromEntries(mengen.map(m => [m.id, m.menge])), [mengen]);
  const verstanden = useMemo(() => leistungVerstehen(aktProfil, text, mengenZahl), [aktProfil, text, mengenZahl]);
  const werte = useMemo(() => ({ ...verstanden.werte, ...(geaendert[aktProfil] || {}) }), [verstanden, geaendert, aktProfil]);
  const index = useMemo(() => baumIndex(knoten), [knoten]);
  const oben = index.kinderVon(null);
  const lv = useMemo(() => (erk && !erk.fehler ? lvErzeugen(aktProfil, werte, mengen, {
    antworten, randstreifen: erk.randstreifen,
    titelNrStart: oben.filter(k => k.typ === "titel").length, sortStart: (oben.at(-1)?.sort || 0) + 1024,
  }) : null), [aktProfil, werte, mengen, antworten, erk, oben]);
  const offen = lv?.fragen || [];
  const positionen = lv ? lv.knoten.filter(k => k.typ === "position") : [];

  const uebernehmen = () => {
    if (knoten.length && !window.confirm(`Das LV hat schon ${knoten.length} Zeilen. Die ${positionen.length} neuen Positionen werden hinten angehängt. Fortfahren?`)) return;
    const zahl = v => Number(String(v).replace(",", "."));
    const neu = lv.knoten.map(k => {
      const v = k.typ === "position" ? mengeAend[k.kurztext] : undefined;
      if (v === undefined || !Number.isFinite(zahl(v)) || zahl(v) === k.menge) return k;
      return { ...k, menge: zahl(v), extra: { ...k.extra, ausPlan: { ...k.extra.ausPlan, planMenge: k.menge, quelle: "angepasst" } } };
    });
    onUebernehmen(neu, !modell && bild?.achsen?.length ? { achsen: bild.achsen, datei: bild.datei, massstab: bild.massstab, ansicht: bild.transform.slice(0, 4) } : null);
  };

  return (
    <Dialog titel="LV aus Plan oder Modell" breite={1240} onSchliessen={() => !laeuft && onSchliessen()}
      fuss={<>
        <Knopf leise onClick={onSchliessen}>Abbrechen</Knopf>
        <Knopf haupt disabled={!positionen.length} onClick={uebernehmen}>{positionen.length ? `${positionen.length} Positionen ins LV übernehmen` : "Ins LV übernehmen"}</Knopf>
      </>}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <Knopf Icon={Upload} disabled={!!laeuft} onClick={() => datei.current?.click()}>{bild || modell ? "Andere Datei laden" : "Plan oder Modell laden"}</Knopf>
        <input ref={datei} type="file" hidden accept=".pdf,application/pdf,.dxf,.dwg,.ifc" onChange={e => e.target.files?.[0] && laden(e.target.files[0])} />
        <select className="kb-eingabe" aria-label="Profil" value={aktProfil} style={{ width: 160, height: 36 }}
          onChange={e => { setProfilId(e.target.value); if (planDaten.current || modell) erkennen(undefined, e.target.value); }}>
          <optgroup label="Aus Plan">{PROFILE.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
          <optgroup label="Aus IFC-Modell">{MODELL_PROFILE.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
        </select>
        {(istModellProfil(aktProfil) ? [] : profilNach(aktProfil).optionen).map(o => <label key={o.id} style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center", color: "var(--text2)" }}>{o.name}
          <input className="kb-eingabe" value={optWerte[`${aktProfil}.${o.id}`] ?? ""} onChange={e => setOptWerte(w => ({ ...w, [`${aktProfil}.${o.id}`]: e.target.value }))}
            placeholder={String((o.id === "neigung" ? erk?.neigung : erk?.randstreifen) ?? o.platzhalter).replace(".", ",")} aria-label={`${o.name} in ${o.einheit}`} style={{ width: 64, height: 30 }} /> {o.einheit}</label>)}
        {bild && <Knopf Icon={Wand2} disabled={!!laeuft} onClick={() => erkennen()}>Neu erkennen</Knopf>}
        <span style={{ fontSize: 12, color: "var(--muted)" }}>{modell ? `${modell.datei} · IFC-Modell, ${modell.elemente.length} Bauteile, ${modell.raeume.length} Räume`
          : bild ? `${bild.datei} · ${planQuelleText(bild)}` : "Dach und Parkfläche: Vektor-PDF mit Maßstab, DWG oder DXF. Rohbau, Ausbau, Fassade: IFC-Modell"}</span>
      </div>
      {fehler && <Meldung art="fehler" onSchliessen={() => setFehler(null)}>{fehler}</Meldung>}
      {laeuft && <div style={{ color: "var(--text2)", fontSize: 13 }}>{laeuft}</div>}
      {erk?.fehler && <Meldung art="fehler">{erk.fehler}</Meldung>}

      {(bild || modell) && <div style={{ flex: "none", height: "34vh", display: "grid", gridTemplateColumns: "1fr 360px", gap: 16 }}>
        {modell ? <Suspense fallback={<div />}><ModellAnsicht netze={modell.netze} markiert={markiert} hoehe="100%" /></Suspense> : <PlanSvg bild={bild} hoehe="100%" label="Plan" cursor="crosshair" onKlick={p => erkennen(p)}
          ausschnitt={ausschnittUm(bild, erk && !erk.fehler ? (erk.aussen?.punkte || erk.innen.punkte) : bild.achsen.flatMap(a => [a.p1, a.p2]), erk && !erk.fehler ? 0.12 : 0.04)}>
          {zuPx => <ErkennungOverlay e={erk} zuPx={zuPx} />}
        </PlanSvg>}
        <div style={{ overflowY: "auto", minHeight: 0, fontSize: 13 }}>
          {mengen.map(m => <div key={m.id} style={{ display: "flex", gap: 8, padding: "3px 0", borderBottom: "1px solid var(--border)" }}>
            <span style={{ flex: 1, minWidth: 0 }}>{m.name}{m.annahme && <span style={{ color: "var(--muted)" }}> · prüfen</span>}</span>
            <span className="kb-zahl" style={{ whiteSpace: "nowrap", fontWeight: 500 }}>{mengeText(m.menge)} {m.einheit}</span></div>)}
          {erk?.hinweise?.map(h => <div key={h} style={{ fontSize: 12, color: "var(--text2)", marginTop: 6 }}>{h}</div>)}
          {bild && !erk?.fehler && <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 6 }}>Falsche Fläche? In die richtige Fläche klicken.</div>}
          {modell && aktProfil === "fassade" && !erk?.fehler && <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 6 }}>Gelb: als Außenwand erkannt.</div>}
        </div>
      </div>}

      {mengen.length > 0 && <>
        <label style={{ flex: "none", display: "flex", flexDirection: "column", gap: 4 }}>
          <strong style={{ fontWeight: 500 }}>Was soll gemacht werden?</strong>
          <textarea className="kb-eingabe" value={text} onChange={e => setText(e.target.value)} rows={2} placeholder={BEISPIEL[aktProfil]}
            aria-label="Leistungsbeschreibung" style={{ width: "100%", resize: "vertical", fontSize: 14, padding: 8, height: "auto" }} />
        </label>
        <div style={{ flex: "none", display: "flex", flexWrap: "wrap", gap: "8px 16px" }}>
          {(MERKMALE[aktProfil] || []).map(d => {
            const annahme = verstanden.annahmen.includes(d.id) && !(d.id in (geaendert[aktProfil] || {}));
            const setze = v => setGeaendert(g => ({ ...g, [aktProfil]: { ...(g[aktProfil] || {}), [d.id]: v } }));
            return <label key={d.id} title={verstanden.erkannt[d.id] ? `erkannt: „${verstanden.erkannt[d.id]}“` : annahme ? "nicht genannt, Standardwert" : ""}
              style={{ fontSize: 13, display: "flex", flexDirection: "column", gap: 2, minWidth: 150 }}>
              <span style={{ color: annahme ? "var(--akzent, #b45309)" : "var(--text2)" }}>{d.name}{annahme ? " · Annahme" : verstanden.erkannt[d.id] ? " · erkannt" : ""}</span>
              {d.zahl
                ? <input className="kb-eingabe" aria-label={d.name} value={String(werte[d.id]).replace(".", ",")} style={{ height: 30, width: 90 }}
                    onChange={e => { const v = Number(e.target.value.replace(",", ".")); if (Number.isFinite(v)) setze(v); }} />
                : <select className="kb-eingabe" aria-label={d.name} value={JSON.stringify(werte[d.id])} style={{ height: 30 }}
                    onChange={e => setze(JSON.parse(e.target.value))}>
                    {d.werte.map(([w, l]) => <option key={JSON.stringify(w)} value={JSON.stringify(w)}>{l}</option>)}
                  </select>}
            </label>;
          })}
        </div>
        {offen.length > 0 && <div style={{ flex: "none", display: "flex", flexWrap: "wrap", gap: "8px 16px", alignItems: "flex-end" }}>
          <span style={{ fontSize: 13, color: "var(--text2)", width: "100%" }}>Nicht im Plan — bitte angeben (sonst Menge 0):</span>
          {offen.map(f => <label key={f.frage} style={{ fontSize: 13, display: "flex", flexDirection: "column", gap: 2 }}>{f.frage}
            <span style={{ display: "flex", gap: 4, alignItems: "center" }}><input className="kb-eingabe" aria-label={f.frage} value={antworten[f.frage] ?? ""} style={{ height: 30, width: 80 }}
              onChange={e => setAntworten(a => ({ ...a, [f.frage]: e.target.value.replace(",", ".") }))} /> {f.einheit}</span></label>)}
        </div>}
        <table className="am-tabelle" style={{ flex: "none" }}>
          <thead><tr><th style={{ width: 90 }}>OZ</th><th>Position</th><th className="r" style={{ width: 110 }}>Menge</th><th style={{ width: 60 }}>Einh.</th><th style={{ width: 240 }}>Quelle</th></tr></thead>
          <tbody>{lv?.knoten.map(k => k.typ === "titel"
            ? <tr key={k.id}><td className="kb-zahl" style={{ fontWeight: 500 }}>{k.oz}</td><td colSpan={4} style={{ fontWeight: 500 }}>{k.kurztext}</td></tr>
            : <tr key={k.id} title={k.langtext}>
                <td className="kb-zahl" style={{ color: "var(--muted)" }}>{k.oz}</td>
                <td>{k.kurztext}{k.art !== "normal" && <span style={{ color: "var(--muted)", fontSize: 12 }}> · {k.art === "zulage" ? "Zulage" : "Bedarf"}</span>}</td>
                <td className="r">{(() => {
                  const v = mengeAend[k.kurztext], geaendert = v !== undefined && Number(String(v).replace(",", ".")) !== k.menge;
                  return <input className="kb-eingabe kb-zahl" aria-label={`Menge ${k.oz}`} value={v ?? String(k.menge).replace(".", ",")}
                    onChange={e => setMengeAend(m => ({ ...m, [k.kurztext]: e.target.value }))} title={geaendert ? `Plan: ${mengeText(k.menge)}` : ""}
                    style={{ width: 90, height: 28, textAlign: "right", color: !k.menge && !geaendert ? "var(--danger, #dc2626)" : undefined, borderColor: geaendert ? "var(--akzent, #b45309)" : undefined }} />;
                })()}</td>
                <td>{k.einheit}</td>
                <td style={{ fontSize: 12, color: "var(--text2)" }}>{mengeAend[k.kurztext] !== undefined && Number(String(mengeAend[k.kurztext]).replace(",", ".")) !== k.menge
                  ? <span style={{ color: "var(--akzent, #b45309)" }}>eigene Menge (Plan {mengeText(k.menge)})</span>
                  : k.extra.ausPlan.quelle === "offen" ? "offen — oben angeben oder hier eintragen" : k.extra.ausPlan.quelle === "fest" ? "" : k.extra.ausPlan.quelle}</td>
              </tr>)}</tbody>
        </table>
        <div style={{ flex: "none", fontSize: 12, color: "var(--muted)" }}>Langtexte herstellerneutral, Mengen netto aus dem Plan und in der Tabelle änderbar (z. B. Zuschläge, Mehrmengen). Preise kommen danach aus der Kalkulation (Ansätze, KI-Vorkalkulation) — nicht aus diesem Dialog.</div>
      </>}
    </Dialog>
  );
}

