// Arbeitsschutz (2.32): Qualifikationen mit Ablauf, Unterweisungen mit
// Unterschrift, Gefährdungsbeurteilung je Baustelle. Tabellen as_qualifikationen,
// as_unterweisungen, as_gefaehrdungen (supabase-arbeitsschutz.sql).
//
// Personen gibt es in Polaris namentlich in den Kolonnen der Baustellen; sie
// werden über den Namen zusammengeführt (wie in der Plantafel).
//
// Die Vorlagen und Gültigkeiten sind Vorschläge zum Anpassen. Verbindlich sind
// Gefährdungsbeurteilung, DGUV-Regeln und die Vorgaben der Fachkraft für
// Arbeitssicherheit und des Betriebsarztes.

export const normName = s => String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
const iso = d => d.toISOString().slice(0, 10);
const tag = s => new Date(`${String(s).slice(0, 10)}T12:00:00Z`);
export function plusMonate(isoDatum, monate) {
  const d = tag(isoDatum), t = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + monate);
  const letzter = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(t, letzter));
  return iso(d);
}
const tageBis = (von, bis) => Math.round((tag(bis) - tag(von)) / 86400000);

// ── Qualifikationen ───────────────────────────────────────────────────────
// monate: übliche Gültigkeit oder Wiederholung (null = ohne Ablauf)
export const QUALI_ARTEN = [
  { art: "ersthelfer", label: "Ersthelfer", monate: 24 },
  { art: "brandschutzhelfer", label: "Brandschutzhelfer", monate: 36 },
  { art: "psaga", label: "PSA gegen Absturz (Unterweisung mit Übung)", monate: 12 },
  { art: "hubarbeitsbuehne", label: "Hubarbeitsbühne (Bedienberechtigung)", monate: null },
  { art: "stapler", label: "Flurförderzeuge (Staplerschein)", monate: null },
  { art: "kran", label: "Kranführer / Anschläger", monate: null },
  { art: "geruest", label: "Gerüst: befähigte Person", monate: null },
  { art: "heissarbeiten", label: "Heißarbeiten / Brandschutz bei Flammarbeiten", monate: 12 },
  { art: "asbest", label: "Sachkunde Asbest (TRGS 519)", monate: 72 },
  { art: "vorsorge_absturz", label: "Arbeitsmedizinische Vorsorge Absturzgefahr (Termin)", monate: 36 },
  { art: "sonstiges", label: "Sonstiges", monate: null },
];
export const qualiLabel = (art, bezeichnung = "") => (art === "sonstiges" && bezeichnung) || QUALI_ARTEN.find(a => a.art === art)?.label || bezeichnung || art;
export function gueltigBisVorschlag(art, erworben) {
  const a = QUALI_ARTEN.find(x => x.art === art);
  return a?.monate && erworben ? plusMonate(erworben, a.monate) : null;
}
export const VORLAUF_TAGE = 60;
export function qualiStand(q, heute, vorlauf = VORLAUF_TAGE) {
  if (!q.gueltig_bis) return "ok";
  if (q.gueltig_bis < heute) return "abgelaufen";
  return tageBis(heute, q.gueltig_bis) <= vorlauf ? "bald" : "ok";
}

// Personen aus Kolonnen, Qualifikationen und Unterweisungen (nach Namen zusammengeführt)
export function personen({ kolonnen = [], qualifikationen = [], unterweisungen = [] } = {}) {
  const je = new Map();
  const add = (name, felder = {}) => {
    const k = normName(name);
    if (!k) return;
    const p = je.get(k) || { schluessel: k, name: String(name).trim(), baustellen: new Set(), kolonnen: new Set() };
    if (felder.baustelle != null) p.baustellen.add(String(felder.baustelle));
    if (felder.kolonne) p.kolonnen.add(felder.kolonne);
    je.set(k, p);
  };
  for (const k of kolonnen) {
    if (k.vorarbeiter) add(k.vorarbeiter, { baustelle: k.projekt_id, kolonne: k.name });
    for (const m of k.mitarbeiter || []) add(m?.name || m, { baustelle: k.projekt_id, kolonne: k.name });
  }
  for (const q of qualifikationen) add(q.person);
  for (const u of unterweisungen) for (const t of u.teilnehmer || []) add(t.name);
  return [...je.values()].map(p => ({ ...p, baustellen: [...p.baustellen], kolonnen: [...p.kolonnen] })).sort((a, b) => a.name.localeCompare(b.name, "de"));
}

