import { WifiOff, RefreshCw, Download } from "lucide-react";
import { istNativ } from "../lib/plattform.js";

// Hinweise über der Leiste unten: offline, Update bereit, installieren.
// In der installierten App entfallen Update und Installieren (das läuft
// über TestFlight, den App Store bzw. eine neue APK).
function Hinweis({ Icon, farbe, titel, text, knopf, onKnopf }) {
  return (
    <div role="status" style={{ background:"var(--surface)", border:"1px solid var(--border2)", borderRadius:12, padding:"12px 12px 12px 16px",
      display:"flex", alignItems:"center", gap:12, boxShadow:"0 4px 16px rgba(22,24,29,0.12)" }}>
      <Icon size={20} strokeWidth={1.5} color={farbe} style={{ flexShrink:0 }} />
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ color:"var(--text)", fontSize:14, fontWeight:500 }}>{titel}</div>
        <div style={{ color:"var(--text2)", fontSize:14, lineHeight:"20px" }}>{text}</div>
      </div>
      {knopf && (
        <button className="tipp" onClick={onKnopf}
          style={{ height:44, padding:"0 16px", background:"var(--text)", color:"var(--surface)", border:"none",
            borderRadius:8, cursor:"pointer", fontFamily:"inherit", fontSize:14, fontWeight:500, flexShrink:0 }}>{knopf}</button>
      )}
    </div>
  );
}

export function PWABanner({ pwa }) {
  const nativ = istNativ();
  const update = pwa.updateVerfügbar && !nativ;
  const installieren = pwa.installierbar && !pwa.installiert && !nativ;
  if (!pwa.offline && !update && !installieren) return null;
  return (
    <div style={{ position:"fixed", bottom:"calc(88px + env(safe-area-inset-bottom, 0px))", left:16, right:16, zIndex:999,
      display:"flex", flexDirection:"column", gap:8 }}>
      {pwa.offline && <Hinweis Icon={WifiOff} farbe="var(--red)" titel="Offline"
        text="Was du jetzt erfasst, wird gespeichert und übertragen, sobald wieder Netz da ist." />}
      {update && <Hinweis Icon={RefreshCw} farbe="var(--text2)" titel="Neue Version bereit"
        text="Einmal neu laden, dann ist sie aktiv." knopf="Neu laden" onKnopf={pwa.updateAnwenden} />}
      {installieren && <Hinweis Icon={Download} farbe="var(--text2)" titel="Polaris installieren"
        text="Auf den Startbildschirm, funktioniert auch offline." knopf="Installieren" onKnopf={pwa.installieren} />}
    </div>
  );
}
