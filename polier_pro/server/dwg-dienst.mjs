// Polaris-Dienst im Add-on-Container (Name aus historischen Gründen dwg-dienst).
// 1) /api/dwg: DWG-Datei annehmen und liefert die Planobjekte (Linien,
// Texte, Kreise, Umrisse in Metern) für Plan-Assistent, „LV aus Plan“ und
// Abschnitte. Läuft im Add-on-Container als eigener Prozess hinter nginx
// (/api/dwg). Die DWG-Bibliothek libredwg-web steht unter GPL-3.0 und wird
// nur hier auf dem Server ausgeführt, nicht an Browser ausgeliefert.
//
// Absicherung: nur mit gültiger Anmeldung (Supabase-Token), höchstens 60 MB,
// eine Umwandlung gleichzeitig, Zeitlimit, Begrenzung je Nutzer.

import http from "node:http";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import path from "node:path";

const PORT = Number(process.env.DWG_PORT || 8098);
const HOST = process.env.DWG_HOST || "127.0.0.1";
const MAX_BYTES = 60 * 1024 * 1024;
const ZEITLIMIT_MS = 90_000;
const JE_STUNDE = 60;
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || "";
const OHNE_ANMELDUNG = process.env.DWG_OHNE_ANMELDUNG === "1"; // nur für lokale Tests

const hier = path.dirname(fileURLToPath(import.meta.url));
const { dwgPlanObjekte } = await import(new URL("../src/lib/dwg.js", import.meta.url));
const { apiV1 } = await import(new URL("./api.mjs", import.meta.url));
let bibliothek = null;
async function libredwg() {
  if (!bibliothek) {
    const { LibreDwg } = await import("@mlightcad/libredwg-web");
    const wasm = path.join(path.dirname(fileURLToPath(import.meta.resolve("@mlightcad/libredwg-web"))), "..", "wasm") + "/";
    bibliothek = await LibreDwg.create(wasm);
  }
  return bibliothek;
}

// ── Anmeldung prüfen (Ergebnis 10 Minuten zwischenspeichern) ──
const tokens = new Map();
async function nutzerVon(req) {
  if (OHNE_ANMELDUNG) return "lokal";
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token || !SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  const c = tokens.get(token);
  if (c && c.bis > Date.now()) return c.id;
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_ANON_KEY, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return null;
    const u = await r.json();
    if (!u?.id) return null;
    tokens.set(token, { id: u.id, bis: Date.now() + 600_000 });
    if (tokens.size > 5000) tokens.clear();
    return u.id;
  } catch { return null; }
}

const zaehler = new Map();
function erlaubt(id) {
  const jetzt = Date.now(), z = (zaehler.get(id) || []).filter(t => jetzt - t < 3_600_000);
  if (z.length >= JE_STUNDE) return false;
  z.push(jetzt); zaehler.set(id, z);
  return true;
}

let kette = Promise.resolve();
const nacheinander = fn => { const p = kette.then(fn, fn); kette = p.catch(() => {}); return p; };

function antwort(req, res, status, obj) {
  const body = Buffer.from(JSON.stringify(obj));
  const gz = /\bgzip\b/.test(req.headers["accept-encoding"] || "") && body.length > 1024;
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...(gz ? { "content-encoding": "gzip" } : {}) });
  res.end(gz ? zlib.gzipSync(body) : body);
}

function lesen(req) {
  return new Promise((ok, fehler) => {
    const teile = []; let n = 0;
    req.on("data", d => { n += d.length; if (n > MAX_BYTES) { fehler(Object.assign(new Error("zu groß"), { status: 413 })); req.destroy(); } else teile.push(d); });
    req.on("end", () => ok(Buffer.concat(teile)));
    req.on("error", fehler);
  });
}

async function umwandeln(bytes) {
  const lib = await libredwg();
  const { Dwg_File_Type } = await import("@mlightcad/libredwg-web");
  const dwg = lib.dwg_read_data(bytes, Dwg_File_Type.DWG);
  if (!dwg) throw Object.assign(new Error("DWG nicht lesbar"), { status: 422 });
  try { return dwgPlanObjekte(lib.convert(dwg)); } finally { lib.dwg_free(dwg); }
}

