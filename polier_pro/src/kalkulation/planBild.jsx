// Gemeinsame Bausteine für Plan-Dialoge (Planabschnitte, LV aus Plan):
// PDF laden und in Meter umrechnen, Plan als Bild mit SVG-Überlagerung,
// Darstellung der Erkennung des Plan-Assistenten.

import { achsenAusBlasen, rasterAusAchsen } from "../lib/kalk/planAbschnitt.js";

const PT_IN_M = 25.4 / 72 / 1000;

// PDF lesen: Geometrie in Metern (m), Achsen, gerendertes Bild.
export async function planAusPdf(datei, { massstabAlt } = {}) {
  const { pdfPlanLesen, pdfSeiteRendern, pdfObjekteInMeter } = await import("../lib/pdfPlan.js");
  const geo = await pdfPlanLesen(datei);
  const ms = geo.massstab || massstabAlt;
  if (!ms) throw new Error("Kein Maßstab im Plan gefunden (z. B. „M 1:50“ im Schriftfeld).");
  const m = pdfObjekteInMeter(geo, ms);
  const { achsen, einzeln } = achsenAusBlasen(m);
  const ohneAchsen = rasterAusAchsen(achsen).fehler.length > 0;
  const r = await pdfSeiteRendern(datei, 1, 4000);
  const punkte = [];
  for (const l of m.linien) punkte.push(l.p1, l.p2);
  return {
    m, achsen, einzeln, ohneAchsen,
    bild: { ...r, f: PT_IN_M * ms, punkte, datei: datei.name, massstab: ms, achsen: ohneAchsen ? [] : achsen, plan: { texte: m.texte, umrisse: m.umrisse } },
  };
}

// Meter → Bildpunkte (PDF-Punkte über die Viewport-Matrix) und zurück
export const zuPxFuer = bild => p => { const t = bild.transform, x = p.x / bild.f, y = p.y / bild.f; return [t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5]]; };
export const ausPxFuer = bild => (px, py) => {
  const t = bild.transform, det = t[0] * t[3] - t[1] * t[2];
  const x = (t[3] * (px - t[4]) - t[2] * (py - t[5])) / det, y = (-t[1] * (px - t[4]) + t[0] * (py - t[5])) / det;
  return { x: x * bild.f, y: y * bild.f };
};

// Suchbereich um das Achsraster (±3 m), sonst undefined
export function bereichAusAchsen(achsen) {
  const xs = (achsen || []).flatMap(a => [a.p1.x, a.p2.x]), ys = (achsen || []).flatMap(a => [a.p1.y, a.p2.y]);
  if (!xs.length) return undefined;
  return [{ x: Math.min(...xs) - 3, y: Math.min(...ys) - 3 }, { x: Math.max(...xs) + 3, y: Math.min(...ys) - 3 },
    { x: Math.max(...xs) + 3, y: Math.max(...ys) + 3 }, { x: Math.min(...xs) - 3, y: Math.max(...ys) + 3 }];
}

// Ausschnitt (viewBox) um Punkte in Metern, Rand anteilig; ohne Punkte das ganze Blatt
export function ausschnittUm(bild, punkte, rand = 0.08) {
  if (!punkte?.length) return [0, 0, bild.breite, bild.hoehe];
  const z = zuPxFuer(bild), px = punkte.map(z);
  const xs = px.map(p => p[0]), ys = px.map(p => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const r = Math.max(x1 - x0, y1 - y0) * rand;
  return [x0 - r, y0 - r, x1 - x0 + 2 * r, y1 - y0 + 2 * r];
}

// Plan als SVG mit Bild; Kinder bekommen zuPx. Klick liefert Meter.
export function PlanSvg({ bild, ausschnitt, hoehe = "46vh", zoom = 1, onKlick, cursor = "default", label = "Plan", children }) {
  const zuPx = zuPxFuer(bild), ausPx = ausPxFuer(bild);
  const v = ausschnitt || [0, 0, bild.breite, bild.hoehe];
  const klick = e => {
    if (!onKlick) return;
    const svg = e.currentTarget, pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const q = pt.matrixTransform(svg.getScreenCTM().inverse());
    onKlick(ausPx(q.x, q.y), q);
  };
  return (
    <div style={{ flex: "none", border: "1px solid var(--border)", borderRadius: 8, overflow: "auto", height: hoehe, background: "#fff" }}>
      <svg viewBox={v.join(" ")} onClick={klick} aria-label={label}
        style={{ display: "block", ...(zoom === 1 ? { width: "100%", height: "100%" } : { width: `${zoom * 100}%`, height: "auto" }), cursor }}>
        <clipPath id={`aus-${label.replace(/\W/g, "")}`}><rect x={v[0]} y={v[1]} width={v[2]} height={v[3]} /></clipPath>
        <image href={bild.url} x={0} y={0} width={bild.breite} height={bild.hoehe} clipPath={`url(#aus-${label.replace(/\W/g, "")})`} />
        {children?.(zuPx)}
      </svg>
    </div>
  );
}

// Ergebnis des Plan-Assistenten zeichnen (alle Profile)
export function ErkennungOverlay({ e, zuPx }) {
  if (!e || e.fehler) return null;
  const pts = p => p.map(q => zuPx(q).join(",")).join(" ");
  const linie = (a, b, farbe, breite, key) => { const [x1, y1] = zuPx(a), [x2, y2] = zuPx(b); return <line key={key} x1={x1} y1={y1} x2={x2} y2={y2} stroke={farbe} strokeWidth={breite} />; };
  const punkt = (p, farbe, key) => { const [x, y] = zuPx(p); return <circle key={key} cx={x} cy={y} r={12} fill={farbe} opacity={0.8} />; };
  return <>
    {e.aussen && <polygon points={pts(e.aussen.punkte)} fill="none" stroke="#7c3aed" strokeWidth={4} />}
    <polygon points={pts(e.innen.punkte)} fill="rgba(22,163,74,0.14)" stroke="#16a34a" strokeWidth={5} />
    {e.feld && <polygon points={pts(e.feld)} fill="none" stroke="#16a34a" strokeWidth={3} strokeDasharray="14 8" />}
    {e.kanten?.filter(k => k.typ === "ortgang").map((k, i) => linie(k.a, k.b, "#0891b2", 8, `o${i}`))}
    {e.dachlinien?.map((d, i) => linie(d.p1, d.p2, { first: "#ea580c", grat: "#7c3aed", kehle: "#2563eb" }[d.typ], 7, `d${i}`))}
    {e.stellplaetze?.markierung.map(([a, b], i) => linie(a, b, "#ea580c", 5, `m${i}`))}
    {e.stellplaetze?.plaetze.map((s, i) => punkt(s.c, "#ea580c", `s${i}`))}
    {e.oeffnungen?.map((o, i) => <polygon key={`f${i}`} points={pts(o.punkte)} fill="rgba(220,38,38,0.2)" stroke="#dc2626" strokeWidth={4} />)}
    {e.mengen.filter(m => m.id.startsWith("df_") || m.id === "ablaeufe").flatMap(m => m.bezug.teile[0].punkte.map((p, i) => punkt(p, "#2563eb", m.id + i)))}
  </>;
}
