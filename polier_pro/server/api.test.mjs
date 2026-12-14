import { test } from "node:test";
import assert from "node:assert/strict";
import { route, parameterPruefen, rateErlaubt, apiV1, OPENAPI, JE_MINUTE } from "./api.mjs";

const q = s => new URLSearchParams(s);
test("Pfade auf kalk_api abbilden", () => {
  assert.deepEqual(route("/api/v1/projekte", q("limit=10")), ["projekte", { limit: "10", offset: null }]);
  assert.deepEqual(route("/api/v1/projekte/abc", q("")), ["projekt", { id: "abc" }]);
  assert.equal(route("/api/v1/staende/s1/lv", q(""))[0], "lv");
  assert.equal(route("/api/v1/nu-rechnungen", q("von=2026-01-01"))[1].von, "2026-01-01");
  assert.equal(route("/api/v1/nutzer", q("")), null);
  assert.equal(route("/api/v1/projekte/a/b", q("")), null);
});

test("Parameter prüfen", () => {
  assert.match(parameterPruefen({ id: "x'; drop" }), /keine gültige ID/);
  assert.match(parameterPruefen({ von: "1.1.2026" }), /JJJJ-MM-TT/);
  assert.match(parameterPruefen({ limit: "-1" }), /Zahl/);
  assert.deepEqual(parameterPruefen({ limit: "50", von: "2026-01-01", projekt: null }), { limit: 50, von: "2026-01-01" });
});

test("Rate je Schlüssel", () => {
  const k = "plk_" + "r".repeat(30);
  for (let i = 0; i < JE_MINUTE; i++) assert.ok(rateErlaubt(k, 1000));
  assert.ok(!rateErlaubt(k, 2000));
  assert.ok(rateErlaubt(k, 62_000));
});

function aufruf(url, { auth, method = "GET" } = {}, fetchFn) {
  return new Promise(ok => {
    const res = { kopf: {}, setHeader(k, v) { this.kopf[k] = v; }, writeHead(s, h) { this.status = s; Object.assign(this.kopf, h || {}); }, end(b) { this.body = b; ok(this); } };
    const antwort = (req, r, status, obj) => { r.status = status; r.json = obj; ok(r); };
    apiV1({ url, method, headers: auth ? { authorization: auth } : {} }, res, { supabaseUrl: "https://db", anonKey: "anon", antwort, fetchFn });
  });
}

test("Ablauf: Schlüssel, Weitergabe an kalk_api, Fehlerabbildung", async () => {
  let gesendet = null;
  const ok = async (u, o) => { gesendet = { u, body: JSON.parse(o.body) }; return { ok: true, json: async () => ({ daten: [{ id: 1 }], limit: 500, offset: 0 }) }; };
  assert.equal((await aufruf("/api/v1/projekte", {}, ok)).status, 401);
  const r = await aufruf("/api/v1/projekte?limit=5", { auth: "Bearer plk_" + "a".repeat(40) }, ok);
  assert.equal(r.status, 200); assert.deepEqual(r.json.daten, [{ id: 1 }]);
  assert.equal(gesendet.u, "https://db/rest/v1/rpc/kalk_api");
  assert.deepEqual(gesendet.body, { p_schluessel: "plk_" + "a".repeat(40), p_pfad: "projekte", p_parameter: { limit: 5 } });
  const ungueltig = async () => ({ ok: false, status: 400, json: async () => ({ message: "API-Schlüssel ungültig" }) });
  assert.equal((await aufruf("/api/v1/projekte", { auth: "Bearer plk_" + "b".repeat(40) }, ungueltig)).status, 401);
  const weg = async () => ({ ok: false, status: 400, json: async () => ({ message: "Projekt nicht gefunden" }) });
  assert.equal((await aufruf("/api/v1/projekte/11111111-1111-1111-1111-111111111111", { auth: "Bearer plk_" + "c".repeat(40) }, weg)).status, 404);
  assert.equal((await aufruf("/api/v1/projekte", { auth: "Bearer plk_" + "d".repeat(40), method: "POST" }, ok)).status, 405);
  const doku = await aufruf("/api/v1/docs", {}, ok);
  assert.match(doku.body, /Polaris API v1/);
  assert.equal(OPENAPI.openapi, "3.1.0");
  assert.ok(Object.keys(OPENAPI.paths).length >= 7);
});
