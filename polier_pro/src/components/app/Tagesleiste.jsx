// Erkennungszeichen der App: der Arbeitstag von 6 bis 18 Uhr als Leiste,
// gestempelte Zeit als Blöcke, der orange Jetzt-Strich als einzige Farbe.
const START = 6, ENDE = 18;

function prozent(datum) {
  const d = new Date(datum);
  const stunden = d.getHours() + d.getMinutes() / 60;
  return Math.min(100, Math.max(0, (stunden - START) / (ENDE - START) * 100));
}

// bloecke: [{ von, bis }] als Datum oder ISO-Text
export function Tagesleiste({ bloecke = [], jetzt = new Date() }) {
  const jetztPct = prozent(jetzt);
  const jetztSichtbar = jetzt.getHours() >= START && jetzt.getHours() < ENDE;
  const zeit = jetzt.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  return (
    <div>
      <div style={{ position: "relative", height: 40 }} role="img"
        aria-label={`Arbeitstag von 6 bis 18 Uhr, ${bloecke.length ? "gestempelte Zeit eingezeichnet" : "noch nichts gestempelt"}, jetzt ${zeit}`}>
        <div style={{ position: "absolute", left: 0, right: 0, top: 16, height: 8, borderRadius: 4, background: "var(--surface2)" }} />
        {bloecke.map((b, i) => {
          const l = prozent(b.von), r = prozent(b.bis);
          if (r <= l) return null;
          return <div key={i} style={{ position: "absolute", left: `${l}%`, width: `${r - l}%`, top: 16, height: 8,
            borderRadius: 4, background: "var(--text)" }} />;
        })}
        {jetztSichtbar && <>
          <div style={{ position: "absolute", left: `${jetztPct}%`, top: 8, width: 2, height: 24, marginLeft: -1,
            borderRadius: 1, background: "var(--akzent)" }} />
          <div className="num" style={{ position: "absolute", left: `${jetztPct}%`, top: -8,
            transform: `translateX(${jetztPct < 8 ? "0" : jetztPct > 92 ? "-100%" : "-50%"})`,
            fontSize: 12, fontWeight: 500, color: "var(--ydark)" }}>{zeit}</div>
        </>}
      </div>
      <div className="num" aria-hidden="true" style={{ display: "flex", justifyContent: "space-between", fontSize: 12,
        color: "var(--muted)", marginTop: -4 }}>
        {["6", "9", "12", "15", "18 Uhr"].map(h => <span key={h}>{h}</span>)}
      </div>
    </div>
  );
}
