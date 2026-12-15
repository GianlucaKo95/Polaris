import { test } from "node:test";
import assert from "node:assert/strict";
import {
  werktageNach, werktageZwischen, aufWerktag, neuesSchreiben, fristBerechnen, fristStand, hinweise, verlaengerung,
  textEntwurf, schreibenHtml, uebersicht, fristenListe, istErledigt, nr, naechsterSchritt,
} from "./schriftverkehr.js";

test("Werktage nach VOB: Samstag zählt, Sonntag und Feiertage nicht", () => {
  // Fr 18.12.2026 + 12 Werktage: Sa19, Mo21, Di22, Mi23, Do24, (25./26. Feiertag, 27. So) Mo28, Di29, Mi30, Do31, (1.1. Feiertag) Sa2, Mo4, Di5
  assert.equal(werktageNach("2026-12-18", 12, "NW"), "2027-01-05");
  assert.equal(werktageZwischen("2026-12-21", "2026-12-28", "NW"), 4); // Mo–Do, 25./26. Feiertage, 27. Sonntag
  // § 193 BGB: Ende Samstag → Montag; Fronleichnam nur in NRW & Co.
  assert.equal(aufWerktag("2026-12-19"), "2026-12-21");
  assert.equal(aufWerktag("2026-06-04", "NW"), "2026-06-05");
  assert.equal(aufWerktag("2026-06-04", "HH"), "2026-06-04");
});

test("Abnahmeverlangen: 12 Werktage ab Zugang, Entwurf zeigt Vorschau", () => {
  const s = neuesSchreiben("fertigstellung", { heute: "2026-12-15", projekt: { name: "Halle Nord", rechnungsempfaenger: { name: "Bauherr GmbH", plz: "47051", ort: "Duisburg" } } });
  assert.equal(s.partner.name, "Bauherr GmbH");
  assert.match(s.betreff, /Fertigstellung und Abnahmeverlangen nach § 12 Abs. 1 VOB\/B – Halle Nord/);
  assert.equal(fristBerechnen(s, { heute: "2026-12-15" }).vorschau, true);
  const v = { ...s, status: "versendet", versand: { art: "einschreiben", am: "2026-12-15", zugang_am: "2026-12-17" } };
  const f = fristBerechnen(v);
  assert.equal(f.datum, "2027-01-04"); // Do 17.12. + 12 WT
  assert.equal(f.wer, "ag");
  assert.equal(fristStand(v, "2027-01-05"), "abgelaufen");
  assert.match(naechsterSchritt(v, "2027-01-05"), /§ 640 Abs. 2 BGB/);
  assert.match(textEntwurf(v), /bis zum 04\.01\.2027/);
});

test("Schlusszahlung: 28 Tage für den Vorbehalt, durch versendeten Vorbehalt erledigt, Begründung 56 Tage", () => {
  const ein = { ...neuesSchreiben("ein_schlusszahlung", { heute: "2026-11-02" }), nummer: 4, felder: { offen: 12000 } };
  assert.equal(fristBerechnen(ein).datum, "2026-11-30");
  assert.equal(fristStand(ein, "2026-11-28"), "bald");
  const vb = { ...neuesSchreiben("vorbehalt", { heute: "2026-11-20", bezug: ein }), nummer: 5 };
  assert.equal(vb.felder.mitteilung_am, "2026-11-02");
  assert.equal(vb.felder.offen, 12000);
  assert.equal(istErledigt(ein, [ein, vb]), false);
  const raus = { ...vb, status: "versendet", versand: { art: "einschreiben", am: "2026-11-20" } };
  assert.equal(istErledigt(ein, [ein, raus]), true);
  assert.equal(fristBerechnen(raus).datum, "2026-12-28");
  assert.equal(fristBerechnen(raus).wer, "wir");
  // zu spät erklärt
  const spaet = { ...raus, versand: { art: "einschreiben", am: "2026-12-05" } };
  assert.ok(hinweise({ schreiben: [ein, spaet], heute: "2026-12-05" }).some(h => h.stufe === "rot" && /28 Tage/.test(h.text)));
});

