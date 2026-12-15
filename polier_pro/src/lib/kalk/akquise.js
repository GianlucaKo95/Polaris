// Akquise (2.35): Ausschreibungen mit Terminen, Go/No-Go-Bewertung,
// gewichtete Pipeline, Ergebnis mit Grund und Preisabstand zum Bestbieter,
// Trefferquote nach Auftraggeber und Quelle.
//
// projekt.akquise = {
//   quelle, vergabeart, vergabenummer, link, bieterfragen_bis, besichtigung_am, bindefrist_bis,
//   volumen, wahrscheinlichkeit, bewertung: { gewerk, kapazitaet, marge, auftraggeber, risiko, chance }, entscheidung: "bieten" | "nicht_bieten" | null,
//   ergebnis: { ausgang, grund, am, unser_preis, bester_preis, rang, bieter, wettbewerber, notiz }
// }

export const QUELLEN = [["oeffentlich", "Öffentliche Ausschreibung"], ["gu", "Anfrage GU"], ["privat", "Privater Bauherr"], ["stammkunde", "Stammkunde"], ["empfehlung", "Empfehlung"], ["plattform", "Ausschreibungsplattform"]];
export const VERGABEARTEN = [["offen", "Offenes Verfahren / Öffentliche Ausschreibung"], ["beschraenkt", "Beschränkte Ausschreibung"], ["verhandlung", "Verhandlungsverfahren / Freihändig"], ["frei", "Freie Anfrage"]];
export const AUSGAENGE = [["gewonnen", "Auftrag erhalten"], ["verloren", "Nicht erhalten"], ["aufgehoben", "Ausschreibung aufgehoben"], ["nicht_abgegeben", "Nicht angeboten"]];
export const GRUENDE = {
  gewonnen: [["preis", "Preis"], ["beziehung", "Beziehung, Stammkunde"], ["qualitaet", "Qualität, Referenzen"], ["termin", "Termin, Verfügbarkeit"], ["technik", "Technische Lösung, Nebenangebot"], ["sonstiges", "Sonstiges"]],
  verloren: [["preis", "Preis zu hoch"], ["termin", "Termin, Kapazität"], ["qualifikation", "Eignung, Referenzen"], ["formfehler", "Formfehler, Ausschluss"], ["beziehung", "Anderer Bieter bevorzugt"], ["unbekannt", "Unbekannt"], ["sonstiges", "Sonstiges"]],
  nicht_abgegeben: [["kapazitaet", "Keine Kapazität"], ["risiko", "Zu riskant"], ["marge", "Marge zu gering"], ["gewerk", "Passt nicht zu uns"], ["frist", "Frist zu kurz"], ["sonstiges", "Sonstiges"]],
  aufgehoben: [["aufgehoben", "Vom Auftraggeber aufgehoben"]],
};
export const grundLabel = (ausgang, g) => (GRUENDE[ausgang] || []).find(x => x[0] === g)?.[1] || g || "";
export const labelVon = (liste, k) => liste.find(x => x[0] === k)?.[1] || k || "";

// Go/No-Go: 1 = schlecht, 5 = gut. Risiko: 5 = geringes Risiko.
export const KRITERIEN = [
  ["gewerk", "Passt zu unserem Leistungsbild"], ["kapazitaet", "Kapazität im Ausführungszeitraum"], ["marge", "Erwartete Marge"],
  ["auftraggeber", "Auftraggeber (Zahlung, Zusammenarbeit)"], ["risiko", "Vertrags- und Ausführungsrisiko gering"], ["chance", "Chance auf den Zuschlag"],
];
export function bewertung(b = {}) {
  const werte = KRITERIEN.map(([k]) => Number(b[k])).filter(v => v >= 1 && v <= 5);
  if (!werte.length) return null;
  const punkte = Math.round(werte.reduce((s, v) => s + v, 0) / werte.length / 5 * 100);
  const kritisch = KRITERIEN.filter(([k]) => Number(b[k]) === 1).map(([, l]) => l);
  const empfehlung = kritisch.length ? (punkte >= 60 ? "pruefen" : "nein") : punkte >= 70 ? "ja" : punkte >= 50 ? "pruefen" : "nein";
  return { punkte, empfehlung, kritisch, vollstaendig: werte.length === KRITERIEN.length };
}
export const EMPFEHLUNG_LABEL = { ja: "Bieten", pruefen: "Prüfen", nein: "Nicht bieten" };

