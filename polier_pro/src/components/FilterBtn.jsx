// Filter-Chip: aktiv dunkel gefüllt, sonst leise Kontur (40 px hoch)
export function FilterBtn({ active, onClick, children }) {
  return (
    <button onClick={onClick} aria-pressed={active} className="tipp"
      style={{ background: active ? "var(--text)" : "var(--surface)",
        color: active ? "var(--surface)" : "var(--text2)",
        border:`1px solid ${active ? "var(--text)" : "var(--border2)"}`, borderRadius:20,
        minHeight:40, padding:"0 16px", cursor:"pointer", fontFamily:"inherit",
        fontSize:14, fontWeight: active ? 500 : 400, whiteSpace:"nowrap", flexShrink:0 }}>
      {children}
    </button>
  );
}
