// Umschalter monatlich / jährlich vor dem ersten Abo-Abschluss.
// Jährlich = 10 Monatspreise (2 Monate gratis), siehe Stripe-Kennnamen
// polaris_<plan>_jahr in supabase/functions/_shared/preise.ts.
export default function IntervallWahl({ wert, onChange }) {
  const optionen = [
    { k: "monat", label: "Monatlich" },
    { k: "jahr",  label: "Jährlich · 2 Monate gratis" },
  ];
  return (
    <div role="radiogroup" aria-label="Abrechnung"
      style={{ display:"flex", gap:4, padding:4, background:"var(--surface2)",
        border:"1px solid var(--border)", borderRadius:10, marginBottom:10 }}>
      {optionen.map(o => {
        const aktiv = wert === o.k;
        return (
          <button key={o.k} type="button" role="radio" aria-checked={aktiv}
            onClick={() => onChange(o.k)}
            style={{ flex:1, minHeight:36, border:"none", borderRadius:7, cursor:"pointer",
              fontFamily:"inherit", fontSize:12.5, fontWeight:700,
              background: aktiv ? "var(--surface)" : "transparent",
              color: aktiv ? "var(--text)" : "var(--muted)",
              boxShadow: aktiv ? "0 0 0 1px var(--border)" : "none" }}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