// ── Unterweisungen ────────────────────────────────────────────────────────
// Unterweisung mindestens einmal jährlich (§ 12 ArbSchG, DGUV Vorschrift 1 § 4)
export const UNTERWEISUNG_MONATE = 12;

export const UNTERWEISUNG_VORLAGEN = [
  { id: "allgemein", thema: "Allgemeine Unterweisung Baustelle", jaehrlich: true, punkte: [
    "Baustellenordnung, Zugänge, Verkehrswege und Lagerflächen",
    "Persönliche Schutzausrüstung: Helm, Sicherheitsschuhe, Warnkleidung, Handschuhe, Gehör- und Augenschutz",
    "Gefährdungen dieser Baustelle laut Gefährdungsbeurteilung und die festgelegten Maßnahmen",
    "Notfall: Notruf 112, Ersthelfer auf der Baustelle, Verbandkasten, Sammelplatz, Feuerlöscher",
    "Unfälle und Beinaheunfälle sofort dem Polier melden",
    "Kein Alkohol und keine Drogen; Medikamente, die die Arbeit beeinträchtigen, melden",
  ] },
  { id: "absturz", thema: "Arbeiten auf Dächern und an Absturzkanten", punkte: [
    "Kollektiver Schutz vor persönlichem: Seitenschutz, Fanggerüst, Fangnetz zuerst",
    "Durchsturzgefahr: Lichtkuppeln, Lichtbänder und nicht tragfähige Flächen nicht betreten oder abdecken",
    "PSA gegen Absturz nur mit Unterweisung und Übung, Anschlagpunkte vor Gebrauch prüfen",
    "Rettung aus dem Auffanggurt muss organisiert sein (Hängetrauma), Rettungsgerät bereithalten",
    "Bei Sturm, Glätte und Gewitter Arbeiten auf dem Dach einstellen",
  ] },
  { id: "heiss", thema: "Heißarbeiten: Schweißen von Bitumenbahnen", punkte: [
    "Brennbares im Umkreis entfernen oder abdecken, Hohlräume und Dämmstoffe beachten",
    "Feuerlöscher griffbereit, Brandwache während und mindestens eine Stunde nach den Arbeiten",
    "Gasflaschen gesichert, stehend und mit Schlauchbruchsicherung; Schläuche auf Schäden prüfen",
    "Nicht in Wind- oder Abzugsrichtung zu Öffnungen und Lüftungsanlagen flämmen",
    "Erlaubnisschein für Heißarbeiten, wenn der Auftraggeber oder Versicherer ihn verlangt",
  ] },
  { id: "hitze", thema: "Hitze und UV-Strahlung", punkte: [
    "Ausreichend trinken, Pausen im Schatten, Arbeit in die kühleren Stunden legen",
    "Kopf, Nacken und Haut schützen, Sonnenschutzmittel nutzen",
    "Anzeichen von Hitzeerschöpfung und Hitzschlag erkennen und sofort handeln",
  ] },
  { id: "leiter", thema: "Leitern und Gerüste", punkte: [
    "Leitern nur als Zugang oder für kurze Arbeiten geringen Umfangs, vor Gebrauch prüfen",
    "Gerüste nur nach Freigabe und Kennzeichnung betreten, nichts eigenmächtig verändern",
    "Mängel am Gerüst sofort melden",
  ] },
  { id: "lasten", thema: "Krane und Lasten anschlagen", punkte: [
    "Nur unterwiesene Anschläger, Anschlagmittel vor Gebrauch prüfen",
    "Nie unter schwebenden Lasten aufhalten, Lasten mit Leitseil führen",
    "Verständigung mit dem Kranführer über vereinbarte Zeichen oder Funk",
  ] },
  { id: "gefahrstoffe", thema: "Gefahrstoffe: Bitumen, Kleber, Lösemittel", punkte: [
    "Sicherheitsdatenblätter und Betriebsanweisungen kennen",
    "Dämpfe vermeiden, für Lüftung sorgen, geeignete Handschuhe und Augenschutz tragen",
    "Kein Essen, Trinken oder Rauchen beim Umgang mit Gefahrstoffen",
  ] },
];

