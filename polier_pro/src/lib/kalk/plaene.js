// Planmanagement (2.28): Planliste mit Index und Revision, Freigabe,
// Verteilung an Nachunternehmer mit Empfangsnachweis.
//
// Plan:      { id, nummer, titel, art, geschoss, massstab, verfasser, notiz }
// Planstand: { id, plan_id, plan_index, datum, aenderung, status, datei_pfad,
//              datei_name, datei_groesse, datei_typ, freigegeben_am, created_at }
//            status: "vorabzug" | "freigegeben" | "ueberholt"
// Versand:   { id, empfaenger: { name, email, firma, vergabe_id }, staende: [standId],
//              token, versendet_am, gueltig_bis, geoeffnet_am, bestaetigt_am, bestaetigt_name, nachricht }
// Server: Tabellen kalk_plaene, kalk_planstaende, kalk_planversand und die
// Portal-Funktionen kalk_planportal_* (supabase-plaene.sql).

export const PLAN_PARAM = "plaene";

export const PLANARTEN = [
  ["grundriss", "Grundriss"], ["schnitt", "Schnitt"], ["ansicht", "Ansicht"], ["detail", "Detail"],
  ["lageplan", "Lageplan"], ["tragwerk", "Tragwerk"], ["tga", "TGA"], ["modell", "Modell"], ["sonstiges", "Sonstiges"],
];
export const PLANART_LABEL = Object.fromEntries(PLANARTEN);
export const PLANSTATUS = { vorabzug: "Vorabzug", freigegeben: "Freigegeben", ueberholt: "Überholt" };

// ── Index ───────────────────────────────────────────────────────────────────
// Buchstaben (a, b, …, z, aa) oder Zahlen (0, 1, 2). Leer ist der Erststand.
const indexNorm = i => String(i ?? "").trim().toLowerCase();
function indexRang(i) {
  const s = indexNorm(i);
  if (!s || s === "-") return -1;
  if (/^\d+$/.test(s)) return Number(s);
  if (/^[a-z]+$/.test(s)) return [...s].reduce((n, c) => n * 26 + (c.charCodeAt(0) - 96), 0);
  return NaN;
}
export function indexVergleich(a, b) {
  const ra = indexRang(a), rb = indexRang(b);
  if (Number.isNaN(ra) || Number.isNaN(rb)) return indexNorm(a).localeCompare(indexNorm(b), "de", { numeric: true });
  return ra - rb;
}
export function naechsterIndex(i) {
  const s = indexNorm(i);
  if (!s || s === "-") return "a";
  if (/^\d+$/.test(s)) return String(Number(s) + 1);
  if (/^[a-z]+$/.test(s)) {
    const n = indexRang(s) + 1;
    let x = n, t = "";
    while (x > 0) { const r = (x - 1) % 26; t = String.fromCharCode(97 + r) + t; x = Math.floor((x - 1) / 26); }
    return t;
  }
  return `${s}+`;
}
export const indexText = i => (indexNorm(i) && indexNorm(i) !== "-" ? indexNorm(i) : "–");

// ── Dateiname lesen ─────────────────────────────────────────────────────────
// Übliche Schemata: „A-101_c_Grundriss EG.pdf“, „TWP-0123 Index B Decke.pdf“,
// „Grundriss EG_A101_IdxC.pdf“, „ARC_EG_GR_101-c.dwg“, „Statik P12 Rev3.pdf“.
const ARTEN_WOERTER = [
  [/grundri(ss|ß)|\bgr\b/i, "grundriss"], [/schnitt|\bsn\b/i, "schnitt"], [/ansicht|\ban\b/i, "ansicht"],
  [/detail|\bdt\b/i, "detail"], [/lageplan/i, "lageplan"], [/statik|tragwerk|schal|bewehr|\btwp\b|positionsplan/i, "tragwerk"],
  [/\btga\b|heizung|l(ü|ue)ftung|sanit(ä|ae)r|elektro|hls|elt\b/i, "tga"], [/\.ifc$/i, "modell"],
];
const GESCHOSS = /\b(UG\d?|KG|EG|OG\s?\d|\d\.?\s?OG|DG|SG|TG|1\.\s?UG|2\.\s?UG)\b/i;

