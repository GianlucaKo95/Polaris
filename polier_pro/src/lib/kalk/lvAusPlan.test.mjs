import { test } from "node:test";
import assert from "node:assert/strict";
import { leistungVerstehen, lvErzeugen, merkmalText, MERKMALE, BAUSTEINE } from "./lvAusPlan.js";
import { inSumme } from "./lvBaum.js";

const M = (id, menge, name = id) => ({ id, name, menge, bezug: { art: "flaeche", teile: [] } });
const dachMengen = [M("dach", 300), M("feld", 270), M("rand", 30), M("randgrenze", 66), M("rand_mitte", 68), M("attika_innen", 70),
  M("attika_aussen", 75), M("attika_mitte", 72), M("attika_ecken", 4), M("oeffnungen", 1), M("oeffnungen_umfang", 4.8),
  M("anschluss_gesamt", 74.8), M("df_sw", 3), M("seil_2m", 54)];
const pos = lv => lv.knoten.filter(k => k.typ === "position");
const finde = (lv, re) => pos(lv).find(k => re.test(k.kurztext));

test("Beschreibung: Umkehrdach begrünt, WU, Flüssig, Zink, Attikaabläufe", () => {
  const v = leistungVerstehen("flachdach", "Umkehrdach auf WU-Beton mit Extensivbegrünung, XPS 24 cm, Flüssigabdichtung an den Anschlüssen, Attika mit Zinkabdeckung, Attikaabläufe mit Notüberlauf", { attika_aussen: 75 });
  assert.deepEqual({ ...v.werte }, { ...v.werte, aufbau: "umkehrdach", abdichtung: "wu", anschluesse: "fluessig", daemmung: "xps", dicke: 24, oberflaeche: "extensiv", randstreifen: true, rand: "attika_zink", entwaesserung: "attikaablauf", notueberlauf: true });
  assert.ok(v.annahmen.includes("sanierung") && !v.annahmen.includes("aufbau"));
});

test("Beschreibung: Dicke nur am Dämmwort, „ohne“, mm, Annahmen", () => {
  const a = leistungVerstehen("flachdach", "Sanierung, Bitumen zweilagig, Abwicklung 30 cm, Gefälledämmung PIR 120 mm, Kiesdach, ohne Notüberlauf");
  assert.equal(a.werte.dicke, 12);
  assert.equal(a.werte.daemmung, "pir");
  assert.equal(a.werte.gefaelle, true);
  assert.equal(a.werte.oberflaeche, "kies");
  assert.equal(a.werte.notueberlauf, false);
  assert.equal(a.werte.sanierung, true);
  const b = leistungVerstehen("flachdach", "Warmdach, Kunststoffbahn, ohne Kiesrandstreifen, Extensivbegrünung");
  assert.equal(b.werte.randstreifen, false);
  assert.equal(b.werte.dicke, 16);
  assert.ok(b.annahmen.includes("dicke"));
  assert.equal(leistungVerstehen("flachdach", "Umkehrdach mit EPS").werte.daemmung, "xps");
  assert.equal(merkmalText("flachdach", "dicke", 12.5), "12,5 cm");
  assert.equal(merkmalText("flachdach", "rand", "attika_zink"), "Attikaabdeckung Titanzink");
});

test("Beschreibung Steildach und Parkfläche", () => {
  const s = leistungVerstehen("steildach", "Neueindeckung Biberschwanz, Zwischensparrendämmung 22 cm, Kupferrinne, Schneefang");
  assert.deepEqual([s.werte.sanierung, s.werte.deckung, s.werte.daemmung, s.werte.dicke, s.werte.rinne, s.werte.schneefang], [true, "biber", "zwischensparren", 22, "kupfer", true]);
  const p = leistungVerstehen("parkflaeche", "Parkdeck OS 8, Fahrgasse OS 11a, Fräsen, Markierung und Nummerierung, ohne Hohlkehle");
  assert.deepEqual([p.werte.system, p.werte.fahrgasse, p.werte.untergrund, p.werte.nummern, p.werte.hohlkehle], ["os8", "os11a", "fraesen", true, false]);
});

