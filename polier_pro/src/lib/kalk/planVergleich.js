// Planstände vergleichen: neuer Plan oder neues Modell gegen das beauftragte LV.
// Das neue LV wird mit denselben Merkmalen erzeugt wie das Auftrags-LV (gespeichert
// am Titel, extra.ausPlan.werte). Positionen werden über das Profil und den Kurztext
// zugeordnet; je Position zählt die Plan-Menge, nicht eine von Hand angepasste
// Auftragsmenge (Delta = neue Plan-Menge − alte Plan-Menge).
// Ergebnis: Mehr- und Mindermengen, neue und entfallene Leistungen; daraus ein
// Nachtrags-LV, bei dem bestehende Positionen ihre Auftragskalkulation mitnehmen
// (Preisfortschreibung) und neue Positionen noch zu kalkulieren sind.

import { neueId, rundeMenge, leererKnoten } from "./lvBaum.js";

const norm = t => String(t || "").trim().toLowerCase().replace(/\s+/g, " ");
const ausPlan = k => k?.extra?.ausPlan || null;
// Menge kommt aus dem Plan oder Modell (nicht fest, nicht von Hand erfragt)
const ausDemPlan = q => q && !["fest", "offen", "Angabe", "fehlt im Plan"].includes(q);
export const TOLERANZ = { relativ: 0.005, absolut: 0.01 };

// Merkmale und Leistungstext, mit denen das Auftrags-LV erzeugt wurde
export function auftragsGrundlage(knoten, profil) {
  const t = (knoten || []).find(k => k.typ === "titel" && ausPlan(k)?.profil === profil && ausPlan(k)?.werte);
  return t ? { werte: ausPlan(t).werte, text: ausPlan(t).text || "" } : null;
}

