// Mengen für "LV aus Modell" (Rohbau, Ausbau, Fassade) aus dem IFC-Modell
// (lib/ifcModell.js). Ergebnis im Format des Plan-Assistenten:
// [{ id, name, menge, einheit, annahme?, meta? }] plus Hinweise.
// Ohne WebAssembly testbar: arbeitet auf { elemente, raeume, geschosse }.

import { materialName } from "./ifcMengen.js";

export const MODELL_PROFILE = [
  { id: "rohbau", name: "Rohbau", hinweis: "Gründung, Wände, Stützen, Decken, Bewehrung" },
  { id: "ausbau", name: "Ausbau", hinweis: "Estrich, Putz, Trockenbau, Fliesen, Böden, Maler, Türen" },
  { id: "fassade", name: "Fassade", hinweis: "WDVS, vorgehängte Fassade, Klinker, Putz, Gerüst" },
];
export const istModellProfil = id => MODELL_PROFILE.some(p => p.id === id);

const r2 = n => Math.round(n * 100) / 100;
const r3 = n => Math.round(n * 1000) / 1000;
const zahl = v => (Number.isFinite(Number(v)) ? Number(v) : null);
const erster = (m, namen) => { for (const n of namen) if (zahl(m?.[n]) != null) return Number(m[n]); return null; };

const FL = ["NetSideArea", "NetArea", "GrossSideArea", "GrossArea", "Area"];
const VOL = ["NetVolume", "GrossVolume", "Volume", "Netto-Volumen", "Volumen"];
const LEN = ["Length", "NetLength", "GrossLength", "Länge"];
export const flaecheVon = e => erster(e.mengen, FL) ?? e.geoMengen?.flaeche ?? 0;
export const volumenVon = e => erster(e.mengen, VOL) ?? e.geoMengen?.volumen ?? 0;
export const laengeVon = e => erster(e.mengen, LEN) ?? e.geoMengen?.laenge ?? e.geo?.laenge ?? 0;
// Wanddicke in cm: Width aus dem Export, sonst Volumen/Fläche, auf übliche Dicken gerastet
const UEBLICH = [10, 11.5, 12, 15, 17.5, 20, 24, 25, 30, 36.5, 42.5, 49];
export const dickeCm = e => {
  const b = erster(e.mengen, ["Width", "Dicke", "Breite"]);
  if (b > 0 && b < 2) return Math.round(b * 200) / 2;
  const f = flaecheVon(e), v = volumenVon(e);
  if (!(f > 0 && v > 0)) return null;
  const d = (v / f) * 100, nah = UEBLICH.find(u => Math.abs(u - d) <= 1);
  return nah ?? Math.round(d * 2) / 2;
};

export const istBeton = m => /stahlbeton|ortbeton|^beton\b|\bbeton\b(?!stein)|\bc\d{2}\/\d{2}|\bstb\b/i.test(m || "") && !/leichtbeton|porenbeton|betonstein/i.test(m || "");
export const istTrockenbau = m => /gips|\bgk\b|\bgkb\b|trockenbau|st[äa]nder|metallst|leichtbauwand|cw-?profil/i.test(m || "");
const NASS = /\bbad\b|bad\b|\bwc\b|dusch|sanit|toilette|waschr|nassr/i;
const WAND = new Set(["Wände"]);

