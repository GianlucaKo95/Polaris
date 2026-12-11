import { test } from "node:test";
import assert from "node:assert/strict";
import { datanormLesen, datanormDekodieren, einkaufspreis, artikelSuchen, inKalkulationspreise, preiseAktualisieren } from "./datanorm.js";

// Synthetische Datei im Datanorm-4-Aufbau
const DATEI = [
  "V;040;20261201;Dachfachhandel Muster GmbH;Preisliste 2027;EUR",
  "A;N;100200;00;Bitumen-Schweißbahn;V60 S4 5m²;1;0;RO;8950;R10;BIT;",
  "A;N;100300;00;Elastomer-Oberlage;PYE PV 200 S5 5m²;2;0;RO;6420;;BIT;",
  "A;N;200100;00;Attikawinkel Alu;0,8 mm 3 m;1;2;STK;123400;R20;BLE;",
  "B;N;200100;ATTIKA;;;;4012345678901;",
  "A;N;300100;00;Dachgully DN 100;beheizt;1;0;STK;31000;R20;ENT;",
  "A;L;999999;00;gelöscht;;1;0;STK;100;;;",
  "R;N;R10;1;2500;Bitumenbahnen",
  "R;N;R20;1;3000;Klempnerei",
  "T;N;100200;1;Langtext wird übersprungen",
].join("\r\n");

test("A-, B- und R-Sätze lesen, Preiseinheit umrechnen", () => {
  const d = datanormLesen(DATEI);
  assert.equal(d.kopf.lieferant, "Dachfachhandel Muster GmbH");
  assert.equal(d.artikel.length, 4);
  const bahn = d.artikel.find(a => a.artikelnummer === "100200");
  assert.equal(bahn.bezeichnung, "Bitumen-Schweißbahn V60 S4 5m²");
  assert.equal(bahn.einheit, "Rolle");
  assert.equal(bahn.preis, 89.5);
  assert.equal(bahn.preisart, "brutto");
  const winkel = d.artikel.find(a => a.artikelnummer === "200100");
  assert.equal(winkel.preis, 12.34, "Preiseinheit 2 = je 100 Stück");
  assert.equal(winkel.ean, "4012345678901");
  assert.equal(d.artikel.find(a => a.artikelnummer === "100300").preisart, "netto");
  assert.deepEqual(d.rabatte.map(r => [r.gruppe, r.prozent]), [["R10", 25], ["R20", 30]]);
  assert.equal(d.unbekannt, 1);
});

test("Einkaufspreis: Brutto minus Rabattgruppe, Netto bleibt", () => {
  const d = datanormLesen(DATEI);
  const nr = n => d.artikel.find(a => a.artikelnummer === n);
  assert.equal(einkaufspreis(nr("100200"), { rabatte: d.rabatte }), 67.13);
  assert.equal(einkaufspreis(nr("100300"), { rabatte: d.rabatte }), 64.2);
  assert.equal(einkaufspreis(nr("300100"), { pauschalRabatt: 10 }), 279);
});

test("P-Sätze ändern Preise, auch drei Artikel je Satz", () => {
  const d = datanormLesen(DATEI + "\r\nP;A;100200;1;9200;;;;;300100;1;32500;;;;\r\n");
  assert.equal(d.artikel.find(a => a.artikelnummer === "100200").preis, 92);
  assert.equal(d.artikel.find(a => a.artikelnummer === "300100").preis, 325);
});

test("Zeichensatz: DOS-Umlaute und UTF-8", () => {
  const dos = Uint8Array.from([0x41, 0x3b, 0x4e, 0x3b, 0x31, 0x3b, 0x30, 0x3b, 0x53, 0x63, 0x68, 0x77, 0x65, 0xe1, 0x62, 0x61, 0x68, 0x6e, 0x20, 0x81, 0x62, 0x65, 0x72]);
  assert.equal(datanormDekodieren(dos), "A;N;1;0;Schweßbahn über");
  assert.equal(datanormDekodieren(new TextEncoder().encode("Größe")), "Größe");
});

test("Suche, Übernahme und Preispflege", () => {
  const d = datanormLesen(DATEI);
  assert.deepEqual(artikelSuchen(d.artikel, "bitumen").map(a => a.artikelnummer), ["100200"]);
  assert.equal(artikelSuchen(d.artikel, "4012345678901")[0].artikelnummer, "200100");
  let id = 1;
  const opt = { lieferant: d.kopf.lieferant, rabatte: d.rabatte, datum: "2026-12-11", neueId: () => id++ };
  const r1 = inKalkulationspreise([{ id: 99, kategorie: "lohn", bezeichnung: "Mittellohn", einheit: "h", preis: 58 }], d.artikel.slice(0, 2), opt);
  assert.equal(r1.neu, 2);
  assert.equal(r1.liste.length, 3);
  assert.equal(r1.liste[1].kategorie, "material");
  assert.equal(r1.liste[1].preis, 67.13);
  // neue Preisliste: Bahn teurer
  const d2 = datanormLesen(DATEI.replace("8950", "9500"));
  const r2 = preiseAktualisieren(r1.liste, d2.artikel, opt);
  assert.equal(r2.aktualisiert, 2);
  assert.equal(r2.neu, 0);
  assert.equal(r2.liste.find(p => p.artikelnummer === "100200").preis, 71.25);
  assert.equal(r2.liste[0].bezeichnung, "Mittellohn");
});
