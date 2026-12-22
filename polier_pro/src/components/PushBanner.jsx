import { Bell } from "lucide-react";
import { PUSH_VAPID_PUBLIC } from "../lib/push.js";
import { istNativ } from "../lib/plattform.js";
import { useIstDesktop } from "../hooks/useIstDesktop.js";

export function PushBanner({ erlaubt, berechtigung }) {
  const istDesktop = useIstDesktop();
  // In der installierten App fragt „Aktivieren“ das System nach der
  // Erlaubnis für native Mitteilungen (APNs/FCM, siehe lib/nativPush.js)
  if (erlaubt) return null;
  const nativ = istNativ();
  return (
    <div style={{ background:"var(--surface)", border:"1px solid var(--border)", borderRadius:12, padding:"12px 16px", marginBottom:16,
      display:"flex", alignItems:"center", gap:12 }}>
      <Bell size={16} strokeWidth={1.5} style={{ color:"var(--text2)", flexShrink:0 }} />
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ color:"var(--text)" }}>Erinnerungen aktivieren</div>
        <div style={{ color:"var(--text2)", fontSize: istDesktop ? 13 : 14 }}>
          Wetterwarnung, Verzug und Tagesbericht{!nativ && !PUSH_VAPID_PUBLIC && ", solange Polaris geöffnet ist"}
        </div>
      </div>
      <button onClick={berechtigung} className="desk-nav"
        style={{ height: istDesktop ? 32 : 44, padding:"0 16px", background:"var(--surface)", color:"var(--text)", border:"1px solid var(--border2)",
          borderRadius:8, cursor:"pointer", fontFamily:"inherit", fontSize:14 }}>Aktivieren</button>
    </div>
  );
}
