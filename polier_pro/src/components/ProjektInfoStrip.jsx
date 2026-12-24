import { User, Pencil } from "lucide-react";
import { PROJEKTTYPEN } from "../config/konstanten.js";

export function ProjektInfoStrip({ projekt, aufgaben = [], onEdit }) {
  if (!projekt) return null;
  const done   = aufgaben.filter(a => a.status === "abgeschlossen").length;
  const total  = aufgaben.length;
  const pct    = total > 0 ? Math.round(done/total*100) : 0;
  return (
    <div style={{ background:"var(--surface2)", borderBottom:"1px solid var(--border)",
      padding:"8px 16px", display:"flex", justifyContent:"space-between",
      alignItems:"center", flexShrink:0 }}>
      <div>
        <div style={{ fontSize:12, fontWeight: 600, color:"var(--muted)" }}>
          {projekt.projektnummer} · {PROJEKTTYPEN[projekt.typ]?.label || projekt.typ}
        </div>
        <div style={{ fontSize:12, color:"var(--text2)", marginTop:1,
          display:"flex", alignItems:"center", gap:4 }}>
          <User size={11} /> {projekt.bauleiter}
        </div>
      </div>
      <div style={{ display:"flex", alignItems:"center", gap:12 }}>
        <div style={{ display:"flex", alignItems:"center", gap:8 }}>
          <div style={{ width:64, height:5, background:"var(--border2)", borderRadius:3, overflow:"hidden" }}>
            <div style={{ height:"100%", width:`${pct}%`, background:projekt.farbe, borderRadius:3,
              transition:"width 0.4s" }} />
          </div>
          <span style={{ fontSize:12, fontWeight: 600, color:"var(--text)" }}>{pct}%</span>
        </div>
        {onEdit && (
          <button onClick={onEdit} title="Baustelle bearbeiten"
            style={{ background:"none", border:"none", color:"var(--muted)",
              cursor:"pointer", display:"flex", padding:4, flexShrink:0 }}>
            <Pencil size={13} />
          </button>
        )}
      </div>
    </div>
  );
}