// ── Außenwände ──────────────────────────────────────────────────────────
// IsExternal aus dem Export, sonst Geometrie: Von der Wandmitte quer zur Wand
// nach beiden Seiten schauen. Trifft eine Seite keine andere Wand gleicher
// Höhenlage, ist die Wand eine Außenwand.
function schnittStrahl(p, d, a, b) {
  const ex = b.x - a.x, ey = b.y - a.y, den = d.x * ey - d.y * ex;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((a.x - p.x) * ey - (a.y - p.y) * ex) / den, u = ((a.x - p.x) * d.y - (a.y - p.y) * d.x) / den;
  return t > 0 && u >= 0 && u <= 1 ? t : null;
}
function achse(h) {
  let best = [h[0], h[0]], d = -1;
  for (const a of h) for (const b of h) { const q = (a.x - b.x) ** 2 + (a.y - b.y) ** 2; if (q > d) { d = q; best = [a, b]; } }
  const l = Math.sqrt(d) || 1;
  return { richtung: { x: (best[1].x - best[0].x) / l, y: (best[1].y - best[0].y) / l } };
}
export function aussenwaendeBestimmen(elemente) {
  const waende = elemente.filter(e => WAND.has(e.bauteil) && !istTrockenbau(e.material));
  const extern = new Set();
  const mitAngabe = waende.filter(e => e.eigenschaften && "IsExternal" in e.eigenschaften);
  if (mitAngabe.length >= waende.length * 0.5 && mitAngabe.length) {
    for (const e of mitAngabe) if (e.eigenschaften.IsExternal) extern.add(e.id);
    return { extern, quelle: "export" };
  }
  const mitGeo = waende.filter(e => e.geo?.grundriss?.length >= 3);
  for (const w of mitGeo) {
    const h = w.geo.grundriss;
    const c = { x: h.reduce((s, p) => s + p.x, 0) / h.length, y: h.reduce((s, p) => s + p.y, 0) / h.length };
    const { richtung } = achse(h);
    const n = { x: -richtung.y, y: richtung.x };
    const andere = mitGeo.filter(o => o !== w && o.geo.yMin < w.geo.yMax - 0.2 && w.geo.yMin < o.geo.yMax - 0.2);
    const frei = [1, -1].some(s => {
      const d = { x: n.x * s, y: n.y * s };
      return !andere.some(o => o.geo.grundriss.some((a, i, arr) => { const t = schnittStrahl(c, d, a, arr[(i + 1) % arr.length]); return t != null && t < 60; }));
    });
    if (frei) extern.add(w.id);
  }
  return { extern, quelle: "geometrie" };
}