// ── Ausgang ────────────────────────────────────────────────────────────────
export function ausgang(p) {
  const e = p.akquise?.ergebnis?.ausgang;
  if (e) return e;
  if (p.akquise?.entscheidung === "nicht_bieten") return "nicht_abgegeben";
  if (["auftrag", "abgerechnet"].includes(p.status)) return "gewonnen";
  if (p.status === "verloren") return "verloren";
  return null;
}
export const statusFuerAusgang = a => (a === "gewonnen" ? "auftrag" : a ? "verloren" : null);
const OFFEN = new Set(["anfrage", "in_bearbeitung", "abgegeben"]);
export const istOffen = p => OFFEN.has(p.status) && !ausgang(p);

// Standard-Wahrscheinlichkeit je Status, wenn keine eigene eingetragen ist
const WAHRSCHEINLICHKEIT = { anfrage: 10, in_bearbeitung: 20, abgegeben: 30 };
export const volumen = p => Number(p.summe) > 0 ? Number(p.summe) : Number(p.akquise?.volumen) || 0;
export const wahrscheinlichkeit = p => {
  const w = Number(p.akquise?.wahrscheinlichkeit);
  return w >= 0 && w <= 100 && p.akquise?.wahrscheinlichkeit != null && p.akquise?.wahrscheinlichkeit !== "" ? w : WAHRSCHEINLICHKEIT[p.status] ?? 0;
};

// ── Termine ────────────────────────────────────────────────────────────────
const TERMINE = [["bieterfragen_bis", "Bieterfragen bis"], ["besichtigung_am", "Ortsbesichtigung"], ["abgabe_am", "Abgabe"], ["bindefrist_bis", "Bindefrist bis"]];
const TAG = 86400000;
const tage = (von, bis) => Math.round((Date.parse(`${bis}T12:00:00Z`) - Date.parse(`${von}T12:00:00Z`)) / TAG);
export function termine(p) {
  return TERMINE.map(([k, label]) => ({ art: k, label, datum: k === "abgabe_am" ? p.abgabe_am : p.akquise?.[k] })).filter(t => t.datum);
}
// Nächster offener Termin; die Bindefrist zählt nur nach der Abgabe
export function naechsterTermin(p, heute) {
  if (!istOffen(p)) return null;
  const t = termine(p).filter(x => x.datum >= heute && (x.art !== "bindefrist_bis" || p.status === "abgegeben"))
    .filter(x => p.status !== "abgegeben" || x.art === "bindefrist_bis");
  const n = t.sort((a, b) => a.datum.localeCompare(b.datum))[0];
  return n ? { ...n, rest: tage(heute, n.datum) } : null;
}

export function pipeline(projekte = [], heute) {
  const offen = projekte.filter(istOffen).map(p => {
    const v = volumen(p), w = wahrscheinlichkeit(p);
    return { p, volumen: v, wahrscheinlichkeit: w, gewichtet: Math.round(v * w) / 100, termin: naechsterTermin(p, heute), bewertung: bewertung(p.akquise?.bewertung) };
  }).sort((a, b) => (a.termin?.datum || "9999").localeCompare(b.termin?.datum || "9999"));
  const summe = f => Math.round(offen.reduce((s, z) => s + z[f], 0) * 100) / 100;
  const abgabeUeberfaellig = offen.filter(z => z.p.status !== "abgegeben" && z.p.abgabe_am && z.p.abgabe_am < heute);
  const ohneEntscheidung = offen.filter(z => z.p.status === "abgegeben" && z.p.akquise?.bindefrist_bis && z.p.akquise.bindefrist_bis < heute);
  return { zeilen: offen, volumen: summe("volumen"), gewichtet: summe("gewichtet"), abgabeUeberfaellig, ohneEntscheidung };
}