// Welche Plan-Profile kommen im LV vor (für die Vorauswahl im Dialog)
export function profileImLv(knoten) {
  const n = new Map();
  for (const k of knoten || []) if (k.typ === "position" && ausPlan(k)?.profil) n.set(ausPlan(k).profil, (n.get(ausPlan(k).profil) || 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([p]) => p);
}

export function planVergleich(auftragKnoten, neuKnoten, profil, toleranz = TOLERANZ) {
  const alt = (auftragKnoten || []).filter(k => k.typ === "position" && ausPlan(k)?.profil === profil);
  const neu = (neuKnoten || []).filter(k => k.typ === "position");
  const frei = new Map();
  for (const k of alt) { const s = `${norm(k.kurztext)}|${norm(k.einheit)}`; if (!frei.has(s)) frei.set(s, []); frei.get(s).push(k); }
  const zeilen = [];
  for (const n of neu) {
    const s = `${norm(n.kurztext)}|${norm(n.einheit)}`;
    const a = frei.get(s)?.shift();
    if (!a) {
      if ((Number(n.menge) || 0) > 0 || !ausDemPlan(ausPlan(n)?.quelle)) zeilen.push({ art: "neu", neu: n, auftrag: null, delta: rundeMenge(n.menge), altPlan: 0, neuPlan: rundeMenge(n.menge) });
      continue;
    }
    // Nur Mengen aus dem Plan vergleichen; feste und erfragte Mengen bleiben wie beauftragt
    if (!ausDemPlan(ausPlan(n)?.quelle)) { zeilen.push({ art: "gleich", neu: n, auftrag: a, delta: 0, altPlan: Number(a.menge) || 0, neuPlan: Number(a.menge) || 0 }); continue; }
    const altPlan = Number(ausPlan(a)?.planMenge ?? a.menge) || 0;
    const neuPlan = Number(n.menge) || 0;
    const delta = rundeMenge(neuPlan - altPlan);
    const gleich = Math.abs(delta) <= Math.max(toleranz.absolut, Math.abs(altPlan) * toleranz.relativ);
    zeilen.push({ art: gleich ? "gleich" : delta > 0 ? "mehr" : "minder", neu: n, auftrag: a, delta: gleich ? 0 : delta, altPlan, neuPlan,
      prozent: altPlan ? delta / altPlan : null });
  }
  for (const rest of frei.values()) for (const a of rest) {
    if (!ausDemPlan(ausPlan(a)?.quelle) && ausPlan(a)?.quelle !== "angepasst") continue;
    zeilen.push({ art: "entfaellt", neu: null, auftrag: a, delta: rundeMenge(-(Number(a.menge) || 0)), altPlan: Number(ausPlan(a)?.planMenge ?? a.menge) || 0, neuPlan: 0 });
  }
  const anzahl = art => zeilen.filter(z => z.art === art).length;
  return {
    zeilen, profil,
    geaendert: zeilen.filter(z => z.art !== "gleich"),
    anzahl: { mehr: anzahl("mehr"), minder: anzahl("minder"), neu: anzahl("neu"), entfaellt: anzahl("entfaellt"), gleich: anzahl("gleich") },
    nichtVerglichen: (auftragKnoten || []).filter(k => k.typ === "position" && ausPlan(k)?.profil !== profil).length,
    // Über 10 % mehr oder weniger: Einheitspreis neu vereinbaren (§ 2 Abs. 3 VOB/B)
    ueber10: zeilen.filter(z => z.prozent != null && Math.abs(z.prozent) > 0.1).length,
  };
}

// Nachtrags-LV aus dem Vergleich. auswahl: Set der Zeilen-Schlüssel (zeilenSchluessel), leer = alle
export const zeilenSchluessel = z => (z.auftrag?.id || "") + "|" + (z.neu?.id || "");

export function nachtragAusVergleich(v, auftragAnsaetze, { auswahl = null, datei = "", mitMinder = true } = {}) {
  const zeilen = v.geaendert.filter(z => (!auswahl || auswahl.has(zeilenSchluessel(z))) && (mitMinder || z.delta > 0));
  const knoten = [], ansaetze = [];
  const nachKnoten = new Map();
  for (const a of auftragAnsaetze || []) { if (!nachKnoten.has(a.knoten_id)) nachKnoten.set(a.knoten_id, []); nachKnoten.get(a.knoten_id).push(a); }
  const gruppen = [
    ["Geänderte Mengen", zeilen.filter(z => z.auftrag && z.art !== "entfaellt")],
    ["Neue Leistungen", zeilen.filter(z => z.art === "neu")],
    ["Entfallene Leistungen", zeilen.filter(z => z.art === "entfaellt")],
  ].filter(([, z]) => z.length);
  gruppen.forEach(([titel, zs], ti) => {
    const oz = String(ti + 1).padStart(2, "0");
    const t = leererKnoten("titel", { kurztext: titel, oz, sort: (ti + 1) * 1024 });
    knoten.push(t);
    zs.forEach((z, i) => {
      const quelle = z.auftrag || z.neu;
      const id = neueId();
      knoten.push({
        ...leererKnoten("position"), id, parent_id: t.id, sort: (i + 1) * 1024, oz: `${oz}.${String((i + 1) * 10).padStart(4, "0")}`,
        art: quelle.art || "normal", kurztext: quelle.kurztext, langtext: quelle.langtext || "", einheit: quelle.einheit, menge: z.delta,
        ep: z.auftrag ? Number(z.auftrag.ep) || 0 : 0, rabatt: 0,
        extra: { planVergleich: { art: z.art, auftragId: z.auftrag?.id || null, auftragOz: z.auftrag?.oz || null, altPlan: z.altPlan, neuPlan: z.neuPlan, datei } },
      });
      // Preisfortschreibung: Ansätze der Auftragsposition mitnehmen
      if (z.auftrag) for (const a of nachKnoten.get(z.auftrag.id) || []) ansaetze.push({ ...a, id: neueId(), knoten_id: id, stand_id: undefined });
    });
  });
  for (const a of ansaetze) delete a.stand_id;
  const zuKalk = zeilen.filter(z => z.art === "neu").length;
  return { knoten, ansaetze, positionen: zeilen.length, zuKalkulieren: zuKalk };
}

const fmt = x => String(rundeMenge(x)).replace(".", ",");
export function begruendungText(v, { datei = "", datum = "" } = {}) {
  const z = v.geaendert;
  const zeile = x => x.art === "neu" ? `– ${x.neu.kurztext}: neu, ${fmt(x.neuPlan)} ${x.neu.einheit}`
    : x.art === "entfaellt" ? `– ${x.auftrag.oz} ${x.auftrag.kurztext}: entfällt (bisher ${fmt(x.altPlan)} ${x.auftrag.einheit})`
    : `– ${x.auftrag.oz} ${x.auftrag.kurztext}: ${fmt(x.altPlan)} → ${fmt(x.neuPlan)} ${x.auftrag.einheit} (${x.delta > 0 ? "+" : ""}${fmt(x.delta)})`;
  return [
    `Der Auftraggeber hat einen geänderten Planstand übergeben${datei ? ` (${datei}${datum ? ` vom ${datum}` : ""})` : datum ? ` (${datum})` : ""}. Gegenüber dem beauftragten Leistungsverzeichnis ändern sich die folgenden Leistungen:`,
    "", ...z.map(zeile), "",
    "Bestehende Positionen sind auf Grundlage der Auftragskalkulation fortgeschrieben. Neue Leistungen sind gesondert kalkuliert.",
  ].join("\n");
}

// Ein neuer Planstand des Auftraggebers ist eine Anordnung: geänderte Leistung (§ 2 Abs. 5 VOB/B),
// auch wenn sich nur Mengen ändern.
export const GRUND_PLANAENDERUNG = "geaendert";
