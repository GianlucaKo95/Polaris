// Disposition (2.29): tagesgenaue Einsatzplanung, Bedarf aus den Terminplänen,
// Nachunternehmer auf der Tafel, Auslastung.
//
// Einsatzplan-Zeile: { id, art, ressource, ressource_name, projekt_id, woche (Montag), tage }
//   tage: Bitmaske der Wochentage, Mo = 1, Di = 2, Mi = 4, Do = 8, Fr = 16 (alle = 31).
//   Alte Zeilen ohne tage gelten als ganze Woche. Je Ressource und Tag höchstens
//   eine Baustelle (Datenbank: Trigger einsatzplan_pruefen, supabase-disposition.sql).
//
// Bedarf kommt aus den Terminplänen der Kalkulationsprojekte (controlling.terminplan),
// die mit einer Baustelle verknüpft sind (kalk_projekte.projekt_id). Je Vorgang:
//   ausfuehrung: "eigen" | "nu", kolonnen: Anzahl (leer = aus Stunden und Dauer),
//   geraete: [Gerätekategorie oder Bezeichnung], nu: { vergabe_id, name }

import { montag, plusTage } from "./planung.js";
import { termineBerechnen, istArbeitstag } from "./kalk/termine5d.js";

export const TAGE = ["Mo", "Di", "Mi", "Do", "Fr"];
export const ALLE = 31;
export const maske = z => { const t = Number(z?.tage); return t > 0 ? t & ALLE : ALLE; };
export const anzahlTage = m => { let n = 0; for (let i = 0; i < 5; i++) if (m & (1 << i)) n++; return n; };
export const hatTag = (m, i) => !!(m & (1 << i));

export function tageText(m) {
  m &= ALLE;
  if (m === ALLE) return "Mo–Fr";
  if (!m) return "";
  const teile = [];
  for (let i = 0; i < 5; i++) {
    if (!hatTag(m, i)) continue;
    let j = i;
    while (j + 1 < 5 && hatTag(m, j + 1)) j++;
    teile.push(j - i >= 2 ? `${TAGE[i]}–${TAGE[j]}` : j > i ? `${TAGE[i]}, ${TAGE[j]}` : TAGE[i]);
    i = j;
  }
  return teile.join(", ");
}

export const eintraege = (plan, schluessel, montagIso) => (plan || []).filter(p => p.ressource === schluessel && p.woche === montagIso);
export const eintragAmTag = (plan, schluessel, montagIso, i) => eintraege(plan, schluessel, montagIso).find(p => hatTag(maske(p), i)) || null;

// Auswahl über Tagesfelder: ws = Wochen der Tafel, a/b = laufende Tagnummer (Woche × 5 + Tag)
export function auswahlAusBereich(ws, a, b) {
  const [von, bis] = a <= b ? [a, b] : [b, a];
  const je = new Map();
  for (let s = von; s <= bis; s++) {
    const w = ws[Math.floor(s / 5)];
    if (!w) continue;
    je.set(w.montag, (je.get(w.montag) || 0) | (1 << (s % 5)));
  }
  return [...je].map(([m, tage]) => ({ montag: m, tage }));
}

// Zuweisen oder freigeben (projektId null). Liefert, was zu löschen, zu kürzen
// und anzulegen ist; in dieser Reihenfolge ausführen, damit sich nie zwei Zeilen
// einer Ressource am selben Tag überschneiden.
export function zuweisenTage(plan, ressource, projektId, auswahl) {
  const loeschen = [], kuerzen = [], speichern = [];
  for (const { montag: m, tage } of auswahl) {
    if (!tage) continue;
    const vorhanden = eintraege(plan, ressource.schluessel, m);
    const gleich = projektId == null ? null : vorhanden.find(z => String(z.projekt_id) === String(projektId));
    for (const z of vorhanden) {
      if (z === gleich) continue;
      const rest = maske(z) & ~tage;
      if (rest === maske(z)) continue;
      if (rest === 0) { if (z.id != null) loeschen.push(z.id); }
      else kuerzen.push({ ...z, tage: rest });
    }
    if (projektId == null) continue;
    const neu = (gleich ? maske(gleich) : 0) | tage;
    if (gleich && neu === maske(gleich)) continue;
    speichern.push({ ...(gleich || {}), art: ressource.art, ressource: ressource.schluessel, ressource_name: ressource.name, projekt_id: projektId, woche: m, tage: neu });
  }
  return { loeschen, kuerzen, speichern };
}

