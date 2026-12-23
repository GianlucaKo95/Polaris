import { test } from "node:test";
import assert from "node:assert/strict";
import { offlineKern, speicherImSpeicher, einordnen, ueberlagern, istTempId, jwtSub, urlIdsErsetzen } from "./offlineKern.js";

const BASIS = "https://test.supabase.co";
const b64 = o => Buffer.from(JSON.stringify(o)).toString("base64url");
const TOKEN = `x.${b64({ sub: "nutzer-1", role: "authenticated" })}.y`;
const ANDERER = `x.${b64({ sub: "nutzer-2" })}.y`;
const kopf = (t = TOKEN, extra = {}) => ({ Authorization: `Bearer ${t}`, apikey: "anon", "Content-Type": "application/json", ...extra });
const darstellen = { Prefer: "return=representation" };

// Kleiner Server im Speicher: Tabellen mit bigint-IDs, client_id eindeutig
function testServer() {
  const tabellen = { aufgaben: [], zeitbuchungen: [], tagesberichte: [] };
  let naechste = 100;
  const aufrufe = [];
  let netz = true;
  const fetch = async (url, init = {}) => {
    if (!netz) throw new TypeError("Failed to fetch");
    const u = new URL(url);
    const m = (init.method || "GET").toUpperCase();
    aufrufe.push({ m, url: String(url), body: init.body });
    const name = u.pathname.split("/").pop();
    if (u.pathname.startsWith("/rest/v1/rpc/")) return new Response("null", { status: 200 });
    if (u.pathname.startsWith("/storage/")) return new Response(JSON.stringify({ Key: u.pathname }), { status: 200 });
    const t = tabellen[name];
    const filter = [...u.searchParams].filter(([k, v]) => v.startsWith("eq.") && !["select", "order", "on_conflict", "columns"].includes(k));
    const passt = z => filter.every(([k, v]) => String(z[k]) === v.slice(3));
    if (m === "GET") return new Response(JSON.stringify(t.filter(passt)), { status: 200, headers: { "content-type": "application/json" } });
    if (m === "POST") {
      const zeilen = [].concat(JSON.parse(init.body));
      const ignorieren = String(init.headers?.prefer || "").includes("ignore-duplicates");
      const aus = [];
      for (const z of zeilen) {
        if (z.client_id && t.some(r => r.client_id === z.client_id)) { if (!ignorieren) return new Response('{"message":"duplicate"}', { status: 409 }); continue; }
        const neu = { ...z, id: naechste++ };
        t.push(neu); aus.push(neu);
      }
      return new Response(JSON.stringify(aus), { status: 201 });
    }
    if (m === "PATCH") {
      const aus = [];
      for (const z of t) if (passt(z)) { Object.assign(z, JSON.parse(init.body)); aus.push(z); }
      return new Response(JSON.stringify(aus), { status: 200 });
    }
    if (m === "DELETE") {
      const weg = t.filter(passt);
      tabellen[name] = t.filter(z => !passt(z));
      return new Response(JSON.stringify(weg), { status: 200 });
    }
  };
  return { tabellen, aufrufe, fetch, netz: v => { netz = v; } };
}

function aufbau() {
  const server = testServer();
  let online = true;
  let t = 1_766_000_000_000;
  const kern = offlineKern({
    speicher: speicherImSpeicher(), basisFetch: server.fetch, basisUrl: BASIS,
    istOnline: () => online, token: () => TOKEN, jetzt: () => t++, uuid: (() => { let i = 0; return () => `00000000-0000-0000-0000-${String(++i).padStart(12, "0")}`; })(),
  });
  return { server, kern, offline: () => { online = false; server.netz(false); }, online: () => { online = true; server.netz(true); } };
}

test("ordnet Anfragen ein", () => {
  assert.equal(einordnen(`${BASIS}/rest/v1/aufgaben?id=eq.1`, "PATCH", BASIS).art, "schreiben");
  assert.equal(einordnen(`${BASIS}/rest/v1/angebote`, "POST", BASIS).art, "durch");
  assert.equal(einordnen(`${BASIS}/rest/v1/angebote?id=eq.1`, "GET", BASIS).art, "lesen");
  assert.equal(einordnen(`${BASIS}/rest/v1/rpc/wareneingang_melden`, "POST", BASIS).art, "schreiben");
  assert.equal(einordnen(`${BASIS}/rest/v1/rpc/kundenportal_daten_v5`, "POST", BASIS).art, "durch");
  assert.equal(einordnen(`${BASIS}/storage/v1/object/kalk-belege/a/b.jpg`, "POST", BASIS).typ, "upload");
  assert.equal(einordnen(`${BASIS}/functions/v1/ki-proxy`, "POST", BASIS).art, "durch");
  assert.equal(einordnen("https://nominatim.openstreetmap.org/reverse", "GET", BASIS).art, "durch");
});

