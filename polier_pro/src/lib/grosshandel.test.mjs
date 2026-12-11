import { test } from "node:test";
import assert from "node:assert/strict";
import { idsWarenkorbXml, idsWarenkorbLesen, ociWarenkorbLesen, idsAufruf, ociAufruf, hookUrl, rueckgabeLesen, neuesToken, zugaengeLaden, zugaengeSpeichern } from "./grosshandel.js";

// Synthetische Warenkörbe
const WKE = `<?xml version="1.0" encoding="ISO-8859-1"?><Warenkorb xmlns="http://www.itek.de/Shop-Anbindung/Warenkorb/">
<WarenkorbInfo><Date>2026-12-11</Date><Time>21:00:00</Time><Version>2.5</Version></WarenkorbInfo>
<Order><OrderInfo><ModeOfShipment>Lieferung</ModeOfShipment><Cur>EUR</Cur></OrderInfo>
<SupplierInfo><Address><Name1>Dachhandel Süd GmbH</Name1></Address></SupplierInfo>
<OrderItem><EAN>4012345678901</EAN><ArtNo>100200</ArtNo><Qty>4</Qty><QU>PCE</QU><Kurztext>Bitumen-Schweißbahn V60 S4</Kurztext><OfferPrice>358.00</OfferPrice><NetPrice>268.52</NetPrice><PriceBasis>1</PriceBasis><VAT>19</VAT></OrderItem>
<OrderItem><ArtNo>300100</ArtNo><Qty>2</Qty><QU>PCE</QU><Kurztext>Dachgully DN 100</Kurztext><NetPrice>311,00</NetPrice></OrderItem>
</Order></Warenkorb>`;

test("WKS-Warenkorb: Artikelnummer und ganzzahlige Menge, ohne Nummer wird weggelassen", () => {
  const x = idsWarenkorbXml([{ artikelnummer: "100200", menge: 3.2 }, { artikelnummer: "", menge: 5 }, { artikelnummer: "A&B", menge: 1 }], { datum: new Date("2026-12-11T20:00:00Z") });
  assert.match(x, /<ArtNo>100200<\/ArtNo><Qty>4<\/Qty>/);
  assert.match(x, /<ArtNo>A&amp;B<\/ArtNo>/);
  assert.equal((x.match(/<OrderItem>/g) || []).length, 2);
  assert.equal(idsWarenkorbLesen(x).positionen[0].menge, 4);
});

test("WKE-Rückgabe: Einzelpreise aus Preis für die Menge", () => {
  const r = idsWarenkorbLesen(WKE);
  assert.equal(r.lieferant, "Dachhandel Süd GmbH");
  assert.equal(r.positionen.length, 2);
  assert.deepEqual([r.positionen[0].preisNetto, r.positionen[0].preisListe, r.positionen[0].einheit, r.positionen[0].ean], [67.13, 89.5, "Stk", "4012345678901"]);
  assert.equal(r.positionen[1].preisNetto, 155.5, "Komma als Dezimaltrenner");
  assert.throws(() => idsWarenkorbLesen("<Order/>"), /Kein IDS-Warenkorb/);
});

test("OCI-Rückgabe", () => {
  const r = ociWarenkorbLesen({ "NEW_ITEM-DESCRIPTION[1]": "Gully DN100", "NEW_ITEM-QUANTITY[1]": "2", "NEW_ITEM-UNIT[1]": "PCE", "NEW_ITEM-PRICE[1]": "311", "NEW_ITEM-PRICEUNIT[1]": "2",
    "NEW_ITEM-VENDORMAT[1]": "300100", "NEW_ITEM-VENDOR[1]": "Dachhandel", "NEW_ITEM-DESCRIPTION[2]": "Kleber", "NEW_ITEM-QUANTITY[2]": "1", "NEW_ITEM-PRICE[2]": "12.5", "NEW_ITEM-UNIT[2]": "KGM", "~OkCode": "ADDI" });
  assert.equal(r.positionen.length, 2);
  assert.deepEqual([r.positionen[0].artikelnummer, r.positionen[0].preisNetto, r.positionen[0].einheit], ["300100", 155.5, "Stk"]);
  assert.equal(r.positionen[1].einheit, "kg");
  assert.equal(r.lieferant, "Dachhandel");
  assert.equal(rueckgabeLesen({ felder: { "NEW_ITEM-DESCRIPTION[1]": "X", "NEW_ITEM-QUANTITY[1]": "1" } }).format, "OCI");
  assert.equal(rueckgabeLesen({ warenkorb: WKE }).format, "IDS");
});

test("Shop-Aufruf: Felder und Hook-URL", () => {
  const t = neuesToken();
  assert.match(t, /^[0-9a-f]{32}$/);
  const h = hookUrl("https://polier.example/", t);
  assert.equal(h, `https://polier.example/api/grosshandel/rueckgabe/${t}`);
  const a = idsAufruf({ url: "https://shop.example/ids", kundennummer: "4711", passwort: "geheim" }, { aktion: "WKS", hook: h, warenkorb: "<x/>" });
  assert.deepEqual(a.felder, { action: "WKS", hookurl: h, version: "2.5", kndnr: "4711", pw_kunde: "geheim", warenkorb: "<x/>" });
  assert.equal(ociAufruf({ url: "u", benutzer: "b", passwort: "p" }, { hook: h }).felder.HOOK_URL, h);
});

test("Zugänge nur im Gerätespeicher", () => {
  const m = new Map(); const s = { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  assert.deepEqual(zugaengeLaden(s), []);
  zugaengeSpeichern([{ id: 1, name: "Dachhandel", art: "ids" }], s);
  assert.equal(zugaengeLaden(s)[0].name, "Dachhandel");
});
