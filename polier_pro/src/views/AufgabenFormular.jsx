import { X, Check, Camera, MapPin, User } from "lucide-react";
import { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { leereAufgabe } from "../lib/utils.js";
import { Label, inputStyle } from "../components/Label.jsx";
import { Spinner } from "../components/Spinner.jsx";
import { AUFGABEN_TYPEN, AUFGABEN_STATUS, AUFGABEN_PRIO, extraFeldLabelFuer,
  PROJEKTTYPEN_MIT_IMMER_SICHTBAREN_EXTRAFELDERN, BEWEHRUNG_EXTRA_FELD_LABEL } from "../config/konstanten.js";
import { AufgabenKommentare } from "../components/AufgabenKommentare.jsx";
import { NuZuweisung } from "../components/NuZuweisung.jsx";
import { MangelPlanRegister } from "../components/MangelPlanRegister.jsx";
import { sbAufgabeSpeichern } from "../lib/supabase.js";
import { kiMangelAusFoto, kiMangelAusDiktat } from "../lib/ai.js";
import { Einsprechen } from "../components/Einsprechen.jsx";
import { useFormularSchutz } from "../hooks/useUngespeichert.js";

const zugangName = a => a?._nu_name || "";

export function AufgabenFormular({ initial, kolonnen, alleAufgaben = [], onSave, onClose, projektTyp,
  session, firmaId, profil, darfEntscheiden = true, onEntscheiden, nurLesen = false, projektId = null, projektName = "" }) {
  const [a,       setA]       = useState(initial || leereAufgabe());
  // Bewehrung ist immer eine Masse (t), unabhängig vom Projekttyp — deshalb
  // hier vom Aufgabentyp statt vom Projekttyp abgeleitet, anders als die
  // Dach/PV-Umbeschriftung in extraFeldLabelFuer().
  const extraLabel = a.typ === "bewehrung" ? BEWEHRUNG_EXTRA_FELD_LABEL : extraFeldLabelFuer(projektTyp);
  const immerExtraFelder = PROJEKTTYPEN_MIT_IMMER_SICHTBAREN_EXTRAFELDERN.includes(projektTyp);
  const [bilder,  setBilder]  = useState([]);
  // Rückfrage beim Schließen mit ungespeicherten Änderungen (lib/ungespeichert.js)
  const schutz = useFormularSchutz({ a, bilder: bilder.length }, { titel: initial ? `Die Aufgabe „${initial.titel || initial.name || ""}“` : "Die neue Aufgabe" });
  const [planMode,setPlanMode]= useState(false);
  const [kiMangelLaedt,  setKiMangelLaedt]  = useState(false);
  const [kiMangelFehler, setKiMangelFehler] = useState("");
  const fileRef               = useRef(null);
  const behebungFileRef       = useRef(null);
  const planRef               = useRef(null);
  const scrollRef              = useRef(null);

  // Auf installierten iOS-PWAs öffnet sich dieses (das mit Abstand längste)
  // Formular teils bereits nach unten verschoben, ganz ohne Tipp-/Tastatur-
  // Interaktion — der Header bleibt erreichbar, man muss nur manuell
  // hochscrollen. Die genaue WebKit-Ursache dafür lässt sich ohne
  // Gerätezugriff nicht zuverlässig eingrenzen; deshalb hier unabhängig
  // davon aktiv auf Position 0 zurücksetzen, sobald das Formular öffnet.
  useEffect(() => {
    scrollRef.current?.scrollTo(0, 0);
    // Falls der Verschub erst nach dem ersten Layout-Pass passiert (z.B.
    // durch verzögert nachladende Web-Fonts), sicherheitshalber im
    // nächsten Frame nochmal zurücksetzen.
    const id = requestAnimationFrame(() => scrollRef.current?.scrollTo(0, 0));
    return () => cancelAnimationFrame(id);
  }, []);

  function handleBild(e) {
    Array.from(e.target.files).forEach(file => {
      const r = new FileReader();
      r.onload = ev => setA(p => ({ ...p, fotos:[...p.fotos, ev.target.result] }));
      r.readAsDataURL(file);
    });
  }

  function handleBehebungBild(e) {
    Array.from(e.target.files).forEach(file => {
      const r = new FileReader();
      r.onload = ev => setA(p => ({ ...p, behebung_fotos:[...(p.behebung_fotos||[]), ev.target.result] }));
      r.readAsDataURL(file);
    });
  }

  // Analysiert das zuletzt hinzugefügte Foto (Abschnitt "Fotos" unten) und
  // füllt daraus Titel/Beschreibung/Verursacher/Priorität vor — wie bei
  // kiBaustelleAnlegen bleiben vom Nutzer bereits ausgefüllte Felder
  // erhalten, falls die KI für ein Feld nichts Verlässliches erkennt
  // (leerer String statt Raten, siehe kiMangelAusFoto).
  async function kiMangelVorschlag() {
    if (!a.fotos?.length || kiMangelLaedt) return;
    setKiMangelLaedt(true);
    setKiMangelFehler("");
    try {
      const vorschlag = await kiMangelAusFoto(a.fotos[a.fotos.length - 1], session);
      if (!vorschlag) { setKiMangelFehler("Konnte aus dem Foto keinen Vorschlag ableiten."); return; }
      setA(p => ({
        ...p,
        titel:              vorschlag.titel || p.titel,
        beschreibung:        vorschlag.beschreibung || p.beschreibung,
        mangel_verursacher: vorschlag.verursacher || p.mangel_verursacher,
        prioritaet:          vorschlag.prioritaet || p.prioritaet,
      }));
    } catch (err) {
      setKiMangelFehler(err.message || "KI-Anfrage fehlgeschlagen.");
    } finally {
      setKiMangelLaedt(false);
    }
  }

  // Sprache zu Mangel: frei eingesprochen, die KI füllt die Felder (mit dem
  // letzten Foto, falls schon eins da ist). Bereits Eingetragenes bleibt,
  // wo die KI nichts erkannt hat.
  async function mangelAusDiktat(text) {
    setKiMangelLaedt(true); setKiMangelFehler("");
    try {
      const namen = (kolonnen || []).map(k => k.name).filter(Boolean);
      const r = await kiMangelAusDiktat(text, { namen, foto: a.fotos?.[a.fotos.length - 1] || null }, session);
      setA(p => ({
        ...p,
        titel: r.titel || p.titel,
        beschreibung: r.beschreibung || p.beschreibung,
        mangel_verursacher: r.verursacher || p.mangel_verursacher,
        zustaendig: r.zustaendig || p.zustaendig,
        prioritaet: r.prioritaet || p.prioritaet,
        faellig_am: r.frist || p.faellig_am,
      }));
    } catch (err) {
      setKiMangelFehler(err.message || "Die Auswertung hat nicht geklappt.");
      setA(p => ({ ...p, beschreibung: [p.beschreibung, text].filter(Boolean).join(" ") }));
    } finally {
      setKiMangelLaedt(false);
    }
  }

  // Direkte Bestätigung/Ablehnung aus dem vollen Formular heraus — bisher
  // ging das nur blind über die zwei kleinen ✓/✕-Buttons auf der Karte,
  // ohne Beschreibung oder Nachweisfotos zu sehen. Ruft denselben
  // onEntscheiden-Callback wie die Karte (App.jsx: aufgabeEntscheiden), statt
  // selbst eine Kopie der RPC-Logik zu pflegen — der normale onSave-Weg
  // (voller Zeilen-Save) würde vorschlag_von/vorschlag_am nicht zurücksetzen,
  // da sbAufgabeSpeichern diese Felder gar nicht ins Payload aufnimmt.
  //
  // Vorher ging ein hier erst neu hinzugefügtes Behebungsnachweis-Foto (oder
  // jede andere lokale Änderung) beim Bestätigen/Ablehnen verloren, weil nur
  // onEntscheiden (RPC, ändert ausschließlich status/vorschlag_von/-am)
  // aufgerufen wurde, nie aber ein Save des restlichen Formularstands —
  // genau der Fotonachweis, um den es in diesem Formular eigentlich geht.
  // Deshalb hier zuerst der volle aktuelle Stand sichern (status bleibt dabei
  // unverändert "zur_pruefung", also keine Kollision mit der nachfolgenden
  // RPC, die exakt dieses Feld anschließend autoritativ umsetzt).
  async function entscheiden(akzeptiert) {
    if (a.projekt_id) await sbAufgabeSpeichern(a, a.projekt_id, session, false);
    onEntscheiden?.(a, akzeptiert);
    onClose();
  }

  function handlePlanKlick(e) {
    if (!planRef.current || !planMode) return;
    const rect = planRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width  * 100).toFixed(1);
    const y = ((e.clientY - rect.top)  / rect.height * 100).toFixed(1);
    setA(p => ({ ...p, plan_x:Number(x), plan_y:Number(y) }));
    setPlanMode(false);
  }

  const valid = a.titel.trim().length > 0;

  // Über ein Portal direkt an document.body gerendert statt in der
  // normalen Baumtiefe (App-Root → CONTENT → AufgabenView → …): der
  // App-Root selbst ist position:fixed und damit sein eigener Stacking-
  // Context. In installierten iOS-PWAs deckte dieses tief verschachtelte
  // position:fixed-Overlay die TOP BAR/Baustellen-Navigation des App-Roots
  // (ebenfalls position:fixed, aber mit niedrigerem z-index) trotzdem
  // nicht zuverlässig ab — sie blieb sichtbar, wo eigentlich der Header
  // dieses Formulars hingehört. Ein Portal umgeht jede Unsicherheit beim
  // verschachtelten Stacking, indem es das Overlay als direktes Kind von
  // <body> rendert, exakt auf einer Ebene mit dem App-Root selbst.
  return createPortal(
    <div className="voll-overlay" ref={scrollRef} style={{ position:"fixed", top:0, left:0, right:0, bottom:0,
      background:"var(--bg)", zIndex:500, overflowY:"auto",
      WebkitOverflowScrolling:"touch" }}>

      <div style={{ background:"var(--surface)", padding:"12px 20px",
        paddingTop:"calc(16px + env(safe-area-inset-top))",
        borderBottom:"3px solid var(--yellow)", position:"sticky", top:0,
        zIndex:10, display:"flex", justifyContent:"space-between",
        alignItems:"center" }}>
        <div style={{ color:"var(--yellow)", fontWeight: 600, fontSize:18 }}>
          {!(alleAufgaben || []).some(x => x.id === initial?.id) ? (initial?.ist_mangel ? "Mangel melden" : "Neue Aufgabe") : initial.ist_mangel ? "Mangel bearbeiten" : "Aufgabe bearbeiten"}
        </div>
        <button aria-label="Schließen" onClick={async () => { if (await schutz.pruefen()) onClose(); }}
          style={{ background:"var(--surface2)", border:"1px solid var(--border)",
            color:"var(--text)", borderRadius:8, padding:"8px 16px",
            cursor:"pointer", fontSize:14, fontFamily:"inherit", display:"flex" }}><X size={18} strokeWidth={1.5} /></button>
      </div>

      <div style={{ padding:"20px 16px 16px" }}>

        {/* Vorarbeiter darf Aufgaben laut Rollenkonfiguration nicht
            bearbeiten (kannAufgabenBearbeiten:false), aber die Karte zuvor
            jetzt antippen, um sie überhaupt einzusehen (siehe AufgabenView —
            vorher kam man an diesen Dialog als Vorarbeiter nie heran).
            Alles unten bis vor die Kommentare wird daher nur "angezeigt". */}
        {nurLesen && (
          <div style={{ background:"var(--ybg)", color:"var(--ydark)", border:"1px solid var(--yellow)",
            borderRadius:10, padding:"8px 12px", fontSize:12, fontWeight:600, marginBottom:16 }}>
            Nur Ansicht — du darfst diese Aufgabe nicht bearbeiten. Kommentieren geht trotzdem.
          </div>
        )}

        <div style={nurLesen ? { pointerEvents:"none", opacity:0.75 } : undefined}>
        {/* Sprache zu Mangel: einsprechen statt tippen, füllt Titel, Beschreibung, Verursacher, Zuständig, Priorität und Frist */}
        {a.ist_mangel && !nurLesen && (
          <div style={{ marginBottom:16 }}>
            <Einsprechen titel="Mangel einsprechen" laedt={kiMangelLaedt} laedtText="Mangel wird ausgefüllt"
              hinweis="Sag, wo der Mangel ist, was du siehst, wer ihn verursacht hat und bis wann er behoben sein muss. Die Felder füllen sich dann von selbst."
              onFertig={mangelAusDiktat} />
            {kiMangelFehler && <div role="alert" style={{ marginTop:8, fontSize: 14, color:"var(--red)" }}>{kiMangelFehler}</div>}
          </div>
        )}

        {/* Typ */}
        <div style={{ marginBottom:12 }}>
          <Label>Aufgabentyp</Label>
          <div style={{ display:"flex", gap:8, flexWrap:"wrap", marginTop:8 }}>
            {Object.entries(AUFGABEN_TYPEN).map(([key, t]) => (
              <button key={key} onClick={() => setA(p=>({...p, typ:key,
                ist_mangel:key==="mangel"}))}
                style={{ background: a.typ===key ? t.farbe+"22" : "var(--surface2)",
                  border:`1.5px solid ${a.typ===key ? t.farbe : "var(--border)"}`,
                  borderRadius:20, padding:"8px 12px", cursor:"pointer",
                  fontSize:12, fontWeight: a.typ===key ? 700 : 400,
                  color: a.typ===key ? t.farbe : "var(--muted)",
                  fontFamily:"inherit" }}>
                {t.icon} {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Titel */}
        <div style={{ marginBottom:8 }}>
          <Label>Titel *</Label>
          <input value={a.titel} onChange={e=>setA(p=>({...p,titel:e.target.value}))}
            placeholder="z.B. Bodenplatte B1 betonieren" style={inputStyle()} />
        </div>

        {/* Status + Priorität */}
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12, marginBottom:8 }}>
          <div>
            <Label>Status</Label>
            <select value={a.status} onChange={e=>setA(p=>({...p,status:e.target.value}))}
              style={{ ...inputStyle(), padding:"12px 12px" }}>
              {Object.entries(AUFGABEN_STATUS).map(([k,s]) => (
                <option key={k} value={k}>{s.icon} {s.label}</option>
              ))}
            </select>
          </div>
          <div>
            <Label>Priorität</Label>
            <select value={a.prioritaet} onChange={e=>setA(p=>({...p,prioritaet:e.target.value}))}
              style={{ ...inputStyle(), padding:"12px 12px" }}>
              {Object.entries(AUFGABEN_PRIO).map(([k,s]) => (
                <option key={k} value={k}>{s.icon} {s.label}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Zuständig + Fällig */}
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12, marginBottom:8 }}>
          <div>
            <Label>Zuständig</Label>
            <select value={a.zustaendig} onChange={e=>setA(p=>({...p,zustaendig:e.target.value}))}
              style={{ ...inputStyle(), padding:"12px 12px" }}>
              <option value="">— auswählen —</option>
              {a.zustaendig && !kolonnen.some(k => k.name === a.zustaendig) && <option value={a.zustaendig}>{a.zustaendig}</option>}
              {kolonnen.map(k => (
                <option key={k.id} value={k.name}>{k.name}</option>
              ))}
            </select>
          </div>
          <div>
            <Label>Fällig am</Label>
            <input type="date" value={a.faellig_am}
              onChange={e=>setA(p=>({...p,faellig_am:e.target.value}))}
              style={{ ...inputStyle(), padding:"12px 12px" }} />
          </div>
        </div>

        {/* Nachunternehmer (Phase 3): bekommt die Aufgabe per Link ohne Konto */}
        {(projektId || a.projekt_id) && session && (
          <NuZuweisung wert={a.nu_zugang_id || null} projektId={projektId || a.projekt_id} projektName={projektName}
            firmaId={firmaId} session={session} nurLesen={nurLesen}
            aufgabeId={alleAufgaben.some(x => x.id === initial?.id) ? initial.id : null}
            onWahl={z => setA(p => ({ ...p, nu_zugang_id: z?.id || null,
              zustaendig: z ? (p.zustaendig && p.zustaendig !== (zugangName(p) || "") ? p.zustaendig : z.name) : p.zustaendig,
              _nu_name: z?.name || "" }))} />
        )}

        {/* Soll-Stunden — Grundlage für den Produktivitätsvergleich gegen
            die über die Stempeluhr erfassten Ist-Stunden dieser Aufgabe.
            Dauer — Grundlage für den kritischen Pfad (siehe unten).
            Mindestbesetzung — Grenze für die "Mitarbeiter verschieben"-
            Simulation: manche Arbeiten gehen nicht schneller mit mehr,
            aber auch nicht mit beliebig wenig Personal. */}
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12, marginBottom:8 }}>
          <div>
            <Label>Soll-Stunden (optional)</Label>
            <input type="number" min="0" step="0.5" value={a.soll_stunden ?? ""}
              onChange={e=>setA(p=>({...p, soll_stunden: e.target.value === "" ? null : Number(e.target.value)}))}
              placeholder="z.B. 120" style={inputStyle()} />
          </div>
          <div>
            <Label>Dauer in Tagen (optional)</Label>
            <input type="number" min="0" step="0.5" value={a.dauer_tage ?? ""}
              onChange={e=>setA(p=>({...p, dauer_tage: e.target.value === "" ? null : Number(e.target.value)}))}
              placeholder="z.B. 3" style={inputStyle()} />
          </div>
        </div>

        {a.typ === "beton" && (
          <div style={{ color:"var(--muted)", fontSize:12, marginTop:-4, marginBottom:8, lineHeight:1.4 }}>
            Bei Betonage-Aufgaben bestimmt meist die Aushärtezeit (7–28 Tage, wetterabhängig) die Dauer,
            nicht die Mannstärke — die Dauer hier entsprechend als Ausführung + Aushärtung ansetzen.
          </div>
        )}

        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12, marginBottom:8 }}>
          <div>
            <Label>Mindestbesetzung (optional)</Label>
            <input type="number" min="1" step="1" value={a.mindest_mitarbeiter ?? ""}
              onChange={e=>setA(p=>({...p, mindest_mitarbeiter: e.target.value === "" ? null : Number(e.target.value)}))}
              placeholder="z.B. 4 — geht nicht mit weniger" style={inputStyle()} />
          </div>
          <div>
            <Label>Maximalbesetzung (optional)</Label>
            <input type="number" min="1" step="1" value={a.maximal_mitarbeiter ?? ""}
              onChange={e=>setA(p=>({...p, maximal_mitarbeiter: e.target.value === "" ? null : Number(e.target.value)}))}
              placeholder="z.B. 3 — mehr bringt nichts" style={inputStyle()} />
          </div>
        </div>

        {/* Abhängigkeiten — diese Aufgabe kann laut Terminketten-Berechnung
            erst starten, wenn die ausgewählten Aufgaben fertig sind. */}
        {alleAufgaben.filter(x => x.id !== a.id).length > 0 && (
          <div style={{ marginBottom:8 }}>
            <Label>Abhängig von (optional)</Label>
            <div style={{ display:"flex", gap:8, flexWrap:"wrap", marginTop:8 }}>
              {alleAufgaben.filter(x => x.id !== a.id).map(x => {
                const gewaehlt = (a.abhaengig_von || []).includes(x.id);
                return (
                  <button key={x.id} type="button"
                    onClick={() => setA(p => ({ ...p, abhaengig_von: gewaehlt
                      ? (p.abhaengig_von||[]).filter(id => id !== x.id)
                      : [...(p.abhaengig_von||[]), x.id] }))}
                    style={{ background: gewaehlt ? "var(--ink)" : "var(--surface2)",
                      color: gewaehlt ? "#fff" : "var(--muted)",
                      border:`1px solid ${gewaehlt ? "var(--ink)" : "var(--border)"}`,
                      borderRadius:20, padding:"4px 12px", cursor:"pointer",
                      fontSize:12, fontWeight: gewaehlt ? 700 : 500, fontFamily:"inherit" }}>
                    {x.titel || "Unbenannte Aufgabe"}
                  </button>
                );
              })}
            </div>
            <div style={{ color:"var(--muted)", fontSize:12, marginTop:4 }}>
              Startet laut Terminplan erst, wenn die ausgewählten Aufgaben abgeschlossen sind.
            </div>
          </div>
        )}

        {/* Beschreibung */}
        <div style={{ marginBottom:8 }}>
          <Label>Beschreibung</Label>
          <textarea rows={3} value={a.beschreibung}
            onChange={e=>setA(p=>({...p,beschreibung:e.target.value}))}
            placeholder="Details zur Aufgabe…"
            style={{ width:"100%", background:"var(--surface2)", color:"var(--text)",
              border:"1.5px solid var(--border)", borderRadius:10, padding:12,
              fontSize: 14, resize:"none", boxSizing:"border-box", fontFamily:"inherit" }} />
        </div>

        {/* Zusatzfelder (m²/Sorte) — bei Beton-Projekten nur für Betonage-
            und Bewehrung-Aufgaben relevant (Bewehrung immer nach Gewicht,
            siehe extraLabel oben), bei Dach/PV unabhängig vom Aufgabentyp */}
        {(a.typ === "beton" || a.typ === "bewehrung" || immerExtraFelder) && (
          <div style={{ background:"var(--ybg)", borderRadius:12, padding:12,
            marginBottom:12, border:"1px solid var(--yellow)" }}>
            <div style={{ color:"var(--ydark)", fontWeight: 600, fontSize:12,
              marginBottom:8 }}>Details</div>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8 }}>
              <div>
                <Label>{extraLabel.m2}</Label>
                <input type="number" value={a.m2||""}
                  onChange={e=>setA(p=>({...p,m2:Number(e.target.value)}))}
                  placeholder="0" style={inputStyle()} />
              </div>
              <div>
                <Label>{extraLabel.sorte}</Label>
                <input value={a.betonsorte||""}
                  onChange={e=>setA(p=>({...p,betonsorte:e.target.value}))}
                  placeholder={extraLabel.sortePlatzhalter} style={inputStyle()} />
              </div>
            </div>
          </div>
        )}

        {/* Mangel-spezifisch */}
        {a.ist_mangel && (
          <div style={{ background:"var(--rbg)", borderRadius:12, padding:12,
            marginBottom:12, border:"1px solid var(--red)" }}>
            <div style={{ color:"var(--red)", fontWeight: 600, fontSize:12,
              marginBottom:8 }}>Mangel</div>

            {/* Vom Bauherrn über das Kundenportal gemeldet (siehe
                kundenportal_mangel_melden-RPC) — unverifizierte Quelle ohne
                Login, deshalb deutlich als solche markiert statt wie ein
                intern erfasster Mangel zu wirken. */}
            {a.gemeldet_von_kunde && (
              <div style={{ background:"var(--bbg)", color:"var(--blue)", border:"1px solid var(--blue)",
                borderRadius:10, padding:"8px 12px", fontSize:12, fontWeight:600, marginBottom:8 }}>
                <User size={14} strokeWidth={1.5} style={{ verticalAlign: "-2px" }} /> Vom Kunden über das Kundenportal gemeldet
                {a.gemeldet_kontakt && <div style={{ marginTop:4, fontWeight: 600 }}>Kontakt: {a.gemeldet_kontakt}</div>}
              </div>
            )}

            {/* KI-Vorschlag aus Foto — nutzt das zuletzt im Abschnitt
                "Fotos" unten hinzugefügte Bild, füllt nur das Formular vor
                (siehe kiMangelVorschlag), der Nutzer prüft/korrigiert vor
                dem Speichern wie bei den anderen KI-Diktat-Funktionen. */}
            <div style={{ marginBottom:8 }}>
              <button type="button" onClick={kiMangelVorschlag}
                disabled={!a.fotos?.length || kiMangelLaedt}
                style={{ width:"100%", background: a.fotos?.length ? "var(--red)" : "var(--surface2)",
                  color: a.fotos?.length ? "#fff" : "var(--muted)",
                  border:"none", borderRadius:10, padding:12, fontWeight: 600,
                  cursor: a.fotos?.length && !kiMangelLaedt ? "pointer" : "default", fontSize: 14,
                  fontFamily:"inherit", display:"flex", alignItems:"center",
                  justifyContent:"center", gap:8 }}>
                {kiMangelLaedt ? <><Spinner size={13} /> Analysiere Foto…</> : <><Camera size={16} strokeWidth={1.5} /> Vorschlag aus Foto</>}
              </button>
              {!a.fotos?.length && (
                <div style={{ color:"var(--muted)", fontSize:12, marginTop:4 }}>
                  Erst unten ein Foto hinzufügen — die KI liest daraus Titel, Gewerk und Dringlichkeit ab.
                </div>
              )}
              {kiMangelFehler && (
                <div style={{ color:"var(--red)", fontSize:12, marginTop:8 }}>{kiMangelFehler}</div>
              )}
            </div>

            <div style={{ marginBottom:8 }}>
              <Label>Verursacher / Gewerk</Label>
              <input value={a.mangel_verursacher||""}
                onChange={e=>setA(p=>({...p,mangel_verursacher:e.target.value}))}
                placeholder="z.B. Elektriker, Maler…" style={inputStyle()} />
            </div>
            {/* Planverortung */}
            {a.plan_bild_url ? (
              <div>
                <Label>Planverortung</Label>
                <div ref={planRef} onClick={handlePlanKlick}
                  style={{ position:"relative", borderRadius:10, overflow:"hidden",
                    cursor: planMode ? "crosshair" : "default",
                    border:"2px solid var(--red)", marginTop:8 }}>
                  <img src={a.plan_bild_url} alt="Plan"
                    style={{ width:"100%", display:"block" }} />
                  {a.plan_x !== null && a.plan_y !== null && (
                    <div style={{ position:"absolute",
                      left:`${a.plan_x}%`, top:`${a.plan_y}%`,
                      transform:"translate(-50%,-50%)",
                      width:24, height:24, borderRadius:12,
                      background:"var(--red)", border:"2px solid #fff",
                      display:"flex", alignItems:"center", justifyContent:"center",
                      fontSize:12, color:"#fff", fontWeight: 600 }}>!</div>
                  )}
                  {planMode && (
                    <div style={{ position:"absolute", top:0, left:0, right:0, bottom:0,
                      background:"rgba(220,38,38,0.1)",
                      display:"flex", alignItems:"center", justifyContent:"center" }}>
                      <div style={{ color:"var(--red)", fontWeight: 600,
                        background:"var(--surface)", borderRadius:8,
                        padding:"8px 12px", fontSize:12 }}>
                        Auf Plan tippen zum Verorten
                      </div>
                    </div>
                  )}
                </div>
                <button onClick={() => setPlanMode(true)}
                  style={{ marginTop:8, background:"var(--red)", color:"#fff",
                    border:"none", borderRadius:8, padding:"8px 16px",
                    cursor:"pointer", fontSize:12, fontFamily:"inherit" }}>
                  <MapPin size={16} strokeWidth={1.5} /> {a.plan_x ? "Neu verorten" : "Auf Plan verorten"}
                </button>
                {!nurLesen && (
                  <button onClick={() => setA(p => ({ ...p, plan_bild_url: null, plan_x: null, plan_y: null, ...(p.plan_id !== undefined ? { plan_id: null, plan_stand_id: null, plan_index: null } : {}) }))}
                    style={{ marginTop:8, marginLeft:8, background:"none", color:"var(--text2)", border:"1px solid var(--border2)", borderRadius:8,
                      padding:"8px 16px", cursor:"pointer", fontSize:12, fontFamily:"inherit" }}>
                    Anderen Plan
                  </button>
                )}
                {session && (projektId || a.projekt_id) && (
                  <MangelPlanRegister a={a} setA={setA} projektId={projektId || a.projekt_id} session={session} nurLesen={nurLesen}
                    onPruefen={() => setPlanMode(true)} />
                )}
              </div>
            ) : (
              <div>
                {session && (projektId || a.projekt_id) && (
                  <MangelPlanRegister a={a} setA={setA} projektId={projektId || a.projekt_id} session={session} nurLesen={nurLesen}
                    onPruefen={() => setPlanMode(true)} />
                )}
                <Label>Grundriss hochladen (optional)</Label>
                <input type="file" accept="image/*"
                  onChange={e => {
                    const f = e.target.files[0];
                    if (!f) return;
                    const r = new FileReader();
                    r.onload = ev => setA(p=>({...p,plan_bild_url:ev.target.result}));
                    r.readAsDataURL(f);
                  }}
                  style={{ marginTop:8, fontSize:12, color:"var(--muted)" }} />
              </div>
            )}

            {/* Behebungsnachweis — getrennt von den Mangel-Fotos oben, da
                diese den Schaden zeigen und diese hier den Beleg der
                Behebung (Vorher/Nachher). Wird über den Mangel-Beheben-
                Dialog auf der Karte normalerweise schon befüllt, kann hier
                aber auch direkt ergänzt/eingesehen werden. */}
            <div style={{ marginTop:12 }}>
              <Label>Behebungsnachweis ({a.behebung_fotos?.length || 0})</Label>
              <input ref={behebungFileRef} type="file" accept="image/*" multiple
                style={{ display:"none" }} onChange={handleBehebungBild} />
              <button onClick={() => behebungFileRef.current.click()}
                style={{ background:"var(--surface)", color:"var(--red)",
                  border:"1.5px dashed var(--red)", borderRadius:10,
                  padding:"8px 16px", cursor:"pointer", fontSize:12,
                  fontFamily:"inherit", marginTop:8 }}>
                <Camera size={16} strokeWidth={1.5} /> Nachweisfoto hinzufügen
              </button>
              {a.behebung_fotos?.length > 0 && (
                <div style={{ display:"flex", gap:8, marginTop:8, flexWrap:"wrap" }}>
                  {a.behebung_fotos.map((url, i) => (
                    <div key={i} style={{ position:"relative" }}>
                      <img src={url} alt="" style={{ width:56, height:56,
                        borderRadius:8, objectFit:"cover" }} />
                      <button aria-label="Foto entfernen" onClick={() => setA(p=>({...p,
                        behebung_fotos:p.behebung_fotos.filter((_,j)=>j!==i)}))}
                        style={{ position:"absolute", top:-4, right:-4,
                          width:18, height:18, borderRadius:9,
                          background:"var(--red)", color:"#fff", border:"none",
                          cursor:"pointer", fontSize:12, padding:0, display:"flex", alignItems:"center", justifyContent:"center" }}><X size={12} strokeWidth={2} /></button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Zur-Prüfung-Banner: Bestätigung/Ablehnung mit vollem Kontext
            (Beschreibung, alle Fotos inkl. Behebungsnachweis) statt blind
            von der Kartenliste aus. */}
        {a.status === "zur_pruefung" && (
          <div style={{ background:"var(--bbg)", border:"1px solid var(--blue)", borderRadius:12,
            padding:12, marginBottom:12 }}>
            <div style={{ color:"var(--blue)", fontWeight: 600, fontSize: 14, marginBottom: darfEntscheiden ? 8 : 0 }}>
              Wartet auf Bestätigung
              {a.ist_mangel && !a.behebung_fotos?.length && (
                <span style={{ display:"block", color:"var(--red)", fontWeight:600, marginTop:4, fontSize:12 }}>
                  Kein Nachweisfoto vorhanden — vor dem Bestätigen prüfen.
                </span>
              )}
            </div>
            {darfEntscheiden && (
              <div style={{ display:"flex", gap:12 }}>
                <button onClick={() => entscheiden(false)}
                  style={{ flex:1, background:"var(--red)", color:"#fff", border:"none",
                    padding:12, fontWeight: 600, cursor:"pointer", fontFamily:"inherit", fontSize: 14 }}>
                  <X size={16} strokeWidth={1.5} /> Ablehnen
                </button>
                <button onClick={() => entscheiden(true)}
                  style={{ flex:1, background:"var(--green)", color:"#fff", border:"none",
                    padding:12, fontWeight: 600, cursor:"pointer", fontFamily:"inherit", fontSize: 14 }}>
                  <Check size={16} strokeWidth={1.5} /> Bestätigen
                </button>
              </div>
            )}
          </div>
        )}

        {/* Fotos */}
        <div style={{ marginBottom:12 }}>
          <Label>Fotos ({a.fotos?.length || 0})</Label>
          <input ref={fileRef} type="file" accept="image/*" multiple
            style={{ display:"none" }} onChange={handleBild} />
          <button onClick={() => fileRef.current.click()}
            style={{ background:"var(--surface2)", color:"var(--muted)",
              border:"1.5px dashed var(--border)", borderRadius:10,
              padding:"8px 16px", cursor:"pointer", fontSize:12,
              fontFamily:"inherit", marginTop:8 }}>
            <Camera size={16} strokeWidth={1.5} /> Fotos hinzufügen
          </button>
          {a.fotos?.length > 0 && (
            <div style={{ display:"flex", gap:8, marginTop:8, flexWrap:"wrap" }}>
              {a.fotos.map((url, i) => (
                <div key={i} style={{ position:"relative" }}>
                  <img src={url} alt="" style={{ width:56, height:56,
                    borderRadius:8, objectFit:"cover" }} />
                  <button aria-label="Foto entfernen" onClick={() => setA(p=>({...p,
                    fotos:p.fotos.filter((_,j)=>j!==i)}))}
                    style={{ position:"absolute", top:-4, right:-4,
                      width:18, height:18, borderRadius:9,
                      background:"var(--red)", color:"#fff", border:"none",
                      cursor:"pointer", fontSize:12, padding:0, display:"flex", alignItems:"center", justifyContent:"center" }}><X size={12} strokeWidth={2} /></button>
                </div>
              ))}
            </div>
          )}
        </div>

        </div>

        {/* Kommentare — erst sinnvoll, wenn die Aufgabe bereits in der DB
            existiert (bei "Neue Aufgabe"/"Neuer Mangel" hat initial zwar
            schon eine lokale id von leereAufgabe(), aber noch keine Zeile,
            an die ein Kommentar per Fremdschlüssel hängen könnte — deshalb
            Abgleich gegen alleAufgaben statt bloß initial?.id). */}
        {initial?.id && alleAufgaben.some(x => x.id === initial.id) && session && firmaId && (
          <AufgabenKommentare aufgabeId={initial.id} firmaId={firmaId} session={session} profil={profil} />
        )}
      </div>

      {/* Sticky statt im normalen Fluss am Formularende: bleibt immer
         erreichbar, ohne bis ganz nach unten scrollen zu müssen, und
         verschwindet nicht mehr hinter der Home-Indicator-Leiste. */}
      <div style={{ position:"sticky", bottom:0, display:"flex", gap:12,
        background:"var(--bg)", borderTop:"1px solid var(--border)",
        padding:"12px 16px", paddingBottom:"calc(12px + env(safe-area-inset-bottom))" }}>
        {nurLesen ? (
          <button onClick={async () => { if (await schutz.pruefen()) onClose(); }}
            style={{ flex:1, background:"var(--surface2)", color:"var(--text)",
              border:"1.5px solid var(--border)", padding:16,
              cursor:"pointer", fontFamily:"inherit", fontWeight: 600 }}>Schließen</button>
        ) : (
        <>
        <button onClick={async () => { if (await schutz.pruefen()) onClose(); }}
          style={{ flex:1, background:"var(--surface2)", color:"var(--muted)",
            border:"1.5px solid var(--border)", padding:16,
            cursor:"pointer", fontFamily:"inherit", fontWeight:600 }}>Abbrechen</button>
        <button onClick={() => valid && onSave(a)} disabled={!valid}
          style={{ flex:2, background: valid ? "var(--yellow)" : "var(--surface2)",
            color: valid ? "var(--auf-haupt)" : "var(--muted)",
            border:"none", padding:16, fontWeight: 600,
            cursor: valid ? "pointer" : "default", fontSize:16,
            fontFamily:"inherit" }}>
          Speichern
        </button>
        </>
        )}
      </div>
    </div>,
    document.body
  );
}
