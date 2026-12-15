// Kosten und Termine (5D light): das LV hängt am Terminplan.
//
// Terminplan (projekt.controlling.terminplan):
//   { start, kolonne, stundenProTag, feiertage: [iso], vorgaenge: [
//       { id, name, dauer (Arbeitstage), nach: [ids], startFix: iso|null, knoten: [Titel- oder Positions-Ids], fertig: 0..1|null } ] }
//
// Daraus (Begriffe der Earned-Value-Analyse, DIN 69901 / PMI):
//   Plankosten (PV)    Soll-Kosten der Vorgänge, gleichmäßig über ihre Arbeitstage verteilt
//   Fertigstellungswert (EV)  Soll-Kosten der erbrachten Leistung: aufgemessene Menge × Soll-Kosten je
//                      Einheit (Aufmaß inkl. übernommener Abschnittsmeldungen der Baustelle)
//   Ist-Kosten (AC)    aus den Leistungsmeldungen und dem aktuellen Controlling
//   SPI(t) = ES / AT   Earned Schedule: an welchem Arbeitstag hätte der Plan den heutigen EV erreicht
//   CPI = EV / AC
// Prognose Endtermin = Plandauer / SPI(t); Prognose Kosten aus dem Controlling, daneben BAC / CPI.
// Baustellengemeinkosten laufen zeitlich gleichmäßig über die Bauzeit, im EV nach Leistungsanteil.

import { neueId } from "./lvBaum.js";
import { schluessel } from "./abrechnung.js";

// ── Arbeitstage ───────────────────────────────────────────────────────────
const tag = iso => new Date(`${String(iso).slice(0, 10)}T12:00:00Z`);
const iso = d => d.toISOString().slice(0, 10);
export function istArbeitstag(d, frei = new Set()) {
  const t = tag(d), w = t.getUTCDay();
  return w !== 0 && w !== 6 && !frei.has(iso(t));
}
export function naechsterArbeitstag(d, frei = new Set()) {
  const t = tag(d);
  while (!istArbeitstag(iso(t), frei)) t.setUTCDate(t.getUTCDate() + 1);
  return iso(t);
}
// Letzter Tag eines Vorgangs mit n Arbeitstagen ab Start (Start zählt mit)
export function arbeitstagePlus(start, n, frei = new Set()) {
  const t = tag(naechsterArbeitstag(start, frei));
  let rest = Math.max(1, Math.round(n));
  while (rest > 1) { t.setUTCDate(t.getUTCDate() + 1); if (istArbeitstag(iso(t), frei)) rest--; }
  return iso(t);
}
export function arbeitstageZwischen(von, bis, frei = new Set()) {
  if (String(bis) < String(von)) return 0;
  const t = tag(von), e = tag(bis);
  let n = 0;
  while (t <= e) { if (istArbeitstag(iso(t), frei)) n++; t.setUTCDate(t.getUTCDate() + 1); }
  return n;
}
const tagDanach = d => { const t = tag(d); t.setUTCDate(t.getUTCDate() + 1); return iso(t); };

export const STANDARD_TERMINPLAN = { start: null, kolonne: 3, stundenProTag: 8, feiertage: [], vorgaenge: [] };
const summe = o => Object.values(o || {}).reduce((s, x) => s + (Number(x) || 0), 0);