// ── Großhandel: Rückgabe des Warenkorbs (IDS-Connect / OCI) ──
// Der Shop schickt den Warenkorb per Formular an /api/grosshandel/rueckgabe/<token>.
// Polaris holt ihn mit /api/grosshandel/korb/<token> ab (einmalig, 30 Minuten gültig).
const koerbe = new Map();
const TOKEN_RE = /^[0-9a-f]{32}$/;
function aufraeumen() { const grenze = Date.now() - 30 * 60_000; for (const [k, v] of koerbe) if (v.zeit < grenze) koerbe.delete(k); }
function textAusBytes(b) { try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { return new TextDecoder("latin1").decode(b); } }
function prozentBytes(s) {
  const out = []; const t = s.replace(/\+/g, " ");
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "%" && /^[0-9a-f]{2}$/i.test(t.slice(i + 1, i + 3))) { out.push(parseInt(t.slice(i + 1, i + 3), 16)); i += 2; }
    else out.push(...Buffer.from(t[i], "utf8"));
  }
  return Uint8Array.from(out);
}
function formularLesen(body, typ) {
  const felder = {};
  if (/multipart\/form-data/i.test(typ)) {
    const grenze = (typ.match(/boundary=("?)([^";]+)\1/i) || [])[2];
    if (!grenze) return felder;
    const roh = body.toString("latin1");
    for (const teil of roh.split(`--${grenze}`)) {
      const m = teil.match(/name="([^"]+)"[^\r\n]*\r?\n(?:[^\r\n]+\r?\n)*\r?\n([\s\S]*?)\r?\n?$/);
      if (m) felder[m[1]] = textAusBytes(Buffer.from(m[2], "latin1"));
    }
    return felder;
  }
  if (/xml/i.test(typ) || /^\s*<\?xml|^\s*<Warenkorb/i.test(body.toString("latin1", 0, 200))) return { warenkorb: textAusBytes(body) };
  for (const paar of body.toString("latin1").split("&")) {
    if (!paar) continue;
    const i = paar.indexOf("=");
    const k = textAusBytes(prozentBytes(i < 0 ? paar : paar.slice(0, i)));
    felder[k] = textAusBytes(prozentBytes(i < 0 ? "" : paar.slice(i + 1)));
  }
  return felder;
}
async function grosshandel(req, res, pfad) {
  aufraeumen();
  const [, art, token] = pfad.match(/^\/api\/grosshandel\/(rueckgabe|korb)\/([^/?]+)/) || [];
  if (!art || !TOKEN_RE.test(token)) return antwort(req, res, 404, { fehler: "Nicht gefunden" });
  if (art === "korb") {
    const k = koerbe.get(token);
    if (!k) { res.writeHead(204, { "cache-control": "no-store" }); return res.end(); }
    koerbe.delete(token);
    return antwort(req, res, 200, k.daten);
  }
  if (req.method !== "POST" && req.method !== "GET") return antwort(req, res, 405, { fehler: "Methode nicht erlaubt" });
  let felder = {};
  if (req.method === "POST") {
    const teile = []; let n = 0;
    for await (const d of req) { n += d.length; if (n > 5 * 1024 * 1024) return antwort(req, res, 413, { fehler: "zu groß" }); teile.push(d); }
    felder = formularLesen(Buffer.concat(teile), req.headers["content-type"] || "");
  } else {
    felder = Object.fromEntries(new URL(req.url, "http://x").searchParams);
  }
  const korb = Object.keys(felder).find(k => /^warenkorb$/i.test(k));
  const daten = korb ? { warenkorb: felder[korb] } : { felder };
  if (koerbe.size > 500) koerbe.clear();
  koerbe.set(token, { daten, zeit: Date.now() });
  console.log(`Warenkorb empfangen (${korb ? "IDS" : "OCI"}, ${Object.keys(felder).length} Felder)`);
  res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
  res.end(`<!doctype html><html lang="de"><meta charset="utf-8"><title>Polaris</title><body style="font:16px system-ui;margin:40px;color:#222">
<p>Der Warenkorb wurde an Polaris übergeben.</p><p>Dieses Fenster kann geschlossen werden.</p>
<script>try{window.opener&&window.opener.postMessage({polarisWarenkorb:${JSON.stringify(token)}},location.origin)}catch(e){}setTimeout(function(){window.close()},1200)</script></body></html>`);
}

const server = http.createServer(async (req, res) => {
  const pfad = (req.url || "").split("?")[0];
  if (pfad === "/api/v1" || pfad.startsWith("/api/v1/")) return apiV1(req, res, { supabaseUrl: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY, antwort }).catch(e => antwort(req, res, 500, { fehler: e.message }));
  if (pfad.startsWith("/api/grosshandel/")) return grosshandel(req, res, pfad).catch(e => antwort(req, res, 500, { fehler: e.message }));
  if (req.url === "/api/dwg/status") return antwort(req, res, 200, { ok: true });
  if (req.url !== "/api/dwg" || req.method !== "POST") return antwort(req, res, 404, { fehler: "Nicht gefunden" });
  const nutzer = await nutzerVon(req);
  if (!nutzer) return antwort(req, res, 401, { fehler: "Bitte anmelden. DWG-Pläne werden nur für angemeldete Nutzer umgewandelt." });
  if (!erlaubt(nutzer)) return antwort(req, res, 429, { fehler: "Zu viele Umwandlungen in der letzten Stunde. Bitte später erneut versuchen." });
  try {
    const bytes = await lesen(req);
    if (bytes.length < 128 || !/^AC10\d\d/.test(bytes.subarray(0, 6).toString("latin1"))) return antwort(req, res, 415, { fehler: "Das ist keine DWG-Datei." });
    const t0 = Date.now();
    const plan = await nacheinander(() => Promise.race([umwandeln(bytes), new Promise((_, n) => setTimeout(() => n(Object.assign(new Error("Zeitlimit"), { status: 504 })), ZEITLIMIT_MS))]));
    console.log(`DWG ${Math.round(bytes.length / 1024)} kB → ${plan.linien.length} Linien in ${Date.now() - t0} ms`);
    antwort(req, res, 200, plan);
  } catch (e) {
    console.error("DWG-Fehler:", e.message);
    antwort(req, res, e.status || 500, { fehler: e.status === 413 ? "Die Datei ist größer als 60 MB." : e.status === 504 ? "Die Umwandlung hat zu lange gedauert." : "Die DWG-Datei ließ sich nicht lesen. Bitte als DXF oder PDF exportieren." });
  }
});
server.listen(PORT, HOST, () => console.log(`DWG-Dienst auf ${HOST}:${PORT} (${hier})`));