export function dateinameLesen(name = "") {
  const roh = String(name).replace(/\\/g, "/").split("/").pop();
  const endung = (roh.match(/\.([a-z0-9]{2,4})$/i)?.[1] || "").toLowerCase();
  let s = roh.replace(/\.[a-z0-9]{2,4}$/i, "");
  let index = "";
  // ausdrücklicher Index
  const ausdr = s.match(/(?:^|[\s_\-.(])(?:index|idx|ind|rev(?:ision)?|stand)[\s_\-.]*([a-z]{1,2}|\d{1,2})(?=$|[\s_\-.)])/i);
  if (ausdr) { index = ausdr[1]; s = s.replace(ausdr[0], " "); }
  // Plannummer: Kürzel + Zahl („A-101“, „TWP_0123“, „P12“), optional mit Unterteil („A-101.2“)
  let nummer = "";
  const nr = s.match(/(?:^|[\s_(])([A-Z]{1,4}[\s_-]?\d{2,5}(?:[._-]\d{1,3}(?![a-z]))?)(?=$|[\s_\-.)])/i)
    || s.match(/(?:^|[\s_(])(\d{3,6}(?:[._-]\d{1,3})?)(?=$|[\s_\-.)])/);
  if (nr) {
    nummer = nr[1].replace(/[\s_]/g, "-").toUpperCase();
    const pos = s.indexOf(nr[1]);
    // Index direkt hinter der Nummer: „A-101_c“, „A-101-C“, „A101c“
    if (!index) {
      const hinten = s.slice(pos + nr[1].length).match(/^[\s_-]?([a-z])(?=$|[\s_\-.])/i);
      if (hinten) { index = hinten[1]; s = s.slice(0, pos) + s.slice(pos + nr[1].length + hinten[0].length); }
      else s = s.slice(0, pos) + s.slice(pos + nr[1].length);
    } else s = s.slice(0, pos) + s.slice(pos + nr[1].length);
  }
  const titel = s.replace(/[_]+/g, " ").replace(/\s*-\s*$/, "").replace(/^\s*[-.]\s*/, "").replace(/\s{2,}/g, " ").trim();
  const art = (ARTEN_WOERTER.find(([re]) => re.test(roh)) || [])[1] || (endung === "ifc" ? "modell" : "sonstiges");
  const geschoss = (roh.replace(/_/g, " ").match(GESCHOSS)?.[1] || "").toUpperCase().replace(/\s/g, "");
  return { nummer, index: indexNorm(index), titel: titel || roh.replace(/\.[a-z0-9]{2,4}$/i, ""), art, geschoss, endung };
}

// ── Pläne und Stände ────────────────────────────────────────────────────────
export const staendeVon = (staende, planId) =>
  staende.filter(s => s.plan_id === planId).sort((a, b) => indexVergleich(a.plan_index, b.plan_index) || String(a.created_at).localeCompare(String(b.created_at)));

// Gültiger Stand: der jüngste freigegebene, sonst der jüngste überhaupt
export function aktuellerStand(staende, planId) {
  const st = staendeVon(staende, planId);
  return [...st].reverse().find(s => s.status === "freigegeben") || st.at(-1) || null;
}
export const juengsterStand = (staende, planId) => staendeVon(staende, planId).at(-1) || null;

// Neue Datei einem Plan zuordnen: gleiche Nummer → neuer Stand, sonst neuer Plan.
// Liefert den vorgeschlagenen Index und eine Warnung, wenn er nicht steigt.
export function dateiEinordnen(plaene, staende, info) {
  const nummer = String(info.nummer || "").trim().toUpperCase();
  const plan = nummer ? plaene.find(p => String(p.nummer).toUpperCase() === nummer) : null;
  if (!plan) return { plan: null, index: info.index || "", warnung: nummer ? null : "Keine Plannummer im Dateinamen erkannt." };
  const letzter = juengsterStand(staende, plan.id);
  let index = info.index || (letzter ? naechsterIndex(letzter.plan_index) : "");
  let warnung = null;
  if (letzter && indexVergleich(index, letzter.plan_index) <= 0) {
    warnung = info.index
      ? `Index ${indexText(info.index)} ist nicht neuer als der vorhandene Index ${indexText(letzter.plan_index)}.`
      : null;
    if (staendeVon(staende, plan.id).some(s => indexNorm(s.plan_index) === indexNorm(index))) index = naechsterIndex(letzter.plan_index);
  }
  return { plan, index, warnung };
}

