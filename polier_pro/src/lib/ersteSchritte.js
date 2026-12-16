// Geführter Start: Checkliste aus dem Schnellstart der Rolle (hilfe/schnellstart.js).
// Manche Schritte erkennt Polaris selbst an den Daten, die anderen hakt die
// Person ab. Fortschritt und „ausgeblendet“ liegen je Person im Gerät.
import { schnellstartFuer } from "../hilfe/schnellstart.js";

// kontext: { eigeneFirma, kalkulationsgrundlagen, stammpositionen, projekte, profil }
export const PRUEFUNGEN = {
  firma:           k => !!String(k.eigeneFirma?.steuernummer || "").trim(),
  mittellohn:      k => (k.kalkulationsgrundlagen?.mittellohn?.lohngruppen || []).some(g => Number(g.stundenlohn) > 0),
  stammpositionen: k => (k.stammpositionen || []).length > 0,
  baustelle:       k => (k.projekte || []).some(p => !p.archiviert),
  profil:          k => !!String(k.profil?.vorname || "").trim() && !!String(k.profil?.nachname || "").trim(),
};

export const speicherSchluessel = profilId => `polaris-erste-schritte-${profilId || "anon"}`;

export function zustandLesen(profilId, speicher = globalThis.localStorage) {
  try {
    const z = JSON.parse(speicher?.getItem(speicherSchluessel(profilId)) || "null");
    return { erledigt: Array.isArray(z?.erledigt) ? z.erledigt : [], ausgeblendet: !!z?.ausgeblendet, zu: !!z?.zu };
  } catch { return { erledigt: [], ausgeblendet: false, zu: false }; }
}

export function zustandSchreiben(profilId, zustand, speicher = globalThis.localStorage) {
  try { speicher?.setItem(speicherSchluessel(profilId), JSON.stringify(zustand)); } catch { /* privater Modus */ }
}

// Liste mit Status je Schritt; automatisch = von Polaris erkannt
export function checkliste(rolle, kontext, zustand) {
  const s = schnellstartFuer(rolle);
  const schritte = s.schritte.map(x => {
    const auto = x.pruefen && PRUEFUNGEN[x.pruefen] ? !!PRUEFUNGEN[x.pruefen](kontext || {}) : false;
    return { ...x, automatisch: auto, erledigt: auto || (zustand?.erledigt || []).includes(x.id) };
  });
  const fertig = schritte.filter(x => x.erledigt).length;
  return { titel: s.titel, intro: s.intro, schritte, fertig, gesamt: schritte.length, komplett: fertig === schritte.length };
}

export function umschalten(zustand, id) {
  const erledigt = new Set(zustand.erledigt);
  if (erledigt.has(id)) erledigt.delete(id); else erledigt.add(id);
  return { ...zustand, erledigt: [...erledigt] };
}
