export function Label({ children }) {
  return <div className="feld-label" style={{ color: "var(--muted)", fontSize:12, marginBottom:8, fontWeight: 600 }}>{children}</div>;
}

export function inputStyle() {
  return { width:"100%", background: "var(--surface)", color: "var(--text)",
    border:`1.5px solid ${'var(--border2)'}`,
    padding:"12px 16px", fontSize:16, boxSizing:"border-box", marginTop:4 };
}
