// Bestellung bis Rechnungsprüfung (2.30): Bestellung beim Lieferanten,
// Lieferungen mit Lieferschein, Abgleich der Eingangsrechnung gegen Bestellung
// und Lieferung (Drei-Wege-Abgleich).
//
// Bestellung (Tabelle kalk_bestellungen, supabase-bestellungen.sql):
//   { id, nummer, titel, vergabe_id, lieferant: { name, email, telefon, ansprechpartner },
//     bestellt_am, liefertermin, lieferadresse, bemerkung, nachlass, skonto, storniert,
//     positionen: [{ key, artikelnummer, text, menge, einheit, ep }],
//     lieferungen: [{ id, datum, lieferschein, mengen: { key: menge }, datei_pfad, datei_name, notiz }],
//     rechnungen: [{ id, nummer, datum, netto, ust_satz, brutto, positionen: [{ key | null, artikel, text, menge, einheit, ep }],
//                    status: "offen" | "freigegeben" | "zurueckgewiesen", anerkannt, freigegeben_am, eingang_id, notiz, quelle }] }
// Preise netto. EP der Bestellung vor Nachlass; geprüft wird gegen EP × (1 − Nachlass).
// Rechenregel wie überall: Betrag = Menge × EP auf Cent, Summen aus Cent.

import { neueId } from "./lvBaum.js";
import { bieterSumme } from "./vergabe.js";

export const BESTELL_STATUS = {
  entwurf: "Entwurf", bestellt: "Bestellt", teilgeliefert: "Teilweise geliefert", geliefert: "Geliefert",
  abgerechnet: "Abgerechnet", storniert: "Storniert",
};
export const TOLERANZ = { preis: 0.005, menge: 0.001 };   // 0,5 % beim Preis, Rundung bei Mengen

const cent = x => Math.round((Number(x) || 0) * 100);
const eur = c => c / 100;
const betragC = (menge, ep) => Math.round((Number(menge) || 0) * (Number(ep) || 0) * 100);
const m3 = x => Math.round((Number(x) || 0) * 1000) / 1000;
const heuteIso = () => new Date().toLocaleDateString("sv-SE");

export function neueBestellung(felder = {}) {
  return { id: neueId(), nummer: null, titel: "", vergabe_id: null, lieferant: { name: "", email: "" }, bestellt_am: null, liefertermin: null,
    lieferadresse: "", bemerkung: "", nachlass: 0, skonto: 0, storniert: false, positionen: [], lieferungen: [], rechnungen: [], notiz: "", ...felder };
}
export const neuePosition = (felder = {}) => ({ key: neueId(), artikelnummer: "", text: "", menge: 0, einheit: "Stk", ep: 0, kostenart: "material", ...felder });
export const BESTELL_KOSTENARTEN = [["material", "Stoffe"], ["geraet", "Geräte"], ["sonstiges", "Sonstiges"]];

// Aus einer vergebenen Lieferanten- oder NU-Vergabe: Positionen mit den Preisen des Auftragnehmers
export function bestellungAusVergabe(v) {
  if (v.status !== "vergeben" || !v.vergeben_an) throw new Error("Die Vergabe ist noch nicht vergeben.");
  const b = (v.bieter || []).find(x => x.id === v.vergeben_an);
  if (!b) throw new Error("Auftragnehmer nicht gefunden");
  return neueBestellung({
    titel: v.titel || "", vergabe_id: v.id, nachlass: Number(b.nachlass) || 0, skonto: Number(b.skonto) || 0,
    lieferant: { name: b.name || "", email: b.email || "", telefon: b.telefon || "", ansprechpartner: b.ansprechpartner || "" },
    positionen: (v.zeilen || []).filter(z => z.inSumme !== false && Number(z.menge) > 0).map(z => ({
      key: z.key, artikelnummer: b.artikel?.[z.key] || "", text: [z.oz, z.kurztext].filter(Boolean).join(" "), menge: m3(z.menge), einheit: z.einheit || "",
      ep: Number(b.preise?.[z.key]) || 0, kostenart: v.art === "nu" ? "fremd" : (["material", "geraet", "sonstiges"].includes(z.kostenart) ? z.kostenart : "material"),
    })),
  });
}
export const vergabeSumme = v => bieterSumme(v.zeilen, (v.bieter || []).find(x => x.id === v.vergeben_an) || {}).netto;