test("liest jwt sub und ersetzt vorläufige IDs in Adressen", () => {
  assert.equal(jwtSub(`Bearer ${TOKEN}`), "nutzer-1");
  assert.equal(jwtSub("Bearer anon"), null);
  const k = new Map([[1766000000000001, 7]]);
  assert.equal(urlIdsErsetzen(`${BASIS}/rest/v1/aufgaben?id=eq.1766000000000001`, k), `${BASIS}/rest/v1/aufgaben?id=eq.7`);
});

test("überlagert Leseantworten mit wartenden Änderungen", () => {
  const korb = [
    { typ: "rest", tabelle: "aufgaben", methode: "POST", url: `${BASIS}/rest/v1/aufgaben`, zeilen: [{ id: 1766000000000001, projekt_id: 5, titel: "Neu" }, { id: 1766000000000002, projekt_id: 6, titel: "Andere Baustelle" }] },
    { typ: "rest", tabelle: "aufgaben", methode: "PATCH", url: `${BASIS}/rest/v1/aufgaben?id=eq.1`, koerper: { status: "abgeschlossen" } },
    { typ: "rest", tabelle: "aufgaben", methode: "DELETE", url: `${BASIS}/rest/v1/aufgaben?id=eq.2` },
  ];
  const aus = ueberlagern([{ id: 1, projekt_id: 5, status: "offen" }, { id: 2, projekt_id: 5 }],
    { tabelle: "aufgaben", url: `${BASIS}/rest/v1/aufgaben?projekt_id=eq.5&order=created_at.desc` }, korb);
  assert.deepEqual(aus.map(z => z.id), [1766000000000001, 1]);
  assert.equal(aus[1].status, "abgeschlossen");
});

test("online: schreibt direkt und hängt client_id an", async () => {
  const { server, kern } = aufbau();
  const res = await kern.fetch(`${BASIS}/rest/v1/aufgaben?select=*`, { method: "POST", headers: kopf(TOKEN, darstellen), body: JSON.stringify({ projekt_id: 5, titel: "Riss" }) });
  const d = await res.json();
  assert.equal(d[0].id, 100);
  assert.ok(d[0].client_id);
  assert.equal(kern.status().wartend, 0);
});

test("ein Offline-Tag: anlegen, ändern, stempeln, später ohne Doppelungen übertragen", async () => {
  const { server, kern, offline, online } = aufbau();
  // Morgens mit Netz: Liste laden (wird zwischengespeichert)
  server.tabellen.aufgaben.push({ id: 1, projekt_id: 5, titel: "Attika", status: "offen" });
  await kern.fetch(`${BASIS}/rest/v1/aufgaben?select=*&projekt_id=eq.5`, { headers: kopf() });

  offline();
  // Mangel anlegen
  const r1 = await kern.fetch(`${BASIS}/rest/v1/aufgaben?select=*`, { method: "POST", headers: kopf(TOKEN, darstellen), body: JSON.stringify({ projekt_id: 5, titel: "Blase in Abdichtung", fotos: ["data:image/jpeg;base64,AAA"] }) });
  assert.equal(r1.status, 201);
  const neu = (await r1.json())[0];
  assert.ok(istTempId(neu.id));
  assert.ok(kern.istWartend(neu.id));
  // Denselben Mangel ändern (vorläufige ID)
  const r2 = await kern.fetch(`${BASIS}/rest/v1/aufgaben?id=eq.${neu.id}&select=*`, { method: "PATCH", headers: kopf(TOKEN, darstellen), body: JSON.stringify({ prioritaet: "kritisch" }) });
  assert.equal((await r2.json())[0].titel, "Blase in Abdichtung");
  // Bestehende Aufgabe abschließen: Antwort trägt die ganze Zeile aus dem Zwischenspeicher
  const r3 = await kern.fetch(`${BASIS}/rest/v1/aufgaben?id=eq.1&select=*`, { method: "PATCH", headers: kopf(TOKEN, darstellen), body: JSON.stringify({ status: "abgeschlossen" }) });
  assert.deepEqual((await r3.json())[0], { id: 1, projekt_id: 5, titel: "Attika", status: "abgeschlossen" });
  // Einstempeln, dann ausstempeln über die vorläufige ID
  const s1 = await kern.fetch(`${BASIS}/rest/v1/zeitbuchungen?select=*`, { method: "POST", headers: kopf(TOKEN, darstellen), body: JSON.stringify({ projekt_id: 5, eingestempelt_at: "2026-12-23T06:30:00Z", status: "aktiv" }) });
  const buchung = (await s1.json())[0];
  const s2 = await kern.fetch(`${BASIS}/rest/v1/zeitbuchungen?id=eq.${buchung.id}&select=*`, { method: "PATCH", headers: kopf(TOKEN, darstellen), body: JSON.stringify({ status: "abgeschlossen" }) });
  assert.equal((await s2.json())[0].eingestempelt_at, "2026-12-23T06:30:00Z");
  // Liste ohne Netz: letzter Stand plus eigene Änderungen
  const liste = await (await kern.fetch(`${BASIS}/rest/v1/aufgaben?select=*&projekt_id=eq.5`, { headers: kopf() })).json();
  assert.deepEqual(liste.map(z => z.titel), ["Blase in Abdichtung", "Attika"]);
  assert.equal(liste[0].prioritaet, "kritisch");
  assert.equal(liste[1].status, "abgeschlossen");
  assert.equal(kern.status().wartend, 5);
  assert.equal(server.aufrufe.filter(a => a.m !== "GET").length, 0);

  // Abends wieder Netz
  online();
  assert.equal(await kern.abgleichen(), 5);
  assert.equal(kern.status().wartend, 0);
  const a = server.tabellen.aufgaben;
  assert.equal(a.length, 2);
  assert.deepEqual(a.find(z => z.titel === "Blase in Abdichtung").prioritaet, "kritisch");
  assert.equal(a.find(z => z.id === 1).status, "abgeschlossen");
  assert.equal(server.tabellen.zeitbuchungen[0].status, "abgeschlossen");
  // Nach dem Abgleich zeigt die alte vorläufige ID auf die echte Zeile
  const nachher = await kern.fetch(`${BASIS}/rest/v1/aufgaben?id=eq.${neu.id}&select=*`, { method: "PATCH", headers: kopf(TOKEN, darstellen), body: JSON.stringify({ status: "in_arbeit" }) });
  assert.equal((await nachher.json())[0].id, 100);
});

