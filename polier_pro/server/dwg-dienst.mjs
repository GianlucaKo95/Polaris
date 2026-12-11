// DWG-Dienst: nimmt eine DWG-Datei an und liefert die Planobjekte (Linien,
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

const server = http.createServer(async (req, res) => {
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