export function summen(b) {
  const bruttoC = (b.positionen || []).reduce((s, p) => s + betragC(p.menge, p.ep), 0);
  const nachlassC = Math.round(bruttoC * (Number(b.nachlass) || 0) / 100);
  return { positionen: eur(bruttoC), nachlass: eur(nachlassC), netto: eur(bruttoC - nachlassC) };
}
export const epNetto = (b, p) => Math.round((Number(p.ep) || 0) * (1 - (Number(b.nachlass) || 0) / 100) * 10000) / 10000;

// ── Lieferungen ───────────────────────────────────────────────────────────
export function geliefert(b) {
  const je = new Map();
  for (const l of b.lieferungen || []) for (const [k, m] of Object.entries(l.mengen || {})) je.set(k, m3((je.get(k) || 0) + (Number(m) || 0)));
  return je;
}
export function offeneMengen(b) {
  const g = geliefert(b);
  return Object.fromEntries((b.positionen || []).map(p => [p.key, m3(Math.max(0, (Number(p.menge) || 0) - (g.get(p.key) || 0)))]));
}
export function lieferstand(b) {
  const g = geliefert(b);
  let voll = 0, teil = 0, ueber = [];
  for (const p of b.positionen || []) {
    const x = g.get(p.key) || 0, soll = Number(p.menge) || 0;
    if (x > soll + TOLERANZ.menge) ueber.push(p.key);
    if (x >= soll - TOLERANZ.menge) voll++; else if (x > 0) teil++;
  }
  const n = (b.positionen || []).length;
  return { voll: n > 0 && voll === n, teil: teil > 0 || (voll > 0 && voll < n), ueber, anteil: n ? voll / n : 0 };
}
export function neueLieferung(b, felder = {}) {
  return { id: neueId(), datum: heuteIso(), lieferschein: "", mengen: offeneMengen(b), datei_pfad: null, datei_name: "", notiz: "", ...felder };
}

// ── Rechnungen ────────────────────────────────────────────────────────────
const zaehlt = r => r.status !== "zurueckgewiesen";
export function berechnet(b, { ohne = null } = {}) {
  const je = new Map();
  for (const r of b.rechnungen || []) {
    if (!zaehlt(r) || r.id === ohne) continue;
    // freigegeben: nur die anerkannte Menge zählt (gekürzte Mengen dürfen später noch berechnet werden)
    for (const p of r.positionen || []) if (p.key) je.set(p.key, m3((je.get(p.key) || 0) + (Number(r.status === "freigegeben" && p.anerkannt_menge != null ? p.anerkannt_menge : p.menge) || 0)));
  }
  return je;
}

export function status(b) {
  if (b.storniert) return "storniert";
  if (!b.bestellt_am) return "entwurf";
  const l = lieferstand(b);
  if (!l.voll) return l.teil ? "teilgeliefert" : "bestellt";
  const g = geliefert(b), be = berechnet(b);
  const alles = (b.positionen || []).every(p => (be.get(p.key) || 0) >= (g.get(p.key) || 0) - TOLERANZ.menge);
  const offen = (b.rechnungen || []).some(r => r.status === "offen");
  return alles && !offen && (b.rechnungen || []).length ? "abgerechnet" : "geliefert";
}
export const ueberfaellig = (b, heute = heuteIso()) => !!b.liefertermin && b.liefertermin < heute && ["bestellt", "teilgeliefert"].includes(status(b));

// Rechnungsentwurf aus dem Gelieferten, das noch nicht berechnet ist (Papierrechnung abtippen)
export function rechnungAusLieferungen(b, felder = {}) {
  const g = geliefert(b), be = berechnet(b);
  const positionen = (b.positionen || []).map(p => ({ key: p.key, artikel: p.artikelnummer, text: p.text, einheit: p.einheit, ep: epNetto(b, p),
    menge: m3(Math.max(0, (g.get(p.key) || 0) - (be.get(p.key) || 0))) })).filter(p => p.menge > 0);
  const netto = eur(positionen.reduce((s, p) => s + betragC(p.menge, p.ep), 0));
  return { id: neueId(), nummer: "", datum: heuteIso(), netto, ust_satz: 19, brutto: eur(Math.round(cent(netto) * 1.19)), positionen, status: "offen", quelle: "manuell", notiz: "", ...felder };
}