export function unterweisungAusVorlage(id, felder = {}) {
  const v = UNTERWEISUNG_VORLAGEN.find(x => x.id === id) || UNTERWEISUNG_VORLAGEN[0];
  return { thema: v.thema, vorlage: v.id, jaehrlich: !!v.jaehrlich, punkte: [...v.punkte], teilnehmer: [], abgeschlossen: false, datum: null, durchgefuehrt_von: "", ...felder };
}

// Letzte jährliche Unterweisung je Person und wann die nächste fällig ist
export function unterweisungsStand(personenListe, unterweisungen, heute, vorlauf = 30) {
  const letzte = new Map();
  for (const u of unterweisungen || []) {
    if (!u.abgeschlossen || !u.jaehrlich) continue;
    for (const t of u.teilnehmer || []) {
      if (!t.unterschrift && !t.bestaetigt) continue;
      const k = normName(t.name);
      if (!letzte.has(k) || letzte.get(k) < u.datum) letzte.set(k, u.datum);
    }
  }
  return personenListe.map(p => {
    const l = letzte.get(p.schluessel) || null;
    const faellig = l ? plusMonate(l, UNTERWEISUNG_MONATE) : null;
    const stand = !l ? "fehlt" : faellig < heute ? "abgelaufen" : tageBis(heute, faellig) <= vorlauf ? "bald" : "ok";
    return { ...p, letzte: l, faellig, stand };
  });
}

