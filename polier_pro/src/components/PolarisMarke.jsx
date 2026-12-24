// Bildmarke von Polaris: eine Achsblase wie in Bauplänen (Kreis mit
// Achsbezeichnung am Ende einer Achslinie, die waagerecht nach rechts läuft), hier mit „P“. Dazu das Wort in der
// Oberflächenschrift. Dieselbe Form liegt als SVG-Text für Drucke und als
// App-Symbol vor (MARKE_PFADE unten, scripts/app-symbol.py).
export const MARKE_PFADE = {
  ring: { cx: 10, cy: 12, r: 8.25 },
  achse: "M18.25 12 H24",
  buchstabe: "M7.75 16.5 V7.75 H10.6 A2.4 2.4 0 0 1 10.6 12.55 H7.75",
};

export function PolarisZeichen({ groesse = 24, linie = "var(--text)", buchstabe = "var(--akzent)" }) {
  const { ring, achse, buchstabe: p } = MARKE_PFADE;
  return (
    <svg width={groesse} height={groesse} viewBox="0 0 24 24" aria-hidden="true" style={{ flexShrink: 0, display: "block" }}>
      <circle {...ring} fill="none" stroke={linie} strokeWidth="1.5" />
      <path d={achse} stroke={linie} strokeWidth="1.5" />
      <path d={p} fill="none" stroke={buchstabe} strokeWidth="1.75" strokeLinejoin="round" />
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
  const { ring, achse, buchstabe } = MARKE_PFADE;
  return `<span style="display:inline-flex;align-items:center;gap:6px;vertical-align:middle">`
    + `<svg width="${groesse}" height="${groesse}" viewBox="0 0 24 24"><circle cx="${ring.cx}" cy="${ring.cy}" r="${ring.r}" fill="none" stroke="${linie}" stroke-width="1.5"/>`
    + `<path d="${achse}" stroke="${linie}" stroke-width="1.5"/><path d="${buchstabe}" fill="none" stroke="${akzent}" stroke-width="1.75" stroke-linejoin="round"/></svg>`
    + `<span>Polaris</span></span>`;
}