// ── Vorschlag aus dem LV ──────────────────────────────────────────────────
// Ein Vorgang je Titel der obersten Ebene. Dauer aus den Soll-Lohnstunden; Nachunternehmer-
// leistung als Stunden-Äquivalent (Fremdkosten ÷ Mittellohn), damit NU-Titel nicht 1 Tag dauern.
export function terminplanVorschlag(knoten, c, { start, kolonne = 3, stundenProTag = 8 } = {}) {
  const posVon = new Map((c?.positionen || []).map(z => [z.knotenId, z]));
  const kinder = new Map();
  for (const k of knoten || []) { const p = k.parent_id || null; if (!kinder.has(p)) kinder.set(p, []); kinder.get(p).push(k); }
  for (const l of kinder.values()) l.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  const positionenUnter = id => (kinder.get(id) || []).flatMap(k => (k.typ === "position" ? [k] : positionenUnter(k.id)));
  const ml = Number(c?.stunden?.mittellohn) || 0;
  const stunden = ps => ps.reduce((s, k) => {
    const z = posVon.get(k.id);
    if (!z) return s;
    const m = z.mengePrognose || 0;
    return s + z.stundenJeMe * m + (ml > 0 ? ((z.sollJeMe?.fremd || 0) * m) / ml : 0);
  }, 0);
  const gruppen = [];
  const lose = [];
  for (const k of kinder.get(null) || []) {
    if (k.typ === "titel") { const ps = positionenUnter(k.id); if (ps.length) gruppen.push({ name: k.kurztext || k.oz || "Titel", knoten: [k.id], ps }); }
    else if (k.typ === "position") lose.push(k);
  }
  if (lose.length) gruppen.push({ name: gruppen.length ? "Weitere Leistungen" : "Leistungen", knoten: lose.map(k => k.id), ps: lose });
  const proTag = Math.max(1, kolonne) * Math.max(1, stundenProTag);
  let vorher = null;
  const vorgaenge = gruppen.map(g => {
    const h = stunden(g.ps);
    const v = { id: neueId(), name: g.name, dauer: Math.max(1, Math.ceil(h / proTag)), nach: vorher ? [vorher] : [], startFix: null, knoten: g.knoten, fertig: null, stunden: Math.round(h) };
    vorher = v.id;
    return v;
  });
  return { ...STANDARD_TERMINPLAN, start: naechsterArbeitstag(start || iso(new Date())), kolonne, stundenProTag, vorgaenge };
}

// ── Termine (Vorwärtsrechnung) ────────────────────────────────────────────
export function termineBerechnen(plan) {
  const frei = new Set(plan.feiertage || []);
  const start = naechsterArbeitstag(plan.start || iso(new Date()), frei);
  const nachId = new Map((plan.vorgaenge || []).map(v => [v.id, v]));
  const fertig = new Map();
  const zyklus = new Set();
  const rechne = v => {
    if (fertig.has(v.id)) return fertig.get(v.id);
    if (zyklus.has(v.id)) return null;
    zyklus.add(v.id);
    let s = v.startFix ? naechsterArbeitstag(v.startFix, frei) : start;
    for (const id of v.nach || []) {
      const vor = nachId.get(id) && rechne(nachId.get(id));
      if (vor) { const n = naechsterArbeitstag(tagDanach(vor.ende), frei); if (n > s && !v.startFix) s = n; }
    }
    const dauer = Math.max(1, Math.round(Number(v.dauer) || 1));
    const r = { id: v.id, start: s, ende: arbeitstagePlus(s, dauer, frei), dauer };
    zyklus.delete(v.id);
    fertig.set(v.id, r);
    return r;
  };
  const termine = (plan.vorgaenge || []).map(v => rechne(v) || { id: v.id, start, ende: start, dauer: 1, zyklus: true });
  const ende = termine.reduce((m, t) => (t.ende > m ? t.ende : m), start);
  return { start, ende, termine, dauer: arbeitstageZwischen(start, ende, frei), frei };
}

// Position → Vorgang (Titel-Ids gelten für alle Positionen darunter)
export function zuordnen(plan, alleKnoten) {
  const parent = new Map((alleKnoten || []).map(k => [k.id, k.parent_id || null]));
  const vonKnoten = new Map();
  for (const v of plan.vorgaenge || []) for (const id of v.knoten || []) if (!vonKnoten.has(id)) vonKnoten.set(id, v.id);
  return knotenId => {
    let id = knotenId;
    for (let i = 0; id && i < 50; i++) { if (vonKnoten.has(id)) return vonKnoten.get(id); id = parent.get(id); }
    return null;
  };
}