// ── Gefährdungsbeurteilung ────────────────────────────────────────────────
// Maßnahmen nach STOP: S substitution, T technisch, O organisatorisch, P persönlich
export const STOP = { S: "Ersatz", T: "Technisch", O: "Organisatorisch", P: "Persönlich" };
export const RISIKO = { gering: "Gering", mittel: "Mittel", hoch: "Hoch" };
let zaehler = 0;
const id = () => `${Date.now().toString(36)}${(++zaehler).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const GB_VORLAGEN = [
  { taetigkeit: "Arbeiten an Absturzkanten und auf Flachdächern", gefaehrdungen: [
    { gefaehrdung: "Absturz von der Dachkante", risiko: "hoch", massnahmen: [["T", "Seitenschutz oder Fanggerüst ab 2 m Absturzhöhe"], ["O", "Arbeitsbereich festlegen und kennzeichnen"], ["P", "PSA gegen Absturz, wo kollektiver Schutz nicht möglich ist, mit Rettungskonzept"]] },
    { gefaehrdung: "Durchsturz durch Lichtkuppeln und nicht tragfähige Bauteile", risiko: "hoch", massnahmen: [["T", "Durchsturzsicherung oder tragfähige Abdeckung"], ["O", "Nicht tragfähige Flächen kennzeichnen und absperren"]] },
  ] },
  { taetigkeit: "Schweißen von Bitumenbahnen mit offener Flamme", gefaehrdungen: [
    { gefaehrdung: "Brand im Dachaufbau oder an angrenzenden Bauteilen", risiko: "hoch", massnahmen: [["O", "Brennbares entfernen, Brandwache bis 1 h nach Arbeitsende"], ["T", "Feuerlöscher (mind. 2 × 6 kg ABC) am Arbeitsplatz"], ["S", "Kaltselbstklebende Bahnen an kritischen Stellen"]] },
    { gefaehrdung: "Verbrennungen, Gasflaschen", risiko: "mittel", massnahmen: [["T", "Flaschen gesichert, Schlauchbruchsicherung"], ["P", "Schwer entflammbare Kleidung, Handschuhe"]] },
  ] },
  { taetigkeit: "Materialtransport mit Kran", gefaehrdungen: [
    { gefaehrdung: "Herabfallende Lasten", risiko: "hoch", massnahmen: [["O", "Nur unterwiesene Anschläger, Schwenkbereich absperren"], ["T", "Geprüfte Anschlagmittel, Lastaufnahme passend zum Material"]] },
    { gefaehrdung: "Überlastung der Dachfläche beim Absetzen", risiko: "mittel", massnahmen: [["O", "Lagerflächen mit Tragfähigkeit festlegen, Material verteilen"]] },
  ] },
  { taetigkeit: "Zugang über Leitern und Gerüste", gefaehrdungen: [
    { gefaehrdung: "Absturz von Leiter oder Gerüst", risiko: "mittel", massnahmen: [["T", "Treppenturm oder Gerüsttreppe statt Leiter, wo möglich"], ["O", "Gerüst nur nach Freigabe nutzen, tägliche Sichtprüfung"]] },
  ] },
  { taetigkeit: "Rückbau alter Dachaufbauten", gefaehrdungen: [
    { gefaehrdung: "Asbest oder künstliche Mineralfasern im Bestand", risiko: "hoch", massnahmen: [["O", "Vor Beginn Erkundung, bei Asbestverdacht Arbeiten nach TRGS 519 durch Sachkundige"], ["P", "Atemschutz und Schutzanzug nach Gefährdung"]] },
    { gefaehrdung: "Staub und Lärm", risiko: "mittel", massnahmen: [["T", "Staubarme Verfahren, Absaugung"], ["P", "Gehörschutz, Atemschutz FFP2/FFP3"]] },
  ] },
  { taetigkeit: "Arbeiten bei Hitze und Sonneneinstrahlung", gefaehrdungen: [
    { gefaehrdung: "Hitzeerschöpfung, UV-Strahlung", risiko: "mittel", massnahmen: [["O", "Arbeitszeiten anpassen, Pausen im Schatten, Getränke bereitstellen"], ["P", "Kopfbedeckung mit Nackenschutz, Sonnenschutzmittel"]] },
  ] },
  { taetigkeit: "Umgang mit Bitumen, Klebern und Lösemitteln", gefaehrdungen: [
    { gefaehrdung: "Dämpfe und Hautkontakt mit Gefahrstoffen", risiko: "mittel", massnahmen: [["S", "Lösemittelfreie oder emissionsarme Produkte"], ["O", "Betriebsanweisungen aushängen"], ["P", "Chemikalienschutzhandschuhe, Augenschutz"]] },
  ] },
];

export function taetigkeitAusVorlage(v) {
  return { id: id(), taetigkeit: v.taetigkeit, gefaehrdungen: v.gefaehrdungen.map(g => ({ id: id(), gefaehrdung: g.gefaehrdung, risiko: g.risiko,
    massnahmen: g.massnahmen.map(([art, text]) => ({ id: id(), art, text, verantwortlich: "", erledigt: false })) })) };
}
export const neueTaetigkeit = (text = "") => ({ id: id(), taetigkeit: text, gefaehrdungen: [{ id: id(), gefaehrdung: "", risiko: "mittel", massnahmen: [{ id: id(), art: "O", text: "", verantwortlich: "", erledigt: false }] }] });
export const neueGefaehrdung = () => ({ id: id(), gefaehrdung: "", risiko: "mittel", massnahmen: [{ id: id(), art: "O", text: "", verantwortlich: "", erledigt: false }] });
export const neueMassnahme = () => ({ id: id(), art: "O", text: "", verantwortlich: "", erledigt: false });

export function gbPruefen(gb) {
  const hinweise = [];
  const t = gb?.taetigkeiten || [];
  if (!t.length) hinweise.push("Noch keine Tätigkeiten erfasst.");
  for (const x of t) for (const g of x.gefaehrdungen || []) {
    const m = (g.massnahmen || []).filter(y => y.text?.trim());
    if (!g.gefaehrdung?.trim()) continue;
    if (!m.length) hinweise.push(`„${g.gefaehrdung}“ hat keine Maßnahme.`);
    else if (g.risiko === "hoch" && m.every(y => y.art === "P")) hinweise.push(`„${g.gefaehrdung}“ ist hoch eingestuft, aber nur mit persönlicher Schutzausrüstung abgesichert; nach dem STOP-Prinzip gehen technische und organisatorische Maßnahmen vor.`);
  }
  const offen = t.flatMap(x => x.gefaehrdungen || []).flatMap(g => g.massnahmen || []).filter(m => m.text?.trim() && !m.erledigt).length;
  return { hinweise, offen };
}

// ── Übersicht: Lücken über alle Baustellen ────────────────────────────────
export function luecken({ baustellen = [], kolonnen = [], qualifikationen = [], unterweisungen = [], gefaehrdungen = [], heute }) {
  const ps = personen({ kolonnen, qualifikationen, unterweisungen });
  const out = [];
  for (const q of qualifikationen) {
    const st = qualiStand(q, heute);
    if (st !== "ok") out.push({ art: "quali", schwer: st === "abgelaufen", wer: q.person, text: `${qualiLabel(q.art, q.bezeichnung)} ${st === "abgelaufen" ? "abgelaufen am" : "läuft ab am"} ${q.gueltig_bis.split("-").reverse().join(".")}`, datum: q.gueltig_bis });
  }
  for (const p of unterweisungsStand(ps, unterweisungen, heute)) {
    if (!p.baustellen.length) continue;   // nur wer aktuell in einer Kolonne steht
    if (p.stand === "fehlt") out.push({ art: "unterweisung", schwer: true, wer: p.name, text: "keine jährliche Unterweisung erfasst" });
    else if (p.stand !== "ok") out.push({ art: "unterweisung", schwer: p.stand === "abgelaufen", wer: p.name, text: `jährliche Unterweisung ${p.stand === "abgelaufen" ? "fällig seit" : "fällig am"} ${p.faellig.split("-").reverse().join(".")}`, datum: p.faellig });
  }
  const gueltigeErsthelfer = new Set(qualifikationen.filter(q => q.art === "ersthelfer" && qualiStand(q, heute) !== "abgelaufen").map(q => normName(q.person)));
  for (const b of baustellen.filter(x => !x.archiviert)) {
    const team = kolonnen.filter(k => String(k.projekt_id) === String(b.id));
    const leute = team.flatMap(k => [k.vorarbeiter, ...(k.mitarbeiter || []).map(m => m?.name || m)]).filter(Boolean);
    if (leute.length && !leute.some(n => gueltigeErsthelfer.has(normName(n)))) out.push({ art: "ersthelfer", schwer: true, wer: b.name, baustelle: b.id, text: "kein Ersthelfer mit gültigem Nachweis in den Kolonnen" });
    const gb = gefaehrdungen.filter(g => String(g.projekt_id) === String(b.id));
    if (leute.length && !gb.some(g => g.status === "freigegeben")) out.push({ art: "gb", schwer: true, wer: b.name, baustelle: b.id, text: gb.length ? "Gefährdungsbeurteilung noch nicht freigegeben" : "keine Gefährdungsbeurteilung" });
    for (const g of gb.filter(x => x.status === "freigegeben")) {
      const { offen } = gbPruefen(g);
      if (offen) out.push({ art: "massnahme", schwer: false, wer: b.name, baustelle: b.id, text: `${offen} Maßnahme${offen > 1 ? "n" : ""} aus der Gefährdungsbeurteilung offen` });
    }
  }
  return out.sort((a, b) => (b.schwer - a.schwer) || String(a.datum || "").localeCompare(String(b.datum || "")) || a.wer.localeCompare(b.wer, "de"));
}

// ── Nachweise zum Drucken ─────────────────────────────────────────────────
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const datumDe = s => (s ? String(s).slice(0, 10).split("-").reverse().join(".") : "");
const sauberesBild = s => (/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(String(s || "")) ? s : "");

export function unterweisungHtml(u, { baustelle = "", firma = "" } = {}) {
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Unterweisung ${esc(u.thema)}</title>
<style>body{font:10pt system-ui,sans-serif;color:#16181d;margin:16mm}h1{font-size:15pt;margin:0 0 4px}p{margin:2px 0 10px;color:#555}ol{margin:8px 0 16px 18px}li{margin:3px 0}
table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ccc;padding:6px;text-align:left;vertical-align:middle}th{border-bottom:1px solid #16181d}img{height:40px}</style></head><body>
<h1>Nachweis der Unterweisung</h1><p>${esc(firma)}${baustelle ? ` · Baustelle ${esc(baustelle)}` : ""} · ${datumDe(u.datum)} · durchgeführt von ${esc(u.durchgefuehrt_von || "")}</p>
<p><b style="color:#16181d">${esc(u.thema)}</b></p><ol>${(u.punkte || []).map(x => `<li>${esc(x)}</li>`).join("")}</ol>
<p>Mit der Unterschrift bestätigen die Teilnehmer, an der Unterweisung teilgenommen und den Inhalt verstanden zu haben.</p>
<table><thead><tr><th>Name</th><th>Unterschrift</th><th>Zeit</th></tr></thead><tbody>
${(u.teilnehmer || []).map(t => `<tr><td>${esc(t.name)}</td><td>${sauberesBild(t.unterschrift) ? `<img src="${sauberesBild(t.unterschrift)}" alt="Unterschrift">` : t.bestaetigt ? "mündlich bestätigt" : ""}</td><td>${t.zeit ? esc(new Date(t.zeit).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })) : ""}</td></tr>`).join("")}
</tbody></table></body></html>`;
}