// E-Rechnung (eRechnungLesen.js) den Bestellpositionen zuordnen: Artikelnummer, sonst Text
const norm = s => String(s || "").toLowerCase().replace(/[^a-z0-9äöüß]+/g, " ").trim();
function aehnlich(a, b) {
  const wa = new Set(norm(a).split(" ").filter(w => w.length > 2)), wb = new Set(norm(b).split(" ").filter(w => w.length > 2));
  if (!wa.size || !wb.size) return 0;
  let n = 0; for (const w of wa) if (wb.has(w)) n++;
  return n / Math.max(wa.size, wb.size);
}
export function rechnungAusERechnung(b, e) {
  const frei = new Set((b.positionen || []).map(p => p.key));
  const nachArtikel = new Map((b.positionen || []).filter(p => p.artikelnummer).map(p => [norm(p.artikelnummer).replace(/\s/g, ""), p]));
  const positionen = (e.positionen || []).map(x => {
    let p = [x.artikel, x.kundenArtikel].map(a => a && nachArtikel.get(norm(a).replace(/\s/g, ""))).find(Boolean);
    if (!p) {
      const best = (b.positionen || []).filter(q => frei.has(q.key)).map(q => ({ q, s: aehnlich(`${x.text} ${x.beschreibung || ""}`, q.text) })).sort((a1, a2) => a2.s - a1.s)[0];
      if (best && best.s >= 0.5) p = best.q;
    }
    if (p) frei.delete(p.key);
    return { key: p?.key || null, artikel: x.artikel || "", text: x.text || "", menge: Number(x.menge) || 0, einheit: x.einheit || "", ep: Number(x.ep) || 0, betrag: x.betrag };
  });
  const s = e.summen || {};
  const ust = (e.steuern || [])[0]?.satz ?? (s.netto && s.brutto ? Math.round((s.brutto / s.netto - 1) * 100) : 19);
  return { id: neueId(), nummer: e.nummer || "", datum: e.datum || heuteIso(), netto: s.netto ?? eur(positionen.reduce((a, p) => a + betragC(p.menge, p.ep), 0)),
    ust_satz: ust, brutto: s.brutto ?? null, positionen, status: "offen", quelle: "e-rechnung", bestellnummer: e.bestellnummer || "", notiz: "" };
}