test("Behinderung: läuft bis zur Wegfallanzeige, Verlängerung nach § 6 Abs. 4", () => {
  const b = { ...neuesSchreiben("behinderung", { heute: "2026-12-07" }), nummer: 1, status: "versendet", versand: { art: "bote", am: "2026-12-07" }, felder: { seit: "2026-12-07", ursache: "Vorgewerk fehlt" } };
  assert.equal(fristStand(b, "2026-12-15", { alle: [b] }), "laufend");
  const e = { ...neuesSchreiben("behinderung_ende", { heute: "2026-12-15", bezug: b }), nummer: 2, felder: { ende: "2026-12-14", fortsetzung: "2026-12-15", zuschlag: 2, alter_termin: "2027-01-29" } };
  const v = verlaengerung(b, e);
  assert.deepEqual([v.dauer, v.zuschlag, v.gesamt], [6, 2, 8]); // Mo 7. bis Sa 12.
  assert.equal(v.neuerTermin, "2027-02-08"); // Sa zählt mit
  assert.match(textEntwurf(e, { bezug: b }), /insgesamt um 8 Werktage/);
  const raus = { ...e, status: "versendet", versand: { art: "email", am: "2026-12-15" } };
  assert.equal(fristStand(b, "2026-12-16", { alle: [b, raus] }), null);
});

test("Hinweise: Nachträge ohne Ankündigung, Zugang ohne Nachweis, eigene Frist abgelaufen", () => {
  const n1 = { id: "n1", nummer: 1, titel: "Zusätzliche Attika", grund: "zusaetzlich", status: "entwurf" };
  const n2 = { id: "n2", nummer: 2, titel: "Stillstand Kran", grund: "behinderung", status: "angeboten" };
  const n3 = { id: "n3", nummer: 3, titel: "Beauftragt", grund: "zusaetzlich", status: "beauftragt" };
  let h = hinweise({ schreiben: [], nachtraege: [n1, n2, n3], heute: "2026-12-15" });
  assert.equal(h.length, 2);
  assert.equal(h[0].stufe, "rot");
  const mk = { ...neuesSchreiben("mehrkosten", { heute: "2026-12-10", nachtrag: n1 }), nummer: 1, status: "versendet", versand: { art: "email", am: "2026-12-10" }, felder: { grund: "zusaetzlich", beginn: "2026-12-08" } };
  const mg = { ...neuesSchreiben("ein_maengel", { heute: "2026-12-01" }), nummer: 2, frist: "2026-12-14" };
  h = hinweise({ schreiben: [mk, mg], nachtraege: [n1], heute: "2026-12-15" });
  assert.ok(!h.some(x => x.nachtrag === "n1"));
  assert.ok(h.some(x => /Zugang nicht nachgewiesen/.test(x.text)));
  assert.ok(h.some(x => /nach Ausführungsbeginn/.test(x.text)));
  assert.ok(h.some(x => x.stufe === "rot" && /E-002 Mängelrüge/.test(x.text)));
  const u = uebersicht([mk, mg], "2026-12-15");
  assert.equal(u.eigeneAbgelaufen, 1);
  assert.equal(u.agOffen, 1);
});

test("Fristenliste über Projekte und Brief als HTML ohne eingeschleustes Markup", () => {
  const a = { ...neuesSchreiben("ein_fristsetzung", { heute: "2026-12-10" }), nummer: 1, kalk_projekt_id: "p1", frist: "2026-12-20" };
  const b = { ...neuesSchreiben("zahlung", { heute: "2026-12-01" }), nummer: 2, kalk_projekt_id: "p2", status: "versendet", versand: { art: "einschreiben", am: "2026-12-01", zugang_am: "2026-12-02" } };
  const l = fristenListe([a, b], "2026-12-15");
  assert.deepEqual(l.map(z => z.s.kalk_projekt_id), ["p2", "p1"]);
  assert.equal(l[0].frist.datum, "2026-12-14"); // 12. ist Samstag → nicht, 2.12. + 10 = Sa 12.12. → Mo 14.12.
  assert.equal(nr(a), "E-001");
  const s = { ...neuesSchreiben("bedenken", { heute: "2026-12-15" }), nummer: 7, betreff: "<b>x</b>", text: "Sehr geehrte <script>\n\nzweiter" };
  const html = schreibenHtml(s, { projekt: { name: "Halle", vertragsnummer: "V-1" }, firma: { name: "Dach GmbH" } });
  assert.ok(!html.includes("<script>") && !html.includes("<b>x</b>"));
  assert.match(html, /A-007/);
  assert.match(html, /<p>zweiter<\/p>/);
});