// Balken: gleiche Baustelle an aufeinanderfolgenden Arbeitstagen (über Wochen hinweg)
export function laeufe(plan, schluessel, ws) {
  const out = [];
  ws.forEach((w, wi) => {
    for (let i = 0; i < 5; i++) {
      const z = eintragAmTag(plan, schluessel, w.montag, i);
      const s = wi * 5 + i;
      const l = out.at(-1);
      if (z && l && String(l.projekt_id) === String(z.projekt_id) && l.ende === s - 1) l.ende = s;
      else if (z) out.push({ projekt_id: z.projekt_id, anfang: s, ende: s });
    }
  });
  return out;
}

// Auslastung je Woche: verplante Ressourcentage von möglichen (Ressourcen × 5)
export function auslastung(plan, ressourcen, montagIso) {
  const ids = new Set(ressourcen.map(r => r.schluessel));
  const tage = (plan || []).filter(p => p.woche === montagIso && ids.has(p.ressource)).reduce((s, p) => s + anzahlTage(maske(p)), 0);
  const moeglich = ressourcen.length * 5;
  return { tage, moeglich, quote: moeglich ? tage / moeglich : 0 };
}

export function kolonnenTageJeBaustelle(plan, montagIso) {
  const je = {};
  for (const p of plan || []) if (p.woche === montagIso && p.art === "kolonne") je[p.projekt_id] = (je[p.projekt_id] || 0) + anzahlTage(maske(p));
  return je;
}

// ── Bedarf aus den Terminplänen ────────────────────────────────────────────
export function vorgangKolonnen(v, plan = {}) {
  if (v.ausfuehrung === "nu") return 0;
  const n = Number(v.kolonnen);
  if (n > 0) return n;
  const h = Number(v.stunden) || 0, d = Math.max(1, Number(v.dauer) || 1);
  const proKolonneUndTag = Math.max(1, Number(plan.kolonne) || 3) * Math.max(1, Number(plan.stundenProTag) || 8);
  return h > 0 ? Math.max(1, Math.round((h / (d * proKolonneUndTag)) * 2) / 2) : 1;
}

const normText = s => String(s || "").trim().toLowerCase();
export const geraeteListe = v => (Array.isArray(v.geraete) ? v.geraete : String(v.geraete || "").split(/[,;]/)).map(s => s.trim()).filter(Boolean);