// Drei-Wege-Abgleich: je Bestellposition bestellt / geliefert / schon berechnet / jetzt berechnet,
// Preis gegen Bestellpreis nach Nachlass. Anerkannt wird höchstens das Gelieferte abzüglich bereits
// Berechnetem, zum Bestellpreis; Positionen ohne Bestellung werden nicht anerkannt.
export function rechnungPruefen(b, r) {
  const g = geliefert(b), vorher = berechnet(b, { ohne: r.id });
  const nachKey = new Map((b.positionen || []).map(p => [p.key, p]));
  const jetzt = new Map();
  for (const x of r.positionen || []) if (x.key && nachKey.has(x.key)) {
    const e = jetzt.get(x.key) || { menge: 0, betragC: 0 };
    e.menge = m3(e.menge + (Number(x.menge) || 0)); e.betragC += betragC(x.menge, x.ep);
    jetzt.set(x.key, e);
  }
  const zeilen = [], hinweise = [];
  let gefordertC = 0, anerkanntC = 0;
  for (const [key, e] of jetzt) {
    const p = nachKey.get(key);
    const epSoll = epNetto(b, p), epIst = e.menge ? e.betragC / 100 / e.menge : 0;
    const lieferung = g.get(key) || 0, schon = vorher.get(key) || 0;
    const frei = m3(Math.max(0, lieferung - schon));
    const anerkMenge = Math.min(e.menge, frei);
    const anerkC = betragC(anerkMenge, Math.min(epIst, epSoll));
    const z = { key, text: p.text, einheit: p.einheit, bestellt: Number(p.menge) || 0, geliefert: lieferung, vorher: schon, menge: e.menge, epSoll, epIst: Math.round(epIst * 10000) / 10000,
      gefordert: eur(e.betragC), anerkannt: eur(anerkC), anerkanntMenge: m3(anerkMenge), abweichungen: [] };
    if (e.menge > frei + TOLERANZ.menge) z.abweichungen.push(lieferung <= schon + TOLERANZ.menge
      ? (schon > 0 ? "schon vollständig berechnet" : "noch nicht geliefert")
      : `${m3(e.menge - frei).toLocaleString("de-DE")} ${p.einheit} mehr als geliefert`);
    if (epIst > epSoll * (1 + TOLERANZ.preis) + 0.00005) z.abweichungen.push(`Preis ${(epIst).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} statt ${epSoll.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`);
    if (schon + e.menge > (Number(p.menge) || 0) + TOLERANZ.menge && lieferung > (Number(p.menge) || 0) + TOLERANZ.menge) z.abweichungen.push("mehr als bestellt");
    gefordertC += e.betragC; anerkanntC += anerkC;
    zeilen.push(z);
  }
  const fremd = (r.positionen || []).filter(x => !x.key || !nachKey.has(x.key));
  for (const x of fremd) {
    const c = x.betrag != null ? cent(x.betrag) : betragC(x.menge, x.ep);
    gefordertC += c;
    zeilen.push({ key: null, text: x.text || x.artikel || "Position", einheit: x.einheit, bestellt: 0, geliefert: 0, vorher: 0, menge: Number(x.menge) || 0, epSoll: null,
      epIst: Number(x.ep) || 0, gefordert: eur(c), anerkannt: 0, abweichungen: ["nicht bestellt"] });
  }
  const kopfC = r.netto != null && r.netto !== "" ? cent(r.netto) : gefordertC;
  if (Math.abs(kopfC - gefordertC) > 1) hinweise.push(`Netto laut Rechnung ${eur(kopfC).toLocaleString("de-DE", { minimumFractionDigits: 2 })} € passt nicht zur Summe der Positionen ${eur(gefordertC).toLocaleString("de-DE", { minimumFractionDigits: 2 })} €.`);
  if (r.brutto != null && r.netto != null && r.ust_satz != null && Math.abs(cent(r.brutto) - Math.round(kopfC * (1 + Number(r.ust_satz) / 100))) > 2)
    hinweise.push("Brutto passt nicht zu Netto und Umsatzsteuer.");
  if (!(r.positionen || []).length) hinweise.push("Die Rechnung hat keine Positionen.");
  const doppelt = (b.rechnungen || []).find(x => x.id !== r.id && zaehlt(x) && r.nummer && norm(x.nummer) === norm(r.nummer));
  if (doppelt) hinweise.push(`Rechnungsnummer ${r.nummer} ist schon erfasst.`);
  const kuerzung = eur(Math.max(0, kopfC - anerkanntC));
  const abweichend = zeilen.filter(z => z.abweichungen.length).length;
  return { zeilen, hinweise, gefordert: eur(kopfC), anerkannt: eur(anerkanntC), kuerzung, abweichend,
    stimmt: !abweichend && !hinweise.length && kuerzung < 0.01 };
}

export function rechnungFreigeben(b, rechnungId, { anerkannt = null, jetzt = new Date().toISOString() } = {}) {
  return { ...b, rechnungen: b.rechnungen.map(r => {
    if (r.id !== rechnungId) return r;
    const p = rechnungPruefen(b, r);
    const rest = new Map(p.zeilen.filter(z => z.key).map(z => [z.key, z.anerkanntMenge]));
    const positionen = (r.positionen || []).map(x => {
      if (!x.key || !rest.has(x.key)) return { ...x, anerkannt_menge: 0 };
      const m = Math.min(Number(x.menge) || 0, rest.get(x.key));
      rest.set(x.key, m3(rest.get(x.key) - m));
      return { ...x, anerkannt_menge: m3(m) };
    });
    return { ...r, positionen, status: "freigegeben", anerkannt: anerkannt ?? p.anerkannt, kuerzung: Math.max(0, Math.round((p.gefordert - (anerkannt ?? p.anerkannt)) * 100) / 100), freigegeben_am: jetzt };
  }) };
}