// Freigeben: der Stand wird gültig, ältere Stände desselben Plans werden überholt.
// Ein neuer Vorabzug lässt den gültigen Stand unberührt.
export function freigabeAenderungen(staende, standId, { jetzt = new Date().toISOString() } = {}) {
  const s = staende.find(x => x.id === standId);
  if (!s) throw new Error("Planstand nicht gefunden");
  const aenderungen = [{ id: s.id, status: "freigegeben", freigegeben_am: jetzt }];
  for (const x of staende) {
    if (x.plan_id !== s.plan_id || x.id === s.id || x.status === "ueberholt") continue;
    if (indexVergleich(x.plan_index, s.plan_index) < 0) aenderungen.push({ id: x.id, status: "ueberholt" });
  }
  return aenderungen;
}

// ── Verteilung ──────────────────────────────────────────────────────────────
export const empfaengerSchluessel = e => String(e?.email || e?.name || "").trim().toLowerCase();

// Empfänger aus den Vergaben: beauftragte Nachunternehmer zuerst, dann alle Bieter mit E-Mail
export function empfaengerAusVergaben(vergaben = []) {
  const je = new Map();
  for (const v of vergaben) {
    for (const b of v.bieter || []) {
      const beauftragt = v.status === "vergeben" && v.vergeben_an === b.id;
      if (!beauftragt && !b.email) continue;
      const e = { name: b.name || "", email: b.email || "", firma: b.name || "", gewerk: v.titel || "", vergabe_id: v.id, beauftragt };
      const k = empfaengerSchluessel(e);
      if (!k) continue;
      const alt = je.get(k);
      if (!alt) { je.set(k, e); continue; }
      const gewerk = [...new Set([alt.gewerk, e.gewerk].filter(Boolean))].join(", ");
      je.set(k, beauftragt && !alt.beauftragt ? { ...e, gewerk } : { ...alt, gewerk, email: alt.email || e.email });
    }
  }
  return [...je.values()].sort((a, b) => (b.beauftragt - a.beauftragt) || a.name.localeCompare(b.name, "de"));
}

// Wer hat welchen Stand jedes Plans? je Empfänger und Plan: letzter erhaltener
// Index, bestätigt oder nicht, und ob ein neuerer gültiger Stand fehlt.
export function verteilerMatrix(plaene, staende, versand) {
  const standJe = new Map(staende.map(s => [s.id, s]));
  const empfaenger = new Map();
  for (const v of [...versand].sort((a, b) => String(a.versendet_am).localeCompare(String(b.versendet_am)))) {
    const k = empfaengerSchluessel(v.empfaenger);
    if (!k) continue;
    if (!empfaenger.has(k)) empfaenger.set(k, { schluessel: k, empfaenger: v.empfaenger, plaene: {} });
    const e = empfaenger.get(k);
    e.empfaenger = v.empfaenger;
    for (const sid of v.staende || []) {
      const s = standJe.get(sid);
      if (!s) continue;
      const alt = e.plaene[s.plan_id];
      if (alt && indexVergleich(alt.index, s.plan_index) > 0) continue;
      const gleich = alt && alt.stand_id === s.id;   // derselbe Stand erneut geschickt: Bestätigung bleibt
      e.plaene[s.plan_id] = { stand_id: s.id, index: s.plan_index, versand_id: v.id, versendet_am: v.versendet_am,
        geoeffnet_am: v.geoeffnet_am || (gleich ? alt.geoeffnet_am : null) || null,
        bestaetigt_am: v.bestaetigt_am || (gleich ? alt.bestaetigt_am : null) || null };
    }
  }
  const zeilen = [...empfaenger.values()].map(e => {
    let veraltet = 0, offen = 0;
    for (const p of plaene) {
      const z = e.plaene[p.id];
      if (!z) continue;
      const gueltig = aktuellerStand(staende, p.id);
      z.veraltet = !!(gueltig && gueltig.status === "freigegeben" && indexVergleich(z.index, gueltig.plan_index) < 0);
      if (z.veraltet) veraltet++;
      if (!z.bestaetigt_am) offen++;
    }
    return { ...e, veraltet, offen };
  });
  return zeilen.sort((a, b) => b.veraltet - a.veraltet || String(a.empfaenger.name).localeCompare(String(b.empfaenger.name), "de"));
}