test("LV Flachdach: Titel, OZ, Mengen aus dem Plan, Fragen statt Raten", () => {
  const { werte } = leistungVerstehen("flachdach", "Umkehrdach WU-Beton, Extensivbegrünung, Flüssigabdichtung, Attika Zink, Attikaabläufe, Seilsystem", { attika_aussen: 75 });
  const lv = lvErzeugen("flachdach", werte, dachMengen, { antworten: { "Anzahl Attikaabläufe": 2 }, randstreifen: 0.5 });
  const titel = lv.knoten.filter(k => k.typ === "titel");
  assert.equal(titel[0].kurztext, "Baustelleneinrichtung");
  assert.ok(pos(lv).every(k => /^\d{2}\.\d{4}$/.test(k.oz) && k.parent_id));
  assert.equal(finde(lv, /Umkehrdach/).menge, 300);
  assert.equal(finde(lv, /Extensivsubstrat/).menge, 270);
  assert.equal(finde(lv, /Kiesleiste/).menge, 66);
  assert.equal(finde(lv, /^Attikaabdeckung/).menge, 75);
  assert.equal(finde(lv, /Ecke/).art, "zulage");
  assert.equal(finde(lv, /Attikaablauf/).menge, 2);
  assert.equal(finde(lv, /Kontrollschacht/).menge, 2);
  assert.equal(finde(lv, /Seilsicherung/).menge, 54);
  assert.equal(finde(lv, /Voranstrich/), undefined);
  assert.equal(finde(lv, /Bitumenabdichtung/), undefined);
  assert.equal(finde(lv, /Dampfsperre/), undefined);
  assert.ok(lv.fragen.some(f => f.frage === "Anzahl Notüberläufe"));
  assert.ok(!lv.fragen.some(f => f.frage === "Anzahl Attikaabläufe"));
  const std = pos(lv).filter(k => /Stundenlohn/.test(k.kurztext));
  assert.equal(std.length, 2);
  assert.ok(std.every(k => !inSumme(k)));
  const u = finde(lv, /Umkehrdach/);
  assert.equal(u.extra.ausPlan.mengeId, "dach");
  assert.ok(u.extra.plan.bezug);
  assert.ok(pos(lv).every(k => k.langtext.length > 20 && !/optigr|loro|lamilux|ravatherm/i.test(k.langtext + k.kurztext)));
});

test("LV Flachdach Warmdach: Dampfsperre, Dämmung, Bitumen; ohne Attika Dachrandprofil", () => {
  const { werte } = leistungVerstehen("flachdach", "Warmdach Bitumen, EPS 20 cm, Kiesdach", {});
  const lv = lvErzeugen("flachdach", werte, dachMengen.filter(m => !m.id.startsWith("attika_aussen")));
  assert.equal(werte.rand, "dachrandprofil");
  for (const re of [/Voranstrich/, /Dampfsperre/, /Wärmedämmung EPS.*20 cm/, /Bitumenabdichtung/, /Kiesschüttung/, /Dachrandprofil/]) assert.ok(finde(lv, re), String(re));
  assert.equal(finde(lv, /Attikaabdeckung/), undefined);
  assert.equal(finde(lv, /Dachrandprofil/).menge, 70);
});