// Eingangsrechnung für die Finanzen (Tabelle eingangsrechnungen): anerkannter Betrag
export function eingangsrechnungAus(b, r, { baustelleId = null } = {}) {
  const netto = Number(r.anerkannt ?? r.netto) || 0;
  const ust = Number(r.ust_satz ?? 19);
  return { projekt_id: baustelleId, lieferant: b.lieferant?.name || "Lieferant", rechnungsnr: r.nummer || "", datum: r.datum || heuteIso(),
    netto: Math.round(netto * 100) / 100, ust_satz: ust, brutto: eur(Math.round(cent(netto) * (1 + ust / 100))),
    skonto_prozent: Number(b.skonto) || null, notiz: `Bestellung ${b.nummer ? `B-${String(b.nummer).padStart(3, "0")}` : ""} geprüft in Polaris${r.kuerzung > 0 ? `, gekürzt um ${r.kuerzung.toLocaleString("de-DE", { minimumFractionDigits: 2 })} €` : ""}`.trim() };
}

// ── Ist-Kosten fürs Controlling ───────────────────────────────────────────
// Freigegebene Lieferantenrechnungen bis zum Stichtag, anerkannter Betrag nach der
// Kostenart der Positionen. Nachunternehmerleistung („fremd“) kommt aus den
// NU-Rechnungen und wird hier ausgelassen, damit nichts doppelt zählt.
export function kostenAusBestellungen(liste, { bis = null } = {}) {
  const c = { material: 0, geraet: 0, sonstiges: 0 };
  let n = 0;
  for (const b of liste || []) {
    if (b.storniert) continue;
    const nachKey = new Map((b.positionen || []).map(p => [p.key, p]));
    for (const r of b.rechnungen || []) {
      if (r.status !== "freigegeben" || (bis && r.datum && r.datum > bis)) continue;
      const gewicht = { material: 0, geraet: 0, sonstiges: 0, fremd: 0 };
      for (const x of r.positionen || []) {
        const p = x.key && nachKey.get(x.key);
        if (!p) continue;
        const ka = p.kostenart || "material";
        gewicht[ka in gewicht ? ka : "material"] += betragC(x.anerkannt_menge ?? x.menge, epNetto(b, p));
      }
      const summe = Object.values(gewicht).reduce((a, x) => a + x, 0);
      const anerkanntC = cent(r.anerkannt ?? r.netto);
      if (!summe) { if (!(b.positionen || []).every(p => p.kostenart === "fremd")) { c.material += anerkanntC; n++; } continue; }
      for (const ka of Object.keys(c)) c[ka] += Math.round(anerkanntC * gewicht[ka] / summe);
      if (gewicht.fremd < summe) n++;
    }
  }
  return n ? { material: eur(c.material), geraet: eur(c.geraet), sonstiges: eur(c.sonstiges), rechnungen: n } : null;
}

// ── Übersicht ─────────────────────────────────────────────────────────────
export function uebersicht(liste, heute = heuteIso()) {
  let offenC = 0, ueber = 0, pruefen = 0, kuerzungC = 0;
  for (const b of liste || []) {
    const st = status(b);
    if (["bestellt", "teilgeliefert"].includes(st)) {
      const g = geliefert(b);
      offenC += (b.positionen || []).reduce((s, p) => s + betragC(Math.max(0, (Number(p.menge) || 0) - (g.get(p.key) || 0)), epNetto(b, p)), 0);
    }
    if (ueberfaellig(b, heute)) ueber++;
    for (const r of b.rechnungen || []) {
      if (r.status === "offen") pruefen++;
      if (r.status === "freigegeben") kuerzungC += cent(r.kuerzung);
    }
  }
  return { offenBestellt: eur(offenC), ueberfaellig: ueber, zuPruefen: pruefen, gekuerzt: eur(kuerzungC) };
}

export const bestellNr = b => (b?.nummer ? `B-${String(b.nummer).padStart(3, "0")}` : "Entwurf");

