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

// DXF: echte Längen, kein Maßstab. Hintergrundbild wird aus den Linien gezeichnet;
// f = 1, weil die Objekte schon in Metern vorliegen.
export async function planAusDxf(datei, opt) {
  const { dxfPlanObjekte } = await import("../lib/dxf.js");
  const m = dxfPlanObjekte(await datei.text());
  if (!m.linien.length) throw new Error("In der DXF-Datei wurden keine Linien gefunden.");
  return planAusObjekten(m, datei.name, opt);
}

// DWG: Umwandlung auf dem Server (Add-on-Container, /api/dwg), weil die
// DWG-Bibliothek nicht im Browser-Code ausgeliefert werden darf.
let planSitzung = null;
export const setzePlanSitzung = s => { planSitzung = s || null; };
export async function planAusDwg(datei, opt) {
  if (datei.size > 60 * 1024 * 1024) throw new Error("Die DWG-Datei ist größer als 60 MB.");
  let r;
  try {
    r = await fetch("/api/dwg", { method: "POST", body: datei, headers: { "content-type": "application/octet-stream", ...(planSitzung?.access_token ? { authorization: `Bearer ${planSitzung.access_token}` } : {}) } });
  } catch {
    throw new Error("Der DWG-Dienst ist nicht erreichbar. Bitte den Plan als DXF oder PDF laden.");
  }
  const daten = await r.json().catch(() => null);
  if (!r.ok || !daten?.linien) throw new Error(daten?.fehler || (r.status === 404 ? "DWG-Umwandlung gibt es nur in der Web-Version von Polaris. Bitte den Plan als DXF oder PDF laden." : "Die DWG-Datei ließ sich nicht lesen. Bitte als DXF oder PDF laden."));
  if (!daten.linien.length) throw new Error("In der DWG-Datei wurden keine Linien gefunden.");
  return planAusObjekten(daten, datei.name, opt);
}

function planAusObjekten(m, name, { maxPx = 3000 } = {}) {
  const { achsen, einzeln } = achsenAusBlasen(m);
  const ohneAchsen = rasterAusAchsen(achsen).fehler.length > 0;
  const xs = m.linien.flatMap(l => [l.p1.x, l.p2.x]), ys = m.linien.flatMap(l => [l.p1.y, l.p2.y]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const rand = Math.max(x1 - x0, y1 - y0) * 0.02;
  const s = maxPx / Math.max(x1 - x0 + 2 * rand, y1 - y0 + 2 * rand);
  const transform = [s, 0, 0, -s, -(x0 - rand) * s, (y1 + rand) * s];
  const breite = Math.round((x1 - x0 + 2 * rand) * s), hoehe = Math.round((y1 - y0 + 2 * rand) * s);
  const canvas = document.createElement("canvas");
  canvas.width = breite; canvas.height = hoehe;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, breite, hoehe);
  ctx.strokeStyle = "var(--text)"; ctx.lineWidth = 1; ctx.beginPath();
  const px = p => [transform[0] * p.x + transform[4], transform[3] * p.y + transform[5]];
  for (const l of m.linien) { const [a, b] = px(l.p1), [c, d] = px(l.p2); ctx.moveTo(a, b); ctx.lineTo(c, d); }
  ctx.stroke();
  for (const k of m.kreise) { const [a, b] = px(k); ctx.beginPath(); ctx.arc(a, b, k.r * s, 0, Math.PI * 2); ctx.stroke(); }
  ctx.fillStyle = "var(--text)";
  for (const t of m.texte) { const [a, b] = px(t); ctx.font = `${Math.max(8, (t.h || 0.25) * s)}px sans-serif`; ctx.fillText(t.text, a, b); }
  const punkte = [];
  for (const l of m.linien) punkte.push(l.p1, l.p2);
  return {
    m, achsen, einzeln, ohneAchsen,
    bild: { url: canvas.toDataURL("image/png"), breite, hoehe, renderFaktor: s, transform, f: 1, punkte, datei: name, massstab: null, einheit: m.einheit, format: /\.dwg$/i.test(name) ? "DWG" : "DXF",
      achsen: ohneAchsen ? [] : achsen, plan: { texte: m.texte, umrisse: m.umrisse } },
  };
}

export const istDxf = datei => /\.dxf$/i.test(datei?.name || "");
export const istDwg = datei => /\.dwg$/i.test(datei?.name || "");
export const planAusDatei = (datei, opt) => (istDwg(datei) ? planAusDwg(datei, opt) : istDxf(datei) ? planAusDxf(datei, opt) : planAusPdf(datei, opt));
export const planQuelleText = b => (b?.massstab ? `M 1:${b.massstab}` : b?.einheit ? `${b.format || "DXF"} in ${({ 1: "m", 0.001: "mm", 0.01: "cm" })[b.einheit.faktor] || "Einheiten"}` : b?.format || "DXF");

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
    <polygon points={pts(e.innen.punkte)} fill="rgba(22,163,74,0.14)" stroke="var(--green)" strokeWidth={5} />
    {e.feld && <polygon points={pts(e.feld)} fill="none" stroke="var(--green)" strokeWidth={3} strokeDasharray="14 8" />}
    {e.kanten?.filter(k => k.typ === "ortgang").map((k, i) => linie(k.a, k.b, "#0891b2", 8, `o${i}`))}
    {e.dachlinien?.map((d, i) => linie(d.p1, d.p2, { first: "var(--akzent)", grat: "#7c3aed", kehle: "var(--blue)" }[d.typ], 7, `d${i}`))}
    {e.stellplaetze?.markierung.map(([a, b], i) => linie(a, b, "var(--akzent)", 5, `m${i}`))}
    {e.stellplaetze?.plaetze.map((s, i) => punkt(s.c, "var(--akzent)", `s${i}`))}
    {e.oeffnungen?.map((o, i) => <polygon key={`f${i}`} points={pts(o.punkte)} fill="rgba(220,38,38,0.2)" stroke="var(--red)" strokeWidth={4} />)}
    {e.mengen.filter(m => m.id.startsWith("df_") || m.id === "ablaeufe").flatMap(m => m.bezug.teile[0].punkte.map((p, i) => punkt(p, "var(--blue)", m.id + i)))}
  </>;
}
