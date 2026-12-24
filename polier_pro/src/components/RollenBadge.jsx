import { ROLLEN } from "../config/konstanten.js";

export function RollenBadge({ rolle }) {
  const r = ROLLEN[rolle];
  if (!r) return null;
  return (
    <div style={{ background:"var(--surface2)", color:"var(--text2)",
      border:"1px solid var(--border)",
      padding:"4px 12px", fontSize:12, fontWeight: 600,
      display:"flex", alignItems:"center", gap:4 }}>
      <span>{r.icon}</span>
      <span>{r.label}</span>
    </div>
  );
}
