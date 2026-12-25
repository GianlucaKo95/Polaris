// Erkennungszeichen der App: der Arbeitstag von 6 bis 18 Uhr als Leiste,
// gestempelte Zeit als Blöcke auf einer Bemaßungskette, der orange Jetzt-Strich als einzige Farbe.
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
      <div style={{ position: "relative", height: 44 }} role="img"
        aria-label={`Arbeitstag von 6 bis 18 Uhr, ${bloecke.length ? "gestempelte Zeit eingezeichnet" : "noch nichts gestempelt"}, jetzt ${zeit}`}>
        {/* Bemaßungskette: Grundlinie mit Strich je Stunde, lange Striche alle drei Stunden */}
        <div style={{ position: "absolute", left: 0, right: 0, top: 32, height: 1, background: "var(--border2)" }} />
        {Array.from({ length: ENDE - START + 1 }, (_, i) => (
          <div key={i} style={{ position: "absolute", left: `${i / (ENDE - START) * 100}%`, top: i % 3 ? 28 : 24, width: 1, height: i % 3 ? 5 : 9,
            marginLeft: i === ENDE - START ? -1 : 0, background: i % 3 ? "var(--border2)" : "var(--muted)" }} />
        ))}
        {bloecke.map((b, i) => {
          const l = prozent(b.von), r = prozent(b.bis);
          if (r <= l) return null;
          return <div key={i} style={{ position: "absolute", left: `${l}%`, width: `${r - l}%`, top: 16, height: 12,
            borderRadius: 2, background: "var(--text)" }} />;
        })}
        {jetztSichtbar && <>
          <div style={{ position: "absolute", left: `${jetztPct}%`, top: 12, width: 2, height: 24, marginLeft: -1,
            borderRadius: 1, background: "var(--akzent)" }} />
          <div className="num" style={{ position: "absolute", left: `${jetztPct}%`, top: -8,
            transform: `translateX(${jetztPct < 8 ? "0" : jetztPct > 92 ? "-100%" : "-50%"})`,
            fontSize: 12, fontWeight: 500, color: "var(--ydark)" }}>{zeit}</div>
        </>}
      </div>
      <div className="num" aria-hidden="true" style={{ display: "flex", justifyContent: "space-between", fontSize: 12,
        color: "var(--muted)", marginTop: 0 }}>
        {["6", "9", "12", "15", "18 Uhr"].map(h => <span key={h}>{h}</span>)}
      </div>
    </div>
  );
}