test("zweimal gesendet wird nur einmal angelegt", async () => {
  const { server, kern, offline, online } = aufbau();
  offline();
  await kern.fetch(`${BASIS}/rest/v1/tagesberichte?select=*`, { method: "POST", headers: kopf(TOKEN, darstellen), body: JSON.stringify({ projekt_id: 5, taetigkeit: "Dämmung" }) });
  online();
  // Die Zeile ist schon angekommen (Antwort ging im Funkloch verloren)
  server.tabellen.tagesberichte.push({ id: 55, projekt_id: 5, taetigkeit: "Dämmung", client_id: "00000000-0000-0000-0000-000000000001" });
  assert.equal(await kern.abgleichen(), 1);
  assert.equal(server.tabellen.tagesberichte.length, 1);
});

test("im Büro abgeschlossen bleibt abgeschlossen", async () => {
  const { server, kern, offline, online } = aufbau();
  server.tabellen.aufgaben.push({ id: 1, projekt_id: 5, titel: "Attika", status: "offen", beschreibung: "" });
  await kern.fetch(`${BASIS}/rest/v1/aufgaben?select=*&projekt_id=eq.5`, { headers: kopf() });
  offline();
  await kern.fetch(`${BASIS}/rest/v1/aufgaben?id=eq.1&select=*`, { method: "PATCH", headers: kopf(TOKEN, darstellen), body: JSON.stringify({ status: "in_arbeit", beschreibung: "Foto ergänzt" }) });
  server.tabellen.aufgaben[0].status = "abgeschlossen";
  online();
  await kern.abgleichen();
  assert.equal(server.tabellen.aufgaben[0].status, "abgeschlossen");
  assert.equal(server.tabellen.aufgaben[0].beschreibung, "Foto ergänzt");
  assert.equal(kern.status().fehler[0].art, "hinweis");
});

test("abgelehnte Einträge landen in der Fehlerliste, Folgeänderungen auch", async () => {
  const server = testServer();
  const ablehnen = async (url, init = {}) => ((init.method || "GET") === "POST" && String(url).includes("/aufgaben")
    ? new Response('{"code":"42501","message":"new row violates row-level security policy"}', { status: 403 })
    : server.fetch(url, init));
  let online = false;
  const kern = offlineKern({ speicher: speicherImSpeicher(), basisFetch: ablehnen, basisUrl: BASIS, istOnline: () => online, token: () => TOKEN });
  const r = await kern.fetch(`${BASIS}/rest/v1/aufgaben?select=*`, { method: "POST", headers: kopf(TOKEN, darstellen), body: JSON.stringify({ projekt_id: 5, titel: "X" }) });
  const id = (await r.json())[0].id;
  await kern.fetch(`${BASIS}/rest/v1/aufgaben?id=eq.${id}`, { method: "PATCH", headers: kopf(TOKEN, darstellen), body: JSON.stringify({ titel: "Y" }) });
  online = true;
  assert.equal(await kern.abgleichen(), 0);
  const f = kern.status().fehler;
  assert.equal(f.length, 2);
  assert.equal(f[0].meldung, "Keine Berechtigung für diese Aktion.");
  assert.equal(kern.status().wartend, 0);
  await kern.fehlerVerwerfen(f[0].nr);
  assert.equal(kern.status().fehler.length, 1);
});

