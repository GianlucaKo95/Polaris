import { useState, useRef } from "react";
import { useIstDesktop } from "../hooks/useIstDesktop.js";
import { createPortal } from "react-dom";
import { Settings, Euro, ClipboardList, Pencil, X, Plus, FileText, NotebookPen, Calculator, Upload, Coins, Layers, TriangleAlert, ShieldCheck, HardHat, Leaf, Gauge, Trophy, ExternalLink } from "lucide-react";
import { KalkulationsgrundlagenPanel } from "../components/KalkulationsgrundlagenPanel.jsx";
import { Co2FaktorenPanel } from "../components/Co2FaktorenPanel.jsx";
import { ErfahrungswertePanel } from "../components/ErfahrungswertePanel.jsx";
import { SubmissionsAuswertung } from "../components/SubmissionsAuswertung.jsx";
import { StammpositionFormular } from "./StammpositionFormular.jsx";
import { stammpositionEp, stammpositionZeitansatz } from "../lib/stammpositionen.js";
import { aufteilungGueltig } from "../lib/efb.js";
import { STANDARD_REGELN } from "../lib/angebotRegeln.js";
import { PreisFormular } from "./PreisFormular.jsx";
import { KalkulationspreisFormular, KALKULATIONSPREIS_KATEGORIEN } from "./KalkulationspreisFormular.jsx";
import { VorlageFormular } from "./VorlageFormular.jsx";
import { useBackButton } from "../hooks/useBackButton.js";
import { VorlagenUploadPanel } from "../components/VorlagenUploadPanel.jsx";
import { DatanormImport } from "../components/DatanormImport.jsx";
import { StammpositionenImport } from "../components/StammpositionenImport.jsx";
import { GrosshandelDialog } from "../components/GrosshandelDialog.jsx";
import { inKalkulationspreise } from "../lib/datanorm.js";
import { kiAngebotVorlageAnalysieren, kiTagebuchVorlageAnalysieren } from "../lib/ai.js";
import { parseGaeb90, gaeb90ZuPositionen, gaeb90DateiLesen, parseGaeb90Preise, gaeb90PreiseEinspielen } from "../lib/gaeb90.js";
import { parseGaebXml, gaebXmlDateiLesen } from "../lib/gaebXml.js";