// ── Rohbau ──────────────────────────────────────────────────────────────
function rohbau({ elemente, geschosse = [] }) {
  const mengen = [], hinweise = [];
  const add = (id, name, menge, einheit, extra = {}) => { if (menge > 0) mengen.push({ id, name, menge: einheit === "m³" || einheit === "t" ? r3(menge) : r2(menge), einheit, ...extra }); };
  const platten = elemente.filter(e => e.bauteil === "Decken/Platten");
  let boden = platten.filter(e => e.predef === "BASESLAB");
  if (!boden.length && platten.some(e => e.geo)) {
    const tief = Math.min(...platten.filter(e => e.geo).map(e => e.geo.yMin));
    boden = platten.filter(e => e.geo && e.geo.yMin < tief + 0.3 && (!geschosse.length || e.geschoss === geschosse[0]));
    if (boden.length) hinweise.push("Bodenplatte nach Lage bestimmt (tiefste Platte im untersten Geschoss).");
  }
  const decken = platten.filter(e => !boden.includes(e));
  const rand = list => list.reduce((s, e) => { const f = flaecheVon(e), v = volumenVon(e); return s + (e.geo && f > 0 && v > 0 ? e.geo.flaecheSenkrecht / (v / f) : 0); }, 0);
  const summe = (list, f) => list.reduce((s, e) => s + f(e), 0);
  add("bodenplatte_flaeche", "Bodenplatte Fläche", summe(boden, flaecheVon), "m²");
  add("bodenplatte_volumen", "Bodenplatte Beton", summe(boden, volumenVon), "m³");
  add("bodenplatte_rand", "Bodenplatte Randschalung", rand(boden), "m");
  add("decke_flaeche", "Decken Fläche", summe(decken, flaecheVon), "m²");
  add("decke_volumen", "Decken Beton", summe(decken, volumenVon), "m³");
  add("decke_rand", "Deckenrand", rand(decken), "m");
  const fund = elemente.filter(e => e.bauteil === "Fundamente");
  add("fundament_volumen", "Fundamente Beton", summe(fund, volumenVon), "m³");
  const st = elemente.filter(e => e.bauteil === "Stützen");
  add("stuetzen_anzahl", "Stützen", st.length, "Stk");
  add("stuetzen_volumen", "Stützen Beton", summe(st, volumenVon), "m³");
  add("stuetzen_schalung", "Stützen Schalung", summe(st, e => e.geo?.flaecheSenkrecht || 0), "m²");
  const tr = elemente.filter(e => e.bauteil === "Unterzüge/Träger");
  add("traeger_volumen", "Unterzüge Beton", summe(tr, volumenVon), "m³");
  add("traeger_schalung", "Unterzüge Schalung", summe(tr, e => (e.geo?.flaecheSenkrecht || 0) + (e.geo?.flaecheOben || 0)), "m²");
  add("treppen_anzahl", "Treppenläufe", elemente.filter(e => e.bauteil === "Treppen" || e.bauteil === "Treppenläufe").length, "Stk");

  // Wände: Beton und Mauerwerk je Dicke (und Material beim Mauerwerk)
  const waende = elemente.filter(e => WAND.has(e.bauteil) && !istTrockenbau(e.material));
  const gruppen = new Map();
  for (const w of waende) {
    const beton = istBeton(w.material), d = dickeCm(w);
    const mat = beton ? "" : materialName(w.material);
    const key = `${beton ? "beton" : "mw"}|${d ?? "?"}|${mat}`;
    const g = gruppen.get(key) || { beton, dicke: d, material: mat, flaeche: 0, volumen: 0, ids: [] };
    g.flaeche += flaecheVon(w); g.volumen += volumenVon(w); g.ids.push(w.id);
    gruppen.set(key, g);
  }
  const mwIds = new Set();
  let i = 0;
  for (const g of [...gruppen.values()].sort((a, b) => Number(b.beton) - Number(a.beton) || (b.dicke || 0) - (a.dicke || 0))) {
    i++;
    const dText = g.dicke ? `d = ${String(g.dicke).replace(".", ",")} cm` : "Dicke unbekannt";
    if (g.beton) {
      add(`wand_beton_${i}_volumen`, `Stahlbetonwand ${dText} Beton`, g.volumen, "m³", { meta: { art: "betonwand", dicke: g.dicke, gruppe: i } });
      add(`wand_beton_${i}_schalung`, `Stahlbetonwand ${dText} Schalung (beidseitig)`, g.flaeche * 2, "m²", { meta: { art: "betonschalung", dicke: g.dicke, gruppe: i } });
    } else {
      g.ids.forEach(id => mwIds.add(id));
      add(`wand_mw_${i}`, `Mauerwerk ${dText}${g.material ? ` (${g.material})` : ""}`, g.flaeche, "m²", { meta: { art: "mauerwerk", dicke: g.dicke, material: g.material, gruppe: i } });
    }
  }
  const oeff = elemente.filter(e => (e.bauteil === "Fenster" || e.bauteil === "Türen") && (e.wand == null || mwIds.has(e.wand)));
  add("stuerze", "Öffnungen im Mauerwerk (Stürze)", oeff.length, "Stk");
  // Beton gesamt für die Bewehrung
  const betonWand = [...gruppen.values()].filter(g => g.beton).reduce((s, g) => s + g.volumen, 0);
  add("beton_gesamt", "Beton gesamt (für Bewehrung)", summe(boden, volumenVon) + summe(decken, volumenVon) + summe(fund, volumenVon) + summe(st, volumenVon) + summe(tr, volumenVon) + betonWand, "m³");
  if (!waende.length && !platten.length) hinweise.push("Im Modell sind keine Wände und Platten. Ist es ein Architekturmodell mit Tragwerk?");
  return { mengen, hinweise };
}

