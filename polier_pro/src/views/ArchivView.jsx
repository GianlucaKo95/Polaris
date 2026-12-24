import { useState, useEffect } from "react";
import { Archive, MapPin, Hash } from "lucide-react";
import { sbArchivListe } from "../lib/supabase.js";

// Zeigt abgeschlossene (archivierte) Baustellen der Firma — Klick auf eine
// öffnet sie wie gewohnt (setAktivId), aber direkt im Abschluss-Tab, da die
// übrigen Tabs (Aufgaben, Kosten, ...) für eine bereits archivierte
// Baustelle keinen Bearbeitungs-Sinn mehr ergeben, siehe App.jsx.
export function ArchivView({ firmaId, session, onOeffnen }) {
  const [projekte, setProjekte] = useState([]);
  const [laedt,    setLaedt]    = useState(true);
  const [fehler,   setFehler]   = useState("");

  useEffect(() => { laden(); }, [firmaId]);

  async function laden() {
    if (!firmaId) return;
    setLaedt(true); setFehler("");
    const daten = await sbArchivListe(firmaId, session);
    setProjekte(daten);
    setLaedt(false);
  }

  if (laedt) {
    return <div style={{ textAlign:"center", color:"var(--muted)", padding:20, fontSize:13 }}>Laden…</div>;
  }

  if (fehler) {
    return (
      <div style={{ background:"var(--rbg)", color:"var(--red)", borderRadius:10,
        padding:"8px 16px", fontSize:12 }}>{fehler}</div>
    );
  }

  if (projekte.length === 0) {
    return (
      <div style={{ textAlign:"center", padding:"28px 20px", color:"var(--muted)", fontSize:14 }}>
        <Archive size={44} style={{ marginBottom:12, opacity:0.5 }} />
        <div style={{ fontWeight: 600, color:"var(--text)", marginBottom:8 }}>
          Noch keine abgeschlossenen Baustellen
        </div>
        <div>Abgeschlossene Baustellen samt Abschlussakte erscheinen hier.</div>
      </div>
    );
  }

  // Desktop: Tabelle wie die laufenden Baustellen; die Dokumentkennung der
  // Abschlussakte gekürzt in einer Zeile, ganz im Tooltip
  if (document.documentElement.dataset.layout === "desktop") {
    const spalten = "minmax(0, 1fr) 280px 112px 160px";
    return (
      <div className="listen-gruppe">
        <div aria-hidden="true" style={{ display:"grid", gridTemplateColumns:spalten, gap:16, fontSize:13, color:"var(--text2)" }}>
          <span>Baustelle</span><span>Ort</span><span>Abgeschlossen</span><span>Abschlussakte</span>
        </div>
        {projekte.map(p => (
          <div key={p.id} onClick={() => onOeffnen(p.id)} role="button" tabIndex={0} onKeyDown={e => { if (e.key === "Enter") onOeffnen(p.id); }}
            style={{ display:"grid", gridTemplateColumns:spalten, gap:16, alignItems:"center", cursor:"pointer" }}>
            <span style={{ overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{p.name}</span>
            <span style={{ color:"var(--text2)", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>
              {[p.adresse, [p.plz, p.ort].filter(Boolean).join(" ")].filter(Boolean).join(", ") || "–"}
            </span>
            <span className="num" style={{ fontFamily:"var(--font-zahl)", fontSize:13, color:"var(--text2)" }}>
              {p.abschluss_datum ? new Date(p.abschluss_datum).toLocaleDateString("de-DE", { day:"2-digit", month:"2-digit", year:"numeric" }) : "–"}
            </span>
            <span className="num" title={p.abschluss_dokument_id ? `Dokument-ID ${p.abschluss_dokument_id}` : undefined}
              style={{ fontFamily:"var(--font-zahl)", fontSize:13, color:"var(--muted)", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>
              {p.abschluss_dokument_id ? `${String(p.abschluss_dokument_id).slice(0, 12)}…` : "–"}
            </span>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div>
      <div style={{ color:"var(--text)", fontWeight: 600, fontSize:13, marginBottom:8 }}>
        Abgeschlossene Baustellen
      </div>
      {projekte.map(p => (
        <div key={p.id} onClick={() => onOeffnen(p.id)}
          style={{ background:"var(--surface)", border:"1px solid var(--border)",
            marginBottom:8, cursor:"pointer", padding:"12px 16px" }}>
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start" }}>
            <div style={{ minWidth:0 }}>
              <div style={{ color:"var(--text)", fontWeight: 600, fontSize:16 }}>{p.name}</div>
              <div style={{ display:"flex", alignItems:"center", gap:4, color:"var(--muted)",
                fontSize:12, marginTop:4 }}>
                <MapPin size={12} />
                {[p.adresse, [p.plz, p.ort].filter(Boolean).join(" ")].filter(Boolean).join(", ")}
              </div>
            </div>
            <div style={{ textAlign:"right", flexShrink:0, maxWidth:120 }}>
              <div style={{ color:"var(--muted)", fontSize:12 }}>
                {p.abschluss_datum ? new Date(p.abschluss_datum).toLocaleDateString("de-DE") : "—"}
              </div>
              {p.abschluss_dokument_id && (
                <div style={{ color:"var(--muted)", fontSize:12, fontFamily:"monospace",
                  display:"flex", alignItems:"center", gap:4, justifyContent:"flex-end", marginTop:2,
                  wordBreak:"break-all" }}>
                  <Hash size={9} style={{ flexShrink:0 }} />{p.abschluss_dokument_id}
                </div>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
