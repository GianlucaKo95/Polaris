// Bildmarke von Polaris: der Nordpfeil, wie er auf jedem Lageplan steht.
// Kreis, darin ein Pfeil nach Norden, links gefüllt, rechts als Kontur.
// Polaris ist der Nordstern, der Pfeil zeigt dorthin. Dazu das Wort in der
// Oberflächenschrift. Dieselbe Form liegt als SVG-Text für Drucke und als
// App-Symbol vor (MARKE unten, scripts/app-symbol.py).
export const MARKE = {
  ring: { cx: 12, cy: 12, r: 8.75 },
  voll: "12,5.5 7.6,17 12,14.25",
  kontur: "12,5.5 16.4,17 12,14.25",
};

export function PolarisZeichen({ groesse = 24, linie = "var(--text)", pfeil = "var(--akzent)" }) {
  const { ring, voll, kontur } = MARKE;
  return (
    <svg width={groesse} height={groesse} viewBox="0 0 24 24" aria-hidden="true" style={{ flexShrink: 0, display: "block" }}>
      <circle {...ring} fill="none" stroke={linie} strokeWidth="1.5" />
      <polygon points={voll} fill={pfeil} stroke={pfeil} strokeWidth="1.1" strokeLinejoin="miter" />
      <polygon points={kontur} fill="none" stroke={pfeil} strokeWidth="1.1" strokeLinejoin="miter" />
    </svg>
  );
}

export function PolarisMarke({ groesse = 24, wort = true, wortGroesse = 16 }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: Math.round(groesse / 3) }} aria-label={wort ? undefined : "Polaris"}>
      <PolarisZeichen groesse={groesse} />
      {wort && <span style={{ fontWeight: 600, fontSize: wortGroesse, lineHeight: 1, color: "var(--text)" }}>Polaris</span>}
    </span>
  );
}

// Für HTML-Drucke (Bautagebuch, Abschluss, Export): Zeichen plus Wort als Text
export function polarisMarkeHtml(groesse = 18, linie = "#16181D", akzent = "#C2410C") {
  const { ring, voll, kontur } = MARKE;
  return `<span style="display:inline-flex;align-items:center;gap:6px;vertical-align:middle">`
    + `<svg width="${groesse}" height="${groesse}" viewBox="0 0 24 24"><circle cx="${ring.cx}" cy="${ring.cy}" r="${ring.r}" fill="none" stroke="${linie}" stroke-width="1.5"/>`
    + `<polygon points="${voll}" fill="${akzent}" stroke="${akzent}" stroke-width="1.1" stroke-linejoin="miter"/><polygon points="${kontur}" fill="none" stroke="${akzent}" stroke-width="1.1" stroke-linejoin="miter"/></svg>`
    + `<span>Polaris</span></span>`;
}