export function gbHtml(g, { baustelle = "", firma = "" } = {}) {
  const zeilen = (g.taetigkeiten || []).map(t => `<h2>${esc(t.taetigkeit)}</h2><table><thead><tr><th>Gefährdung</th><th>Risiko</th><th>Maßnahme</th><th>Art</th><th>Verantwortlich</th><th>Umgesetzt</th></tr></thead><tbody>
${(t.gefaehrdungen || []).flatMap(x => (x.massnahmen?.length ? x.massnahmen : [{}]).map((m, i) => `<tr>${i === 0 ? `<td rowspan="${Math.max(1, x.massnahmen?.length || 0)}">${esc(x.gefaehrdung)}</td><td rowspan="${Math.max(1, x.massnahmen?.length || 0)}">${esc(RISIKO[x.risiko] || "")}</td>` : ""}<td>${esc(m.text || "")}</td><td>${esc(STOP[m.art] || "")}</td><td>${esc(m.verantwortlich || "")}</td><td>${m.erledigt ? "ja" : "offen"}</td></tr>`)).join("")}
</tbody></table>`).join("");
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Gefährdungsbeurteilung ${esc(baustelle)}</title>
<style>body{font:9.5pt system-ui,sans-serif;color:#16181d;margin:14mm}h1{font-size:15pt;margin:0 0 4px}h2{font-size:11pt;margin:16px 0 6px}p{margin:2px 0 8px;color:#555}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #ccc;padding:5px;text-align:left;vertical-align:top}th{background:#f3f3f3}</style></head><body>
<h1>Gefährdungsbeurteilung</h1><p>${esc(firma)}${baustelle ? ` · Baustelle ${esc(baustelle)}` : ""} · Stand ${datumDe(g.datum)}${g.status === "freigegeben" ? ` · freigegeben ${datumDe(g.freigegeben_am)}${g.freigegeben_name ? ` von ${esc(g.freigegeben_name)}` : ""}` : " · Entwurf"}</p>
${zeilen}${g.notiz ? `<p style="margin-top:14px">${esc(g.notiz)}</p>` : ""}
<p style="margin-top:14px">Maßnahmen nach dem STOP-Prinzip: Ersatz vor technischen vor organisatorischen vor persönlichen Maßnahmen. Wirksamkeit regelmäßig prüfen und die Beurteilung bei Änderungen fortschreiben.</p>
</body></html>`;
}