export function AdminParameterView({ einheitspreise, setEinheitspreise, lvVorlagen, setLvVorlagen, angebotVorlage, setAngebotVorlage, tagebuchVorlage, setTagebuchVorlage, kalkulationspreise, setKalkulationspreise, standardZuschlaege, setStandardZuschlaege, stammpositionen = [], setStammpositionen, stammpositionenStatus, angebotRegeln, setAngebotRegeln, angebotRegelnStatus, kalkulationsgrundlagen, setKalkulationsgrundlagen, kalkulationsgrundlagenStatus, co2Faktoren = [], setCo2Faktoren = () => {}, co2FaktorenStatus = null, projekte = [], session }) {
  const desk = useIstDesktop();
  const regeln = { ...STANDARD_REGELN, ...(angebotRegeln || {}) };
  const [aktiv,    setAktiv]    = useState("preise"); // preise | kalkpreise | vorlagen | angebotsvorlage | tagebuchvorlage
  const [neuPreis, setNeuPreis] = useState(null);
  const [neuVorlage,setNeuVorlage] = useState(null);
  const [editPreis, setEditPreis] = useState(null);
  const [neuKalkPreis, setNeuKalkPreis] = useState(null);
  const [editKalkPreis, setEditKalkPreis] = useState(null);
  useBackButton(neuPreis || editPreis, () => { setNeuPreis(null); setEditPreis(null); });
  useBackButton(neuVorlage, () => setNeuVorlage(null));
  useBackButton(neuKalkPreis || editKalkPreis, () => { setNeuKalkPreis(null); setEditKalkPreis(null); });
  const [stammFormular, setStammFormular] = useState(null); // null | Stammposition (neu: ohne id)
  const [stammImportOffen, setStammImportOffen] = useState(false);
  useBackButton(stammFormular, () => setStammFormular(null));

  function stammpositionSpeichern(sp) {
    if (sp.id && stammpositionen.find(x => x.id === sp.id)) {
      setStammpositionen(prev => prev.map(x => x.id === sp.id ? sp : x));
    } else {
      setStammpositionen(prev => [...prev, { ...sp, id: Date.now() }]);
    }
    setStammFormular(null);
  }

  // ── Mutter-LV: GAEB-Import direkt als LV-Vorlage speichern ────────────────
  // Baut auf denselben Parsern wie der GAEB-Import im Angebot (gaeb90.js/
  // gaebXml.js) auf, landet aber direkt in lvVorlagen (firmenweite, dauerhafte
  // Preisbibliothek) statt in einem einzelnen Angebot — Grundlage für den
  // automatischen Preisabgleich neuer Ausschreibungen (siehe AngebotView.jsx,
  // lib/mutterlv.js).
  const [mutterLvFehler, setMutterLvFehler] = useState("");
  const [mutterLvInfo,   setMutterLvInfo]   = useState(null);
  const mutterLvStructInputRef = useRef(null);
  const mutterLvXmlInputRef    = useRef(null);
  const mutterLvPreiseInputRef = useRef(null);
  const [preiseZielVorlageId, setPreiseZielVorlageId] = useState(null);

  function vorlageAusImport(name, positionen) {
    setLvVorlagen(prev => [...prev, { id: Date.now(), name, gewerk: "", positionen }]);
  }

  async function mutterLvStrukturImportieren(e) {
    const datei = e.target.files?.[0];
    if (!datei) return;
    setMutterLvFehler(""); setMutterLvInfo(null);
    try {
      const text = await gaeb90DateiLesen(datei);
      const geparst = parseGaeb90(text);
      const positionen = gaeb90ZuPositionen(geparst);
      if (positionen.length === 0) {
        setMutterLvFehler("Keine Positionen erkannt — ist das eine GAEB90-Datei (.d81/.d83/.d85/.d86)?");
        return;
      }
      const name = geparst.projektTitel || datei.name.replace(/\.[^.]+$/, "");
      vorlageAusImport(name, positionen);
      setMutterLvInfo({ name, anzahl: positionen.length, warnungen: geparst.warnungen.length });
    } catch (err) {
      setMutterLvFehler("Import fehlgeschlagen: " + (err?.message || err));
    } finally {
      e.target.value = "";
    }
  }

  async function mutterLvXmlImportieren(e) {
    const datei = e.target.files?.[0];
    if (!datei) return;
    setMutterLvFehler(""); setMutterLvInfo(null);
    try {
      const text = await gaebXmlDateiLesen(datei);
      const geparst = parseGaebXml(text);
      const positionen = gaeb90ZuPositionen(geparst);
      if (positionen.length === 0) {
        setMutterLvFehler("Keine Positionen erkannt — ist das eine GAEB-DA-XML-Datei (.x83/.x84)?");
        return;
      }
      const name = geparst.projektTitel || datei.name.replace(/\.[^.]+$/, "");
      vorlageAusImport(name, positionen);
      setMutterLvInfo({ name, anzahl: positionen.length, warnungen: geparst.warnungen.length });
    } catch (err) {
      setMutterLvFehler("Import fehlgeschlagen: " + (err?.message || err));
    } finally {
      e.target.value = "";
    }
  }

  async function mutterLvPreiseImportieren(e) {
    const datei = e.target.files?.[0];
    const zielId = preiseZielVorlageId;
    if (!datei || zielId == null) return;
    setMutterLvFehler(""); setMutterLvInfo(null);
    try {
      const text = await gaeb90DateiLesen(datei);
      const geparst = parseGaeb90Preise(text);
      if (geparst.preise.length === 0) {
        setMutterLvFehler("Keine Preise erkannt — ist das eine bepreiste GAEB90-Datei (.d84/.d86)?");
        return;
      }
      const ziel = lvVorlagen.find(v => v.id === zielId);
      const { positionen, treffer, fehlend } = gaeb90PreiseEinspielen(ziel?.positionen || [], geparst.preise);
      setLvVorlagen(prev => prev.map(v => v.id === zielId ? { ...v, positionen } : v));
      setMutterLvInfo({ name: ziel?.name, treffer, fehlend, preise: true });
    } catch (err) {
      setMutterLvFehler("Import fehlgeschlagen: " + (err?.message || err));
    } finally {
      e.target.value = "";
      setPreiseZielVorlageId(null);
    }
  }

  function preisLoeschen(id) {
    setEinheitspreise(prev => prev.filter(p => p.id !== id));
  }

  function preisSpeichern(p) {
    if (p.id && einheitspreise.find(x=>x.id===p.id)) {
      setEinheitspreise(prev => prev.map(x => x.id===p.id ? p : x));
    } else {
      setEinheitspreise(prev => [...prev, { ...p, id:Date.now() }]);
    }
    setNeuPreis(null); setEditPreis(null);
  }

  const [datanormOffen, setDatanormOffen] = useState(false);
  const [shopOffen, setShopOffen] = useState(false);
  function kalkPreisLoeschen(id) {
    setKalkulationspreise(prev => prev.filter(p => p.id !== id));
  }

  function kalkPreisSpeichern(p) {
    if (p.id && kalkulationspreise.find(x=>x.id===p.id)) {
      setKalkulationspreise(prev => prev.map(x => x.id===p.id ? p : x));
    } else {
      setKalkulationspreise(prev => [...prev, { ...p, id:Date.now() }]);
    }
    setNeuKalkPreis(null); setEditKalkPreis(null);
  }

  return (
    <div>
      {stammImportOffen && <StammpositionenImport stammpositionen={stammpositionen} setStammpositionen={setStammpositionen} kalkulationspreise={kalkulationspreise}
        setKalkulationspreise={setKalkulationspreise} standardZuschlaege={standardZuschlaege} mittellohn={kalkulationsgrundlagen?.mittellohn} onSchliessen={() => setStammImportOffen(false)} />}
      {datanormOffen && <DatanormImport kalkulationspreise={kalkulationspreise} setKalkulationspreise={setKalkulationspreise} onSchliessen={() => setDatanormOffen(false)} />}
      {shopOffen && <GrosshandelDialog modus="preise" onSchliessen={() => setShopOffen(false)}
        onPreiseUebernehmen={(liste, lieferant) => setKalkulationspreise(inKalkulationspreise(kalkulationspreise, liste, { lieferant, quelle: "shop" }).liste)} />}
      <div className="seiten-kopf" style={{ color:"var(--text)", fontWeight:700, fontSize:15, marginBottom:10,
        display:"flex", alignItems:"center", gap:7 }}>
        <Settings size={16} /> Angebots-Parameter
      </div>

      {/* Tab-Toggle — 3er-Grid statt einer Reihe: bei mehreren Tabs lief eine
          gemeinsame flex:1-Reihe auf schmalen Bildschirmen aus dem
          sichtbaren Bereich heraus (der letzte Tab war nicht mehr erreichbar). */}
      <div className="unter-reiter" role="tablist" style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:6, marginBottom:12 }}>
        {[["preise",Euro,"Einheitspreise"],["grundlagen",HardHat,"Lohn & Geräte"],["kalkpreise",Calculator,"Kalkulationspreise"],["stammpositionen",Layers,"Stammpositionen"],["erfahrung",Gauge,"Erfahrungswerte"],["submission",Trophy,"Submissionen"],["freigabe",ShieldCheck,"Freigaberegeln"],["co2",Leaf,"CO₂"],["vorlagen",ClipboardList,"LV-Vorlagen"],["angebotsvorlage",FileText,"Angebots-Vorlage"],["tagebuchvorlage",NotebookPen,"Bautagebuch-Vorlage"]].map(([k,Icon,l]) => (
          <button key={k} role="tab" aria-selected={aktiv===k} onClick={() => setAktiv(k)}
            style={{ background: aktiv===k ? "var(--yellow)" : "var(--surface2)",
              color: aktiv===k ? "#1a1200" : "var(--muted)",
              border:`1.5px solid ${aktiv===k ? "var(--yellow)" : "var(--border)"}`,
              borderRadius:10, padding:10, fontWeight: aktiv===k ? 700 : 400,
              cursor:"pointer", fontSize:13, fontFamily:"inherit",
              display:"flex", alignItems:"center", justifyContent:"center", gap:6,
              textAlign:"center" }}><Icon size={13} /> {l}</button>
        ))}
      </div>

      {/* EINHEITSPREISE */}
      {aktiv === "preise" && (
        <div>
          <div style={{ display:"flex", justifyContent:"space-between",
            alignItems:"center", marginBottom:7 }}>
            <div style={{ color:"var(--muted)", fontSize:12 }}>
              {einheitspreise.length} Positionen
            </div>
            <button onClick={() => setNeuPreis({ gewerk:"", einheit:"m²", preis:0, beschreibung:"" })}
              style={{ background:"var(--yellow)", color:"#1a1200", border:"none",
                borderRadius:10, padding:"7px 14px", fontWeight:700,
                cursor:"pointer", fontSize:12, fontFamily:"inherit",
                display:"flex", alignItems:"center", gap:5 }}>
              <Plus size={13} /> Position
            </button>
          </div>

          <div className="listen-gruppe">{einheitspreise.map(p => (
            <div key={p.id} style={{ background:"var(--surface)", borderRadius:12,
              padding:"9px 14px", marginBottom:6,
              border:"1.5px solid var(--border)" }}>
              <div style={{ display:"flex", justifyContent:"space-between",
                alignItems:"flex-start" }}>
                <div style={{ flex:1 }}>
                  <div style={{ color:"var(--text)", fontWeight:700, fontSize:13 }}>
                    {p.gewerk} · {p.beschreibung}
                  </div>
                  <div style={{ color:"var(--muted)", fontSize:12, marginTop:2 }}>
                    {p.einheit} · {p.preis.toLocaleString("de-DE")} €/{p.einheit}
                  </div>
                </div>
                <div style={{ display:"flex", gap:6 }}>
                  <button className="zeilen-knopf" aria-label="Bearbeiten" title="Bearbeiten" onClick={() => setEditPreis(p)}
                    style={{ background:"var(--surface2)", border:"1px solid var(--border)",
                      color:"var(--muted)", borderRadius:8, padding:"4px 10px",
                      cursor:"pointer", fontSize:12, fontFamily:"inherit", display:"flex" }}><Pencil size={13} /></button>
                  <button className="zeilen-knopf loeschen" aria-label="Löschen" title="Löschen" onClick={() => preisLoeschen(p.id)}
                    style={{ background:"var(--rbg)", border:"1px solid var(--red)",
                      color:"var(--red)", borderRadius:8, padding:"4px 10px",
                      cursor:"pointer", fontSize:12, fontFamily:"inherit", display:"flex" }}><X size={13} /></button>
                </div>
              </div>
            </div>
          ))}</div>
        </div>
      )}

      {/* KALKULATIONSPREISE — Lohn-/Material-/Geräte-/Fremdleistungs-
          Stammdaten für die EP-Kalkulation (anders als Einheitspreise oben,
          das fertige Verkaufspreise pro Gewerk sind). Nach Kategorie
          gruppiert statt einer flachen Liste, damit die Zuordnung beim
          Zusammenstellen einer Kalkulation in AngebotEditor klar bleibt. */}
      {/* KALKULATIONSPREISE — Desktop: Zuschläge als kompakte Felder, Preise als Tabelle je Kategorie */}
      {aktiv === "kalkpreise" && desk && (() => {
        const zahl = { width:88, height:36, textAlign:"right", fontFamily:"var(--font-zahl)", border:"1px solid var(--border2)" };
        const feldMitEinheit = (label, wert, setzen, max) => (
          <label key={label} style={{ display:"flex", flexDirection:"column", gap:4 }}>
            <span style={{ fontSize:13, color:"var(--text2)" }}>{label}</span>
            <span style={{ display:"flex", alignItems:"center", gap:8 }}>
              <input type="number" min="0" max={max} className="desk-feld" value={wert ?? ""} placeholder="0" onChange={e => setzen(Number(e.target.value))} style={zahl} />
              <span style={{ color:"var(--muted)" }}>%</span>
            </span>
          </label>
        );
        return (
          <div className="lv-tabelle" style={{ display:"flex", flexDirection:"column", gap:32 }}>
            <section>
              <h2 style={{ margin:"0 0 4px", fontSize:16, lineHeight:"24px", fontWeight:500 }}>Standard-Zuschläge</h2>
              <p style={{ color:"var(--text2)", margin:"0 0 12px", maxWidth:720 }}>Der Fremdleistungs-Satz wird automatisch auf den Mutter-LV-Preis angewendet, wenn aus einer Ausschreibung ein Angebot entsteht.</p>
              <div style={{ background:"var(--surface)", border:"1px solid var(--border)", borderRadius:12, padding:20, display:"flex", gap:48, flexWrap:"wrap" }}>
                <div>
                  <div style={{ marginBottom:12 }}>Zuschlag je Kostenart</div>
                  <div style={{ display:"flex", gap:24 }}>
                    {[["Lohn","zuschlagLohn"],["Material","zuschlagMaterial"],["Gerät","zuschlagGeraet"],["Fremdleistung","zuschlagFremdleistung"]].map(([l, f]) =>
                      feldMitEinheit(l, standardZuschlaege?.[f], v => setStandardZuschlaege(x => ({ ...x, [f]: v }))))}
                  </div>
                </div>
                <div>
                  <div style={{ marginBottom:12 }}>Aufteilung für EFB 221 <span style={{ color:"var(--muted)" }}>· Summe 100 %</span></div>
                  <div style={{ display:"flex", gap:24 }}>
                    {[["BGK","bgk"],["AGK","agk"],["Wagnis und Gewinn","wg"]].map(([l, f]) =>
                      feldMitEinheit(l, standardZuschlaege?.aufteilung?.[f], v => setStandardZuschlaege(x => ({ ...x, aufteilung: { ...(x?.aufteilung || {}), [f]: v } })), 100))}
                  </div>
                  {standardZuschlaege?.aufteilung && !aufteilungGueltig(standardZuschlaege.aufteilung) && (
                    <div style={{ color:"var(--red)", fontSize:13, marginTop:8 }}>Die drei Anteile ergeben nicht 100, bis dahin zeigt EFB 221 nur den Gesamtzuschlag</div>
                  )}
                </div>
              </div>
            </section>

            <section>
              <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:16, marginBottom:12 }}>
                <h2 style={{ margin:0, fontSize:16, lineHeight:"24px", fontWeight:500 }}>Preise <span className="num" style={{ fontFamily:"var(--font-zahl)", fontSize:13, color:"var(--muted)", fontWeight:400 }}>{kalkulationspreise.length}</span></h2>
<span style={{ display:"flex", gap:8 }}>
                <button onClick={() => setDatanormOffen(true)}
                  style={{ height:36, padding:"0 12px", borderRadius:8, border:"1px solid var(--border2)", background:"var(--surface)", color:"var(--text)", fontFamily:"inherit", fontSize:14, cursor:"pointer", display:"flex", alignItems:"center", gap:8 }}>
                  <Upload size={16} strokeWidth={1.5} /> Datanorm
                </button>
                <button onClick={() => setShopOffen(true)}
                  style={{ height:36, padding:"0 12px", borderRadius:8, border:"1px solid var(--border2)", background:"var(--surface)", color:"var(--text)", fontFamily:"inherit", fontSize:14, cursor:"pointer", display:"flex", alignItems:"center", gap:8 }}>
                  <ExternalLink size={16} strokeWidth={1.5} /> Shop
                </button>
                <button onClick={() => setNeuKalkPreis({ kategorie:"lohn", bezeichnung:"", einheit:"h", preis:0 })}
                  style={{ height:36, padding:"0 12px", borderRadius:8, border:"none", background:"var(--text)", color:"var(--surface)", fontFamily:"inherit", fontSize:14, fontWeight:500, cursor:"pointer", display:"flex", alignItems:"center", gap:8 }}>
                  <Plus size={16} strokeWidth={1.5} /> Preis
                </button>
                </span>
              </div>
              {kalkulationspreise.length === 0 && <div className="desk-leer">Noch keine Kalkulationspreise</div>}
              {kalkulationspreise.length > 0 && (
                <div className="listen-gruppe">
                  <div aria-hidden="true" style={{ display:"grid", gridTemplateColumns:"minmax(0, 1fr) 160px 128px 80px 72px", gap:16, fontSize:13, color:"var(--text2)" }}>
                    <span>Bezeichnung</span><span>Kategorie</span><span style={{ textAlign:"right" }}>Preis</span><span>Einheit</span><span />
                  </div>
                  {KALKULATIONSPREIS_KATEGORIEN.flatMap(([kKey, kLabel]) => kalkulationspreise.filter(p => p.kategorie === kKey).map(p => (
                    <div key={p.id} style={{ display:"grid", gridTemplateColumns:"minmax(0, 1fr) 160px 128px 80px 72px", gap:16, alignItems:"center" }}>
                      <span style={{ minWidth:0 }}>
                        <span style={{ display:"block", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{p.bezeichnung}</span>
                        {p.herkunft && <span style={{ fontSize:13, color:"var(--muted)" }}>automatisch aus „Lohn &amp; Geräte“</span>}
                        {(p.quelle === "datanorm" || p.quelle === "shop") && <span style={{ fontSize:13, color:"var(--muted)" }}>{[p.lieferant, p.artikelnummer, p.preisstand && `Stand ${new Date(p.preisstand).toLocaleDateString("de-DE")}`].filter(Boolean).join(" · ")}</span>}
                      </span>
                      <span style={{ color:"var(--text2)" }}>{kLabel}</span>
                      <span className="num" style={{ fontFamily:"var(--font-zahl)", textAlign:"right" }}>{p.preis.toLocaleString("de-DE", { minimumFractionDigits:2, maximumFractionDigits:2 })} €</span>
                      <span style={{ color:"var(--text2)" }}>je {p.einheit}</span>
                      <span style={{ display:"flex", justifyContent:"flex-end", gap:4 }}>
                        <button className="zeilen-knopf" aria-label="Bearbeiten" title="Bearbeiten" onClick={() => setEditKalkPreis(p)}><Pencil size={16} strokeWidth={1.5} /></button>
                        <button className="zeilen-knopf loeschen" aria-label="Löschen" title="Löschen" onClick={() => kalkPreisLoeschen(p.id)}><X size={16} strokeWidth={1.5} /></button>
                      </span>
                    </div>
                  )))}
                </div>
              )}
            </section>
          </div>
        );
      })()}

      {aktiv === "kalkpreise" && !desk && (
        <div>
          {/* Standard-Zuschläge: firmenweites Zuschlagsschema je Kostenart
              (siehe lib/kalkulation.js) — wird bei "Aus Ausschreibung
              generieren" (AngebotView.jsx) automatisch auf den dort als
              Fremdleistungs-Kostenbasis behandelten Mutter-LV-Preis
              angewendet (lib/mutterlv.js), statt 0% anzunehmen. Für die
              übrigen Kostenarten hier mit hinterlegt, damit das Schema an
              einer Stelle vollständig gepflegt wird — auch wenn der
              Mutter-LV-Abgleich aktuell nur den Fremdleistungs-Satz nutzt. */}
          <div style={{ background:"var(--surface2)", border:"1px dashed var(--border)",
            borderRadius:12, padding:"10px 12px", marginBottom:14 }}>
            <div style={{ color:"var(--muted)", fontSize:11, fontWeight:700,
              textTransform:"uppercase", marginBottom:7 }}>Standard-Zuschläge (%)</div>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr 1fr", gap:6 }}>
              {[["Lohn","zuschlagLohn"],["Material","zuschlagMaterial"],["Gerät","zuschlagGeraet"],["Fremdl.","zuschlagFremdleistung"]].map(([l,feld]) => (
                <div key={feld}>
                  <div style={{ color:"var(--muted)", fontSize:10, marginBottom:3 }}>{l}</div>
                  <input type="number" min="0" value={standardZuschlaege?.[feld] ?? ""}
                    onChange={e => setStandardZuschlaege(x => ({ ...x, [feld]: Number(e.target.value) }))}
                    placeholder="0" style={{ width:"100%", background:"var(--surface)", color:"var(--text)",
                      border:"1.5px solid var(--border)", borderRadius:8, padding:"7px 9px",
                      fontSize:12.5, boxSizing:"border-box", fontFamily:"inherit" }} />
                </div>
              ))}
            </div>
            <div style={{ color:"var(--muted)", fontSize:11, fontWeight:700, textTransform:"uppercase", margin:"10px 0 5px" }}>
              Aufteilung des Zuschlags für EFB 221 (% vom Zuschlag, Summe 100)
            </div>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:6 }}>
              {[["BGK","bgk"],["AGK","agk"],["Wagnis & Gewinn","wg"]].map(([l,feld]) => (
                <div key={feld}>
                  <div style={{ color:"var(--muted)", fontSize:10, marginBottom:3 }}>{l}</div>
                  <input type="number" min="0" max="100" value={standardZuschlaege?.aufteilung?.[feld] ?? ""}
                    onChange={e => setStandardZuschlaege(x => ({ ...x, aufteilung: { ...(x?.aufteilung || {}), [feld]: Number(e.target.value) } }))}
                    placeholder="0" style={{ width:"100%", background:"var(--surface)", color:"var(--text)",
                      border:"1.5px solid var(--border)", borderRadius:8, padding:"7px 9px",
                      fontSize:12.5, boxSizing:"border-box", fontFamily:"inherit" }} />
                </div>
              ))}
            </div>
            {standardZuschlaege?.aufteilung && !aufteilungGueltig(standardZuschlaege.aufteilung) && (
              <div style={{ color:"var(--red)", fontSize:11, marginTop:5 }}>Die drei Anteile müssen zusammen 100 ergeben — bis dahin weist EFB 221 nur den Gesamtzuschlag aus.</div>
            )}
            <div style={{ color:"var(--muted)", fontSize:11, marginTop:7, lineHeight:1.4 }}>
              Der Fremdleistungs-Satz wird automatisch auf den Mutter-LV-Preis angewendet, wenn aus einer Ausschreibung ein Angebot generiert wird.
            </div>
          </div>

          <div style={{ display:"flex", justifyContent:"space-between",
            alignItems:"center", marginBottom:7 }}>
            <div style={{ color:"var(--muted)", fontSize:12 }}>
              {kalkulationspreise.length} Preise
            </div>
            <button onClick={() => setDatanormOffen(true)} style={{ marginLeft:"auto", marginRight:8, background:"none", border:"1px solid var(--border2)", color:"var(--text)", borderRadius:10, padding:"7px 12px", cursor:"pointer", fontSize:12, fontFamily:"inherit", display:"flex", alignItems:"center", gap:5 }}>
              <Upload size={13} /> Datanorm
            </button>
            <button onClick={() => setNeuKalkPreis({ kategorie:"lohn", bezeichnung:"", einheit:"h", preis:0 })}
              style={{ background:"var(--yellow)", color:"#1a1200", border:"none",
                borderRadius:10, padding:"7px 14px", fontWeight:700,
                cursor:"pointer", fontSize:12, fontFamily:"inherit",
                display:"flex", alignItems:"center", gap:5 }}>
              <Plus size={13} /> Preis
            </button>
          </div>

          {kalkulationspreise.length === 0 && (
            <div style={{ color:"var(--muted)", fontSize:13, textAlign:"center", padding:"20px 0" }}>
              Noch keine Kalkulationspreise angelegt.
            </div>
          )}

          {KALKULATIONSPREIS_KATEGORIEN.map(([kKey, kLabel]) => {
            const gruppe = kalkulationspreise.filter(p => p.kategorie === kKey);
            if (gruppe.length === 0) return null;
            return (
              <div key={kKey} style={{ marginBottom:14 }}>
                <div style={{ color:"var(--muted)", fontSize:11.5, fontWeight:700,
                  textTransform:"uppercase", letterSpacing:0.3, marginBottom:6 }}>{kLabel}</div>
                <div className="listen-gruppe">{gruppe.map(p => (
                  <div key={p.id} style={{ background:"var(--surface)", borderRadius:12,
                    padding:"9px 14px", marginBottom:6,
                    border:"1.5px solid var(--border)" }}>
                    <div style={{ display:"flex", justifyContent:"space-between",
                      alignItems:"flex-start" }}>
                      <div style={{ flex:1 }}>
                        <div style={{ color:"var(--text)", fontWeight:700, fontSize:13 }}>
                          {p.bezeichnung}
                        </div>
                        <div style={{ color:"var(--muted)", fontSize:12, marginTop:2 }}>
                          {p.preis.toLocaleString("de-DE")} €/{p.einheit}
                          {p.herkunft && <> · automatisch aus „Lohn &amp; Geräte“</>}
                        </div>
                      </div>
                      <div style={{ display:"flex", gap:6 }}>
                        <button className="zeilen-knopf" aria-label="Bearbeiten" title="Bearbeiten" onClick={() => setEditKalkPreis(p)}
                          style={{ background:"var(--surface2)", border:"1px solid var(--border)",
                            color:"var(--muted)", borderRadius:8, padding:"4px 10px",
                            cursor:"pointer", fontSize:12, fontFamily:"inherit", display:"flex" }}><Pencil size={13} /></button>
                        <button className="zeilen-knopf loeschen" aria-label="Löschen" title="Löschen" onClick={() => kalkPreisLoeschen(p.id)}
                          style={{ background:"var(--rbg)", border:"1px solid var(--red)",
                            color:"var(--red)", borderRadius:8, padding:"4px 10px",
                            cursor:"pointer", fontSize:12, fontFamily:"inherit", display:"flex" }}><X size={13} /></button>
                      </div>
                    </div>
                  </div>
                ))}</div>
              </div>
            );
          })}
        </div>
      )}

      {aktiv === "grundlagen" && kalkulationsgrundlagen && (
        <KalkulationsgrundlagenPanel grundlagen={kalkulationsgrundlagen} onChange={setKalkulationsgrundlagen}
          status={kalkulationsgrundlagenStatus} />
      )}

      {/* STAMMPOSITIONEN — eigene Leistungspositionen mit Rezeptur je
          Einheit (lib/stammpositionen.js). Erste Quelle des KI-Angebots-
          Agenten (lib/kiAngebotAgent.js): je vollständiger diese Liste,
          desto weniger Positionen bleiben im KI-Angebot ohne Preis. */}
      {aktiv === "stammpositionen" && (
        <div>
          {stammpositionenStatus === "fehlt" && (
            <div style={{ background:"var(--ybg)", color:"var(--ydark)", borderRadius:10, padding:"9px 12px",
              fontSize:12, marginBottom:10, display:"flex", gap:7, lineHeight:1.4 }}>
              <TriangleAlert size={14} style={{ flexShrink:0, marginTop:1 }} />
              Die Datenbank kennt noch keine Stammpositionen. Bitte einmalig supabase-kalkulation.sql im Supabase SQL-Editor ausführen — bis dahin werden Änderungen hier nicht gespeichert.
            </div>
          )}
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:7 }}>
            <div style={{ color:"var(--muted)", fontSize:12, flex:1 }}>{stammpositionen.length} Stammpositionen</div>
            <button onClick={() => setStammImportOffen(true)} title="Aus GAEB, Excel oder CSV eines anderen Programms übernehmen"
              style={{ background:"none", color:"var(--text)", border:"1px solid var(--border2)", borderRadius:10, padding:"6px 12px", cursor:"pointer", fontSize:12,
                fontFamily:"inherit", display:"flex", alignItems:"center", gap:5, marginRight:8 }}>
              <Upload size={13} /> Importieren
            </button>
            <button onClick={() => setStammFormular({})}
              style={{ background:"var(--yellow)", color:"#1a1200", border:"none",
                borderRadius:10, padding:"7px 14px", fontWeight:700,
                cursor:"pointer", fontSize:12, fontFamily:"inherit",
                display:"flex", alignItems:"center", gap:5 }}>
              <Plus size={13} /> Stammposition
            </button>
          </div>
          {stammpositionen.length === 0 && (
            <div className="desk-leer" style={{ color:"var(--muted)", fontSize:13, textAlign:"center", padding:"20px 0", lineHeight:1.5 }}>
              Noch keine Stammpositionen. Eine Stammposition ist eine Leistung mit Rezeptur je Einheit,
              z.B. „Perimeterdämmung XPS 120 mm“ je m²: 0,25 h Facharbeiter + 1,05 m² XPS-Platte.
            </div>
          )}
          {stammpositionen.length > 0 && <div className="listen-gruppe">{stammpositionen.map(sp => (
            <div key={sp.id} style={{ background:"var(--surface)", borderRadius:12,
              padding:"9px 14px", marginBottom:6, border:"1.5px solid var(--border)" }}>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start" }}>
                <div style={{ flex:1 }}>
                  <div style={{ color:"var(--text)", fontWeight:700, fontSize:13 }}>
                    {sp.gewerk ? `${sp.gewerk} · ` : ""}{sp.bez}
                  </div>
                  <div style={{ color:"var(--muted)", fontSize:12, marginTop:2 }}>
                    {stammpositionEp(sp, kalkulationspreise, standardZuschlaege, { stammpositionen }).toLocaleString("de-DE", { minimumFractionDigits:2, maximumFractionDigits:2 })} €/{sp.einheit}
                    {" · "}{stammpositionZeitansatz(sp, kalkulationspreise, { stammpositionen }).toLocaleString("de-DE", { maximumFractionDigits:3 })} h/{sp.einheit}
                    {" · "}{(sp.rezeptur || []).length} Rezepturzeilen
                  </div>
                </div>
                <div style={{ display:"flex", gap:6 }}>
                  <button className="zeilen-knopf" aria-label="Bearbeiten" title="Bearbeiten" onClick={() => setStammFormular(sp)}
                    style={{ background:"var(--surface2)", border:"1px solid var(--border)",
                      color:"var(--muted)", borderRadius:8, padding:"4px 10px",
                      cursor:"pointer", fontSize:12, fontFamily:"inherit", display:"flex" }}><Pencil size={13} /></button>
                  <button className="zeilen-knopf loeschen" aria-label="Löschen" title="Löschen" onClick={() => setStammpositionen(prev => prev.filter(x => x.id !== sp.id))}
                    style={{ background:"var(--rbg)", border:"1px solid var(--red)",
                      color:"var(--red)", borderRadius:8, padding:"4px 10px",
                      cursor:"pointer", fontSize:12, fontFamily:"inherit", display:"flex" }}><X size={13} /></button>
                </div>
              </div>
            </div>
          ))}</div>}
        </div>
      )}

      {aktiv === "submission" && <SubmissionsAuswertung stammpositionen={stammpositionen} projekte={projekte} session={session} />}
      {aktiv === "erfahrung" && <ErfahrungswertePanel stammpositionen={stammpositionen} setStammpositionen={stammpositionenStatus === "ok" ? setStammpositionen : null}
        kalkulationspreise={kalkulationspreise} projekte={projekte} session={session} />}
      {aktiv === "co2" && <Co2FaktorenPanel faktoren={co2Faktoren} setFaktoren={setCo2Faktoren} status={co2FaktorenStatus} />}

      {/* FREIGABEREGELN — Kompetenzgrenze des Poliers (lib/angebotRegeln.js) */}
      {aktiv === "freigabe" && (
        <div>
          {angebotRegelnStatus === "fehlt" && (
            <div style={{ background:"var(--ybg)", color:"var(--ydark)", borderRadius:10, padding:"9px 12px",
              fontSize:12, marginBottom:10, display:"flex", gap:7, lineHeight:1.4 }}>
              <TriangleAlert size={14} style={{ flexShrink:0, marginTop:1 }} />
              Bitte einmalig supabase-kalkulation.sql ausführen — bis dahin werden die Freigaberegeln nicht gespeichert.
            </div>
          )}
          <div style={{ background:"var(--surface)", border:"1.5px solid var(--border)", borderRadius:12, padding:"12px 14px" }}>
            <div style={{ color:"var(--text)", fontWeight:700, fontSize:13.5, marginBottom:4 }}>Kompetenzgrenze Polier</div>
            <div style={{ color:"var(--muted)", fontSize:12, marginBottom:8, lineHeight:1.45 }}>
              Bis zu dieser Angebotssumme (netto) darf ein Polier Angebote selbst versenden. Darüber gibt die Geschäftsführung frei. 0 = jedes Angebot braucht die Freigabe.
            </div>
            <div style={{ display:"flex", alignItems:"center", gap:8 }}>
              <input type="number" min="0" step="500" value={regeln.kompetenzgrenzePolier || ""}
                onChange={e => setAngebotRegeln(x => ({ ...(x || {}), kompetenzgrenzePolier: Number(e.target.value) || 0 }))}
                placeholder="0" style={{ flex:1, background:"var(--surface2)", color:"var(--text)", border:"1.5px solid var(--border)",
                  borderRadius:8, padding:"9px 10px", fontSize:14, fontFamily:"inherit" }} />
              <span style={{ color:"var(--muted)", fontSize:13 }}>€ netto</span>
            </div>
            <div style={{ color:"var(--muted)", fontSize:11, fontWeight:700, textTransform:"uppercase", margin:"14px 0 6px" }}>
              Auch unter der Grenze Freigabe verlangen, wenn …
            </div>
            {[["rotErfordertFreigabe","die Preisprüfung rote Positionen meldet (ohne Preis oder > 60 % Abweichung)"],
              ["manuellePreiseErfordernFreigabe","der Polier Preise von Hand überschrieben hat"]].map(([feld, text]) => (
              <label key={feld} style={{ display:"flex", gap:8, alignItems:"flex-start", fontSize:12.5, color:"var(--text)", marginBottom:6, cursor:"pointer" }}>
                <input type="checkbox" checked={regeln[feld] !== false}
                  onChange={e => setAngebotRegeln(x => ({ ...(x || {}), [feld]: e.target.checked }))} style={{ marginTop:2 }} />
                {text}
              </label>
            ))}
          </div>
        </div>
      )}

      {/* LV-VORLAGEN */}
      {aktiv === "vorlagen" && (
        <div>
          <div style={{ display:"flex", justifyContent:"space-between",
            alignItems:"center", marginBottom:7 }}>
            <div style={{ color:"var(--muted)", fontSize:12 }}>
              {lvVorlagen.length} Vorlagen
            </div>
            <button onClick={() => setNeuVorlage({ name:"", gewerk:"", positionen:[] })}
              style={{ background:"var(--yellow)", color:"#1a1200", border:"none",
                borderRadius:10, padding:"7px 14px", fontWeight:700,
                cursor:"pointer", fontSize:12, fontFamily:"inherit",
                display:"flex", alignItems:"center", gap:5 }}>
              <Plus size={13} /> Vorlage
            </button>
          </div>

          {/* Mutter-LV: fertiges GAEB-LV (z.B. von einem früheren, ähnlichen
              Projekt) direkt als dauerhafte Preisquelle hochladen, statt
              jede Position manuell abzutippen — Grundlage für den
              automatischen Preisvorschlag bei neuen Ausschreibungen
              ("Aus Ausschreibung generieren" in Angebote). */}
          <div style={{ background:"var(--surface2)", border:"1px dashed var(--border)",
            borderRadius:12, padding:"10px 12px", marginBottom:10 }}>
            <div style={{ color:"var(--muted)", fontSize:11, fontWeight:700,
              textTransform:"uppercase", marginBottom:7 }}>Mutter-LV hochladen</div>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:7 }}>
              <button onClick={() => mutterLvStructInputRef.current?.click()}
                style={{ background:"var(--surface)", color:"var(--text)",
                  border:"1.5px solid var(--border)", borderRadius:10, padding:"8px 0",
                  cursor:"pointer", fontSize:11.5, fontWeight:700, fontFamily:"inherit",
                  display:"flex", alignItems:"center", justifyContent:"center", gap:5 }}>
                <Upload size={12} /> GAEB90 (D81/D83)
              </button>
              <button onClick={() => mutterLvXmlInputRef.current?.click()}
                style={{ background:"var(--surface)", color:"var(--text)",
                  border:"1.5px solid var(--border)", borderRadius:10, padding:"8px 0",
                  cursor:"pointer", fontSize:11.5, fontWeight:700, fontFamily:"inherit",
                  display:"flex", alignItems:"center", justifyContent:"center", gap:5 }}>
                <Upload size={12} /> GAEB-XML (X83/X84)
              </button>
            </div>
            <input ref={mutterLvStructInputRef} type="file" onChange={mutterLvStrukturImportieren}
              accept=".d81,.d83,.d85,.d86,.D81,.D83,.D85,.D86,.p81,.p83,.p85,.p86" style={{ display:"none" }} />
            <input ref={mutterLvXmlInputRef} type="file" onChange={mutterLvXmlImportieren}
              accept=".x83,.X83,.x84,.X84,.x86,.X86" style={{ display:"none" }} />
            <input ref={mutterLvPreiseInputRef} type="file" onChange={mutterLvPreiseImportieren}
              accept=".d84,.d86,.D84,.D86,.p84,.p86" style={{ display:"none" }} />
            {mutterLvFehler && (
              <div style={{ background:"var(--rbg)", color:"var(--red)", borderRadius:8,
                padding:"7px 10px", marginTop:8, fontSize:11.5 }}>{mutterLvFehler}</div>
            )}
            {mutterLvInfo && (
              <div style={{ background:"var(--gbg)", color:"var(--green)", borderRadius:8,
                padding:"7px 10px", marginTop:8, fontSize:11.5 }}>
                {mutterLvInfo.preise
                  ? <>✓ {mutterLvInfo.treffer} Preise in „{mutterLvInfo.name}" eingespielt{mutterLvInfo.fehlend > 0 && <> — {mutterLvInfo.fehlend} ohne passende Position</>}.</>
                  : <>✓ „{mutterLvInfo.name}" mit {mutterLvInfo.anzahl} Positionen angelegt{mutterLvInfo.warnungen > 0 && <> ({mutterLvInfo.warnungen} Zeile(n) nicht erkannt)</>} — Preise fehlen noch, siehe „Preise einspielen" unten.</>}
              </div>
            )}
          </div>

          {lvVorlagen.map(v => (
            <div key={v.id} style={{ background:"var(--surface)", borderRadius:12,
              padding:"9px 14px", marginBottom:6,
              border:"1.5px solid var(--border)" }}>
              <div style={{ display:"flex", justifyContent:"space-between",
                alignItems:"center", marginBottom:6 }}>
                <div style={{ color:"var(--text)", fontWeight:700, fontSize:13 }}>
                  {v.name}
                </div>
                <div style={{ display:"flex", gap:5 }}>
                  <button onClick={() => { setPreiseZielVorlageId(v.id); mutterLvPreiseInputRef.current?.click(); }}
                    title="GAEB-Preise einspielen (D84/D86)"
                    style={{ background:"var(--surface2)", border:"1px solid var(--border)",
                      color:"var(--text)", borderRadius:8, padding:"4px 8px",
                      cursor:"pointer", fontSize:12, fontFamily:"inherit", display:"flex" }}><Coins size={13} /></button>
                  <button className="zeilen-knopf loeschen" aria-label="Löschen" title="Löschen" onClick={() => setLvVorlagen(prev => prev.filter(x=>x.id!==v.id))}
                    style={{ background:"var(--rbg)", border:"1px solid var(--red)",
                      color:"var(--red)", borderRadius:8, padding:"4px 10px",
                      cursor:"pointer", fontSize:12, fontFamily:"inherit", display:"flex" }}><X size={13} /></button>
                </div>
              </div>
              {v.positionen.map((pos,i) => (
                <div key={i} style={{ color:"var(--muted)", fontSize:11,
                  padding:"3px 0", borderBottom:"1px solid var(--border)",
                  display:"flex", justifyContent:"space-between", gap:8 }}>
                  <span>{pos.bez} · {pos.einheit}</span>
                  {pos.ep > 0 && <span style={{ flexShrink:0 }}>{pos.ep.toLocaleString("de-DE",{minimumFractionDigits:2,maximumFractionDigits:2})} €</span>}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* ANGEBOTS-VORLAGE */}
      {aktiv === "angebotsvorlage" && (
        <VorlagenUploadPanel
          beschreibung="Word-Dokument (.docx) mit eurem gewohnten Angebotstext hochladen — die KI schlägt daraus Einleitungs-/Schlusstext und Spaltenbeschriftungen vor. Jedes künftige Angebot wird damit als eigenes, sauber generiertes Word-Dokument exportierbar, nicht als Bearbeitung der hochgeladenen Datei selbst."
          analysiereFn={kiAngebotVorlageAnalysieren}
          session={session}
          vorlage={angebotVorlage}
          setVorlage={setAngebotVorlage}
          textFelder={[
            ["Einleitungstext","intro_text"],
            ["Schlusstext","footer_text"],
          ]}
          kurzFelder={[
            ["Spalte Bezeichnung","spalte_bez","Bezeichnung"],
            ["Spalte Menge","spalte_menge","Menge"],
            ["Spalte Einheit","spalte_einheit","Einheit"],
            ["Spalte EP","spalte_ep","EP (€)"],
            ["Spalte GP","spalte_gp","GP (€)"],
          ]}
        />
      )}

      {/* BAUTAGEBUCH-VORLAGE */}
      {aktiv === "tagebuchvorlage" && (
        <VorlagenUploadPanel
          beschreibung="Word-Dokument (.docx) mit eurem gewohnten Bautagebuch-Text hochladen — die KI schlägt daraus Einleitungs-/Schlusstext und Abschnittsbeschriftungen vor. Jeder künftige Tagesbericht wird damit als eigenes, sauber generiertes Word-Dokument exportierbar, nicht als Bearbeitung der hochgeladenen Datei selbst."
          analysiereFn={kiTagebuchVorlageAnalysieren}
          session={session}
          vorlage={tagebuchVorlage}
          setVorlage={setTagebuchVorlage}
          textFelder={[
            ["Einleitungstext","intro_text"],
            ["Schlusstext","footer_text"],
          ]}
          kurzFelder={[
            ["Abschnitt Tätigkeiten","label_taetigkeit","Tätigkeiten"],
            ["Abschnitt Besonderheiten","label_besonderheiten","Besonderheiten / Mängel"],
            ["Abschnitt Material","label_material","Materiallieferungen"],
            ["Abschnitt Personal","label_personal","Personal & Stunden"],
          ]}
        />
      )}

      {/* Preis-Formular — als Portal gerendert, sonst derselbe
          nested-position:fixed-Bug wie beim Aufgabenformular */}
      {(neuPreis || editPreis) && createPortal(
        <div className="voll-overlay" style={{ position:"fixed", top:0, left:0, right:0, bottom:0, background:"var(--bg)", zIndex:600, overflowY:"auto", WebkitOverflowScrolling:"touch" }}>
          <div style={{ background:"var(--surface)", borderRadius:"20px 20px 0 0",
            padding:16,
            width:"100%", maxWidth:480 }}>
            <PreisFormular
              initial={editPreis || neuPreis}
              onSave={preisSpeichern}
              onClose={() => { setNeuPreis(null); setEditPreis(null); }}
            />
          </div>
        </div>,
        document.body
      )}

      {/* Kalkulationspreis-Formular */}
      {(neuKalkPreis || editKalkPreis) && createPortal(
        <div className="voll-overlay" style={{ position:"fixed", top:0, left:0, right:0, bottom:0, background:"var(--bg)", zIndex:600, overflowY:"auto", WebkitOverflowScrolling:"touch" }}>
          <div style={{ background:"var(--surface)", borderRadius:"20px 20px 0 0",
            padding:16,
            width:"100%", maxWidth:480 }}>
            <KalkulationspreisFormular
              initial={editKalkPreis || neuKalkPreis}
              onSave={kalkPreisSpeichern}
              onClose={() => { setNeuKalkPreis(null); setEditKalkPreis(null); }}
            />
          </div>
        </div>,
        document.body
      )}

      {/* Stammpositions-Formular */}
      {stammFormular && createPortal(
        <div className="voll-overlay" style={{ position:"fixed", top:0, left:0, right:0, bottom:0, background:"var(--bg)", zIndex:600, overflowY:"auto", WebkitOverflowScrolling:"touch" }}>
          <div style={{ background:"var(--surface)", borderRadius:"20px 20px 0 0",
            padding:16, width:"100%", maxWidth:480 }}>
            <StammpositionFormular
              initial={stammFormular.id ? stammFormular : null}
              kalkulationspreise={kalkulationspreise}
              standardZuschlaege={standardZuschlaege}
              stammpositionen={stammpositionen}
              onSave={stammpositionSpeichern}
              onClose={() => setStammFormular(null)}
            />
          </div>
        </div>,
        document.body
      )}

      {/* Vorlagen-Formular */}
      {neuVorlage && createPortal(
        <div className="voll-overlay" style={{ position:"fixed", top:0, left:0, right:0, bottom:0, background:"var(--bg)", zIndex:600, overflowY:"auto", WebkitOverflowScrolling:"touch" }}>
          <div style={{ background:"var(--surface)", borderRadius:"20px 20px 0 0",
            padding:16,
            width:"100%", maxWidth:480 }}>
            <VorlageFormular
              initial={neuVorlage}
              einheitspreise={einheitspreise}
              onSave={v => { setLvVorlagen(prev=>[...prev,{...v,id:Date.now()}]); setNeuVorlage(null); }}
              onClose={() => setNeuVorlage(null)}
            />
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