test("LV Steildach und Parkfläche", () => {
  const sm = [M("dach", 120), M("traufe", 40), M("first", 8), M("grat", 22), M("ortgang", 0), M("oeffnungen", 2)];
  const { werte } = leistungVerstehen("steildach", "Neueindeckung Tondachziegel, Zinkrinne");
  const lv = lvErzeugen("steildach", werte, sm);
  for (const re of [/Altdeckung/, /Unterdeckbahn/, /Konterlattung/, /Traglattung/, /Dacheindeckung Tondachziegel/, /Firstausbildung/, /Gratausbildung/, /Traufausbildung/, /Dachrinne/, /Anschluss an Dachfenster/]) assert.ok(finde(lv, re), String(re));
  assert.equal(finde(lv, /Ortgang/), undefined);
  assert.equal(finde(lv, /Gratausbildung/).menge, 22);
  const pm = [M("flaeche", 584), M("stellplatzflaeche", 175), M("fahrgasse", 409), M("markierung", 80), M("stellplaetze", 14), M("rand", 116), M("ablaeufe", 2)];
  const p = leistungVerstehen("parkflaeche", "OS 8, Fahrgasse OS 11a, Nummerierung");
  const plv = lvErzeugen("parkflaeche", p.werte, pm);
  assert.equal(finde(plv, /OS 8, Stellplätze/).menge, 175);
  assert.equal(finde(plv, /OS 11a, Fahrgassen/).menge, 409);
  assert.equal(finde(plv, /Stellplatzmarkierung/).menge, 80);
  assert.equal(finde(plv, /Stellplatznummer/).menge, 14);
  assert.equal(finde(plv, /Hohlkehle/).menge, 116);
  assert.equal(finde(plv, /kugelstrahlen/i).menge, 584);
});

test("Kataloge vollständig: jedes Merkmal hat Werte oder Zahl, jeder Baustein Einheit und Texte", () => {
  for (const [p, defs] of Object.entries(MERKMALE)) for (const d of defs) assert.ok(d.zahl || d.werte?.length >= 2, `${p}.${d.id}`);
  const viel = new Proxy({}, { get: () => 10 });
  const texte = { flachdach: ["", "Umkehrdach WU Extensiv Seilsystem", "Warmdach Bitumen Kies Absturzsicherung Gefälle", "Kunststoff intensiv Dachrandprofil", "EPDM Platten Alu", "Flüssigkunststoff vollflächig Kupfer Gully Sanierung Lichtkuppel liefern"],
    steildach: ["", "Schiefer Aufsparren Kupfer Dachfenster liefern", "Stehfalz Zwischensparren Schneefang ohne Rinne", "Betondachstein Sanierung"],
    parkflaeche: ["", "OS 8 Fahrgasse OS 11b Fräsen Nummerierung", "Gussasphalt Schleifen", "Pflaster ohne Markierung", "OS 10"],
    rohbau: ["", "C30/37 120 kg/m³ Sichtbeton Aushub Ortbetontreppe XPS unter der Bodenplatte 12 cm"],
    ausbau: ["", "Fließestrich Fußbodenheizung Kalkzement abgehängt Silikat Parkett Innentüren", "ohne Estrich kein Putz Teppich", "Linoleum Deckenputz Fliesen in allen Räumen"],
    fassade: ["", "vorgehängt Faserzement Mineralwolle 20 cm Naturstein", "Klinker Kerndämmung", "Außenputz ohne Dämmung Fenster liefern", "WDVS EPS Brandriegel Mineralputz"] };
  const beispielMengen = [{ id: "wand_beton_1_volumen", menge: 5, meta: { art: "betonwand", dicke: 25, gruppe: 1 } }, { id: "wand_mw_2", menge: 40, meta: { art: "mauerwerk", dicke: 24, material: "KS", gruppe: 2 } }];
  for (const [p, alle] of Object.entries(BAUSTEINE)) for (const t of texte[p]) {
    const w = leistungVerstehen(p, t).werte;
    const bs = typeof alle === "function" ? alle(w, viel, beispielMengen) : alle;
    for (const b of bs) if (b.wenn(w, viel)) assert.ok(b.einheit && b.kurz(w).length > 3 && b.lang(w).length > 20 && !/undefined/.test(b.kurz(w) + b.lang(w)), `${p} „${t}“: ${b.kurz(w)}`);
  }
});