test("ohne Netz und ohne gespeicherten Stand gibt es einen Netzfehler", async () => {
  const { kern, offline } = aufbau();
  offline();
  await assert.rejects(kern.fetch(`${BASIS}/rest/v1/projekte?select=*`, { headers: kopf() }), TypeError);
});

test("Lesestand und Korb sind je Nutzer getrennt", async () => {
  const server = testServer();
  let token = TOKEN, online = true;
  const kern = offlineKern({ speicher: speicherImSpeicher(), basisFetch: server.fetch, basisUrl: BASIS, istOnline: () => online, token: () => token });
  server.tabellen.aufgaben.push({ id: 1, projekt_id: 5 });
  await kern.fetch(`${BASIS}/rest/v1/aufgaben?select=*`, { headers: kopf(TOKEN) });
  online = false; server.netz(false);
  await assert.rejects(kern.fetch(`${BASIS}/rest/v1/aufgaben?select=*`, { headers: kopf(ANDERER) }), TypeError);
  await kern.fetch(`${BASIS}/rest/v1/zeitbuchungen?select=*`, { method: "POST", headers: kopf(TOKEN, darstellen), body: "{}" });
  token = ANDERER; online = true; server.netz(true);
  assert.equal(await kern.abgleichen(), 0);
  token = TOKEN;
  assert.equal(await kern.abgleichen(), 1);
});

test("ohne client_id-Spalte läuft es weiter", async () => {
  const server = testServer();
  const ohneSpalte = async (url, init = {}) => {
    if ((init.method || "GET") === "POST" && String(init.body || "").includes("client_id")) {
      return new Response('{"code":"PGRST204","message":"Could not find the \'client_id\' column of \'zeitbuchungen\' in the schema cache"}', { status: 400 });
    }
    return server.fetch(url, init);
  };
  const kern = offlineKern({ speicher: speicherImSpeicher(), basisFetch: ohneSpalte, basisUrl: BASIS, token: () => TOKEN });
  const r = await kern.fetch(`${BASIS}/rest/v1/zeitbuchungen?select=*`, { method: "POST", headers: kopf(TOKEN, darstellen), body: JSON.stringify({ projekt_id: 5 }) });
  assert.equal(r.status, 201);
  assert.equal(server.tabellen.zeitbuchungen.length, 1);
});

test("Fotos werden offline gehalten und später hochgeladen", async () => {
  const { server, kern, offline, online } = aufbau();
  offline();
  const fd = new FormData();
  fd.append("cacheControl", "3600");
  fd.append("", new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }), "foto.jpg");
  const r = await kern.fetch(`${BASIS}/storage/v1/object/kalk-belege/wareneingang/1/2/x.jpg`, { method: "POST", headers: kopf(), body: fd });
  assert.equal((await r.json()).Key, "kalk-belege/wareneingang/1/2/x.jpg");
  await kern.fetch(`${BASIS}/rest/v1/rpc/wareneingang_melden`, { method: "POST", headers: kopf(), body: JSON.stringify({ p_baustelle: 5 }) });
  online();
  assert.equal(await kern.abgleichen(), 2);
  const upload = server.aufrufe.find(a => a.url.includes("/storage/"));
  assert.ok(upload.body instanceof FormData);
  assert.ok(server.aufrufe.findIndex(a => a.url.includes("/storage/")) < server.aufrufe.findIndex(a => a.url.includes("wareneingang_melden")));
});

test("findet denselben Stand unabhängig von Sortierung und Filterreihenfolge", async () => {
  const { server, kern, offline } = aufbau();
  server.tabellen.aufgaben.push({ id: 1, projekt_id: 5 });
  await kern.fetch(`${BASIS}/rest/v1/aufgaben?select=*&projekt_id=eq.5&order=created_at.desc`, { headers: kopf() });
  offline();
  const d = await (await kern.fetch(`${BASIS}/rest/v1/aufgaben?projekt_id=eq.5&select=*`, { headers: kopf() })).json();
  assert.equal(d.length, 1);
});
