import { useEffect, useState, useRef } from "react";
import { FileText, Plus, Link2, Upload, FilePlus2, Calculator } from "lucide-react";
import { AngebotEditor } from "./AngebotEditor.jsx";
import { nettoSumme } from "../lib/lv.js";
import { nachtragUebersicht, nachtragStatus, STATUS_LABEL } from "../lib/nachtrag.js";
import { useBackButton } from "../hooks/useBackButton.js";
import { parseGaeb90, gaeb90ZuPositionen, gaeb90DateiLesen } from "../lib/gaeb90.js";
import { parseGaebXml, gaebXmlDateiLesen } from "../lib/gaebXml.js";
import { layoutText } from "../lib/utils.js";
import { useIstDesktop } from "../hooks/useIstDesktop.js";
import { Menue } from "../components/Menue.jsx";
import { mutterLvIndexBauen, angebotAusAusschreibungAbgleichen, positionenMitKalkulationVorbereiten } from "../lib/mutterlv.js";

export function AngebotView({ projekt, aufgaben, einheitspreise, lvVorlagen, angebotVorlage, kalkulationspreise, standardZuschlaege, stammpositionen = [], onStammpositionenAendern = null, eigeneFirma, angebote = [], onAngebotSpeichern, firmaId, profil, rolle = null, angebotRegeln = null, kalkulationsgrundlagen = null, onTerminplanErzeugen, co2Faktoren = [], oeffneAngebotId = null, onGeoeffnet = null, session, startModus = null, onStartEnde = null }) {
  const istDesktop = useIstDesktop();
  const [aktAngebot,  setAktAngebot]  = useState(null);
  // Aus der Angebotsliste (Desktop) direkt ein bestimmtes Angebot öffnen
  useEffect(() => {
    if (oeffneAngebotId == null) return;
    const a = angebote.find(x => String(x.id) === String(oeffneAngebotId));
    if (a) { setAktAngebot(a); onGeoeffnet?.(); }
  }, [oeffneAngebotId, angebote]);
  const [fehler,      setFehler]      = useState("");
  const [mitKI,       setMitKI]       = useState(false);
  const [auftragWahl, setAuftragWahl] = useState(false); // mehrere Aufträge: erst wählen
  const auftraege = angebote.filter(x => x.status === "angenommen" && !x.nachtrag_zu);
  const [info,        setInfo]        = useState(null); // { titel, treffer, gesamt, fehlend } — letztes aus Ausschreibung generiertes Angebot
  const [generiertLaedt, setGeneriertLaedt] = useState(false);
  const ausschreibungStructRef = useRef(null);
  const ausschreibungXmlRef    = useRef(null);
  useBackButton(aktAngebot, () => setAktAngebot(null));

  async function neuesAngebot() {
    setFehler(""); setInfo(null);
    const a = {
      titel:        `Angebot ${new Date().toLocaleDateString("de-DE")}`,
      empfaenger:   projekt?.auftraggeber || "",
      datum:        new Date().toLocaleDateString("sv-SE"),
      gueltig_bis:  new Date(Date.now()+30*864e5).toISOString().slice(0,10),
      positionen:   [],
      rabatt:       0,
      mwst:         19,
      status:       "entwurf",
    };
    const gespeichert = await onAngebotSpeichern?.(a, true);
    if (!gespeichert) { setFehler("Angebot konnte nicht angelegt werden."); return; }
    setAktAngebot(gespeichert);
  }

  // Nachtrag zu einem angenommenen Angebot (Auftrag): neues Angebot mit
  // Bezug (nachtrag_zu), dessen Positionen der KI-Assistent zuerst aus der
  // Urkalkulation des Auftrags bepreist (lib/katalog.js, Quelle "UK").
  async function nachtragAnlegen(auftrag) {
    setFehler(""); setInfo(null);
    const nr = angebote.filter(x => x.nachtrag_zu === auftrag.id).length + 1;
    const a = {
      titel:       `Nachtrag ${nr} zu ${auftrag.titel}`,
      empfaenger:  auftrag.empfaenger || "",
      datum:       new Date().toLocaleDateString("sv-SE"),
      gueltig_bis: new Date(Date.now()+30*864e5).toISOString().slice(0,10),
      positionen:  [], rabatt: 0, mwst: auftrag.mwst ?? 19, status: "entwurf",
      nachtrag_zu: auftrag.id,
    };
    const gespeichert = await onAngebotSpeichern?.(a, true);
    if (!gespeichert) { setFehler("Nachtrag konnte nicht angelegt werden."); return; }
    setAktAngebot(gespeichert);
  }

  // Schneller Weg auf der Baustelle: Nachtrag zum Auftrag dieser Baustelle
  // anlegen und den KI-Assistenten gleich öffnen (Leistung diktieren). Ohne
  // angenommenes Angebot wird es ein eigenes Angebot „Nachtrag …“.
  async function nachtragKalkulieren(auftrag) {
    setAuftragWahl(false); setMitKI(true);
    if (auftrag) return nachtragAnlegen(auftrag);
    if (auftraege.length === 1) return nachtragAnlegen(auftraege[0]);
    if (auftraege.length > 1) { setMitKI(false); setAuftragWahl(true); return; }
    setFehler(""); setInfo(null);
    const a = {
      titel: `Nachtrag ${new Date().toLocaleDateString("de-DE")}`, empfaenger: projekt?.auftraggeber || "",
      datum: new Date().toLocaleDateString("sv-SE"), gueltig_bis: new Date(Date.now()+30*864e5).toISOString().slice(0,10),
      positionen: [], rabatt: 0, mwst: 19, status: "entwurf",
    };
    const gespeichert = await onAngebotSpeichern?.(a, true);
    if (!gespeichert) { setFehler("Nachtrag konnte nicht angelegt werden."); setMitKI(false); return; }
    setAktAngebot(gespeichert);
  }
  // Aus „Erfassen“ gestartet: beim Schließen des Editors zurück, wo man herkam
  const vomStart = useRef(false);
  useEffect(() => {
    if (startModus !== "nachtrag" || vomStart.current) return;
    vomStart.current = true;
    nachtragKalkulieren();
  }, [startModus]); // eslint-disable-line react-hooks/exhaustive-deps

  // Aus einer hochgeladenen Ausschreibung/Anfrage (GAEB90 D81/D83 oder
  // GAEB-DA-XML X83, unbepreist) automatisch ein Angebot erzeugen: die
  // LV-Struktur wird wie beim normalen GAEB-Import übernommen, die
  // Einheitspreise aber direkt aus den gespeicherten Mutter-LVs (lvVorlagen,
  // siehe AdminParameterView "Mutter-LV hochladen") per StLK-Katalognummer
  // bzw. Bezeichnungstext vorbelegt (siehe lib/mutterlv.js). Positionen ohne
  // Treffer bleiben bewusst bei EP 0 — nichts wird geraten, der Nutzer prüft
  // und ergänzt sie wie jedes andere neue Angebot im Editor.
  //
  // Zuschläge: ein Mutter-LV-Preis ist i.d.R. schon ein fertiger
  // Verkaufspreis, kein reiner Kostenwert — ihn automatisch nochmal mit
  // einem Zuschlag zu belegen würde ihn stillschweigend verteuern. Jede
  // gematchte Position bekommt deshalb über positionenMitKalkulationVorbereiten()
  // direkt eine aktive Kalkulation (Mutter-LV-Preis als Fremdleistungs-
  // Kostenbasis, 0% Zuschlag — der EP bleibt unverändert), damit der Nutzer
  // im Angebot nur noch den für DIESES Projekt passenden Zuschlagssatz
  // einträgt, statt die Kalkulation von Grund auf selbst anzulegen.
  async function ausschreibungVerarbeiten(geparst, dateiname) {
    setFehler(""); setInfo(null);
    const positionenRoh = gaeb90ZuPositionen(geparst);
    if (positionenRoh.length === 0) {
      setFehler("Keine Positionen erkannt — ist das eine gültige GAEB-Ausschreibungsdatei?");
      return;
    }
    const index = mutterLvIndexBauen(lvVorlagen);
    const abgleich = angebotAusAusschreibungAbgleichen(positionenRoh, index);
    const { treffer, gesamt, fehlend } = abgleich;
    const positionen = positionenMitKalkulationVorbereiten(abgleich.positionen, standardZuschlaege);
    const titel = geparst.projektTitel || dateiname.replace(/\.[^.]+$/, "");
    const a = {
      titel:        `Angebot ${titel}`,
      empfaenger:   projekt?.auftraggeber || "",
      datum:        new Date().toLocaleDateString("sv-SE"),
      gueltig_bis:  new Date(Date.now()+30*864e5).toISOString().slice(0,10),
      positionen, rabatt: 0, mwst: 19, status: "entwurf",
    };
    setGeneriertLaedt(true);
    const gespeichert = await onAngebotSpeichern?.(a, true);
    setGeneriertLaedt(false);
    if (!gespeichert) { setFehler("Angebot konnte nicht angelegt werden."); return; }
    setInfo({ titel: a.titel, treffer, gesamt, fehlend });
  }

  async function ausschreibungStrukturImportieren(e) {
    const datei = e.target.files?.[0];
    if (!datei) return;
    try {
      const text = await gaeb90DateiLesen(datei);
      await ausschreibungVerarbeiten(parseGaeb90(text), datei.name);
    } catch (err) {
      setFehler("Import fehlgeschlagen: " + (err?.message || err));
    } finally {
      e.target.value = "";
    }
  }

  async function ausschreibungXmlImportieren(e) {
    const datei = e.target.files?.[0];
    if (!datei) return;
    try {
      const text = await gaebXmlDateiLesen(datei);
      await ausschreibungVerarbeiten(parseGaebXml(text), datei.name);
    } catch (err) {
      setFehler("Import fehlgeschlagen: " + (err?.message || err));
    } finally {
      e.target.value = "";
    }
  }

  if (aktAngebot) {
    return <AngebotEditor
      angebot={aktAngebot}
      onSave={async a => {
        // Zwischenspeichern: der Editor bleibt offen. Rückgabe = Erfolg (ohne Anmeldung zählt der lokale Stand)
        const gespeichert = await onAngebotSpeichern?.(a, false);
        if (!gespeichert && session?.access_token) return null;
        setAktAngebot(gespeichert || a);
        return gespeichert || a;
      }}
      onClose={() => { setAktAngebot(null); setMitKI(false); if (vomStart.current) { vomStart.current = false; onStartEnde?.(); } }}
      aufgaben={aufgaben}
      einheitspreise={einheitspreise}
      lvVorlagen={lvVorlagen}
      angebotVorlage={angebotVorlage}
      kalkulationspreise={kalkulationspreise}
      stammpositionen={stammpositionen}
      onStammpositionenAendern={onStammpositionenAendern}
      standardZuschlaege={standardZuschlaege}
      angebote={angebote}
      nachtragZu={aktAngebot.nachtrag_zu ? angebote.find(x => x.id === aktAngebot.nachtrag_zu) || null : null}
      mitKI={mitKI}
      rolle={rolle}
      angebotRegeln={angebotRegeln}
      kalkulationsgrundlagen={kalkulationsgrundlagen}
      onTerminplanErzeugen={onTerminplanErzeugen}
      co2Faktoren={co2Faktoren}
      projekt={projekt}
      eigeneFirma={eigeneFirma}
      firmaId={firmaId}
      profil={profil}
      session={session}
    />;
  }

  const STATUS_DESK = { entwurf:["Entwurf","var(--muted)"], versendet:["Versendet","var(--blue)"], angenommen:["Angenommen","var(--green)"], abgelehnt:["Abgelehnt","var(--red)"] };
  const FREIGABE_DESK = { angefragt:["Freigabe angefragt","var(--akzent)"], freigegeben:["Intern freigegeben","var(--green)"], zurueckgewiesen:["Zurückgewiesen","var(--red)"] };

  return (
    <div>
      {istDesktop && (
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:16, marginBottom:16 }}>
          <h2 style={{ margin:0, fontSize:16, lineHeight:"24px", fontWeight:500 }}>Angebote und Nachträge</h2>
          <div style={{ display:"flex", gap:8 }}>
            <Menue label={generiertLaedt ? "Liest Ausschreibung" : "Aus Ausschreibung"} icon={Upload} eintraege={[
              { label:"GAEB 90", hinweis:"D81, D83", aktion: () => ausschreibungStructRef.current?.click(), disabled: generiertLaedt },
              { label:"GAEB-XML", hinweis:"X83", aktion: () => ausschreibungXmlRef.current?.click(), disabled: generiertLaedt },
            ]} />
            <button onClick={neuesAngebot}
              style={{ height:36, padding:"0 12px", borderRadius:8, border:"none", background:"var(--text)", color:"var(--surface)",
                fontFamily:"inherit", fontSize:14, fontWeight:500, cursor:"pointer", display:"flex", alignItems:"center", gap:8 }}>
              <Plus size={16} strokeWidth={1.5} /> Angebot
            </button>
          </div>
        </div>
      )}
      {!istDesktop && (
        <div style={{ display:"flex", flexDirection:"column", gap:8, marginBottom:16 }}>
          <button onClick={() => nachtragKalkulieren()} className="tipp"
            style={{ minHeight:52, borderRadius:12, border:"none", background:"var(--yellow)", color:"var(--auf-haupt)", fontFamily:"inherit",
              fontSize:16, fontWeight:500, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:8 }}>
            <Calculator size={20} strokeWidth={1.5} /> Nachtrag kalkulieren
          </button>
          <div style={{ fontSize:13, lineHeight:"18px", color:"var(--text2)", textAlign:"center" }}>
            {auftraege.length === 1 ? `Zum Auftrag „${auftraege[0].titel}“, Leistung einfach diktieren`
              : auftraege.length > 1 ? "Du wählst den Auftrag, dann diktierst du die Leistung"
              : "Noch kein angenommenes Angebot auf dieser Baustelle, der Nachtrag wird ein eigenes Angebot"}
          </div>
          <button onClick={neuesAngebot} className="tipp"
            style={{ minHeight:44, borderRadius:12, border:"1px solid var(--border2)", background:"var(--surface)", color:"var(--text)",
              fontFamily:"inherit", fontSize:14, fontWeight:500, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:8 }}>
            <Plus size={18} strokeWidth={1.5} /> Neues Angebot
          </button>
        </div>
      )}
      {auftragWahl && (
        <div role="dialog" aria-label="Auftrag für den Nachtrag wählen" style={{ background:"var(--surface)", border:"1px solid var(--border)", borderRadius:12, marginBottom:16, overflow:"hidden" }}>
          <div style={{ padding:"12px 16px", fontSize:14, color:"var(--text2)" }}>Zu welchem Auftrag gehört der Nachtrag?</div>
          {auftraege.map(x => (
            <button key={x.id} onClick={() => nachtragKalkulieren(x)} className="tipp"
              style={{ display:"block", width:"100%", minHeight:52, padding:"0 16px", textAlign:"left", border:"none", borderTop:"1px solid var(--border)",
                background:"none", fontFamily:"inherit", fontSize:16, color:"var(--text)", cursor:"pointer" }}>{x.titel}</button>
          ))}
          <button onClick={() => setAuftragWahl(false)} className="tipp"
            style={{ display:"block", width:"100%", minHeight:44, border:"none", borderTop:"1px solid var(--border)", background:"none", fontFamily:"inherit", fontSize:14, color:"var(--text2)", cursor:"pointer" }}>Abbrechen</button>
        </div>
      )}
      <input ref={ausschreibungStructRef} type="file" onChange={ausschreibungStrukturImportieren}
        accept=".d81,.d83,.d85,.d86,.D81,.D83,.D85,.D86,.p81,.p83,.p85,.p86" style={{ display:"none" }} />
      <input ref={ausschreibungXmlRef} type="file" onChange={ausschreibungXmlImportieren}
        accept=".x83,.X83" style={{ display:"none" }} />

      {fehler && (
        <div style={{ background:"var(--rbg)", color:"var(--red)", borderRadius:10,
          padding:"8px 16px", marginBottom:12, fontSize:12,
          border:"1px solid var(--red)" }}>
          {fehler}
        </div>
      )}
      {info && (
        <div style={{ background:"var(--gbg)", color:"var(--green)", borderRadius:10,
          padding:"8px 16px", marginBottom:12, fontSize:12,
          border:"1px solid var(--green)" }}>
          ✓ „{info.titel}" erstellt — {info.treffer} von {info.gesamt} Positionen automatisch aus der Mutter-LV bepreist (mit Kalkulation
          {standardZuschlaege?.zuschlagFremdleistung ? <>, {standardZuschlaege.zuschlagFremdleistung}% Standard-Zuschlag angewendet</> : <>, Zuschlag noch 0% — siehe Parameter &rsaquo; Standard-Zuschläge</>})
          {info.fehlend > 0 && <>, {info.fehlend} noch ohne Preis</>}. Bitte vor dem Versenden prüfen.
        </div>
      )}

      {angebote.length === 0 && (
        <div style={{ textAlign:"center", padding:"36px 20px", color:"var(--muted)" }}>
          <div style={{ display:"flex", justifyContent:"center", marginBottom:8, color:"var(--muted)" }}><FileText size={40} /></div>
          <div style={{ fontWeight: 600, color:"var(--text)", marginBottom:8 }}>
            Noch keine Angebote
          </div>
          <div style={{ fontSize:13 }}>
            Erstelle ein Angebot aus Aufgaben, LV-Vorlagen oder einer Ausschreibung.
          </div>
        </div>
      )}

      {istDesktop && angebote.length > 0 && (
        <div className="listen-gruppe">
          <div aria-hidden="true" style={{ display:"grid", gridTemplateColumns: ANGEBOT_SPALTEN, gap:16, fontSize:13, color:"var(--text2)" }}>
            <span>Angebot</span><span>Empfänger</span><span>Datum</span><span style={{ textAlign:"right" }}>Positionen</span><span>Status</span><span style={{ textAlign:"right" }}>Brutto</span>
          </div>
          {angebote.map(a => {
            const netto = nettoSumme(a.positionen);
            const gesamt = netto * (1 - (a.rabatt||0)/100) * (1 + (a.mwst||19)/100);
            const [sLabel, sFarbe] = STATUS_DESK[a.status] || [a.status, "var(--muted)"];
            const freigabe = FREIGABE_DESK[a.interne_freigabe?.status];
            const u = a.status === "angenommen" && !a.nachtrag_zu ? nachtragUebersicht(a, angebote) : null;
            return (
              <div key={a.id} onClick={() => setAktAngebot(a)} role="button" tabIndex={0} onKeyDown={e => { if (e.key === "Enter") setAktAngebot(a); }}
                style={{ display:"grid", gridTemplateColumns: ANGEBOT_SPALTEN, gap:16, alignItems:"center", cursor:"pointer" }}>
                <span style={{ minWidth:0 }}>
                  <span style={{ display:"block", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{a.titel}</span>
                  <span style={{ display:"block", fontSize:13, color:"var(--muted)" }}>
                    {[a.nachtrag_zu ? `Nachtrag · ${STATUS_LABEL[nachtragStatus(a)]}` : null,
                      a.gueltig_bis ? `gültig bis ${new Date(a.gueltig_bis).toLocaleDateString("de-DE")}` : null,
                      u?.anzahl ? `${u.anzahl} Nachträge, ${Math.round(u.beauftragt).toLocaleString("de-DE")} € beauftragt` : null,
                      a.entschieden_am ? `online ${a.status === "angenommen" ? "angenommen" : "abgelehnt"} am ${new Date(a.entschieden_am).toLocaleDateString("de-DE")}` : null,
                    ].filter(Boolean).join(" · ")}
                    {a.status === "angenommen" && !a.nachtrag_zu && (
                      <button onClick={e => { e.stopPropagation(); nachtragAnlegen(a); }}
                        style={{ all:"unset", cursor:"pointer", color:"var(--text)", textDecoration:"underline", textUnderlineOffset:3, marginLeft:8 }}>
                        Nachtrag anlegen
                      </button>
                    )}
                  </span>
                </span>
                <span style={{ color:"var(--text2)", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{a.empfaenger || "–"}</span>
                <span className="num" style={{ fontFamily:"var(--font-zahl)", fontSize:13, color:"var(--text2)" }}>{new Date(a.datum).toLocaleDateString("de-DE", { day:"2-digit", month:"2-digit", year:"numeric" })}</span>
                <span className="num" style={{ fontFamily:"var(--font-zahl)", fontSize:13, color:"var(--text2)", textAlign:"right" }}>{a.positionen.length}</span>
                <span style={{ fontSize:13, color:"var(--text2)" }}>
                  <span style={{ display:"inline-flex", alignItems:"center", gap:8 }}>
                    <span aria-hidden="true" style={{ width:6, height:6, borderRadius:3, background:sFarbe }} />{sLabel}
                  </span>
                  {freigabe && <span style={{ display:"block", fontSize:12, color:freigabe[1] }}>{freigabe[0]}</span>}
                </span>
                <span className="num" style={{ fontFamily:"var(--font-zahl)", textAlign:"right" }}>
                  {gesamt.toLocaleString("de-DE",{minimumFractionDigits:2,maximumFractionDigits:2})} €
                </span>
              </div>
            );
          })}
        </div>
      )}
      {!istDesktop && angebote.map(a => {
        const netto   = nettoSumme(a.positionen);
        const gesamt  = netto * (1 - (a.rabatt||0)/100) * (1 + (a.mwst||19)/100);
        const STATUS  = {
          entwurf:    { label:"Entwurf",    farbe:"var(--muted)", bg:"var(--surface2)" },
          versendet:  { label:"Versendet",  farbe:"var(--blue)",  bg:"var(--bbg)" },
          angenommen: { label:"Angenommen", farbe:"var(--green)", bg:"var(--gbg)" },
          abgelehnt:  { label:"Abgelehnt",  farbe:"var(--red)",   bg:"var(--rbg)" },
        };
        const statusInfo = STATUS[a.status] || { label:a.status, farbe:"var(--muted)", bg:"var(--surface2)" };
        return (
          <div key={a.id} onClick={() => setAktAngebot(a)}
            style={{ background:"var(--surface)", borderRadius:14,
              padding:"12px 20px", marginBottom:8, cursor:"pointer",
              border:"1.5px solid var(--border)",
              boxShadow:"0 2px 8px rgba(0,0,0,0.05)" }}>
            <div style={{ display:"flex", justifyContent:"space-between",
              alignItems:"flex-start" }}>
              <div>
                <div style={{ color:"var(--text)", fontWeight: 600, fontSize:14 }}>
                  {a.titel}
                </div>
                <div style={{ color:"var(--muted)", fontSize:12, marginTop:2 }}>
                  {a.empfaenger} · {new Date(a.datum).toLocaleDateString("de-DE")}
                </div>
              </div>
              <div style={{ textAlign:"right" }}>
                <div style={{ color:"var(--yellow)", fontWeight: 600, fontSize:16 }}>
                  {gesamt.toLocaleString("de-DE",{minimumFractionDigits:2,maximumFractionDigits:2})} €
                </div>
                <div style={{ display:"inline-block", background:statusInfo.bg, color:statusInfo.farbe,
                  fontWeight: 600, fontSize:12, borderRadius:20, padding:"4px 8px", marginTop:4 }}>
                  {layoutText(statusInfo.label)}
                </div>
              </div>
            </div>
            <div style={{ color:"var(--muted)", fontSize:12, marginTop:8 }}>
              {a.positionen.length} Position{a.positionen.length!==1?"en":""}
              · Gültig bis {new Date(a.gueltig_bis).toLocaleDateString("de-DE")}
            </div>
            {a.interne_freigabe?.status && (
              <div style={{ fontSize:12, marginTop:4, fontWeight: 600,
                color: a.interne_freigabe.status === "freigegeben" ? "var(--green)" : a.interne_freigabe.status === "zurueckgewiesen" ? "var(--red)" : "var(--ydark)" }}>
                {a.interne_freigabe.status === "angefragt" && "Wartet auf Freigabe durch die Geschäftsführung"}
                {a.interne_freigabe.status === "freigegeben" && `Intern freigegeben von ${a.interne_freigabe.von || "GF"}`}
                {a.interne_freigabe.status === "zurueckgewiesen" && `Zurückgewiesen: ${a.interne_freigabe.notiz || "bitte überarbeiten"}`}
              </div>
            )}
            {a.nachtrag_zu && (
              <div style={{ fontSize:12, marginTop:4, color:"var(--muted)" }}>Nachtrag · {STATUS_LABEL[nachtragStatus(a)]}</div>
            )}
            {a.status === "angenommen" && !a.nachtrag_zu && (() => {
              const u = nachtragUebersicht(a, angebote);
              if (!u.anzahl) return null;
              const eur = n => Math.round(n).toLocaleString("de-DE") + " €";
              return (
                <div style={{ fontSize:12, marginTop:8, color:"var(--text)", background:"var(--surface2)", borderRadius:8, padding:"8px 8px", lineHeight:1.5 }}>
                  {u.anzahl} Nachträge: beauftragt {eur(u.beauftragt)} ({u.quote.toLocaleString("de-DE", { maximumFractionDigits: 1 })} %) · offen {eur(u.offen)} · abgelehnt {eur(u.abgelehnt)}
                  {u.ohneAnkuendigung > 0 && <div style={{ color:"var(--red)" }}>{u.ohneAnkuendigung} zusätzliche Leistung(en) ohne Mehrkostenankündigung</div>}
                </div>
              );
            })()}
            {a.status === "angenommen" && !a.nachtrag_zu && (
              <button onClick={e => { e.stopPropagation(); nachtragAnlegen(a); }}
                style={{ marginTop:8, background:"var(--surface2)", color:"var(--text)", border:"1.5px solid var(--border)",
                  borderRadius:8, padding:"8px 12px", fontSize:12, fontWeight: 600, cursor:"pointer", fontFamily:"inherit",
                  display:"flex", alignItems:"center", gap:4 }}>
                <FilePlus2 size={12} /> Nachtrag anlegen
              </button>
            )}
            {/* entschieden_am wird nur von der angebot_freigabe_entscheiden-RPC
                gesetzt (nie vom internen Status-Dropdown) — zeigt also
                zuverlässig "Kunde hat online über den Link entschieden" an. */}
            {a.entschieden_am && (
              <div style={{ color:statusInfo.farbe, fontSize:12, marginTop:4,
                display:"flex", alignItems:"center", gap:4 }}>
                <Link2 size={11} />
                Online {a.status === "angenommen" ? "angenommen" : "abgelehnt"} am{" "}
                {new Date(a.entschieden_am).toLocaleDateString("de-DE")} von {a.entschieden_von}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Desktop-Tabelle: Angebot · Empfänger · Datum · Positionen · Status · Brutto
const ANGEBOT_SPALTEN = "minmax(0, 1fr) 200px 96px 88px 152px 128px";
