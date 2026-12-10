// Abschnitt-fertig-Meldungen von der Baustelle.
// Der Polier meldet in der App einen Satz wie "S–T / 13–15 Abdichtung fertig".
// Er braucht dafür nur die Achsen (satzPruefen). Im Büro wird die Meldung
// gegen Auftrag, beauftragte Nachträge und das bisherige Aufmaß gerechnet
// (meldungAuswerten) und als Aufmaßzeilen übernommen (meldungUebernehmen).

import { abrechnungsZeilen, istBeauftragt, neueAufmassZeile, schluessel } from "./abrechnung.js";
import { rasterAusAchsen, satzVerstehen, bereichText, abschnittBerechnen, abschnittInsAufmass, korrekturZeilen,
  gebuchtAusAufmass, artFuerEinheit } from "./planAbschnitt.js";

export const MELDUNG_STATUS_LABEL = { offen: "Offen", uebernommen: "Übernommen", abgelehnt: "Abgelehnt" };

// Prüft den Satz nur gegen die Achsen (ohne Positionen und Mengen).
export function satzPruefen(achsen, satz) {
  if (!String(satz || "").trim()) return { ok: false, fehler: [], hinweise: [], bereich: "" };
  const raster = rasterAusAchsen(achsen || []);
  if (raster.fehler.length) return { ok: false, fehler: raster.fehler, hinweise: [], bereich: "" };
  const v = satzVerstehen(satz, raster);
  if (v.fehler.length) return { ok: false, fehler: v.fehler, hinweise: v.hinweise || [], bereich: "" };
  return { ok: true, fehler: [], hinweise: v.hinweise || [], bereich: bereichText(raster, v.bereiche), anteil: v.anteil, nur: v.nur, ohne: v.ohne };
}

// Planraster mit Geometrie aus "LV aus Plan", wenn eine Position noch keinen eigenen Bezug hat.
export function planMitBezuegen(planraster, zeilen) {
  const p = { achsen: [], bezuege: {}, ...(planraster || {}) };
  const bezuege = { ...p.bezuege };
  for (const z of zeilen || []) {
    const k = schluessel(z.standId, z.knotenId);
    if (!bezuege[k] && z.planBezug?.teile?.length) bezuege[k] = { ...z.planBezug, quelle: "lv" };
  }
  return { ...p, bezuege };
}

export function positionenAusZeilen(zeilen) {
  return (zeilen || []).filter(z => artFuerEinheit(z.einheit)).map(z => ({
    key: schluessel(z.standId, z.knotenId), standId: z.standId, knotenId: z.knotenId, oz: z.oz, kurztext: z.kurztext,
    einheit: z.einheit, mengeLv: z.mengeLv, art: artFuerEinheit(z.einheit) }));
}

// Lädt alles, was zum Rechnen einer Meldung gehört. null, wenn es noch keinen Auftragsstand gibt.
export async function abrechnungsKontext(speicher, projekt) {
  const staende = await speicher.staendeLaden(projekt.id);
  const auftrag = [...staende].filter(s => s.art === "auftrag").sort((a, b) => b.nummer - a.nummer)[0] || null;
  if (!auftrag) return null;
  const [aufmass, nachtraege] = await Promise.all([speicher.aufmassLaden(projekt.id), speicher.nachtraegeLaden(projekt.id)]);
  const nachtragStaende = new Map(staende.filter(s => s.art === "nachtrag").map(s => [s.id, s]));
  const beauftragt = nachtraege.filter(n => n.stand_id && nachtragStaende.has(n.stand_id) && istBeauftragt(n));
  const ids = [auftrag.id, ...beauftragt.map(n => n.stand_id)];
  const knoten = new Map(await Promise.all(ids.map(async id => [id, await speicher.knotenLaden(id)])));
  const teile = [{ stand: auftrag, knoten: knoten.get(auftrag.id) || [] },
    ...beauftragt.map(n => ({ stand: nachtragStaende.get(n.stand_id), knoten: knoten.get(n.stand_id) || [], nachtrag: n }))];
  const zeilen = abrechnungsZeilen(teile, aufmass);
  return { projekt, auftrag, aufmass, zeilen, positionen: positionenAusZeilen(zeilen), plan: planMitBezuegen(projekt.planraster, zeilen) };
}

export function meldungAuswerten(ctx, satz) {
  if (!ctx?.plan?.achsen?.length) return { fehler: ["Für dieses Projekt ist noch kein Plan mit Achsen eingerichtet."], hinweise: [], zeilen: [] };
  return abschnittBerechnen({ planraster: ctx.plan, positionen: ctx.positionen, satz, gebucht: gebuchtAusAufmass(ctx.aufmass) });
}

// Zeilen für das Aufmaß: Datum der Meldung, Verweis auf die Meldung, Korrekturen als eigene Zeilen.
export function meldungZeilen(ergebnis, meldung, { abgewaehlt = new Set(), korrekturen = {}, grund = "", neueZeile = neueAufmassZeile } = {}) {
  const teil = { ...ergebnis, zeilen: (ergebnis.zeilen || []).filter(z => !abgewaehlt.has(z.key) && z.menge > 0) };
  const datum = meldung?.gemeldet_am ? String(meldung.gemeldet_am).slice(0, 10) : undefined;
  const mitVerweis = f => neueZeile(meldung ? { ...f, extra: { ...(f.extra || {}), abschnitt: { ...(f.extra?.abschnitt || {}), meldungId: meldung.id } } } : f);
  return [...abschnittInsAufmass(teil, { neueZeile: mitVerweis, satz: meldung?.satz || "", datum }),
    ...korrekturZeilen(teil, korrekturen, { neueZeile: mitVerweis, grund, satz: meldung?.satz || "", datum })];
}

export async function meldungUebernehmen(speicher, ctx, meldung, optionen = {}) {
  const ergebnis = meldungAuswerten(ctx, meldung.satz);
  if (ergebnis.fehler?.length) throw Object.assign(new Error(ergebnis.fehler[0]), { nutzerText: ergebnis.fehler[0] });
  const neu = meldungZeilen(ergebnis, meldung, optionen);
  if (!neu.length) { const t = "In diesem Abschnitt ist nichts mehr offen."; throw Object.assign(new Error(t), { nutzerText: t }); }
  await speicher.aufmassSpeichern(ctx.projekt.id, { neu });
  await speicher.abschnittsmeldungAendern(meldung.id, { status: "uebernommen", antwort: `${neu.length} ${neu.length === 1 ? "Aufmaßzeile" : "Aufmaßzeilen"} angelegt` });
  return neu;
}
