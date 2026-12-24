import { useState } from "react";
import { WifiOff, RefreshCw, Download, CloudUpload, TriangleAlert, Info } from "lucide-react";
import { istNativ } from "../lib/plattform.js";
import { Blatt } from "./app/AppHuelle.jsx";

// Hinweise über der Leiste unten: offline und Ausgangskorb, Update bereit,
// installieren. In der installierten App entfallen Update und Installieren
// (das läuft über TestFlight, den App Store bzw. eine neue APK).
function Hinweis({ Icon, farbe, titel, text, knopf, onKnopf }) {
  return (
    <div role="status" style={{ background:"var(--surface)", border:"1px solid var(--border2)", borderRadius:12, padding:"12px 12px 12px 16px",
      display:"flex", alignItems:"center", gap:12, boxShadow:"0 4px 16px rgba(22,24,29,0.12)" }}>
      <Icon size={20} strokeWidth={1.5} color={farbe} style={{ flexShrink:0 }} />
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ color:"var(--text)", fontSize:14, fontWeight:500 }}>{titel}</div>
        {text && <div style={{ color:"var(--text2)", fontSize:14, lineHeight:"20px" }}>{text}</div>}
      </div>
      {knopf && (
        <button className="tipp" onClick={onKnopf}
          style={{ height:44, padding:"0 16px", background:"var(--text)", color:"var(--surface)", border:"none",
            borderRadius:8, cursor:"pointer", fontFamily:"inherit", fontSize:14, fontWeight:500, flexShrink:0 }}>{knopf}</button>
      )}
    </div>
  );
}

const einträge = n => `${n} ${n === 1 ? "Eintrag" : "Einträge"}`;
const zeit = ts => new Date(ts).toLocaleString("de-DE", { day:"numeric", month:"short", hour:"2-digit", minute:"2-digit" });

export function PWABanner({ pwa, offline = null }) {
  const [liste, setListe] = useState(false);
  const nativ = istNativ();
  const update = pwa.updateVerfügbar && !nativ;
  const installieren = pwa.installierbar && !pwa.installiert && !nativ;
  const o = offline || { online: !pwa.offline, wartend: 0, laeuft: false, fehler: [] };
  const istOffline = !o.online || pwa.offline;
  const meldungen = o.fehler || [];
  const fehler = meldungen.filter(f => f.art !== "hinweis");
  const zeigeKorb = !istOffline && o.wartend > 0;
  if (!istOffline && !zeigeKorb && !meldungen.length && !update && !installieren) return null;

  let korbHinweis = null;
  if (istOffline) {
    korbHinweis = <Hinweis Icon={WifiOff} farbe="var(--text2)" titel={o.wartend ? `Offline · ${einträge(o.wartend)} warten` : "Offline"}
      text="Was du erfasst, wird gespeichert und übertragen, sobald wieder Netz da ist." />;
  } else if (zeigeKorb) {
    korbHinweis = o.laeuft
      ? <Hinweis Icon={RefreshCw} farbe="var(--text2)" titel={`${einträge(o.wartend)} werden übertragen`} />
      : <Hinweis Icon={CloudUpload} farbe="var(--text2)" titel={`${einträge(o.wartend)} noch nicht übertragen`}
          text="Wird gleich automatisch gesendet." knopf="Jetzt senden" onKnopf={() => offline?.abgleichen()} />;
  }

  return (
    <>
      {!liste && <div style={{ position:"fixed", bottom:"calc(88px + env(safe-area-inset-bottom, 0px))", left:16, right:16, zIndex:999,
        display:"flex", flexDirection:"column", gap:8, maxWidth:448, margin:"0 auto" }}>
        {korbHinweis}
        {meldungen.length > 0 && (fehler.length
          ? <Hinweis Icon={TriangleAlert} farbe="var(--red)" titel={`${einträge(fehler.length)} nicht übertragen`}
              text={fehler.length === 1 ? "Der Server hat ihn abgelehnt." : "Der Server hat sie abgelehnt."} knopf="Ansehen" onKnopf={() => setListe(true)} />
          : <Hinweis Icon={Info} farbe="var(--text2)" titel="Beim Übertragen angepasst" knopf="Ansehen" onKnopf={() => setListe(true)} />)}
        {update && <Hinweis Icon={RefreshCw} farbe="var(--text2)" titel="Neue Version bereit"
          text="Einmal neu laden, dann ist sie aktiv." knopf="Neu laden" onKnopf={pwa.updateAnwenden} />}
        {installieren && <Hinweis Icon={Download} farbe="var(--text2)" titel="Polaris installieren"
          text="Auf den Startbildschirm, funktioniert auch offline." knopf="Installieren" onKnopf={pwa.installieren} />}
      </div>}
      {liste && (
        <Blatt titel="Beim Übertragen" onSchliessen={() => setListe(false)}>
          <div style={{ padding:"0 16px", display:"flex", flexDirection:"column", gap:12 }}>
            {meldungen.length === 0 && <div style={{ color:"var(--text2)", fontSize:14, padding:"8px 0" }}>Alles erledigt.</div>}
            {meldungen.map(f => (
              <div key={f.nr} style={{ border:"1px solid var(--border)", borderRadius:12, padding:"12px 12px 12px 16px", display:"flex", gap:12, alignItems:"center" }}>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontSize:14, fontWeight:500, color:"var(--text)" }}>{f.titel}</div>
                  <div style={{ fontSize:14, lineHeight:"20px", color: f.art === "hinweis" ? "var(--text2)" : "var(--red)" }}>{f.meldung}</div>
                  <div style={{ fontSize:12, lineHeight:"16px", color:"var(--muted)", marginTop:2 }}>Erfasst {zeit(f.op?.ts || f.ts)}</div>
                </div>
                <button className="tipp" onClick={() => offline?.fehlerVerwerfen(f.nr)}
                  style={{ height:44, padding:"0 16px", background:"var(--surface)", color:"var(--text)", border:"1px solid var(--border2)",
                    borderRadius:8, cursor:"pointer", fontFamily:"inherit", fontSize:14, fontWeight:500, flexShrink:0 }}>
                  {f.art === "hinweis" ? "OK" : "Verwerfen"}
                </button>
              </div>
            ))}
            {fehler.length > 0 && (
              <div style={{ fontSize:14, lineHeight:"20px", color:"var(--text2)" }}>
                Abgelehnte Einträge sind nicht beim Server angekommen. Bitte bei Bedarf neu erfassen oder im Büro nachtragen.
              </div>
            )}
          </div>
        </Blatt>
      )}
    </>
  );
}