// ── Ausbau ──────────────────────────────────────────────────────────────
const RAUM = {
  boden: ["NetFloorArea", "GrossFloorArea", "Gemessene Nettofläche", "Gemessene Fläche"],
  wand: ["NetWallArea", "GrossWallArea"],
  decke: ["NetCeilingArea", "GrossCeilingArea"],
  umfang: ["NetPerimeter", "GrossPerimeter", "Umfang"],
  hoehe: ["FinishCeilingHeight", "Height", "Raumhöhe", "Lichte Höhe"],
};
export function raumMengen(r) {
  const m = r.mengen || {}, g = r.geo;
  const boden = erster(m, RAUM.boden) ?? g?.flaecheOben ?? 0;
  const hoehe = erster(m, RAUM.hoehe) ?? (g ? g.yMax - g.yMin : 0);
  const umfang = erster(m, RAUM.umfang) ?? (g && hoehe > 0 ? g.flaecheSenkrecht / hoehe : 0);
  // Wand netto: Export, sonst Geometrie (brutto) minus Türen/Fenster, wenn der Export sie nennt (Archicad)
  const abzug = (zahl(m["Fläche der Türen"]) || 0) + (zahl(m["Fläche der Fenster"]) || 0);
  const wandBrutto = erster(m, RAUM.wand) ?? erster(m, ["Oberfläche Umfassungswände"]) ?? g?.flaecheSenkrecht ?? 0;
  const wand = erster(m, RAUM.wand) != null ? wandBrutto : Math.max(0, wandBrutto - abzug);
  const decke = erster(m, RAUM.decke) ?? boden;
  return { boden, wand, decke, umfang, hoehe, nass: NASS.test(r.name || "") };
}
function ausbau({ elemente, raeume = [] }, extern) {
  const mengen = [], hinweise = [];
  const add = (id, name, menge, einheit, extra = {}) => { if (menge > 0) mengen.push({ id, name, menge: r2(menge), einheit, ...extra }); };
  const rm = raeume.map(r => ({ ...r, ...raumMengen(r) }));
  const trocken = rm.filter(r => !r.nass), nass = rm.filter(r => r.nass);
  const s = (l, k) => l.reduce((a, r) => a + (r[k] || 0), 0);
  if (!rm.length) hinweise.push("Im Modell sind keine Räume (IfcSpace). Beim IFC-Export die Räume mit ausgeben, sonst fehlen Boden-, Wand- und Deckenflächen.");
  else hinweise.push(`${rm.length} Räume, davon ${nass.length} Nassräume (${nass.map(r => r.name).join(", ") || "keine"}).`);
  add("boden_gesamt", "Bodenfläche alle Räume", s(rm, "boden"), "m²");
  add("boden_trocken", "Bodenfläche ohne Nassräume", s(trocken, "boden"), "m²");
  add("boden_nass", "Bodenfläche Nassräume", s(nass, "boden"), "m²");
  add("wand_flaeche", "Wandflächen Räume (netto)", s(rm, "wand"), "m²");
  add("wand_trocken", "Wandflächen ohne Nassräume", s(trocken, "wand"), "m²");
  add("wand_nass_fliesen", "Wandfliesen Nassräume (bis 2,0 m)", nass.reduce((a, r) => a + r.umfang * Math.min(2, r.hoehe || 2), 0), "m²", { annahme: true });
  add("decke_flaeche", "Deckenflächen", s(rm, "decke"), "m²");
  add("umfang_trocken", "Sockelleisten (Umfang ohne Nassräume)", s(trocken, "umfang"), "m");
  add("umfang_gesamt", "Umfang alle Räume", s(rm, "umfang"), "m");
  add("umfang_nass", "Wandanschluss Nassräume (Umfang)", s(nass, "umfang"), "m");
  const tb = elemente.filter(e => WAND.has(e.bauteil) && istTrockenbau(e.material));
  add("trockenbau_flaeche", "Trockenbauwände", tb.reduce((a, e) => a + flaecheVon(e), 0), "m²");
  const tueren = elemente.filter(e => e.bauteil === "Türen" && !(e.wand != null && extern.has(e.wand)));
  add("tueren_innen", "Innentüren", tueren.length, "Stk", { annahme: tueren.some(e => e.wand == null) });
  return { mengen, hinweise };
}

