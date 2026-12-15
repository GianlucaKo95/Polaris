import { test } from "node:test";
import assert from "node:assert/strict";
import { kgVorschlag, kgJeKnoten, auswertung, tabelle, kennwerte, csv, berichtHtml, kgLabel, KOSTENGRUPPEN } from "./din276.js";

const K = (id, typ, oz, kurztext, extra = {}) => ({ id, typ, oz, kurztext, parent_id: extra.parent ?? null, sort: extra.sort ?? 1, menge: extra.menge ?? 0, ep: extra.ep ?? 0, einheit: "m2", art: extra.art || "normal", rabatt: 0, langtext: "" });
const lv = [
  K("t1", "titel", "01", "Dachabdichtung"),
  K("p1", "position", "01.0010", "Bitumenbahn zweilagig", { parent: "t1", menge: 1000, ep: 40 }),
  K("p2", "position", "01.0020", "Lichtkuppel 120/120 liefern", { parent: "t1", sort: 2, menge: 4, ep: 1500 }),
  K("t2", "titel", "02", "Baustelleneinrichtung"),
  K("p3", "position", "02.0010", "Baustelle einrichten", { parent: "t2", menge: 1, ep: 5000 }),
  K("p4", "position", "02.0020", "Kran vorhalten Bedarf", { parent: "t2", sort: 2, menge: 10, ep: 100, art: "bedarf" }),
  K("t3", "titel", "03", "Diverses"),
  K("p5", "position", "03.0010", "Stundenlohn Facharbeiter", { parent: "t3", menge: 10, ep: 60 }),
];

test("Katalog und Vorschläge aus dem Text", () => {
  assert.equal(kgLabel("363"), "Dachbeläge");
  assert.ok(KOSTENGRUPPEN.length > 100 && KOSTENGRUPPEN.every(k => /^\d{3}$/.test(k.kg)));
  assert.equal(kgVorschlag("Attikaabdeckung Alu"), "363");
  assert.equal(kgVorschlag("Fanggerüst stellen"), "392");
  assert.equal(kgVorschlag("Innenliegender Gully DN 100"), "411");
  assert.equal(kgVorschlag("Lichtkuppel"), "362");
  assert.equal(kgVorschlag("Stundenlohn"), null);
});

test("Zuordnung: eigene vor Titel vor Vorschlag", () => {
  const m = kgJeKnoten(lv, { "1": "363", "02.0010": "391" });
  assert.deepEqual(m.get("p1"), { kg: "363", quelle: "titel" });
  assert.deepEqual(m.get("p2"), { kg: "363", quelle: "titel" }); // Titel schlägt Textvorschlag „Lichtkuppel“
  assert.deepEqual(m.get("p3"), { kg: "391", quelle: "zuordnung" });
  assert.equal(m.get("p5").kg, null);
  const ohne = kgJeKnoten(lv, {});
  assert.deepEqual(ohne.get("p2"), { kg: "362", quelle: "vorschlag" });
});

test("Auswertung je Kostengruppe mit Nachlass, Aufmaß, Nachträgen und Budget", () => {
  const stand = { id: "s1", nachlass: 5 };
  const a = auswertung({
    auftrag: { stand, knoten: lv },
    aufmass: [{ stand_id: "s1", knoten_id: "p1", menge: 500 }],
    nachtraege: [
      { n: { id: "n1", status: "beauftragt", betrag_beauftragt: 8000, titel: "Zusätzliche Attika" }, knoten: [] },
      { n: { id: "n2", status: "angeboten", betrag_angeboten: 3000, titel: "Gerüst verlängern" }, knoten: [] },
      { n: { id: "n3", status: "abgelehnt", betrag_angeboten: 9999, titel: "x" }, knoten: [] },
    ],
    din: { zuordnung: { "01": "363" } },
  });
  assert.equal(a.je.get("363").auftrag, 43700);        // (40000 + 6000) × 0,95
  assert.equal(a.je.get("363").abgerechnet, 19000);    // 500 × 40 × 0,95
  assert.equal(a.je.get("363").ntBeauftragt, 8000);
  assert.equal(a.je.get("392").ntOffen, 3000);
  assert.equal(a.je.get("391").auftrag, 4750);         // Bedarfsposition zählt nicht
  assert.equal(a.je.get("ohne").auftrag, 570);
  const t = tabelle(a, { budget: { "363": 50000, "390": 10000 }, ebene: 3 });
  const z = kg => t.zeilen.find(x => x.kg === kg);
  assert.equal(z("360").budget, 50000);
  assert.equal(z("300").budget, 60000);
  assert.equal(z("363").prognose, 51700);
  assert.equal(z("363").abweichung, 1700);
  assert.equal(z("300").prognose, 43700 + 8000 + 4750 + 3000);
  assert.equal(t.summe.prognose, 43700 + 8000 + 4750 + 3000 + 570);
  assert.deepEqual(tabelle(a, { ebene: 1 }).zeilen.map(x => x.kg), ["300"]);
  const kw = kennwerte(t, { bgf: 2000, dach: 1000 });
  assert.deepEqual(kw.map(k => [k.kg, k.wert]), [["300", 29.73], ["300+400", 29.73], ["360", 51.7]]);
  const c = csv(t);
  assert.match(c, /363;Dachbeläge;50000,00;43700,00;8000,00;0,00;51700,00;1700,00;19000,00/);
  const h = berichtHtml(t, { projekt: { name: "<Halle>" }, kw });
  assert.ok(!h.includes("<Halle>") && h.includes("Kalkulierte") === false);
});

test("Nachtrag mit eigenem LV wird nach Positionen verteilt, feste Zuordnung schlägt alles", () => {
  const nt = [K("a", "position", "1", "Abdichtung Anschluss", { menge: 1, ep: 300 }), K("b", "position", "2", "Fanggerüst", { menge: 1, ep: 100 })];
  let a = auswertung({ auftrag: null, nachtraege: [{ n: { id: "n1", status: "beauftragt", betrag_beauftragt: 800, titel: "NT" }, knoten: nt }] });
  assert.equal(a.je.get("363").ntBeauftragt, 600);
  assert.equal(a.je.get("392").ntBeauftragt, 200);
  a = auswertung({ auftrag: null, nachtraege: [{ n: { id: "n1", status: "beauftragt", betrag_beauftragt: 800, titel: "NT" }, knoten: nt }], din: { nachtraege: { n1: "369" } } });
  assert.equal(a.je.get("369").ntBeauftragt, 800);
});