// ── Auswertung ────────────────────────────────────────────────────────────
// c: Ergebnis von controlling() zum Stichtag; aufmass: alle Aufmaßzeilen (mit datum);
// meldungen: Leistungsmeldungen (gemeldete liefern Ist-Kosten je Monatsende)
export function auswertung5d({ plan, c, alleKnoten, aufmass = [], meldungen = [], stichtag = iso(new Date()), monatsEnde }) {
  const t = termineBerechnen(plan);
  const { frei } = t;
  const vorgangVon = zuordnen(plan, alleKnoten);
  const posKosten = new Map();
  const vg = new Map((plan.vorgaenge || []).map(v => [v.id, { budget: 0, leistung: 0, positionen: 0, ev: 0 }]));
  const nichtEingeplant = [];
  let direkt = 0;
  for (const z of c.positionen) {
    const je = summe(z.sollJeMe);
    posKosten.set(z.key, je);
    const b = je * (z.mengePrognose || 0);
    direkt += b;
    const v = vorgangVon(z.knotenId);
    if (v && vg.has(v)) { const x = vg.get(v); x.budget += b; x.leistung += z.erloesPrognose || 0; x.positionen++; }
    else if (b > 0 || z.mengePrognose) nichtEingeplant.push({ key: z.key, oz: z.oz, kurztext: z.kurztext, budget: b, nachtrag: z.nachtrag });
  }
  const bgk = c.kostenarten.find(k => k.kostenart === "bgk")?.sollGesamt || 0;
  const loseKosten = nichtEingeplant.reduce((s, x) => s + x.budget, 0);
  const bac = direkt + bgk;

  // Plankosten je Arbeitstag (Index 0 = erster Arbeitstag der Bauzeit)
  const N = Math.max(1, t.dauer);
  const pvTag = new Array(N).fill((bgk + loseKosten) / N);
  const atIndex = d => arbeitstageZwischen(t.start, d, frei) - 1;
  for (const tv of t.termine) {
    const b = vg.get(tv.id)?.budget || 0;
    const i0 = atIndex(tv.start);
    for (let i = 0; i < tv.dauer; i++) if (i0 + i >= 0 && i0 + i < N) pvTag[i0 + i] += b / tv.dauer;
  }
  const pvKum = []; pvTag.reduce((s, x, i) => (pvKum[i] = s + x), 0);
  const pvBis = d => { const i = Math.min(N, atIndex(d) + 1); return i <= 0 ? 0 : pvKum[i - 1]; };

  // Fertigstellungswert aus dem Aufmaß
  const evZeilen = [];
  for (const a of aufmass) {
    const key = schluessel(a.stand_id, a.knoten_id);
    if (!posKosten.has(key)) continue;
    const w = (Number(a.menge) || 0) * (a.abzug ? -1 : 1) * posKosten.get(key);
    evZeilen.push({ datum: a.datum || stichtag, wert: w, knotenId: a.knoten_id });
  }
  const evDirektBis = d => evZeilen.reduce((s, z) => (z.datum <= d ? s + z.wert : s), 0);
  for (const z of evZeilen) if (z.datum <= stichtag) { const v = vorgangVon(z.knotenId); if (v && vg.has(v)) vg.get(v).ev += z.wert; }
  // Manueller Fertigstellungsgrad je Vorgang (wenn das Aufmaß hinterherhinkt)
  let korrektur = 0;
  for (const v of plan.vorgaenge || []) {
    const x = vg.get(v.id);
    if (v.fertig != null && x) { const soll = x.budget * Math.min(1, Math.max(0, Number(v.fertig))); korrektur += soll - x.ev; x.ev = soll; x.manuell = true; }
  }
  const evMitBgk = d => { const e = evDirektBis(d) + (d >= stichtag ? korrektur : 0); return e + (direkt > 0 ? bgk * Math.min(1, Math.max(0, e / direkt)) : 0); };

  const pv = pvBis(stichtag);
  const ev = evMitBgk(stichtag);
  const ac = c.kosten.istKum;
  const at = arbeitstageZwischen(t.start, stichtag, frei);

  // Earned Schedule: Arbeitstag, an dem der Plan den heutigen EV erreicht
  let es = 0;
  if (ev >= pvKum[N - 1] - 0.005) es = N;
  else for (let i = 0; i < N; i++) {
    if (pvKum[i] > ev) { const vor = i ? pvKum[i - 1] : 0; es = i + (pvKum[i] - vor > 0 ? (ev - vor) / (pvKum[i] - vor) : 0); break; }
  }
  const begonnen = at > 0 && stichtag >= t.start;
  const fertigAnteil = bac > 0 ? ev / bac : 0;
  const spiT = begonnen && ev > 0 ? es / at : null;
  const cpi = ac > 0 && ev > 0 ? ev / ac : null;
  let prognoseEnde = null, prognoseDauer = null;
  if (fertigAnteil >= 0.999) { prognoseEnde = stichtag; prognoseDauer = at; }
  else if (spiT) { prognoseDauer = Math.ceil(N / spiT); prognoseEnde = arbeitstagePlus(t.start, prognoseDauer, frei); }
  const verzug = prognoseDauer != null ? prognoseDauer - N : null;

  // Vorgänge zum Stichtag
  const vorgaenge = (plan.vorgaenge || []).map(v => {
    const tv = t.termine.find(x => x.id === v.id);
    const x = vg.get(v.id);
    const geplant = stichtag < tv.start ? 0 : stichtag >= tv.ende ? 1 : arbeitstageZwischen(tv.start, stichtag, frei) / tv.dauer;
    const ist = x.budget > 0 ? Math.min(1, Math.max(0, x.ev / x.budget)) : (v.fertig ?? 0);
    const diffTage = Math.round((geplant - ist) * tv.dauer);
    // Verzug ab einem Arbeitstag und mindestens 15 % Rückstand (kurze Vorgänge reagieren sonst nie)
    const status = ist >= 0.999 ? "fertig" : diffTage >= 1 && geplant - ist >= 0.15 ? "verzug" : diffTage <= -1 && ist - geplant >= 0.15 ? "voraus"
      : geplant > 0 || ist > 0 ? "laeuft" : "offen";
    return { ...v, ...tv, budget: r2(x.budget), leistung: r2(x.leistung), positionen: x.positionen, ev: r2(x.ev), geplant, ist, diffTage, status, manuell: !!x.manuell };
  });

  // Kurven je Woche (Freitag), bis zum späteren aus Plan-Ende, Prognose-Ende und Stichtag
  const bisDatum = [t.ende, prognoseEnde, stichtag].filter(Boolean).sort().pop();
  const punkte = [];
  const d0 = tag(t.start); d0.setUTCDate(d0.getUTCDate() + ((5 - d0.getUTCDay() + 7) % 7));
  for (const d = d0; iso(d) <= bisDatum || punkte.length < 2; d.setUTCDate(d.getUTCDate() + 7)) {
    const di = iso(d);
    punkte.push({ datum: di, pv: r2(pvBis(di)), ev: di <= stichtag ? r2(evMitBgk(di)) : null });
    if (punkte.length > 520) break;
  }
  // Stichtag als eigener Punkt, damit die EV-Linie bis heute reicht
  if (stichtag >= t.start && !punkte.some(x => x.datum === stichtag)) {
    punkte.push({ datum: stichtag, pv: r2(pvBis(stichtag)), ev: r2(ev) });
    punkte.sort((x, y) => x.datum.localeCompare(y.datum));
  }
  const istPunkte = (meldungen || []).filter(m => m.status === "gemeldet" && m.werte?.kosten && monatsEnde)
    .map(m => ({ datum: monatsEnde(m.monat), ac: Number(m.werte.kosten.istKum) || 0 })).filter(p => p.datum < stichtag && p.datum >= t.start);
  istPunkte.push({ datum: stichtag, ac: r2(ac) });
  istPunkte.sort((a, b) => a.datum.localeCompare(b.datum));

  return {
    start: t.start, ende: t.ende, dauer: N, stichtag, at, es: Math.round(es * 10) / 10,
    bac: r2(bac), pv: r2(pv), ev: r2(ev), ac: r2(ac), sv: r2(ev - pv), cv: r2(ev - ac),
    spi: spiT, cpi, fertigAnteil, sollAnteil: bac > 0 ? pv / bac : 0, begonnen,
    prognose: { ende: prognoseEnde, dauer: prognoseDauer, verzug, unsicher: fertigAnteil < 0.1,
      kosten: c.kosten.prognose, kostenCpi: cpi && fertigAnteil >= 0.1 ? r2(bac / cpi) : null },
    vorgaenge, nichtEingeplant, bgk: r2(bgk), punkte, istPunkte, istAngenommen: c.istAngenommen || [],
  };
}
const r2 = x => Math.round((Number(x) || 0) * 100) / 100;

export function neuerVorgang(plan) {
  const letzter = (plan.vorgaenge || []).at(-1);
  return { id: neueId(), name: "Neuer Vorgang", dauer: 5, nach: letzter ? [letzter.id] : [], startFix: null, knoten: [], fertig: null };
}
