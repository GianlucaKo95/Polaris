// Synthetisches großes LV für Last- und Tempotests (GU-Größe):
// lose × titel × positionen Positionen, je Position ansaetzeJe Ansätze.
export function grossesLv({ lose = 20, titel = 10, positionen = 50, ansaetzeJe = 3, langtext = 6 } = {}) {
  const knoten = [], ansaetze = [];
  let n = 0;
  const ka = ["lohn", "material", "geraet", "fremd"];
  for (let l = 1; l <= lose; l++) {
    const los = { id: `L${l}`, parent_id: null, sort: l * 1024, typ: "titel", oz: String(l).padStart(2, "0"), art: "normal", kurztext: `Los ${l}`, langtext: "", menge: 0, einheit: "", ep: 0, rabatt: 0, stlk: null, extra: {} };
    knoten.push(los);
    for (let t = 1; t <= titel; t++) {
      const ti = { ...los, id: `L${l}T${t}`, parent_id: los.id, sort: t * 1024, oz: `${los.oz}.${String(t).padStart(2, "0")}`, kurztext: `Titel ${l}.${t}` };
      knoten.push(ti);
      for (let p = 1; p <= positionen; p++) {
        n++;
        const id = `P${n}`;
        knoten.push({ id, parent_id: ti.id, sort: p * 1024, typ: "position", oz: `${ti.oz}.${String(p * 10).padStart(4, "0")}`, art: p % 25 === 0 ? "bedarf" : "normal",
          kurztext: `Leistung ${n} Mauerwerk Beton Putz`, langtext: `Langtext zur Leistung ${n}. `.repeat(langtext), menge: (n % 97) + 1.5, einheit: ["m²", "m³", "m", "Stk"][n % 4],
          ep: 0, rabatt: 0, stlk: null, extra: {} });
        for (let a = 0; a < ansaetzeJe; a++) ansaetze.push({ id: `A${n}_${a}`, knoten_id: id, sort: a * 1024, kostenart: ka[a % 4], ressource_id: a === 0 ? "ml" : `R${a}`,
          bezeichnung: `Ansatz ${a}`, einheit: a === 0 ? "h" : "m²", menge_je_me: 0.25 + a, faktor: null, formel: "", preis: 10 + a * 3 });
      }
    }
  }
  return { knoten, ansaetze, zuschlaege: { modell: "saetze", saetze: { lohn: 20, material: 12, geraet: 10, fremd: 8, sonstiges: 10 }, mittellohn: 48 } };
}