// ── Fassade ─────────────────────────────────────────────────────────────
function fassade({ elemente, geschosse = [] }, extern) {
  const mengen = [], hinweise = [];
  const add = (id, name, menge, einheit, extra = {}) => { if (menge > 0) mengen.push({ id, name, menge: r2(menge), einheit, ...extra }); };
  const aw = elemente.filter(e => extern.has(e.id));
  if (!aw.length) { hinweise.push("Keine Außenwände im Modell erkannt."); return { mengen, hinweise }; }
  const fenster = elemente.filter(e => e.bauteil === "Fenster" && (e.wand == null || extern.has(e.wand)));
  const tueren = elemente.filter(e => e.bauteil === "Türen" && e.wand != null && extern.has(e.wand));
  const fl = e => (e.breite > 0 && e.hoehe > 0 ? e.breite * e.hoehe : flaecheVon(e));
  const netto = aw.reduce((a, e) => a + flaecheVon(e), 0);
  const oeffnung = [...fenster, ...tueren].reduce((a, e) => a + fl(e), 0);
  add("fassade_netto", "Fassade netto (ohne Öffnungen)", netto, "m²");
  add("fassade_brutto", "Fassade brutto", netto + oeffnung, "m²");
  add("fenster_anzahl", "Fenster", fenster.length, "Stk");
  add("fenster_flaeche", "Fensterflächen", fenster.reduce((a, e) => a + fl(e), 0), "m²");
  add("aussentueren", "Außentüren", tueren.length, "Stk");
  add("laibung", "Laibungen (Seiten und Sturz)", [...fenster, ...tueren].reduce((a, e) => a + (e.breite > 0 ? 2 * e.hoehe + e.breite : 0), 0), "m");
  add("fenster_umfang", "Fensteranschlüsse (Umfang)", fenster.reduce((a, e) => a + (e.breite > 0 ? 2 * (e.hoehe + e.breite) : 0), 0), "m");
  add("fensterbank", "Fensterbänke außen", fenster.reduce((a, e) => a + (e.breite || 0), 0), "m");
  const unten = geschosse[0];
  const sockel = aw.filter(e => !unten || e.geschoss === unten || !e.geschoss).reduce((a, e) => a + laengeVon(e), 0);
  add("sockel_laenge", "Sockel (Außenwände unterstes Geschoss)", sockel, "m");
  add("sockel_flaeche", "Sockelfläche (50 cm hoch)", sockel * 0.5, "m²", { annahme: true });
  const mitGeo = aw.filter(e => e.geo);
  if (mitGeo.length) {
    const hoehe = Math.max(...mitGeo.map(e => e.geo.yMax)) - Math.min(...mitGeo.map(e => e.geo.yMin));
    add("gebaeudehoehe", "Gebäudehöhe (Außenwände)", hoehe, "m");
    add("geruest", "Gerüst (Sockellänge + 4 × 1 m × Gebäudehöhe)", (sockel + 4) * hoehe, "m²", { annahme: true });
    // Außenecken: Ecken der Umrisshülle der Außenwände
    const huelle = konvex(mitGeo.flatMap(e => e.geo.grundriss));
    add("ecken", "Außenecken (Kantenprofil)", huelle * hoehe, "m", { annahme: true });
  }
  return { mengen, hinweise };
}
function konvex(punkte) {
  // Anzahl Ecken der konvexen Hülle, Ecken unter 20° Knick zählen nicht
  const p = [...punkte].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return 0;
  const k = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const u = [], o = [];
  for (const q of p) { while (u.length >= 2 && k(u.at(-2), u.at(-1), q) <= 0) u.pop(); u.push(q); }
  for (const q of [...p].reverse()) { while (o.length >= 2 && k(o.at(-2), o.at(-1), q) <= 0) o.pop(); o.push(q); }
  const h = u.slice(0, -1).concat(o.slice(0, -1));
  let n = 0;
  for (let i = 0; i < h.length; i++) {
    const a = h[(i + h.length - 1) % h.length], b = h[i], c = h[(i + 1) % h.length];
    const w1 = Math.atan2(b.y - a.y, b.x - a.x), w2 = Math.atan2(c.y - b.y, c.x - b.x);
    let d = Math.abs(w2 - w1); if (d > Math.PI) d = 2 * Math.PI - d;
    if (d > 20 * Math.PI / 180 && Math.hypot(c.x - b.x, c.y - b.y) > 0.5) n++;
  }
  return n;
}

export function modellMengen(profilId, modell) {
  const { extern, quelle } = aussenwaendeBestimmen(modell.elemente || []);
  const r = profilId === "rohbau" ? rohbau(modell) : profilId === "ausbau" ? ausbau(modell, extern) : fassade(modell, extern);
  if (profilId !== "rohbau") r.hinweise.push(quelle === "export" ? `${extern.size} Außenwände laut Export.` : `${extern.size} Außenwände aus der Geometrie bestimmt, bitte prüfen.`);
  return { profil: profilId, ...r, aussenwaende: extern };
}
