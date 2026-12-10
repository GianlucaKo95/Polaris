import { test } from "node:test";
import assert from "node:assert/strict";
import { lokalSpeicher } from "./speicherLokal.js";
import { einfuegen } from "./lvBaum.js";
import { achsenAusBlasen } from "./planAbschnitt.js";
import { satzPruefen, abrechnungsKontext, meldungAuswerten, meldungUebernehmen } from "./abschnittsmeldung.js";

// Synthetisches Raster: A–C bei y = 0, 5, 10; 1–3 bei x = 0, 6, 12.
function achsen() {
  const texte = [], kreise = [];
  const blase = (tag, x, y) => { texte.push({ text: tag, x: x - 0.1, y: y - 0.1 }); kreise.push({ x, y, r: 0.3 }); };
  [["A", 0], ["B", 5], ["C", 10]].forEach(([t, y]) => { blase(t, -2, y); blase(t, 14, y); });
  [["1", 0], ["2", 6], ["3", 12]].forEach(([t, x]) => { blase(t, x, -2); blase(t, x, 12); });
  return achsenAusBlasen({ texte, kreise }).achsen;
}
const rechteck = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

async function baustelle(ls = null) {
  const s = lokalSpeicher({ speicher: ls });
  const p = await s.projektAnlegen({ name: "Halle" });
  const [st] = await s.staendeLaden(p.id);
  await s.knotenSpeichern(st.id, einfuegen([], { felder: { kurztext: "Dachabdichtung 2-lagig", menge: 120, ep: 40, einheit: "m²" } }));
  const auftrag = await s.standKopieren(st.id, "auftrag", "Auftrag");
  const [k] = await s.knotenLaden(auftrag.id);
  await s.projektAendern(p.id, { projekt_id: 77, planraster: { achsen: achsen(), bezuege: {
    [`${auftrag.id}|${k.id}`]: { art: "flaeche", teile: [{ punkte: rechteck(0, 0, 12, 10) }] } } } });
  return { s, p };
}

test("Satz gegen die Achsen prüfen", () => {
  assert.equal(satzPruefen(achsen(), "").ok, false);
  const r = satzPruefen(achsen(), "A–B / 1–2 Abdichtung fertig");
  assert.equal(r.ok, true);
  assert.match(r.bereich, /A/);
  assert.deepEqual(r.nur, ["Abdichtung"]);
  assert.equal(satzPruefen(achsen(), "X–Y fertig").ok, false);
  assert.equal(satzPruefen([], "A–B").ok, false);
});

test("Polier meldet, Büro übernimmt mit Meldedatum, doppelt gebucht wird nichts", async () => {
  const { s, p } = await baustelle();
  assert.equal(await s.abschnittAchsen(999), null);
  const plan = await s.abschnittAchsen(77);
  assert.equal(plan.kalk_projekt_id, p.id);
  await assert.rejects(s.abschnittMelden(999, "A–B fertig"), /keine Kalkulation/);
  const id = await s.abschnittMelden(77, "A–B / 1–2 Abdichtung fertig", "Foto im Tagebuch");
  const [m] = await s.abschnittsmeldungenLaden(p.id);
  assert.equal(m.id, id);
  assert.equal(m.status, "offen");

  const kp = (await s.projekteLaden()).find(x => x.id === p.id);
  const ctx = await abrechnungsKontext(s, kp);
  const erg = meldungAuswerten(ctx, m.satz);
  assert.deepEqual(erg.fehler, []);
  assert.equal(erg.zeilen.length, 1);
  assert.ok(Math.abs(erg.zeilen[0].menge - 30) < 1e-6, `Menge ${erg.zeilen[0].menge}`); // 6 × 5 von 120 m² Plan → ¼ von 120

  const neu = await meldungUebernehmen(s, ctx, m);
  assert.equal(neu.length, 1);
  assert.equal(neu[0].datum, String(m.gemeldet_am).slice(0, 10));
  assert.equal(neu[0].extra.abschnitt.meldungId, m.id);
  const [m2] = await s.abschnittsmeldungenLaden(p.id);
  assert.equal(m2.status, "uebernommen");

  // Gleicher Abschnitt noch einmal gemeldet: nichts mehr offen
  await s.abschnittMelden(77, "A–B / 1–2 fertig");
  const offen = (await s.abschnittsmeldungenLaden(p.id)).find(x => x.status === "offen");
  const ctx2 = await abrechnungsKontext(s, kp);
  await assert.rejects(meldungUebernehmen(s, ctx2, offen), /nichts mehr offen/);
  await s.abschnittsmeldungAendern(offen.id, { status: "abgelehnt", antwort: "schon gebucht" });
  assert.equal((await s.abschnittsmeldungenLaden(p.id)).filter(x => x.status === "abgelehnt").length, 1);
});

test("Zwei Speicher-Instanzen im selben Browser überschreiben ihre Meldungen nicht", async () => {
  const mapp = new Map();
  const ls = { getItem: k => mapp.get(k) ?? null, setItem: (k, v) => mapp.set(k, v) };
  const { p } = await baustelle(ls);
  const buero = lokalSpeicher({ speicher: ls });   // Webansicht, vor der Meldung geöffnet
  const app = lokalSpeicher({ speicher: ls });
  await app.abschnittMelden(77, "B–C fertig");
  await buero.projektAendern(p.id, { notiz: "x" }); // sichert den alten Stand der Webansicht
  assert.equal((await lokalSpeicher({ speicher: ls }).abschnittsmeldungenLaden(p.id)).length, 1);
  assert.equal((await buero.abschnittsmeldungenLaden(p.id)).length, 1);
});
