// Arbeitskalkulation: Vergabeergebnisse übernehmen. Die Arbeitskalkulation ist
// das Budget der Baustelle; nach der Vergabe ersetzen die tatsächlichen Preise
// die kalkulierten Kosten:
// - NU-Vergabe: die Ansätze der vergebenen Positionen werden durch einen
//   Fremdleistungs-Ansatz zum vergebenen EP (nach Nachlass) ersetzt.
// - Lieferanten-Vergabe: der Preis der vergebenen Stoffe/Geräte wird in allen
//   Ansätzen mit dieser Ressource übernommen.
// Der Erlös bleibt beim Auftrag (Controlling), hier ändern sich nur die Kosten.
// Ergebnis je Vergabe: Budget, Vergabesumme, Vergabeerfolg (Budget − Vergabe).

import { neueId, rundeCent } from "./lvBaum.js";
import { MITTELLOHN_ID } from "./rechenkern.js";

export const MARKE = "Vergabe:";
const markeVon = v => `${MARKE}${v.id}`;

function auftragnehmer(v) {
  const b = (v.bieter || []).find(x => x.id === v.vergeben_an);
  return b ? { ...b, faktor: 1 - (Number(b.nachlass) || 0) / 100 } : null;
}

// Zeile der Vergabe → Position der Arbeitskalkulation: über die OZ, sonst den Kurztext
function finder(knoten) {
  const pos = knoten.filter(k => k.typ === "position");
  const nachOz = new Map(), nachText = new Map();
  for (const k of pos) {
    if (k.oz) nachOz.set(k.oz, nachOz.has(k.oz) ? null : k);
    const t = String(k.kurztext || "").trim().toLowerCase();
    if (t) nachText.set(t, nachText.has(t) ? null : k);
  }
  return z => (z.oz && nachOz.get(z.oz)) || nachText.get(String(z.kurztext || "").trim().toLowerCase()) || null;
}

const schluesselVon = a => (a.ressource_id ? `r:${a.ressource_id}` : `t:${a.kostenart}:${String(a.bezeichnung).trim().toLowerCase()}:${a.einheit}`);

export function vergabenUebernehmen(knoten, ansaetze, vergaben) {
  const finde = finder(knoten || []);
  const neu = [], loeschen = new Set(), preisNeu = new Map(), knotenAendern = [];
  const bericht = [], nichtGefunden = [];
  const nachKnoten = new Map();
  for (const a of ansaetze || []) { if (!nachKnoten.has(a.knoten_id)) nachKnoten.set(a.knoten_id, []); nachKnoten.get(a.knoten_id).push(a); }

  for (const v of (vergaben || []).filter(x => x.status === "vergeben")) {
    const b = auftragnehmer(v);
    if (!b) continue;
    let budget = 0, summe = 0, positionen = 0;
    if (v.art === "nu") {
      for (const z of v.zeilen || []) {
        const ep = b.preise?.[z.key];
        if (ep == null) continue;
        const k = finde(z);
        if (!k) { nichtGefunden.push(`${v.titel}: ${z.oz || z.kurztext}`); continue; }
        const preis = rundeCent(Number(ep) * b.faktor);
        const menge = Number(k.menge) || 0;
        if (z.inSumme !== false) { budget += (Number(z.budgetEp) || 0) * menge; summe += preis * menge; }
        positionen++;
        for (const a of nachKnoten.get(k.id) || []) loeschen.add(a.id);
        const sort = Math.min(0, ...(nachKnoten.get(k.id) || []).map(a => a.sort)) - 1024;
        neu.push({ id: neueId(), knoten_id: k.id, sort, kostenart: "fremd", ressource_id: null, bezeichnung: `NU ${b.name || ""}`.trim(), einheit: k.einheit || "",
          menge_je_me: 1, faktor: 1, preis, formel: null, kommentar: `${markeVon(v)} ${v.titel || ""}`.trim() });
        knotenAendern.push({ id: k.id, felder: { extra: { ...(k.extra || {}), vergabe: { id: v.id, titel: v.titel || "", auftragnehmer: b.name || "", ep: preis, budgetEp: Number(z.budgetEp) || 0 } } } });
      }
    } else {
      for (const z of v.zeilen || []) {
        const ep = b.preise?.[z.key];
        if (ep == null) continue;
        const preis = Math.round(Number(ep) * b.faktor * 10000) / 10000;
        let treffer = 0;
        for (const a of ansaetze || []) {
          if (loeschen.has(a.id) || a.ressource_id === MITTELLOHN_ID || schluesselVon(a) !== z.key) continue;
          preisNeu.set(a.id, { preis, kommentar: `${markeVon(v)} ${b.name || ""}`.trim() });
          treffer++;
        }
        if (!treffer) { nichtGefunden.push(`${v.titel}: ${z.kurztext || z.key}`); continue; }
        budget += (Number(z.budgetEp) || 0) * (Number(z.menge) || 0);
        summe += preis * (Number(z.menge) || 0);
        positionen += treffer;
      }
    }
    if (positionen) bericht.push({ vergabeId: v.id, titel: v.titel || "", art: v.art, auftragnehmer: b.name || "", positionen,
      budget: rundeCent(budget), vergabe: rundeCent(summe), erfolg: rundeCent(budget - summe) });
  }
  const aendern = [...preisNeu].filter(([id]) => !loeschen.has(id)).map(([id, f]) => ({ id, felder: f }));
  return {
    ansaetze: { neu, aendern, loeschen: [...loeschen] },
    knoten: { aendern: knotenAendern },
    bericht, nichtGefunden,
    erfolg: rundeCent(bericht.reduce((s, x) => s + x.erfolg, 0)),
  };
}

// Änderungen auf eine Ansatzliste anwenden (für das Speichern mit „aktuell“)
export function ansaetzeNachher(ansaetze, ae) {
  const weg = new Set(ae.loeschen);
  const f = new Map(ae.aendern.map(x => [x.id, x.felder]));
  return [...(ansaetze || []).filter(a => !weg.has(a.id)).map(a => (f.has(a.id) ? { ...a, ...f.get(a.id) } : a)), ...ae.neu];
}
