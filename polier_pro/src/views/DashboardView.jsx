import { useState } from "react";
import { Pencil } from "lucide-react";
import { WeatherView } from "./WeatherView.jsx";
import { terminprognose } from "../lib/terminkette.js";
import { useIstDesktop } from "../hooks/useIstDesktop.js";

export function DashboardView({ aufgaben, kolonnen, sbConnected, onNavigate, projekt, wetter, onEdit }) {
  const istDesktop = useIstDesktop();
  const [wetterInfo, setWetterInfo] = useState(null);
  const offeneAufgaben = aufgaben.filter(a => a.status !== "abgeschlossen");
  const kritisch  = aufgaben.filter(a => a.prioritaet === "kritisch" && a.status !== "abgeschlossen").length;
  const maengel   = aufgaben.filter(a => a.ist_mangel && a.status !== "abgeschlossen").length;
  const ueberfaellig = aufgaben.filter(a => a.faellig_am &&
    String(a.faellig_am).slice(0, 10) < new Date().toLocaleDateString("sv-SE") && a.status !== "abgeschlossen");
  const totalMann = kolonnen.reduce((s,k) => s + (k.mitarbeiter?.length || 0), 0);

  // Baustellen-Cockpit — automatische Zusammenfassung ohne manuelles
  // Eintragen: Ampel aus dem berechneten kritischen Pfad statt aus
  // Priorität allein, geplante Stunden aus den Soll-Stunden offener
  // Aufgaben, Terminprognose aus derselben Terminketten-Berechnung wie
  // im Zeitplan-Tab.
  const { proAufgabe: terminketten, deltaTage } = terminprognose(aufgaben);
  let ampelRot = 0, ampelOrange = 0, ampelGruen = 0;
  for (const a of offeneAufgaben) {
    const info = terminketten.get(a.id);
    const istUeberfaellig = ueberfaellig.includes(a);
    if (istUeberfaellig || info?.terminkonflikt) ampelRot++;
    else if (info?.kritisch) ampelOrange++;
    else ampelGruen++;
  }
  const stundenGeplant = offeneAufgaben.reduce((s,a) => s + (a.soll_stunden || 0), 0);

  const betonM2Gesamt = aufgaben.filter(a=>a.typ==="beton").reduce((s,a)=>s+(a.m2||0),0);
  const betonM2Fertig = aufgaben.filter(a=>a.typ==="beton" && a.status==="abgeschlossen").reduce((s,a)=>s+(a.m2||0),0);

  // "Heute dran" — Aufgaben, denen man zuerst begegnen sollte: überfällige zuerst, danach die nächsten offenen
  const heuteDran = [
    ...ueberfaellig,
    ...offeneAufgaben.filter(a => !ueberfaellig.includes(a)).slice(0, 3 - ueberfaellig.length),
  ].slice(0, 3);

  function springeZu(tabId, filter) {
    if (filter) onNavigate(tabId, filter);
    else onNavigate(tabId);
  }

  // Nur Betonage-Aufgaben, die auch im angezeigten Zeitraum liegen (überfällig
  // oder in den nächsten 7 Tagen fällig — deckt sich mit der 7-Tage-Vorschau
  // im Wetterbanner), machen eine Wetter-Einschätzung für "Betonage möglich"
  // überhaupt relevant. Eine Betonage-Aufgabe in 3 Wochen wird vom heutigen
  // Wetter nicht betroffen sein.
  const heute = new Date(); heute.setHours(0,0,0,0);
  const in7Tagen = new Date(heute); in7Tagen.setDate(in7Tagen.getDate() + 7);
  const hatOffeneBetonage = offeneAufgaben.some(a =>
    a.typ === "beton" && a.faellig_am && new Date(a.faellig_am) <= in7Tagen);
  // wetterInfo kommt auch bei fehlgeschlagenem Abruf, dann aber mit
  // weather:null — nur dann gilt das Risiko als tatsächlich eingeschätzt.
  const wetterVorhanden = !!wetterInfo?.weather;
  const wetterWarnungen = wetterInfo?.warn || [];
  const betonageKritisch = wetterWarnungen.some(w => w.startsWith("🚫"));
  const betonageVorsicht = wetterWarnungen.length > 0;

  return (
    <div>
      {/* Baustellen-Name + Bearbeiten direkt hier im Übersichts-Dashboard
          sichtbar — vorher stand der Bearbeiten-Stift nur ganz klein/grau
          oben in der dünnen ProjektInfoStrip, hier ist er prominenter. */}
      {onEdit && (
        <div className="seiten-kopf" style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:12 }}>
          <div style={{ color:"var(--text)", fontWeight: 600, fontSize:16 }}>{projekt?.name}</div>
          <button onClick={onEdit}
            style={{ background:"var(--surface2)", color:"var(--text)", border:"1.5px solid var(--border)",
              borderRadius:8, padding:"8px 12px", cursor:"pointer", fontSize:12, fontWeight: 600,
              fontFamily:"inherit", display:"flex", alignItems:"center", gap:4 }}>
            <Pencil size={12} /> Bearbeiten
          </button>
        </div>
      )}

      <WeatherView compact ort={projekt?.ort} plz={projekt?.plz} projektId={projekt?.id}
        onData={setWetterInfo} hatOffeneBetonage={hatOffeneBetonage} />

      {/* Baustellen-Cockpit — automatischer Tagesüberblick, bevor man
          irgendwo hinklicken muss. */}
      {(offeneAufgaben.length > 0 || totalMann > 0) && (
        <CockpitKarte
          ampelRot={ampelRot} ampelOrange={ampelOrange} ampelGruen={ampelGruen}
          totalMann={totalMann} stundenGeplant={stundenGeplant}
          wetterGeladen={wetterVorhanden} betonageVorsicht={betonageVorsicht} betonageKritisch={betonageKritisch}
          hatOffeneBetonage={hatOffeneBetonage} deltaTage={deltaTage} />
      )}

      {/* Kennzahlen — jede Kachel ist ein Sprungziel */}
      <div style={{ display:"grid", gridTemplateColumns: istDesktop ? "repeat(4, minmax(0, 1fr))" : "1fr 1fr", gap: istDesktop ? 16 : 8, marginBottom: 24 }}>
        <KpiKachel label="Offene Aufgaben" wert={offeneAufgaben.length}
          farbe="var(--yellow)" onClick={() => springeZu("aufgaben","offen")} />
        <KpiKachel label="Kritisch" wert={kritisch}
          farbe={kritisch>0 ? "var(--red)" : "var(--green)"} onClick={() => springeZu("aufgaben","kritisch")} />
        <KpiKachel label="Mängel" wert={maengel}
          farbe={maengel>0 ? "var(--red)" : "var(--green)"} onClick={() => springeZu("aufgaben","maengel")} />
        <KpiKachel label="Überfällig" wert={ueberfaellig.length}
          farbe={ueberfaellig.length>0 ? "var(--orange)" : "var(--green)"} onClick={() => springeZu("aufgaben","alle")} />
      </div>

      {/* Heute dran */}
      {heuteDran.length > 0 && (
        <>
          <SektionsTitel label="Heute dran" />
          {istDesktop && (
            <div className="listen-gruppe desk-abstand">
              {heuteDran.map(a => {
                const istUeberfaellig = ueberfaellig.includes(a);
                return (
                  <div key={a.id} onClick={() => springeZu("aufgaben")} role="button" tabIndex={0}
                    onKeyDown={e => { if (e.key === "Enter") springeZu("aufgaben"); }}
                    style={{ display:"grid", gridTemplateColumns:"minmax(0, 1fr) 200px 112px 96px", gap:16, alignItems:"center", cursor:"pointer" }}>
                    <span style={{ overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{a.titel}</span>
                    <span style={{ color:"var(--text2)", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{a.zustaendig || "–"}</span>
                    <span className="num" style={{ fontFamily:"var(--font-zahl)", fontSize:13, color: istUeberfaellig ? "var(--red)" : "var(--text2)" }}>
                      {a.faellig_am ? new Date(a.faellig_am).toLocaleDateString("de-DE", { day:"2-digit", month:"2-digit", year:"numeric" }) : "–"}
                    </span>
                    <span style={{ justifySelf:"end", display:"inline-flex", alignItems:"center", gap:8, fontSize:13, color: istUeberfaellig ? "var(--red)" : "var(--text2)" }}>
                      <span aria-hidden="true" style={{ width:6, height:6, borderRadius:3, background: istUeberfaellig ? "var(--red)" : "var(--muted)" }} />
                      {istUeberfaellig ? "Überfällig" : "Offen"}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          {!istDesktop && (
            <div className="app-liste" style={{ background:"var(--surface)", border:"1px solid var(--border)", borderRadius:12, overflow:"hidden", marginBottom:24 }}>
              {heuteDran.map(a => {
                const istUeberfaellig = ueberfaellig.includes(a);
                const tag = a.faellig_am ? new Date(a.faellig_am + "T12:00").toLocaleDateString("de-DE", { day:"numeric", month:"short" }) : null;
                return (
                  <button key={a.id} className="tipp" onClick={() => springeZu("aufgaben")}
                    style={{ all:"unset", boxSizing:"border-box", width:"100%", cursor:"pointer", display:"block", padding:"12px 16px" }}>
                    <span style={{ display:"block", fontSize:16, lineHeight:"20px" }}>{a.titel}</span>
                    <span style={{ display:"block", fontSize:14, lineHeight:"20px", marginTop:2, color: istUeberfaellig ? "var(--red)" : "var(--text2)" }}>
                      {[tag && (istUeberfaellig ? `Überfällig seit ${tag}` : `Fällig ${tag}`), a.zustaendig].filter(Boolean).join(" · ") || "Offen"}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Betonage-Fortschritt */}
      {betonM2Gesamt > 0 && (
        <>
          <SektionsTitel label="Fortschritt" />
          <div onClick={() => springeZu("aufgaben","beton")}
            style={{ background:"var(--surface)", padding:16, borderRadius:12,
              marginBottom:16, cursor:"pointer", border:"1px solid var(--border)" }}>
            <div style={{ display:"flex", justifyContent:"space-between",
              alignItems:"baseline", marginBottom:8 }}>
              <div style={{ color:"var(--text)", fontWeight: 600, fontSize:13 }}>Betonage</div>
              <div className="num" style={{ color:"var(--text)", fontWeight: 600, fontSize:13 }}>
                {betonM2Fertig} / {betonM2Gesamt} m²
              </div>
            </div>
            <div style={{ background:"var(--surface2)", height:8, borderRadius:4, overflow:"hidden" }}>
              <div style={{ background:"var(--text)", height:"100%",
                width:`${betonM2Gesamt>0 ? (betonM2Fertig/betonM2Gesamt*100) : 0}%`,
                transition:"width 0.5s" }} />
            </div>
          </div>
        </>
      )}

      {/* Kolonnen vor Ort */}
      <div style={{ display:"flex", justifyContent:"space-between",
        alignItems:"center", marginBottom: istDesktop ? 12 : 7 }}>
        <SektionsLabel label="Kolonnen vor Ort" />
        {kolonnen.length > 0 && (
          <button onClick={() => springeZu("kolonnen")}
            style={{ background:"none", border:"none", color:"var(--text2)", minHeight: istDesktop ? undefined : 44,
              fontSize: istDesktop ? 12 : 14, cursor:"pointer", fontFamily:"inherit" }}>
            Alle Kolonnen
          </button>
        )}
      </div>
      {kolonnen.length === 0 && (
        <div style={{ background:"var(--surface)", padding:16, borderRadius:12,
          color:"var(--text2)", fontSize:14,
          border:"1px solid var(--border)" }}>
          Noch keine Kolonnen eingeteilt
        </div>
      )}
      {istDesktop && kolonnen.length > 0 && (
        <div className="listen-gruppe">
          {kolonnen.slice(0,3).map(k => (
            <div key={k.id} onClick={() => springeZu("kolonnen")} role="button" tabIndex={0}
              onKeyDown={e => { if (e.key === "Enter") springeZu("kolonnen"); }}
              style={{ display:"grid", gridTemplateColumns:"32px minmax(0, 1fr) 200px 96px", gap:12, alignItems:"center", cursor:"pointer" }}>
              <span aria-hidden="true" style={{ width:32, height:32, borderRadius:16, background:"var(--surface2)", color:"var(--text2)",
                display:"flex", alignItems:"center", justifyContent:"center", fontSize:12, fontWeight:500 }}>{initialen(k.name)}</span>
              <span>{k.name}</span>
              <span style={{ color:"var(--text2)" }}>{k.vorarbeiter ? `Vorarbeiter ${k.vorarbeiter}` : "–"}</span>
              <span className="num" style={{ justifySelf:"end", fontFamily:"var(--font-zahl)", fontSize:13, color:"var(--text2)" }}>{(k.mitarbeiter||[]).length} Mann</span>
            </div>
          ))}
        </div>
      )}
      {!istDesktop && kolonnen.length > 0 && (
        <div className="app-liste" style={{ background:"var(--surface)", border:"1px solid var(--border)", borderRadius:12, overflow:"hidden" }}>
          {kolonnen.slice(0,3).map(k => (
            <button key={k.id} className="tipp" onClick={() => springeZu("kolonnen")}
              style={{ all:"unset", boxSizing:"border-box", width:"100%", cursor:"pointer", display:"flex", alignItems:"center", gap:12, padding:"12px 16px" }}>
              <span aria-hidden="true" style={{ width:36, height:36, borderRadius:18, background:"var(--surface2)", color:"var(--text2)", flexShrink:0,
                display:"flex", alignItems:"center", justifyContent:"center", fontSize:13, fontWeight:500 }}>{initialen(k.name)}</span>
              <span style={{ flex:1, minWidth:0 }}>
                <span style={{ display:"block", fontSize:16, lineHeight:"20px" }}>{k.name}</span>
                {k.vorarbeiter && <span style={{ display:"block", fontSize:14, lineHeight:"20px", color:"var(--text2)" }}>Vorarbeiter {k.vorarbeiter}</span>}
              </span>
              <span className="num" style={{ fontSize:14, color:"var(--text2)" }}>{(k.mitarbeiter||[]).length} Personen</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function CockpitKarte({ ampelRot, ampelOrange, ampelGruen, totalMann, stundenGeplant,
  wetterGeladen, betonageVorsicht, betonageKritisch, hatOffeneBetonage, deltaTage }) {
  // Ampel als Punkte, Lage als ruhige Wertepaare (Office-Version und App)
  const punkt = farbe => <span aria-hidden="true" style={{ width:8, height:8, borderRadius:4, background:farbe }} />;
  const paar = (l, w, farbe) => (
    <div><div style={{ fontSize:13, color:"var(--text2)" }}>{l}</div><div style={{ marginTop:4, color: farbe || "var(--text)" }}>{w}</div></div>
  );
  return (
    <div style={{ background:"var(--surface)", border:"1px solid var(--border)", borderRadius:12, padding:"16px 20px", marginBottom:16 }}>
      <div style={{ display:"flex", gap:"8px 24px", flexWrap:"wrap", alignItems:"center", paddingBottom:12, borderBottom:"1px solid var(--border)" }}>
        <span style={{ color:"var(--text2)", fontSize:13 }}>Termine</span>
        {[[ampelGruen, "im Plan", "var(--green)"], [ampelOrange, "gefährdet", "var(--akzent)"], [ampelRot, "Terminrisiko", "var(--red)"]].map(([n, l, f]) => (
          <span key={l} style={{ display:"inline-flex", alignItems:"center", gap:8 }}>{punkt(f)}
            <span style={{ fontFamily:"var(--font-zahl)" }}>{n}</span> {l}</span>
        ))}
      </div>
      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit, minmax(140px, 1fr))", gap:16, paddingTop:12 }}>
        {paar("Eingeplant", `${totalMann} Mitarbeiter${stundenGeplant > 0 ? `, ${stundenGeplant} h` : ""}`)}
        {wetterGeladen && paar("Wetterrisiko", betonageKritisch ? "hoch" : betonageVorsicht ? "erhöht" : "gering", betonageKritisch ? "var(--red)" : undefined)}
        {wetterGeladen && hatOffeneBetonage && paar("Betonage", betonageKritisch ? "nicht empfohlen" : betonageVorsicht ? "mit Vorsicht" : "möglich")}
        {deltaTage !== null && paar("Terminprognose", deltaTage > 0 ? `${deltaTage} Tag${deltaTage === 1 ? "" : "e"} Verzug` : "im Plan", deltaTage > 0 ? "var(--red)" : undefined)}
      </div>
    </div>
  );
}

function initialen(name = "") {
  return name.split(" ").map(w => w[0]).filter(Boolean).slice(0,2).join("").toUpperCase() || "?";
}

// Kennzahl ohne Farbrand; ein Punkt nur, wenn die Zahl Handlung verlangt
function KpiKachel({ label, wert, farbe, onClick }) {
  const warnt = wert > 0 && (farbe === "var(--red)" || farbe === "var(--orange)");
  return (
    <button onClick={onClick} className="desk-zeile tipp"
      style={{ textAlign:"left", background:"var(--surface)", border:"1px solid var(--border)", borderRadius:12, padding:16,
        cursor:"pointer", fontFamily:"inherit", color:"var(--text)" }}>
      <div style={{ display:"flex", alignItems:"center", gap:8, color:"var(--text2)", fontSize:14 }}>
        {label}{warnt && <span aria-hidden="true" style={{ width:6, height:6, borderRadius:3, background: farbe }} />}
      </div>
      <div style={{ fontFamily:"var(--font-zahl)", fontVariantNumeric:"tabular-nums", fontSize:24, lineHeight:"32px", fontWeight:500, marginTop:8 }}>{wert}</div>
    </button>
  );
}

function SektionsTitel({ label }) {
  return <h2 style={{ margin:"0 0 12px", fontSize:16, lineHeight:"24px", fontWeight:500, color:"var(--text)" }}>{label}</h2>;
}

function SektionsLabel({ label }) {
  return <h2 style={{ margin:0, fontSize:16, lineHeight:"24px", fontWeight:500, color:"var(--text)" }}>{label}</h2>;
}