// Je Plan: wie viele Empfänger haben den gültigen Stand, wie viele bestätigt, wie viele einen alten
export function verteilungJePlan(plaene, staende, versand) {
  const m = verteilerMatrix(plaene, staende, versand);
  return Object.fromEntries(plaene.map(p => {
    const gueltig = aktuellerStand(staende, p.id);
    let erhalten = 0, bestaetigt = 0, veraltet = 0;
    for (const e of m) {
      const z = e.plaene[p.id];
      if (!z) continue;
      if (z.veraltet) { veraltet++; continue; }
      if (gueltig && z.stand_id === gueltig.id) { erhalten++; if (z.bestaetigt_am) bestaetigt++; }
    }
    return [p.id, { erhalten, bestaetigt, veraltet }];
  }));
}

// Pläne, die ein Empfänger in alter Fassung hat: Vorschlag für den nächsten Versand
export function nachzuschicken(plaene, staende, versand) {
  return verteilerMatrix(plaene, staende, versand)
    .filter(e => e.veraltet)
    .map(e => ({ empfaenger: e.empfaenger, staende: plaene.filter(p => e.plaene[p.id]?.veraltet).map(p => aktuellerStand(staende, p.id).id) }));
}

export function versandPruefen(plaene, staende, staendeIds) {
  const hinweise = [];
  for (const id of staendeIds) {
    const s = staende.find(x => x.id === id);
    const p = s && plaene.find(x => x.id === s.plan_id);
    if (!s || !p) { hinweise.push("Ein Planstand fehlt."); continue; }
    if (s.status === "ueberholt") hinweise.push(`${p.nummer} Index ${indexText(s.plan_index)} ist überholt.`);
    else if (s.status !== "freigegeben") hinweise.push(`${p.nummer} Index ${indexText(s.plan_index)} ist noch nicht freigegeben (Vorabzug).`);
    if (!s.datei_pfad) hinweise.push(`${p.nummer} Index ${indexText(s.plan_index)} hat keine Datei.`);
  }
  return hinweise;
}

export function versandText({ empfaenger, staende: ids, nachricht = "", gueltig_bis }, link, { plaene, staende, projekt = {}, firma = {} }) {
  const zeilen = ids.map(id => {
    const s = staende.find(x => x.id === id);
    const p = s && plaene.find(x => x.id === s.plan_id);
    return p ? `- ${p.nummer} Index ${indexText(s.plan_index)}  ${p.titel}${s.status !== "freigegeben" ? " (Vorabzug)" : ""}` : null;
  }).filter(Boolean);
  const betreff = `Planlieferung ${projekt.name ? `${projekt.name}: ` : ""}${zeilen.length} ${zeilen.length === 1 ? "Plan" : "Pläne"}`;
  const bis = gueltig_bis ? new Date(gueltig_bis).toLocaleDateString("de-DE") : null;
  const text = [
    `Guten Tag${empfaenger?.name ? ` ${empfaenger.name}` : ""},`,
    "",
    `anbei erhalten Sie folgende Pläne${projekt.name ? ` für das Bauvorhaben ${projekt.name}${projekt.ort ? `, ${projekt.ort}` : ""}` : ""}:`,
    "",
    ...zeilen,
    ...(nachricht ? ["", nachricht] : []),
    "",
    "Die Pläne können Sie hier ansehen und herunterladen. Bitte bestätigen Sie dort den Empfang:",
    link,
    ...(bis ? ["", `Der Link ist bis ${bis} gültig.`] : []),
    "",
    "Ältere Stände dieser Pläne sind damit überholt und nicht mehr zu verwenden.",
    "",
    "Mit freundlichen Grüßen",
    firma.name || "",
  ].join("\n");
  return { betreff, text };
}

export const mailtoLink = (email, { betreff, text }) =>
  `mailto:${encodeURIComponent(email || "")}?subject=${encodeURIComponent(betreff)}&body=${encodeURIComponent(text)}`;

