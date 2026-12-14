import { test } from "node:test";
import assert from "node:assert/strict";
import { aenderungText, wasText, protokollCsv } from "./protokoll.js";
import { lokalSpeicher } from "./speicherLokal.js";
import { istSsoKonto } from "../../hooks/useAuth.js";

test("Änderungen lesbar: Felder, Massenänderung, Rechte, Namen", () => {
  assert.equal(aenderungText({ aktion: "aendern", aenderung: { ep: [10, 12.5], menge: [1, 2] } }), "EP: 10 → 12.5 · Menge: 1 → 2");
  assert.equal(aenderungText({ aktion: "aendern", aenderung: { ep: [10, 11], anlass: "Zuschläge" } }), "EP: 10 → 11 · (Zuschläge)");
  assert.equal(aenderungText({ aktion: "anlegen", aenderung: { id: "x", profil_id: "u1", stufe: 3, kalk_projekt_id: null } }, { namen: { u1: "Eva Bau" } }), "Nutzer: Eva Bau · Stufe: Freigeben · Projekt: leer");
  assert.equal(aenderungText({ aktion: "anlegen", aenderung: { kurz: "Halle" } }), "Halle");
  assert.equal(aenderungText({ aktion: "aendern", aenderung: { vertraulich: [false, true] } }), "Vertraulich: nein → ja");
  assert.equal(wasText({ tabelle: "kalk_freigabegrenzen", aktion: "loeschen" }), "Freigabegrenze gelöscht");
});

test("CSV mit BOM, Semikolon und Maskierung", () => {
  const csv = protokollCsv([{ folge: 1, zeit: "2026-12-14T10:00:00Z", user_id: "u1", tabelle: "lv_knoten", aktion: "aendern", aenderung: { kurztext: ["a;b", 'c"d'] }, datensatz_id: "k1", hash: "h1", vorher: "" }], { namen: { u1: "Eva" } });
  assert.ok(csv.startsWith("﻿Folge;"));
  assert.match(csv, /\r\n1;2026-12-14T10:00:00Z;Eva;;LV-Zeile geändert;"Kurztext: a;b → c""d";k1;h1;$/);
});

test("Demo: Projektteam, Freigabegrenzen, SSO-Domains, Firmenprotokoll", async () => {
  const s = lokalSpeicher();
  const p = await s.projektAnlegen({ name: "Halle" });
  await s.projektRechtSetzen(p.id, "u1", 2);
  await s.rechtSetzen("u1", null, 1);
  assert.deepEqual((await s.projektTeamLaden(p.id)).map(r => r.stufe), [2]);
  await s.rechtSetzen("u1", null, null);
  assert.equal((await s.projektTeamLaden(p.id)).length, 1, "Teamrecht bleibt beim Ändern der Firmenrechte");
  await s.freigabegrenzeSetzen("u1", 50000);
  assert.equal((await s.freigabegrenzenLaden())[0].bis, 50000);
  await s.ssoDomainSpeichern({ domain: "Musterbau.de", standard_rolle: "bauleiter" });
  await assert.rejects(() => s.ssoDomainSpeichern({ domain: "musterbau.de", standard_rolle: "polier" }), /schon vergeben/);
  await assert.rejects(() => s.ssoDomainSpeichern({ domain: "kein punkt", standard_rolle: "polier" }), /Domain/);
  const prot = await s.protokollFirmaLaden({ tabelle: "kalk_rechte" });
  assert.equal(prot.length, 3);
  assert.ok(prot[0].folge > prot[1].folge, "neueste zuerst");
  assert.equal((await s.protokollFirmaLaden({ grenze: 2 })).length, 2);
});

test("SSO-Konten erkennen", () => {
  assert.ok(istSsoKonto({ app_metadata: { provider: "sso:123" } }));
  assert.ok(istSsoKonto({ app_metadata: { provider: "email", providers: ["email", "sso:9"] } }));
  assert.ok(!istSsoKonto({ app_metadata: { provider: "azure" } }));
  assert.ok(!istSsoKonto(null));
});
