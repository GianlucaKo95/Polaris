// Bildmarke von Polaris: ein Zirkel, dessen Griff der Polarstern ist. Der Ring
// ist der Kreis, den er zieht; Nadel und Mine stehen auf dem Ring. Polaris ist
// der Nordstern, der Zirkel steht für Plan und Bau. Dieselbe Form liegt als
// SVG-Text für Drucke und als App-Symbol vor (MARKE unten, scripts/app-symbol.py).
export const MARKE = {
  ring: "M15.2 3.9 A8.75 8.75 0 1 1 8.8 3.9",
  stern: "12.00,-0.50 12.50,2.90 14.34,3.40 12.50,3.90 12.00,7.30 11.50,3.90 9.66,3.40 11.50,2.90",
  stiel: "M12 6.4 V8.6",
  gelenk: { cx: 12, cy: 9.6, r: 1.35 },
  schenkel: "M11.4 10.8 L7.3 17.3 M12.6 10.8 L16.7 17.3",
  nadel: "M7.3 17.3 L6.4 18.75",
  mine: "16.15,17.05 17.45,17.75 17.6,18.85",
};

function teile(linie, akzent) {
  const m = MARKE;
  return {
    ring: { d: m.ring, fill: "none", stroke: linie, strokeWidth: 1.5 },
    stern: { points: m.stern, fill: akzent },
    stiel: { d: m.stiel, stroke: akzent, strokeWidth: 1.4 },
    gelenk: { ...m.gelenk, fill: akzent },
    schenkel: { d: m.schenkel, fill: "none", stroke: akzent, strokeWidth: 1.7 },
    nadel: { d: m.nadel, stroke: linie, strokeWidth: 1 },
    mine: { points: m.mine, fill: linie },
  };
}

export function PolarisZeichen({ groesse = 24, linie = "var(--text)", akzent = "var(--akzent)" }) {
  const t = teile(linie, akzent);
  return (
    <svg width={groesse} height={groesse} viewBox="0 0 24 24" aria-hidden="true" style={{ flexShrink: 0, display: "block" }}>
      <path {...t.ring} /><polygon {...t.stern} /><path {...t.stiel} /><circle {...t.gelenk} />
      <path {...t.schenkel} /><path {...t.nadel} /><polygon {...t.mine} />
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

export function zeichenSvg(linie = "#16181D", akzent = "#C2410C") {
  const m = MARKE;
  return `<path d="${m.ring}" fill="none" stroke="${linie}" stroke-width="1.5"/><polygon points="${m.stern}" fill="${akzent}"/>`
    + `<path d="${m.stiel}" stroke="${akzent}" stroke-width="1.4"/><circle cx="12" cy="9.6" r="1.35" fill="${akzent}"/>`
    + `<path d="${m.schenkel}" fill="none" stroke="${akzent}" stroke-width="1.7"/><path d="${m.nadel}" stroke="${linie}" stroke-width="1"/>`
    + `<polygon points="${m.mine}" fill="${linie}"/>`;
}

// Für HTML-Drucke (Bautagebuch, Abschluss, Export): Zeichen plus Wort als Text
export function polarisMarkeHtml(groesse = 18, linie = "#16181D", akzent = "#C2410C") {
  return `<span style="display:inline-flex;align-items:center;gap:6px;vertical-align:middle">`
    + `<svg width="${groesse}" height="${groesse}" viewBox="0 0 24 24">${zeichenSvg(linie, akzent)}</svg><span>Polaris</span></span>`;
}
