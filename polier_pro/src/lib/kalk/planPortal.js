// Planportal im Demo-Modus: dieselben Daten wie kalk_planportal_daten, aus dem
// localStorage dieses Browsers; Dateien aus IndexedDB (planDateien.js).
const DEMO = "polaris-kalkulation-demo";
const lesen = () => { try { return JSON.parse(localStorage.getItem(DEMO) || "null"); } catch { return null; } };
const schreiben = d => { try { localStorage.setItem(DEMO, JSON.stringify(d)); } catch { /* voll */ } };

export function demoPlanVersand(token) {
  const d = lesen();
  if (!d || !token) return null;
  const v = (d.planversand || []).find(x => x.token === token);
  return v ? { d, v } : null;
}

export async function demoPlanPortalDaten(token, { jetzt = new Date().toISOString() } = {}) {
  const f = demoPlanVersand(token);
  if (!f) return null;
  const { d, v } = f;
  if (!v.geoeffnet_am) { v.geoeffnet_am = jetzt; schreiben(d); }
  const p = (d.projekte || []).find(x => x.id === v.kalk_projekt_id) || {};
  const abgelaufen = !!(v.gueltig_bis && v.gueltig_bis < jetzt);
  const { demoDateiLaden } = await import("./planDateien.js");
  const plaene = [];
  for (const sid of v.staende) {
    const s = (d.planstaende || []).find(x => x.id === sid);
    const pl = s && (d.plaene || []).find(x => x.id === s.plan_id);
    if (!s || !pl) continue;
    let url = null;
    if (!abgelaufen && s.datei_pfad) { const blob = await demoDateiLaden(s.datei_pfad).catch(() => null); if (blob) url = URL.createObjectURL(blob); }
    plaene.push({ stand_id: s.id, nummer: pl.nummer, titel: pl.titel, art: pl.art, geschoss: pl.geschoss, massstab: pl.massstab, index: s.plan_index,
      datum: s.datum, aenderung: s.aenderung, status: s.status, datei_name: s.datei_name, datei_groesse: s.datei_groesse, url });
  }
  plaene.sort((a, b) => String(a.nummer).localeCompare(String(b.nummer), "de", { numeric: true }));
  return { firma: { name: "Demo GmbH" }, projekt: { name: p.name, ort: p.ort, nummer: p.nummer }, empfaenger: { name: v.empfaenger?.name, firma: v.empfaenger?.firma },
    nachricht: v.nachricht, versendet_am: v.versendet_am, gueltig_bis: v.gueltig_bis, abgelaufen, bestaetigt_am: v.bestaetigt_am, bestaetigt_name: v.bestaetigt_name, plaene };
}

export function demoPlanPortalBestaetigen(token, name, { jetzt = new Date().toISOString() } = {}) {
  const f = demoPlanVersand(token);
  if (!f) throw new Error("Link nicht gültig");
  const n = String(name || "").trim().slice(0, 120);
  if (n.length < 2) throw new Error("Bitte Ihren Namen angeben");
  if (!f.v.bestaetigt_am) { Object.assign(f.v, { bestaetigt_am: jetzt, bestaetigt_name: n, geoeffnet_am: f.v.geoeffnet_am || jetzt }); schreiben(f.d); }
  return f.v.bestaetigt_am;
}
