import { ShieldCheck, Ban } from "lucide-react";

// Zeigt GF/Admin den vollständigen Entscheidungs-Nachweis eines online
// über den Kunden-Link angenommenen/abgelehnten Angebots — Name, Zeitpunkt,
// IP, DOC-Hash und (bei Annahme) die tatsächlich gezeichnete Unterschrift.
// Rein darstellend: das Laden übernimmt AngebotEditor.jsx zentral (dieselbe
// nachweis-Zeile wird auch ins reguläre Angebots-PDF eingebettet, siehe
// dort — ein eigener, zweiter PDF-Export hier wäre dieselbe Information
// doppelt und könnte vom "echten" Angebots-PDF abweichen).
export function AngebotNachweis({ angebot, nachweis }) {
  if (!angebot?.entschieden_am || !nachweis) return null;

  const angenommen = nachweis.entscheidung === "angenommen";

  return (
    <div style={{ background:"var(--surface)", border:`1px solid ${angenommen ? "var(--green)" : "var(--red)"}`,
      borderRadius:12, padding:16, marginBottom:16 }}>
      <div style={{ display:"flex", alignItems:"center", gap:8, fontWeight: 600, fontSize:13, marginBottom:12,
        color: angenommen ? "var(--green)" : "var(--red)" }}>
        {angenommen ? <ShieldCheck size={15} /> : <Ban size={15} />}
        Signierter Nachweis
      </div>

      <div style={{ color:"var(--text)", fontSize:13, marginBottom:4 }}>
        <strong>{nachweis.entschieden_name}</strong> hat dieses Angebot {angenommen ? "angenommen" : "abgelehnt"}
      </div>
      <div style={{ color:"var(--muted)", fontSize:12, marginBottom:12 }}>
        {new Date(nachweis.entschieden_am).toLocaleString("de-DE")}
        {nachweis.entschieden_ip && <> · IP {nachweis.entschieden_ip}</>}
      </div>

      {!angenommen && nachweis.ablehnungsgrund && (
        <div style={{ background:"var(--surface2)", border:"1px solid var(--border)", borderRadius:8,
          padding:"8px 12px", marginBottom:12, fontSize:13, color:"var(--text2)", lineHeight:1.4 }}>
          <div style={{ color:"var(--muted)", fontSize:12, fontWeight: 600, marginBottom:4 }}>
            Grund der Ablehnung
          </div>
          {nachweis.ablehnungsgrund}
        </div>
      )}

      {nachweis.entschieden_signatur && (
        <div style={{ background:"#fff", border:"1px solid var(--border)", borderRadius:8,
          padding:8, marginBottom:12, display:"inline-block" }}>
          <img src={nachweis.entschieden_signatur} alt="Unterschrift" style={{ maxWidth:220, maxHeight:70, display:"block" }} />
        </div>
      )}

      <div style={{ fontFamily:"monospace", fontSize:12, color:"var(--muted)", background:"var(--surface2)",
        borderRadius:6, padding:"4px 8px", display:"inline-block", wordBreak:"break-all", marginBottom:12 }}>
        DOC-{nachweis.entschieden_hash}
      </div>

      <div style={{ color:"var(--muted)", fontSize:12 }}>
        Im Angebots-PDF (Button oben) ist diese Unterschrift bereits mit enthalten.
      </div>
    </div>
  );
}
