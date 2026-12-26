import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Mic, Camera, PenLine, CloudSun, CloudRain, TriangleAlert, Plus, X, Images } from "lucide-react";
import { supabase } from "../lib/supabase.js";
import { KITagesabschlussButton } from "./KITagesabschlussButton.jsx";
import { leereAufgabe } from "../lib/utils.js";
import { WordExportButton } from "../components/WordExportButton.jsx";
import { RevisionssichererExport } from "./RevisionssichererExport.jsx";
import { Label, inputStyle } from "../components/Label.jsx";
import { DiktierFeld } from "../components/DiktierFeld.jsx";
import { useBackButton } from "../hooks/useBackButton.js";
import { useIstDesktop } from "../hooks/useIstDesktop.js";
import { AUFGABEN_STATUS, AUFGABEN_PRIO } from "../config/konstanten.js";
import { useUngespeichert } from "../hooks/useUngespeichert.js";
import { verlassenBestaetigen } from "../lib/ungespeichert.js";
import { ClipboardCheck } from "lucide-react";
import { checklistenLaden, checklistenJeTag, checklisteZeile, checklisteHtml } from "../lib/checklisten.js";

export function TagesbuchView({ berichte, setBerichte, sbConnected, projekt, eigeneFirma, kolonnen, zeitbuchungen, tagebuchVorlage, aufgaben, setAufgaben, session, onNavigate, startModus = null, onStartEnde }) {
  const istDesktop = useIstDesktop();

  // Abgeschlossene Checklisten gehören an ihrem Tag ins Bautagebuch
  const [checklisten, setChecklisten] = useState([]);
  useEffect(() => {
    if (!projekt?.id || !session?.access_token) return;
    let ab = false;
    checklistenLaden(projekt.id, session).then(l => { if (!ab) setChecklisten(l.filter(c => c.status === "abgeschlossen")); }).catch(() => {});
    return () => { ab = true; };
  }, [projekt?.id, session?.access_token]);
  const clJeTag = checklistenJeTag(checklisten);
  const tagVon = b => String(b?.datumRaw || b?.datum || "").slice(0, 10);
  const mitCl = b => { const l = clJeTag.get(tagVon(b)); return l?.length ? { ...b, checklisten: l.map(checklisteZeile), _checklisten: l } : b; };
  const ohneBericht = [...clJeTag.entries()].filter(([t]) => !berichte.some(b => tagVon(b) === t)).sort(([a], [b]) => b.localeCompare(a));
  async function checklistePdf(c) {
    const { druckePDF } = await import("../lib/pdf.jsx");
    await druckePDF(checklisteHtml(c, projekt, eigeneFirma), `${c.vorlage_name} ${projekt?.name || ""}.pdf`.replace(/[\\/:*?"<>|]/g, "-"));
  }
  const [open,       setOpen]       = useState(startModus === "neu");
  const [detail,     setDetail]     = useState(null);
  const [form,       setForm]       = useState({ taetigkeit:"", besonderheiten:"", material:"", arbeiter:0, maengel:0 });
  const [bilder,     setBilder]     = useState([]);
  // Rückfrage beim Verlassen, solange ein begonnener Bericht nicht gespeichert ist
  const berichtBegonnen = open && (!!(form.taetigkeit || form.besonderheiten || form.material) || Number(form.arbeiter) > 0 || Number(form.maengel) > 0 || bilder.length > 0);
  useUngespeichert(berichtBegonnen, { titel: "Der Tagesbericht" });
  const [uploading,  setUploading]  = useState(false);
  const [wetter,     setWetter]     = useState(null);
  const fileRef = useRef(null);
  useBackButton(open,   () => setOpen(false));
  useBackButton(detail, () => setDetail(null));

  // Mängel-Aufgaben, die am Tag dieses Berichts angelegt wurden — der
  // Zähler im Bericht ist nur eine Zahl, ohne diese Zuordnung gäbe es
  // keinen Weg, sich den konkreten Mangel anzusehen.
  const maengelDesTages = detail
    ? (aufgaben || []).filter(a => a.ist_mangel && (a.created_at || "").slice(0, 10) === detail.datum)
    : [];

  // Wetter für PDF laden
  useEffect(() => {
    fetch("https://api.open-meteo.com/v1/forecast?latitude=48.137&longitude=11.576&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m&timezone=Europe%2FBerlin")
      .then(r => r.json()).then(d => {
        const c = d.current;
        setWetter({ temp: Math.round(c.temperature_2m), wind: Math.round(c.wind_speed_10m), rain: c.precipitation, humidity: c.relative_humidity_2m });
      }).catch(() => {});
  }, []);

  function handleKIGenerated(result) {
    setForm(p => ({ ...p,
      taetigkeit:    result.taetigkeit    || p.taetigkeit,
      besonderheiten:result.besonderheiten|| p.besonderheiten,
      material:      result.material      || p.material,
    }));
    setOpen(true);
  }

  function handleBilderWahl(e) {
    const files = Array.from(e.target.files);
    files.forEach(file => {
      const reader = new FileReader();
      reader.onload = ev => {
        setBilder(prev => [...prev, {
          dataUrl: ev.target.result,
          name:    file.name,
          typ:     file.type,
          groesse: (file.size / 1024).toFixed(0) + " KB",
        }]);
      };
      reader.readAsDataURL(file);
    });
    e.target.value = ""; // Reset damit gleiche Datei erneut wählbar
  }

  // Die Kolonnen-Konfiguration (kolonnen-Prop, Name/Vorarbeiter/Mitarbeiter)
  // kennt selbst keine Arbeitsstunden — die tatsächlich geleisteten Stunden
  // pro Kolonne kommen aus der Stempeluhr (zeitbuchungen), eingegrenzt auf
  // genau den Tag dieses Berichts. Ohne diese Zuordnung blieb "Personal &
  // Stunden" im Bautagebuch-Export immer leer (k.stunden war nie gesetzt).
  function kolonnenMitStundenFuerTag(datumIso) {
    if (!datumIso) return kolonnen || [];
    return (kolonnen || []).map(k => {
      const minuten = (zeitbuchungen || [])
        .filter(z => z.kolonne_id === k.id && z.status === "abgeschlossen"
          && (z.eingestempelt_at || "").slice(0, 10) === datumIso)
        .reduce((s, z) => s + (z.netto_minuten || 0), 0);
      return { ...k, stunden: minuten / 60 };
    });
  }

  function bildEntfernen(i) {
    setBilder(prev => prev.filter((_, idx) => idx !== i));
  }

  async function uploadBildSupabase(bild, berichtId) {
    if (!sbConnected) return bild.dataUrl; // Fallback: lokal als dataUrl
    try {
      const base64 = bild.dataUrl.split(",")[1];
      const ext    = bild.typ.split("/")[1] || "jpg";
      const pfad   = `tagesberichte/${berichtId}/${Date.now()}.${ext}`;
      const bytes  = Uint8Array.from(atob(base64), c => c.charCodeAt(0));

      const { error } = await supabase.storage
        .from("bautagebuch")
        .upload(pfad, bytes, { contentType: bild.typ });
      if (error) return bild.dataUrl;

      const { data } = supabase.storage.from("bautagebuch").getPublicUrl(pfad);
      return data.publicUrl;
    } catch {
      return bild.dataUrl;
    }
  }

  async function saveBericht() {
    setUploading(bilder.length > 0);
    const berichtId = Date.now();
    const bildUrls = await Promise.all(bilder.map(b => uploadBildSupabase(b, berichtId)));
    const wetterStr = wetter ? `${wetter.temp}°C · ${wetter.wind}km/h Wind · ${wetter.rain}mm Regen` : "—";

    const nb = {
      id:             berichtId,
      datum:          new Date().toLocaleDateString("de-DE"),
      datumRaw:       new Date().toLocaleDateString("sv-SE"),
      wetter:         wetterStr,
      wetterData:     wetter,
      arbeiter:       Number(form.arbeiter) || 0,
      taetigkeit:     form.taetigkeit,
      besonderheiten: form.besonderheiten,
      material:       form.material,
      maengel:        Number(form.maengel) || 0,
      bilder:         bildUrls,
    };
    setBerichte(prev => [nb, ...prev]);

    // Die eigentliche Persistierung übernimmt setBerichte() (App.jsx) über
    // sbBerichtSpeichern(). Ohne Netz landet der Bericht dort im Ausgangskorb
    // der Offline-Schicht (lib/offline.js) und wird später übertragen.
    setUploading(false);
    setOpen(false);
    setForm({ taetigkeit:"", besonderheiten:"", material:"", arbeiter:0, maengel:0 });
    setBilder([]);
    if (startModus) onStartEnde?.();
  }

  async function resetForm() {
    if (berichtBegonnen && !(await verlassenBestaetigen())) return;
    setOpen(false);
    setForm({ taetigkeit:"", besonderheiten:"", material:"", arbeiter:0, maengel:0 });
    setBilder([]);
    if (startModus) onStartEnde?.();
  }

  return (
    <div>
      {/* Diktat zuerst: der Haupteinstieg in einen neuen Bericht */}
      {/* Desktop: Diktat, Foto und Tippen öffnen dasselbe Formular, dort ist das Mikrofon — der Knopf „Bericht“ reicht */}
      {!istDesktop && <>
      <button className="tipp" onClick={() => setOpen(true)}
        style={{ width:"100%", display:"flex", alignItems:"center", gap:12, padding:16, marginBottom:8, textAlign:"left",
          background:"var(--surface)", border:"1px solid var(--border)", borderRadius:12, cursor:"pointer", fontFamily:"inherit", color:"var(--text)" }}>
        <span style={{ width:48, height:48, borderRadius:24, background:"var(--text)", color:"var(--surface)", flexShrink:0,
          display:"flex", alignItems:"center", justifyContent:"center" }}>
          <Mic size={24} strokeWidth={1.5} />
        </span>
        <span style={{ minWidth:0 }}>
          <span style={{ display:"block", fontSize:16, lineHeight:"20px", fontWeight:500 }}>Bericht diktieren</span>
          <span style={{ display:"block", fontSize:14, lineHeight:"20px", color:"var(--text2)", marginTop:2 }}>
            Frei sprechen, Polaris füllt Tätigkeit, Besonderheiten und Material
          </span>
        </span>
      </button>
      <div style={{ display:"grid", gridTemplateColumns:"repeat(2, minmax(0, 1fr))", gap:8, marginBottom:24 }}>
        {[[Camera,"Mit Foto"],[PenLine,"Tippen"]].map(([Icon,label]) => (
          <button key={label} className="tipp" onClick={() => setOpen(true)}
            style={{ height:48, background:"var(--surface)", border:"1px solid var(--border2)", borderRadius:8,
              display:"flex", alignItems:"center", justifyContent:"center", gap:8, cursor:"pointer", fontFamily:"inherit",
              fontSize:16, color:"var(--text)" }}>
            <Icon size={20} strokeWidth={1.5} color="var(--text2)" /> {label}
          </button>
        ))}
      </div>
      </>}

      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:8, gap:12, flexWrap:"wrap" }}>
        {istDesktop
          ? <h2 style={{ margin:0, fontSize:16, lineHeight:"40px", fontWeight:500 }}>Berichte</h2>
          : <h2 style={{ margin:0, fontSize:16, lineHeight:"40px", fontWeight:500 }}>Einträge</h2>}
        <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
          <KITagesabschlussButton
            projekt={projekt} kolonnen={kolonnen} wetter={wetter} aufgaben={aufgaben} session={session}
            onErgebnis={result => {
              if (result?.bericht) {
                setForm(p => ({ ...p,
                  taetigkeit:     result.bericht.taetigkeit     || p.taetigkeit,
                  besonderheiten: result.bericht.besonderheiten || p.besonderheiten,
                  material:       result.bericht.material       || p.material,
                  arbeiter:       result.bericht.arbeiter       || p.arbeiter,
                }));
                // Neue Aufgaben aus KI-Analyse übernehmen
                if (result.neue_aufgaben?.length && setAufgaben) {
                  const neue = result.neue_aufgaben.map(a => ({
                    ...leereAufgabe(),
                    id: Date.now() + Math.random(),
                    titel: a.titel,
                    typ: a.typ || "allgemein",
                    prioritaet: a.prioritaet || "mittel",
                    beschreibung: a.beschreibung || "",
                  }));
                  setAufgaben(prev => [...neue, ...prev]);
                }
                // Neue Mängel aus KI-Analyse übernehmen
                if (result.neue_maengel?.length && setAufgaben) {
                  const neueMaengel = result.neue_maengel.map(m => ({
                    ...leereAufgabe(),
                    id: Date.now() + Math.random(),
                    titel: m.titel,
                    typ: "mangel",
                    ist_mangel: true,
                    mangel_verursacher: m.mangel_verursacher || "",
                    prioritaet: m.prioritaet || "mittel",
                  }));
                  setAufgaben(prev => [...neueMaengel, ...prev]);
                }
                setOpen(true);
              }
            }}
          />
          {istDesktop && <button onClick={() => setOpen(true)}
            className="desk-knopf-auto"
            style={{ background: "var(--yellow)", color:"#1C2027", border:"none",
              padding:"8px 16px", fontWeight: istDesktop ? 500 : 700, cursor:"pointer", fontSize: 14,
              alignItems:"center", gap:8 }}>
            <Plus size={16} strokeWidth={1.5} /> Bericht
          </button>}
        </div>
      </div>

      {/* Berichtsliste */}
      {istDesktop && berichte.length === 0 && (
        <div style={{ background:"var(--surface)", border:"1px solid var(--border)", borderRadius:12, padding:"32px 20px", color:"var(--text2)" }}>
          Noch keine Berichte. „Bericht“ legt den ersten an, im Formular lässt er sich auch diktieren
        </div>
      )}
      {istDesktop && berichte.length > 0 && (
        <div className="listen-gruppe">
          <div aria-hidden="true" style={{ display:"grid", gridTemplateColumns: TAGEBUCH_SPALTEN, gap:16, fontSize: 14, color:"var(--text2)" }}>
            <span>Datum</span><span>Tätigkeit</span><span>Wetter</span><span style={{ textAlign:"right" }}>Personen</span><span /><span />
          </div>
          {berichte.map(mitCl).map((b, i) => (
            <div key={i} onClick={() => setDetail(b)} role="button" tabIndex={0} onKeyDown={e => { if (e.key === "Enter") setDetail(b); }}
              style={{ display:"grid", gridTemplateColumns: TAGEBUCH_SPALTEN, gap:16, alignItems:"center", cursor:"pointer" }}>
              <span className="num" style={{ fontFamily:"var(--font-zahl)", fontSize: 14 }}>{datumDe(b.datumRaw || b.datum)}</span>
              <span style={{ minWidth:0 }}>
                <span style={{ display:"block", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{b.taetigkeit || "–"}</span>
                {b.maengel > 0 && <span style={{ fontSize:12, color:"var(--red)" }}>{b.maengel} Mängel</span>}
                {b._checklisten?.length > 0 && <span style={{ fontSize:12, color:"var(--text2)", marginLeft: b.maengel > 0 ? 8 : 0 }}>{b._checklisten.length} {b._checklisten.length === 1 ? "Checkliste" : "Checklisten"}</span>}
              </span>
              <span style={{ color:"var(--text2)", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{b.wetter || "–"}</span>
              <span className="num" style={{ fontFamily:"var(--font-zahl)", fontSize: 14, color:"var(--text2)", textAlign:"right" }}>{b.arbeiter || "–"}</span>
              <span style={{ display:"inline-flex", alignItems:"center", gap:4, fontSize:12, color:"var(--muted)" }}>
                {b.bilder?.length > 0 && <><Camera size={14} strokeWidth={1.5} />{b.bilder.length}</>}
              </span>
              <span onClick={e => e.stopPropagation()} style={{ justifySelf:"end" }}>
                <WordExportButton kompakt bericht={b} projekt={projekt} eigeneFirma={eigeneFirma} wetter={b.wetterData || wetter}
                  kolonnen={kolonnenMitStundenFuerTag(b.datumRaw || b.datum)} tagebuchVorlage={tagebuchVorlage} />
              </span>
            </div>
          ))}
        </div>
      )}
      {!istDesktop && berichte.length === 0 && (
        <div style={{ background:"var(--surface)", border:"1px solid var(--border)", borderRadius:12, padding:16, fontSize:14, lineHeight:"20px", color:"var(--text2)" }}>
          Noch keine Einträge. Diktieren geht am schnellsten.
        </div>
      )}
      {!istDesktop && berichte.length > 0 && (
        <div className="app-liste" style={{ background:"var(--surface)", border:"1px solid var(--border)", borderRadius:12, overflow:"hidden" }}>
          {berichte.map(mitCl).map((b, i) => (
            <div key={i} className="tipp" onClick={() => setDetail(b)} role="button" tabIndex={0}
              onKeyDown={e => { if (e.key === "Enter") setDetail(b); }}
              style={{ padding:"12px 8px 12px 16px", cursor:"pointer", display:"flex", gap:8 }}>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ fontSize:16, lineHeight:"20px", fontWeight:500 }}>{datumDe(b.datumRaw || b.datum)}</div>
                <div style={{ fontSize:14, lineHeight:"20px", color:"var(--text2)", display:"flex", alignItems:"center", gap:8, flexWrap:"wrap", marginTop:2 }}>
                  {(b.wetterData?.rain ?? 0) > 0 ? <CloudRain size={14} strokeWidth={1.5} /> : <CloudSun size={14} strokeWidth={1.5} />}
                  <span>{[b.wetter, b.arbeiter ? `${b.arbeiter} Personen` : null, b.bilder?.length ? `${b.bilder.length} Fotos` : null].filter(Boolean).join(" · ")}</span>
                </div>
                {b.taetigkeit && <div style={{ fontSize:14, lineHeight:"20px", color:"var(--text)", marginTop:4, overflow:"hidden",
                  display:"-webkit-box", WebkitLineClamp:2, WebkitBoxOrient:"vertical" }}>{b.taetigkeit}</div>}
                {b.maengel > 0 && <div style={{ fontSize:14, lineHeight:"20px", color:"var(--red)", marginTop:2 }}>{b.maengel} {b.maengel === 1 ? "Mangel" : "Mängel"}</div>}
                {b._checklisten?.length > 0 && <div style={{ fontSize:14, lineHeight:"20px", color:"var(--text2)", marginTop:2, display:"flex", alignItems:"center", gap:8 }}>
                  <ClipboardCheck size={14} strokeWidth={1.5} /> {b._checklisten.map(c => c.vorlage_name).join(", ")}</div>}
              </div>
              <div onClick={e => e.stopPropagation()} style={{ flexShrink:0 }}>
                <WordExportButton kompakt bericht={b} projekt={projekt} eigeneFirma={eigeneFirma} wetter={b.wetterData || wetter}
                  kolonnen={kolonnenMitStundenFuerTag(b.datumRaw || b.datum)} tagebuchVorlage={tagebuchVorlage} />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Abgeschlossene Checklisten an Tagen ohne Tagesbericht */}
      {ohneBericht.length > 0 && (
        <div style={{ background:"var(--surface)", border:"1px solid var(--border)", borderRadius:12, padding:16, display:"flex", flexDirection:"column", gap:8 }}>
          <div style={{ fontSize:14, fontWeight:500 }}>Checklisten an Tagen ohne Tagesbericht</div>
          {ohneBericht.map(([t, l]) => l.map(c => (
            <div key={c.id} style={{ display:"flex", alignItems:"center", gap:8, fontSize:14, lineHeight:"20px" }}>
              <ClipboardCheck size={16} strokeWidth={1.5} color="var(--text2)" style={{ flexShrink:0 }} />
              <span style={{ flex:1, minWidth:0 }}><span className="num">{datumDe(t)}</span> · {checklisteZeile(c)}</span>
              <button onClick={() => checklistePdf(c)} style={{ minHeight:44, padding:"0 12px", border:"1px solid var(--border2)", borderRadius:8, background:"var(--surface)", color:"var(--text)", cursor:"pointer", fontFamily:"inherit", fontSize:14, flexShrink:0 }}>PDF</button>
            </div>
          )))}
        </div>
      )}

      {/* ── Detail-Ansicht ── */}
      {/* Als Portal gerendert — verschachtelt im normalen Baum bricht die
          iOS-Standalone-PWA sonst denselben nested-position:fixed-Bug wie
          beim Aufgabenformular (App-Bootstrap-Bar liegt trotz korrektem
          z-Index darüber). */}
      {detail && createPortal(
        <div className="voll-overlay" style={{ position:"fixed", top:0, left:0, right:0, bottom:0, background:"var(--bg)", zIndex:300,
          overflowY:"auto" }}>
          <div style={{ background: "var(--surface)", minHeight:"100dvh", maxWidth:520, margin:"0 auto", padding:16,
            paddingTop:"calc(20px + env(safe-area-inset-top))" }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:12 }}>
              <h2 style={{ margin:0, color:"var(--text)", fontWeight:500, fontSize:18 }}>Bericht vom {datumDe(detail.datumRaw || detail.datum)}</h2>
              <div style={{ display:"flex", gap:8 }}>
                <RevisionssichererExport
                  bericht={detail}
                  projekt={projekt}
                  eigeneFirma={eigeneFirma}
                  wetter={detail?.wetterData}
                  maengel={aufgaben?.filter(a => a.ist_mangel) || []}
                  datum={detail?.datum}
                  session={session}
                />
                <button onClick={() => setDetail(null)} aria-label="Schließen"
                  style={{ width:44, height:44, background:"none", border:"none", color:"var(--text2)",
                    borderRadius:8, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center" }}><X size={22} strokeWidth={1.5} /></button>
              </div>
            </div>

            {/* Meta */}
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8, marginBottom:12 }}>
              {[
                ["Wetter",    detail.wetter],
                ["Arbeiter",  detail.arbeiter],
                ["Mängel",    detail.maengel || 0],
                ["Fotos",     detail.bilder?.length || 0],
              ].map(([k,v]) => (
                <div key={k} style={{ background: "var(--border)", borderRadius:8, padding:"8px 12px" }}>
                  <div style={{ color: "var(--muted)", fontSize:12 }}>{k}</div>
                  <div style={{ color: "var(--text)", fontWeight: 600, fontSize:16 }}>{v}</div>
                </div>
              ))}
            </div>

            {/* Textfelder */}
            {[
              ["Tätigkeiten",            detail.taetigkeit],
              ["Besonderheiten / Mängel", detail.besonderheiten],
              ["Materiallieferungen",    detail.material],
            ].filter(([,v]) => v).map(([k,v]) => (
              <div key={k} style={{ marginBottom:12 }}>
                <div style={{ color: "var(--muted)", fontSize:12, marginBottom:4 }}>{k}</div>
                <div style={{ background: "var(--border)", borderRadius:8, padding:"8px 12px",
                  color: "var(--text2)", fontSize: 14, lineHeight:1.5 }}>{v}</div>
              </div>
            ))}

            {/* Mängel-Liste */}
            {maengelDesTages.length > 0 && (
              <div style={{ marginBottom:12 }}>
                <div style={{ color:"var(--text2)", fontSize:14, marginBottom:8 }}>
                  Mängel dieses Tages ({maengelDesTages.length})
                </div>
                {maengelDesTages.map(m => {
                  const statusCfg = AUFGABEN_STATUS[m.status] || AUFGABEN_STATUS.offen;
                  const prioCfg   = AUFGABEN_PRIO[m.prioritaet] || AUFGABEN_PRIO.mittel;
                  return (
                    <div key={m.id}
                      onClick={() => onNavigate && onNavigate("aufgaben", "maengel")}
                      style={{ background: "var(--border)", borderRadius:8, padding:"8px 12px",
                        marginBottom:8, cursor: onNavigate ? "pointer" : "default",
                        borderLeft:`3px solid ${prioCfg.farbe}` }}>
                      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:8 }}>
                        <div style={{ color: "var(--text)", fontWeight: 600, fontSize:14, display:"flex", alignItems:"center", gap:4 }}>
                          <TriangleAlert size={13} color="var(--orange)" />{m.titel || "Ohne Titel"}
                        </div>
                        <div style={{ background:statusCfg.bg, color:statusCfg.farbe, fontSize:12,
                          fontWeight: 600, padding:"2px 8px", borderRadius:6, whiteSpace:"nowrap" }}>
                          {statusCfg.label}
                        </div>
                      </div>
                      {m.mangel_verursacher && (
                        <div style={{ color: "var(--muted)", fontSize:12, marginTop:4 }}>
                          Verursacher: {m.mangel_verursacher}
                        </div>
                      )}
                      {m.beschreibung && (
                        <div style={{ color: "var(--text2)", fontSize: 14, marginTop:4, lineHeight:1.4 }}>
                          {m.beschreibung}
                        </div>
                      )}
                    </div>
                  );
                })}
                {onNavigate && (
                  <button onClick={() => onNavigate("aufgaben", "maengel")}
                    style={{ background:"none", border:"1px solid var(--border)", color:"var(--text2)",
                      borderRadius:8, padding:"8px 12px", fontSize:12, fontWeight:600, cursor:"pointer",
                      fontFamily:"inherit", width:"100%" }}>
                    Alle Mängel bei den Aufgaben öffnen
                  </button>
                )}
              </div>
            )}

            {/* Bilder Galerie */}
            {detail._checklisten?.length > 0 && (
              <div style={{ marginBottom:12 }}>
                <div style={{ color:"var(--text2)", fontSize: 14, fontWeight:500, marginBottom:8 }}>Checklisten ({detail._checklisten.length})</div>
                {detail._checklisten.map(c => (
                  <div key={c.id} style={{ display:"flex", alignItems:"center", gap:8, padding:"8px 12px", borderRadius:8, background:"var(--surface2)", marginBottom:8, fontSize:14, lineHeight:"20px" }}>
                    <ClipboardCheck size={16} strokeWidth={1.5} color="var(--text2)" style={{ flexShrink:0 }} />
                    <span style={{ flex:1, minWidth:0 }}>{checklisteZeile(c)}</span>
                    <button onClick={() => checklistePdf(c)} style={{ minHeight:44, padding:"0 12px", border:"1px solid var(--border2)", borderRadius:8, background:"var(--surface)", color:"var(--text)", cursor:"pointer", fontFamily:"inherit", fontSize:14, flexShrink:0 }}>PDF</button>
                  </div>
                ))}
              </div>
            )}
            {detail.bilder?.length > 0 && (
              <div>
                <div style={{ color: "var(--muted)", fontSize:12, marginBottom:8 }}>
                  FOTOS ({detail.bilder.length})
                </div>
                <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8 }}>
                  {detail.bilder.map((url, i) => (
                    <img key={i} src={url} alt={`Foto ${i+1}`}
                      onClick={() => window.open(url, "_blank")}
                      style={{ width:"100%", aspectRatio:"4/3", objectFit:"cover",
                        borderRadius:10, cursor:"pointer",
                        border:`1px solid ${'var(--border)'}` }} />
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* ── Neuer Bericht Modal ── */}
      {open && createPortal(
        <div className="voll-overlay" style={{ position:"fixed", top:0, left:0, right:0, bottom:0, background:"var(--bg)", zIndex:200, overflowY:"auto", WebkitOverflowScrolling:"touch" }}>
          <div style={{ background: "var(--surface)", borderRadius:"16px 16px 0 0", padding:16,
            paddingTop:"calc(16px + env(safe-area-inset-top))", minHeight:"100%", boxSizing:"border-box",
            width:"100%", maxWidth:520, margin:"0 auto" }}>

            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center",
              marginBottom:12, paddingTop:"calc(8px + env(safe-area-inset-top))",
              position:"sticky", top:0, background:"var(--surface)", zIndex:5 }}>
              <h2 style={{ margin:0, color:"var(--text)", fontWeight:500, fontSize:18 }}>
                Tagesbericht {new Date().toLocaleDateString("de-DE")}
              </h2>
              <button onClick={resetForm} aria-label="Schließen"
                style={{ width:44, height:44, background:"none", border:"none", color:"var(--text2)", cursor:"pointer",
                  display:"flex", alignItems:"center", justifyContent:"center", borderRadius:8 }}><X size={22} strokeWidth={1.5} /></button>
            </div>

            {/* Zahlenfelder */}
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12, marginBottom:12 }}>
              <div>
                <Label>Arbeiter heute</Label>
                <input type="number" value={form.arbeiter||""}
                  onChange={e => setForm(p=>({...p, arbeiter:e.target.value}))}
                  placeholder="0" style={inputStyle()} />
              </div>
              <div>
                <Label>Mängel</Label>
                <input type="number" value={form.maengel||""}
                  onChange={e => setForm(p=>({...p, maengel:e.target.value}))}
                  placeholder="0" style={inputStyle()} />
              </div>
            </div>

            {/* Textfelder mit Diktierfunktion */}
            {[
              ["Tätigkeiten",             "taetigkeit",    4],
              ["Besonderheiten / Mängel", "besonderheiten",3],
              ["Materiallieferungen",     "material",      2],
            ].map(([label, key, rows]) => (
              <DiktierFeld
                key={key}
                label={label}
                value={form[key]}
                rows={rows}
                onChange={val => setForm(p => ({ ...p, [key]: val }))}
              />
            ))}

            {/* ── Foto Upload ── */}
            <div style={{ marginBottom:12 }}>
              <Label>Fotos ({bilder.length})</Label>
              <input ref={fileRef} type="file" accept="image/*" multiple capture="environment"
                style={{ display:"none" }} onChange={handleBilderWahl} />

              {/* Upload-Button */}
              <div style={{ display:"flex", gap:8, marginTop:8, marginBottom:8 }}>
                {[[Images, "Galerie", false], [Camera, "Kamera", true]].map(([Icon, l, kamera]) => (
                  <button key={l} className="tipp" onClick={() => { if (kamera) fileRef.current.setAttribute("capture","environment"); else fileRef.current.removeAttribute("capture"); fileRef.current.click(); }}
                    style={{ flex:1, height:48, background:"var(--surface)", color:"var(--text)", border:"1px solid var(--border2)",
                      borderRadius:8, cursor:"pointer", fontSize:16, fontFamily:"inherit", display:"flex", alignItems:"center", justifyContent:"center", gap:8 }}>
                    <Icon size={20} strokeWidth={1.5} color="var(--text2)" /> {l}
                  </button>
                ))}
              </div>

              {/* Vorschau */}
              {bilder.length > 0 && (
                <div style={{ display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:8 }}>
                  {bilder.map((b, i) => (
                    <div key={i} style={{ position:"relative" }}>
                      <img src={b.dataUrl} alt=""
                        style={{ width:"100%", aspectRatio:"1", objectFit:"cover",
                          borderRadius:8, display:"block" }} />
                      {/* Löschen-Button */}
                      <button onClick={() => bildEntfernen(i)}
                        style={{ position:"absolute", top:4, right:4,
                          background:"rgba(0,0,0,0.65)", border:"none",
                          color:"#fff", borderRadius:16, width:32, height:32,
                          cursor:"pointer", display:"flex",
                          alignItems:"center", justifyContent:"center", padding:0 }} aria-label="Foto entfernen">
                        <X size={16} strokeWidth={2} />
                      </button>
                      <div style={{ color: "var(--muted)", fontSize:12, marginTop:2,
                        textAlign:"center", overflow:"hidden", textOverflow:"ellipsis",
                        whiteSpace:"nowrap" }}>{b.groesse}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Speichern */}
            <div style={{ display:"flex", gap:12 }}>
              <button className="tipp" onClick={resetForm}
                style={{ flex:1, height:48, background:"var(--surface)", color:"var(--text)", borderRadius:8,
                  border:"1px solid var(--border2)", cursor:"pointer", fontFamily:"inherit", fontSize:16 }}>
                Abbrechen
              </button>
              <button className="tipp" onClick={saveBericht} disabled={uploading}
                style={{ flex:2, height:48, background:"var(--text)", color:"var(--surface)", borderRadius:8, opacity: uploading ? 0.6 : 1,
                  border:"none", fontWeight:500, fontFamily:"inherit",
                  cursor: uploading ? "default" : "pointer", fontSize:16 }}>
                {uploading ? "Fotos werden hochgeladen" : sbConnected ? "Speichern" : "Speichern, wird später übertragen"}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

// Desktop-Tabelle: Datum · Tätigkeit · Wetter · Personen · Fotos · Export
const TAGEBUCH_SPALTEN = "104px minmax(0, 1fr) 240px 72px 40px 32px";
// "2026-10-15" → "15.10.2026"; bereits deutsche Daten bleiben
function datumDe(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ""));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : (d || "–");
}