// ── Bestellung als Dokument und E-Mail ─────────────────────────────────────
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const euroText = x => (Number(x) || 0).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const mengeText = x => (Number(x) || 0).toLocaleString("de-DE", { maximumFractionDigits: 3 });
const datumText = d => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00`).toLocaleDateString("de-DE") : "");

export function bestellungHtml(b, { projekt = {}, firma = {} } = {}) {
  const s = summen(b);
  const zeilen = (b.positionen || []).map((p, i) => `<tr><td>${i + 1}</td><td>${esc(p.artikelnummer)}</td><td>${esc(p.text)}</td><td class="r">${mengeText(p.menge)}</td><td>${esc(p.einheit)}</td><td class="r">${euroText(p.ep)}</td><td class="r">${euroText(eur(betragC(p.menge, p.ep)))}</td></tr>`).join("");
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Bestellung ${esc(bestellNr(b))}</title>
<style>body{font:10pt system-ui,sans-serif;color:#16181d;margin:16mm}h1{font-size:16pt;margin:24px 0 4px}.kopf{display:flex;justify-content:space-between;gap:24px}
table{border-collapse:collapse;width:100%;margin:16px 0}th,td{border-bottom:1px solid #ddd;padding:5px 6px;text-align:left;vertical-align:top}th{border-bottom:1px solid #16181d;font-weight:600}.r{text-align:right}
.summe td{border:none}.summe .b{font-weight:600;border-top:1px solid #16181d}p{margin:4px 0}</style></head><body>
<div class="kopf"><div><b>${esc(firma.name || "")}</b><br>${esc(firma.strasse || "")}<br>${esc([firma.plz, firma.ort].filter(Boolean).join(" "))}</div>
<div>${esc(b.lieferant?.name || "")}${b.lieferant?.ansprechpartner ? `<br>z. Hd. ${esc(b.lieferant.ansprechpartner)}` : ""}${b.lieferant?.email ? `<br>${esc(b.lieferant.email)}` : ""}</div></div>
<h1>Bestellung ${esc(bestellNr(b))}</h1>
<p>Datum: ${datumText(b.bestellt_am || heuteIso())}${projekt.name ? ` · Bauvorhaben: ${esc(projekt.name)}${projekt.ort ? `, ${esc(projekt.ort)}` : ""}` : ""}</p>
${b.liefertermin ? `<p>Liefertermin: <b>${datumText(b.liefertermin)}</b></p>` : ""}${b.lieferadresse ? `<p>Lieferanschrift: ${esc(b.lieferadresse)}</p>` : ""}
<table><thead><tr><th>Pos.</th><th>Artikel-Nr.</th><th>Bezeichnung</th><th class="r">Menge</th><th>ME</th><th class="r">EP €</th><th class="r">GP €</th></tr></thead><tbody>${zeilen}</tbody></table>
<table class="summe" style="width:auto;margin-left:auto"><tr><td>Summe Positionen</td><td class="r">${euroText(s.positionen)} €</td></tr>
${s.nachlass ? `<tr><td>Nachlass ${mengeText(b.nachlass)} %</td><td class="r">−${euroText(s.nachlass)} €</td></tr>` : ""}<tr class="b"><td class="b">Bestellwert netto</td><td class="r b">${euroText(s.netto)} €</td></tr></table>
${b.bemerkung ? `<p>${esc(b.bemerkung).replace(/\n/g, "<br>")}</p>` : ""}
<p>Bitte geben Sie auf Lieferschein und Rechnung die Bestellnummer ${esc(bestellNr(b))}${projekt.name ? ` und das Bauvorhaben` : ""} an. Wir prüfen Rechnungen gegen Bestellung und Lieferschein; berechnet werden kann nur, was bestellt und geliefert ist.</p>
${b.skonto ? `<p>Vereinbart: ${mengeText(b.skonto)} % Skonto.</p>` : ""}
</body></html>`;
}

export function bestellText(b, { projekt = {}, firma = {} } = {}) {
  const s = summen(b);
  const betreff = `Bestellung ${bestellNr(b)}${projekt.name ? ` – ${projekt.name}` : ""}`;
  const text = [
    `Guten Tag${b.lieferant?.ansprechpartner ? ` ${b.lieferant.ansprechpartner}` : ""},`, "",
    `hiermit bestellen wir${projekt.name ? ` für das Bauvorhaben ${projekt.name}${projekt.ort ? `, ${projekt.ort}` : ""}` : ""}:`, "",
    ...(b.positionen || []).map(p => `- ${mengeText(p.menge)} ${p.einheit} ${p.text}${p.artikelnummer ? ` (Art.-Nr. ${p.artikelnummer})` : ""} à ${euroText(p.ep)} €`), "",
    `Bestellwert netto: ${euroText(s.netto)} €${s.nachlass ? ` (nach ${mengeText(b.nachlass)} % Nachlass)` : ""}`,
    ...(b.liefertermin ? [`Liefertermin: ${datumText(b.liefertermin)}`] : []), ...(b.lieferadresse ? [`Lieferanschrift: ${b.lieferadresse}`] : []),
    ...(b.bemerkung ? ["", b.bemerkung] : []), "",
    `Bitte bestätigen Sie die Bestellung und geben Sie auf Lieferschein und Rechnung die Bestellnummer ${bestellNr(b)} an.`, "",
    "Mit freundlichen Grüßen", firma.name || "",
  ].join("\n");
  return { betreff, text };
}