export function planLink(token, basis = (typeof location !== "undefined" ? `${location.origin}${location.pathname}` : "")) {
  return `${basis}?${PLAN_PARAM}=${encodeURIComponent(token)}`;
}

export function neuesPlanToken() {
  const b = new Uint8Array(32);
  globalThis.crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Ablage in Supabase Storage: <firma>/<projekt>/<plan>/<stand>-<name>
export function dateiPfad(firmaId, projektId, planId, standId, name) {
  const sauber = String(name || "plan").normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/ß/g, "ss")
    .replace(/[^A-Za-z0-9._-]+/g, "_").replace(/_+/g, "_").slice(-80) || "plan";
  return `${firmaId}/${projektId}/${planId}/${standId}-${sauber}`;
}

export const groesseText = b => (!b ? "" : b >= 1048576 ? `${(b / 1048576).toLocaleString("de-DE", { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

// ── Planliste und Empfangsnachweis zum Drucken ─────────────────────────────
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const tag = d => (d ? new Date(d).toLocaleDateString("de-DE") : "");

export function planlisteHtml({ plaene, staende, versand = [], projekt = {}, firma = {}, datum = new Date() }) {
  const jePlan = verteilungJePlan(plaene, staende, versand);
  const zeilen = [...plaene].sort((a, b) => String(a.nummer).localeCompare(String(b.nummer), "de", { numeric: true })).map(p => {
    const s = aktuellerStand(staende, p.id);
    const v = jePlan[p.id];
    return `<tr><td>${esc(p.nummer)}</td><td>${esc(p.titel)}</td><td>${esc(PLANART_LABEL[p.art] || "")}</td><td>${esc(p.geschoss || "")}</td>
<td class="m">${esc(indexText(s?.plan_index))}</td><td>${tag(s?.datum)}</td><td>${esc(PLANSTATUS[s?.status] || "")}</td><td class="r">${v.erhalten ? `${v.bestaetigt}/${v.erhalten}` : ""}${v.veraltet ? ` · ${v.veraltet} alt` : ""}</td></tr>`;
  }).join("");
  const matrix = verteilerMatrix(plaene, staende, versand);
  const empf = matrix.map(e => {
    const liste = plaene.filter(p => e.plaene[p.id]).map(p => {
      const z = e.plaene[p.id];
      return `${esc(p.nummer)} Index ${esc(indexText(z.index))}: ${z.bestaetigt_am ? `bestätigt ${tag(z.bestaetigt_am)}` : "nicht bestätigt"}${z.veraltet ? ", veraltet" : ""}`;
    });
    return `<tr><td>${esc(e.empfaenger.name)}</td><td>${esc(e.empfaenger.email || "")}</td><td>${liste.join("<br>")}</td></tr>`;
  }).join("");
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Planliste ${esc(projekt.name || "")}</title>
<style>body{font:10pt system-ui,sans-serif;color:#16181d;margin:16mm}h1{font-size:16pt;margin:0 0 4px}p{margin:0 0 12px;color:#555}
table{border-collapse:collapse;width:100%;margin-bottom:18px}th,td{border-bottom:1px solid #ddd;padding:5px 6px;text-align:left;vertical-align:top}
th{font-weight:600;border-bottom:1px solid #16181d}.m{font-family:ui-monospace,monospace}.r{text-align:right}h2{font-size:12pt;margin:18px 0 6px}</style></head><body>
<h1>Planliste${projekt.name ? ` · ${esc(projekt.name)}` : ""}</h1><p>${esc(firma.name || "")} · Stand ${tag(datum)} · ${plaene.length} Pläne</p>
<table><thead><tr><th>Plan-Nr.</th><th>Titel</th><th>Art</th><th>Geschoss</th><th>Index</th><th>Datum</th><th>Status</th><th class="r">Bestätigt</th></tr></thead><tbody>${zeilen}</tbody></table>
${matrix.length ? `<h2>Empfangsnachweis</h2><table><thead><tr><th>Empfänger</th><th>E-Mail</th><th>Pläne</th></tr></thead><tbody>${empf}</tbody></table>` : ""}
</body></html>`;
}