// ── Auswertung ─────────────────────────────────────────────────────────────
const median = l => { if (!l.length) return null; const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const rund = (x, n = 1) => (x == null ? null : Math.round(x * 10 ** n) / 10 ** n);
export const entschiedenAm = p => p.akquise?.ergebnis?.am || String(p.updated_at || "").slice(0, 10) || null;

export function preisabstand(p) {
  const e = p.akquise?.ergebnis || {};
  const unser = Number(e.unser_preis) || Number(p.summe) || 0, bester = Number(e.bester_preis) || 0;
  return unser > 0 && bester > 0 ? (unser - bester) / bester : null;
}

function gruppe(liste, schluessel) {
  const m = new Map();
  for (const p of liste) {
    const k = schluessel(p) || "–";
    if (!m.has(k)) m.set(k, { name: k, angebote: 0, gewonnen: 0, volumenAngeboten: 0, volumenGewonnen: 0 });
    const g = m.get(k); const a = ausgang(p);
    g.angebote++; g.volumenAngeboten += volumen(p);
    if (a === "gewonnen") { g.gewonnen++; g.volumenGewonnen += volumen(p); }
  }
  return [...m.values()].map(g => ({ ...g, quote: g.angebote ? g.gewonnen / g.angebote : null })).sort((a, b) => b.angebote - a.angebote || a.name.localeCompare(b.name));
}

export function auswertung(projekte = [], { von = null, bis = null } = {}) {
  const imZeitraum = p => { const d = entschiedenAm(p); return d && (!von || d >= von) && (!bis || d <= bis); };
  const entschieden = projekte.filter(p => ausgang(p) && imZeitraum(p));
  // Trefferquote nur über abgegebene Angebote mit Entscheidung (ohne aufgehobene und nicht angebotene)
  const gewertet = entschieden.filter(p => ["gewonnen", "verloren"].includes(ausgang(p)));
  const gewonnen = gewertet.filter(p => ausgang(p) === "gewonnen");
  const v = l => l.reduce((s, p) => s + volumen(p), 0);
  const gruende = a => {
    const m = new Map();
    for (const p of entschieden.filter(x => ausgang(x) === a)) { const g = p.akquise?.ergebnis?.grund || (a === "verloren" ? "unbekannt" : "sonstiges"); m.set(g, (m.get(g) || 0) + 1); }
    return [...m.entries()].map(([grund, anzahl]) => ({ grund, label: grundLabel(a, grund), anzahl })).sort((x, y) => y.anzahl - x.anzahl);
  };
  const abstaende = gewertet.filter(p => ausgang(p) === "verloren").map(p => ({ p, abstand: preisabstand(p), rang: Number(p.akquise?.ergebnis?.rang) || null })).filter(x => x.abstand != null);
  const m = median(abstaende.map(x => x.abstand));
  let hinweis = null;
  if (abstaende.length >= 3 && m != null && m > 0.05) hinweis = `Bei verlorenen Angeboten liegt ihr im Mittel ${String(rund(m * 100)).replace(".", ",")} % über dem Bestbieter. Zuschläge oder Ansätze der betroffenen Gewerke prüfen.`;
  else if (gewertet.length >= 5 && gewonnen.length / gewertet.length > 0.6) hinweis = "Mehr als 60 % Trefferquote: Möglicherweise lasst ihr Marge liegen.";
  return {
    entschieden: entschieden.length, angebote: gewertet.length, gewonnen: gewonnen.length,
    quote: gewertet.length ? gewonnen.length / gewertet.length : null,
    quoteVolumen: v(gewertet) ? v(gewonnen) / v(gewertet) : null,
    volumenGewonnen: Math.round(v(gewonnen) * 100) / 100,
    nichtAbgegeben: entschieden.filter(p => ausgang(p) === "nicht_abgegeben").length,
    aufgehoben: entschieden.filter(p => ausgang(p) === "aufgehoben").length,
    nachAuftraggeber: gruppe(gewertet, p => p.auftraggeber),
    nachQuelle: gruppe(gewertet, p => labelVon(QUELLEN, p.akquise?.quelle) || null),
    gruendeVerloren: gruende("verloren"), gruendeGewonnen: gruende("gewonnen"), gruendeNicht: gruende("nicht_abgegeben"),
    preisabstand: { median: m, anzahl: abstaende.length, liste: abstaende.sort((a, b) => b.abstand - a.abstand) },
    hinweis,
  };
}