// kalkProjekte: Kalkulationsprojekte mit projekt_id (Baustelle) und controlling.terminplan
export function bedarfAusTerminplaenen(kalkProjekte, { von, bis }) {
  const baustellen = new Map();   // baustelleId → { wochen: { montag: { kolonnenTage, geraete: { name: maske } , vorgaenge: Set } } }
  const nu = [];
  for (const p of kalkProjekte || []) {
    const plan = p.controlling?.terminplan;
    if (p.projekt_id == null || !plan?.vorgaenge?.length || !plan.start) continue;
    const t = termineBerechnen(plan);
    const nachId = new Map(t.termine.map(x => [x.id, x]));
    for (const v of plan.vorgaenge) {
      const tm = nachId.get(v.id);
      if (!tm || tm.ende < von || tm.start > bis) continue;
      if (v.ausfuehrung === "nu") {
        nu.push({ name: v.nu?.name || "Nachunternehmer", vergabe_id: v.nu?.vergabe_id || null, baustelle_id: p.projekt_id, kalk_projekt_id: p.id, projekt: p.name,
          vorgang: v.name, von: tm.start, bis: tm.ende });
        continue;
      }
      const k = vorgangKolonnen(v, plan), ger = geraeteListe(v);
      for (let d = tm.start < von ? von : tm.start; d <= tm.ende && d <= bis; d = plusTage(d, 1)) {
        if (!istArbeitstag(d, t.frei)) continue;
        const m = montag(d), i = (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7;
        if (i > 4) continue;
        if (!baustellen.has(p.projekt_id)) baustellen.set(p.projekt_id, { wochen: {} });
        const w = baustellen.get(p.projekt_id).wochen[m] ||= { kolonnenTage: 0, geraete: {}, vorgaenge: new Set() };
        w.kolonnenTage += k;
        w.vorgaenge.add(v.name);
        for (const g of ger) w.geraete[g] = (w.geraete[g] || 0) | (1 << i);
      }
    }
  }
  return { baustellen, nu };
}

// Passt ein Gerät zum Bedarf? Kategorie oder Bezeichnung enthält das Wort
export const geraetPasst = (g, name) => { const n = normText(name); return !!n && (normText(g?.kategorie).includes(n) || normText(g?.bezeichnung).includes(n) || n.includes(normText(g?.kategorie) || "\u0000")); };

// Bedarf gegen Planung je Baustelle und Woche
export function abgleich(bedarf, plan, geraete, baustelleId, montagIso) {
  const w = bedarf.baustellen.get(baustelleId)?.wochen?.[montagIso];
  const geplant = kolonnenTageJeBaustelle(plan, montagIso)[baustelleId] || 0;
  if (!w) return { bedarf: 0, geplant, fehlt: 0, geraeteFehlen: [], vorgaenge: [] };
  const geraetJe = new Map((geraete || []).map(g => [`geraet:${g.id}`, g]));
  const geraeteFehlen = [];
  for (const [name, m] of Object.entries(w.geraete)) {
    let abgedeckt = 0;
    for (const z of plan || []) {
      if (z.woche !== montagIso || z.art !== "geraet" || String(z.projekt_id) !== String(baustelleId)) continue;
      if (geraetPasst(geraetJe.get(z.ressource) || { bezeichnung: z.ressource_name }, name)) abgedeckt |= maske(z);
    }
    const offen = m & ~abgedeckt;
    if (offen) geraeteFehlen.push({ name, tage: offen });
  }
  const fehlt = Math.max(0, Math.round((w.kolonnenTage - geplant) * 10) / 10);
  return { bedarf: Math.round(w.kolonnenTage * 10) / 10, geplant, fehlt, geraeteFehlen, vorgaenge: [...w.vorgaenge] };
}

// Nachunternehmer als Zeilen: Einsätze je NU, Überschneidungen auf verschiedenen Baustellen
export function nuZeilen(bedarf) {
  const je = new Map();
  for (const e of bedarf.nu) {
    const k = normText(e.name);
    if (!je.has(k)) je.set(k, { name: e.name, einsaetze: [] });
    je.get(k).einsaetze.push(e);
  }
  return [...je.values()].map(z => {
    const einsaetze = z.einsaetze.sort((a, b) => a.von.localeCompare(b.von));
    const ueberschneidungen = [];
    for (let i = 0; i < einsaetze.length; i++) for (let j = i + 1; j < einsaetze.length; j++) {
      const a = einsaetze[i], b = einsaetze[j];
      if (String(a.baustelle_id) === String(b.baustelle_id)) continue;
      if (a.von <= b.bis && b.von <= a.bis) ueberschneidungen.push({ a, b, von: a.von > b.von ? a.von : b.von, bis: a.bis < b.bis ? a.bis : b.bis });
    }
    return { ...z, einsaetze, ueberschneidungen };
  }).sort((a, b) => b.ueberschneidungen.length - a.ueberschneidungen.length || a.name.localeCompare(b.name, "de"));
}

// Datum → Tagfeld der Tafel (null außerhalb oder am Wochenende)
export function feldVon(ws, iso, { bis = false } = {}) {
  if (!ws.length) return null;
  const letzter = plusTage(ws.at(-1).montag, 4);
  if (iso < ws[0].montag) return bis ? null : 0;
  if (iso > letzter) return bis ? ws.length * 5 - 1 : null;
  let d = iso;
  // Wochenende: Start auf den Montag danach, Ende auf den Freitag davor
  for (let n = 0; n < 3; n++) {
    const tag = (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7;
    if (tag <= 4) break;
    d = plusTage(d, bis ? -1 : 1);
  }
  const wi = ws.findIndex(w => w.montag === montag(d));
  if (wi < 0) return bis ? ws.length * 5 - 1 : null;
  return wi * 5 + ((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7);
}

// Vorschlag je Vorgang: NU, wenn seine Positionen (nach OZ) in einer vergebenen NU-Vergabe liegen
export function ausfuehrungVorschlagen(plan, vorgangOz, vergaben) {
  const vergeben = (vergaben || []).filter(v => v.status === "vergeben" && v.art !== "lieferant");
  return (plan.vorgaenge || []).map(v => {
    if (v.ausfuehrung) return v;
    const oz = new Set(vorgangOz(v).filter(Boolean));
    if (!oz.size) return { ...v, ausfuehrung: "eigen" };
    let best = null, treffer = 0;
    for (const g of vergeben) {
      const n = (g.zeilen || []).filter(z => oz.has(z.oz)).length;
      if (n > treffer) { best = g; treffer = n; }
    }
    if (best && treffer >= oz.size / 2) {
      const b = (best.bieter || []).find(x => x.id === best.vergeben_an);
      return { ...v, ausfuehrung: "nu", nu: { vergabe_id: best.id, name: b?.name || best.titel } };
    }
    return { ...v, ausfuehrung: "eigen" };
  });
}