// Rückfrage zur Rechnung mit den Abweichungen
export function pruefText(b, r, p, { firma = {} } = {}) {
  const betreff = `Ihre Rechnung ${r.nummer || ""} zu Bestellung ${bestellNr(b)}`.trim();
  const zeilen = p.zeilen.filter(z => z.abweichungen.length).map(z => `- ${z.text}: ${z.abweichungen.join(", ")}`);
  const text = [
    "Guten Tag,", "",
    `bei der Prüfung Ihrer Rechnung ${r.nummer || ""} vom ${datumText(r.datum)} gegen unsere Bestellung ${bestellNr(b)} und die Lieferscheine sind uns folgende Abweichungen aufgefallen:`, "",
    ...zeilen, ...p.hinweise.map(h => `- ${h}`), "",
    `Gefordert: ${euroText(p.gefordert)} € netto, anerkannt: ${euroText(p.anerkannt)} € netto.`,
    p.kuerzung > 0 ? `Wir kürzen die Rechnung um ${euroText(p.kuerzung)} € netto. Bitte senden Sie uns eine Gutschrift oder eine korrigierte Rechnung.` : "",
    "", "Mit freundlichen Grüßen", firma.name || "",
  ].filter(x => x !== null).join("\n");
  return { betreff, text };
}

// ── Wareneingang auf der Baustelle ────────────────────────────────────────
// Was die Baustelle sieht (ohne Preise): offene Mengen je Position
export function fuerBaustelle(b) {
  const off = offeneMengen(b);
  return { id: b.id, nummer: b.nummer, titel: b.titel, lieferant: b.lieferant?.name || "", liefertermin: b.liefertermin, lieferadresse: b.lieferadresse, bemerkung: b.bemerkung,
    positionen: (b.positionen || []).map(p => ({ key: p.key, artikelnummer: p.artikelnummer, text: p.text, menge: p.menge, einheit: p.einheit, offen: off[p.key] ?? 0 })),
    lieferungen: (b.lieferungen || []).map(l => ({ id: l.id, datum: l.datum, lieferschein: l.lieferschein, mengen: l.mengen, erfasst_name: l.erfasst_name || "", quelle: l.quelle || "buero" })),
    vollstaendig: lieferstand(b).voll };
}

// Meldung der Baustelle prüfen und als Lieferung anlegen (Regeln wie wareneingang_melden)
export function wareneingangLieferung(b, eingabe, { name = "", von = null, jetzt = heuteIso() } = {}) {
  const keys = new Set((b.positionen || []).map(p => p.key));
  const mengen = {};
  for (const [k, m] of Object.entries(eingabe.mengen || {})) {
    const n = Number(m);
    if (!keys.has(k)) throw new Error("Unbekannte Position");
    if (!Number.isFinite(n) || n < 0 || n > 100000) throw new Error("Menge ungültig");
    if (n > 0) mengen[k] = m3(n);
  }
  if (!Object.keys(mengen).length) throw new Error("Bitte mindestens eine gelieferte Menge angeben");
  const datum = /^\d{4}-\d{2}-\d{2}$/.test(eingabe.datum || "") && eingabe.datum <= jetzt ? eingabe.datum : jetzt;
  return { id: neueId(), datum, lieferschein: String(eingabe.lieferschein || "").trim().slice(0, 60), mengen, notiz: String(eingabe.notiz || "").slice(0, 1000),
    datei_pfad: eingabe.datei_pfad || null, datei_name: String(eingabe.datei_name || "").slice(0, 120), erfasst_name: name, erfasst_von: von, quelle: "baustelle" };
}
