// Polaris REST-API v1 (nur lesen) für ERP, BI und Dokumentenablage.
// Auth: Authorization: Bearer plk_…  (API-Schlüssel, angelegt unter
// Kalkulation → Schnittstellen). Die Daten liefert die Datenbankfunktion
// kalk_api (supabase-kalkulation-v2.sql), die Schlüssel, Firma, Gesellschaft
// und vertrauliche Projekte prüft. Dieser Dienst übersetzt nur Pfade, prüft
// Parameter und begrenzt die Rate.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATUM = /^\d{4}-\d{2}-\d{2}$/;
export const JE_MINUTE = 120;

// Pfad → [rpc-pfad, parameter aus Pfad/Query]
export function route(pfad, query) {
  const teile = pfad.replace(/^\/api\/v1\/?/, "").split("/").filter(Boolean);
  const seite = { limit: query.get("limit"), offset: query.get("offset") };
  const zeit = { von: query.get("von"), bis: query.get("bis") };
  if (teile.length === 1 && teile[0] === "projekte") return ["projekte", seite];
  if (teile.length === 2 && teile[0] === "projekte") return ["projekt", { id: teile[1] }];
  if (teile.length === 3 && teile[0] === "staende" && teile[2] === "lv") return ["lv", { stand: teile[1], ...seite }];
  if (teile.length === 1 && teile[0] === "vergaben") return ["vergaben", { projekt: query.get("projekt"), ...seite }];
  if (teile.length === 1 && ["rechnungen", "nu-rechnungen", "controlling"].includes(teile[0])) return [teile[0], { ...zeit, ...seite }];
  return null;
}

export function parameterPruefen(p) {
  const aus = {};
  for (const [k, v] of Object.entries(p)) {
    if (v == null || v === "") continue;
    if (["id", "stand", "projekt"].includes(k) && !UUID.test(v)) return `${k} ist keine gültige ID.`;
    if (["von", "bis"].includes(k) && !DATUM.test(v)) return `${k} bitte als JJJJ-MM-TT.`;
    if (["limit", "offset"].includes(k)) { if (!/^\d{1,7}$/.test(v)) return `${k} muss eine Zahl sein.`; aus[k] = Number(v); continue; }
    aus[k] = v;
  }
  return aus;
}

const zaehler = new Map();
export function rateErlaubt(schluessel, jetzt = Date.now()) {
  const k = schluessel.slice(0, 24);
  const z = (zaehler.get(k) || []).filter(t => jetzt - t < 60_000);
  if (z.length >= JE_MINUTE) { zaehler.set(k, z); return false; }
  z.push(jetzt); zaehler.set(k, z);
  return true;
}

export async function apiV1(req, res, { supabaseUrl, anonKey, antwort, fetchFn = fetch }) {
  const url = new URL(req.url, "http://x");
  const pfad = url.pathname.replace(/\/$/, "");
  const kopf = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization", "access-control-allow-methods": "GET, OPTIONS" };
  for (const [k, v] of Object.entries(kopf)) res.setHeader(k, v);
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  if (req.method !== "GET") return antwort(req, res, 405, { fehler: "Nur GET." });
  if (pfad === "/api/v1/openapi.json") return antwort(req, res, 200, OPENAPI);
  if (pfad === "/api/v1" || pfad === "/api/v1/docs") { res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" }); return res.end(DOKU); }
  const r = route(pfad, url.searchParams);
  if (!r) return antwort(req, res, 404, { fehler: "Unbekannter Pfad. Übersicht: /api/v1/docs" });
  const schluessel = (req.headers.authorization || "").replace(/^Bearer\s+/i, "").trim();
  if (!/^plk_[\w-]{20,}$/.test(schluessel)) return antwort(req, res, 401, { fehler: "API-Schlüssel fehlt: Authorization: Bearer plk_…" });
  if (!rateErlaubt(schluessel)) return antwort(req, res, 429, { fehler: `Mehr als ${JE_MINUTE} Anfragen pro Minute.` });
  const par = parameterPruefen(r[1]);
  if (typeof par === "string") return antwort(req, res, 400, { fehler: par });
  if (!supabaseUrl || !anonKey) return antwort(req, res, 503, { fehler: "Dienst nicht eingerichtet." });
  try {
    const a = await fetchFn(`${supabaseUrl}/rest/v1/rpc/kalk_api`, {
      method: "POST", signal: AbortSignal.timeout(20_000),
      headers: { apikey: anonKey, authorization: `Bearer ${anonKey}`, "content-type": "application/json" },
      body: JSON.stringify({ p_schluessel: schluessel, p_pfad: r[0], p_parameter: par }),
    });
    const j = await a.json().catch(() => null);
    if (a.ok) return antwort(req, res, 200, j);
    const m = j?.message || "";
    if (/Schlüssel ungültig/.test(m)) return antwort(req, res, 401, { fehler: "API-Schlüssel ungültig oder widerrufen." });
    if (/nicht gefunden|Unbekannter Pfad/.test(m)) return antwort(req, res, 404, { fehler: m });
    console.error("API-Fehler:", a.status, m);
    return antwort(req, res, 502, { fehler: "Abfrage fehlgeschlagen." });
  } catch (e) {
    console.error("API-Fehler:", e.message);
    return antwort(req, res, 504, { fehler: "Datenbank nicht erreichbar." });
  }
}

// ── OpenAPI 3.1 ─────────────────────────────────────────────────────────────
const seiteP = [{ name: "limit", in: "query", schema: { type: "integer", default: 500, maximum: 5000 } }, { name: "offset", in: "query", schema: { type: "integer", default: 0 } }];
const zeitP = [{ name: "von", in: "query", schema: { type: "string", format: "date" } }, { name: "bis", in: "query", schema: { type: "string", format: "date" } }];
const liste = beschreibung => ({ description: beschreibung, content: { "application/json": { schema: { type: "object", properties: { daten: { type: "array", items: { type: "object" } }, limit: { type: "integer" }, offset: { type: "integer" } } } } } });
const fehler = { 401: { description: "Schlüssel fehlt, ungültig oder widerrufen" }, 404: { description: "Nicht gefunden oder nicht freigegeben" }, 429: { description: `Mehr als ${JE_MINUTE} Anfragen pro Minute` } };
export const OPENAPI = {
  openapi: "3.1.0",
  info: { title: "Polaris API", version: "1.0.0", description: "Lesender Zugriff auf Projekte, LVs, Vergaben, Rechnungen und Controlling. Vertrauliche Projekte und Projekte anderer Gesellschaften (wenn der Schlüssel auf eine Gesellschaft begrenzt ist) sind nicht enthalten." },
  servers: [{ url: "/api/v1" }],
  security: [{ schluessel: [] }],
  components: { securitySchemes: { schluessel: { type: "http", scheme: "bearer", description: "API-Schlüssel plk_… aus Kalkulation → Schnittstellen" } } },
  paths: {
    "/projekte": { get: { summary: "Projekte", parameters: seiteP, responses: { 200: liste("id, nummer, name, status, auftraggeber, ort, gesellschaft_id, aktueller_stand, updated_at"), ...fehler } } },
    "/projekte/{id}": { get: { summary: "Projekt mit Ständen und Nettosummen", parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", format: "uuid" } }], responses: { 200: { description: "Projekt, staende[], arge" }, ...fehler } } },
    "/staende/{stand}/lv": { get: { summary: "LV eines Stands (Titel und Positionen)", parameters: [{ name: "stand", in: "path", required: true, schema: { type: "string", format: "uuid" } }, ...seiteP], responses: { 200: liste("id, parent_id, typ, oz, art, kurztext, langtext, menge, einheit, ep, rabatt, gp"), ...fehler } } },
    "/vergaben": { get: { summary: "Vergaben an Nachunternehmer und Lieferanten", parameters: [{ name: "projekt", in: "query", schema: { type: "string", format: "uuid" } }, ...seiteP], responses: { 200: liste("id, projekt_id, titel, art, status, vergabe_summe, budget_summe, auftragnehmer, vergeben_am"), ...fehler } } },
    "/rechnungen": { get: { summary: "Ausgangsrechnungen (ohne Entwürfe)", parameters: [...zeitP, ...seiteP], responses: { 200: liste("id, projekt_id, nummer, art, datum, status, netto, brutto, steuerschuld_umkehr, bezahlt_am"), ...fehler } } },
    "/nu-rechnungen": { get: { summary: "Eingangsrechnungen von Nachunternehmern", parameters: [...zeitP, ...seiteP], responses: { 200: liste("id, projekt_id, vergabe_id, nummer, datum, eingang, status, gefordert, geprueft"), ...fehler } } },
    "/controlling": { get: { summary: "Gemeldete Leistungsmeldungen je Projekt und Monat", parameters: [...zeitP, ...seiteP], responses: { 200: liste("projekt_id, periode, leistung_kumuliert, ist_kosten, ergebnis_prognose, kostenarten[]"), ...fehler } } },
  },
  webhooks: {
    ereignis: { post: { summary: "Ereignis aus Polaris", description: "Header X-Polaris-Ereignis, X-Polaris-Zustellung (ID, für Doppelte), X-Polaris-Signatur: sha256=HMAC-SHA256(Rohkörper, Geheimnis). Ereignisse: projekt.angelegt, projekt.status, angebot.freigegeben, vergabe.vergeben, rechnung.gestellt, nu_rechnung.eingegangen, nu_rechnung.freigegeben, bieterportal.abgabe, leistungsmeldung.gemeldet, test.ping. Mit 2xx bestätigen, sonst bis zu 6 Versuche (nach 1, 4, 16, 64, 256 Minuten).",
      requestBody: { content: { "application/json": { schema: { type: "object", properties: { ereignis: { type: "string" }, zeit: { type: "string", format: "date-time" }, firma_id: { type: "integer" }, daten: { type: "object" } } } } } },
      responses: { 200: { description: "Angenommen" } } } },
  },
};

const DOKU = `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Polaris API</title>
<style>body{font:16px/1.55 system-ui,sans-serif;max-width:860px;margin:40px auto;padding:0 24px;color:#1d1d1f}h1{font-weight:500}h2{font-weight:500;margin-top:40px}code,pre{font:14px ui-monospace,monospace;background:#f3f3f1;border-radius:6px}code{padding:1px 5px}pre{padding:14px;overflow:auto}td,th{text-align:left;padding:6px 12px 6px 0;vertical-align:top;border-bottom:1px solid #e5e5e2}th{font-weight:500}</style></head><body>
<h1>Polaris API v1</h1>
<p>Lesender Zugriff für ERP, BI und Ablage. Schlüssel legt die Geschäftsführung in Polaris an (Kalkulation → Schnittstellen). Ein Schlüssel kann auf eine Gesellschaft begrenzt sein; vertrauliche Projekte liefert die API nie. Maschinenlesbar: <a href="/api/v1/openapi.json">openapi.json</a>.</p>
<pre>curl -H "Authorization: Bearer plk_…" https://&lt;euer-polaris&gt;/api/v1/projekte</pre>
<h2>Pfade</h2><table>
<tr><th>GET</th><th>Inhalt</th></tr>
<tr><td><code>/projekte</code></td><td>Projekte mit Nummer, Status, Auftraggeber, aktuellem Stand</td></tr>
<tr><td><code>/projekte/{id}</code></td><td>Projekt mit allen Ständen und Nettosummen, ARGE-Partner</td></tr>
<tr><td><code>/staende/{stand}/lv</code></td><td>LV: Titel und Positionen mit Menge, EP und GP</td></tr>
<tr><td><code>/vergaben?projekt=</code></td><td>Vergabepakete mit Status, Budget, Vergabesumme und Auftragnehmer</td></tr>
<tr><td><code>/rechnungen?von=&amp;bis=</code></td><td>Ausgangsrechnungen (ohne Entwürfe)</td></tr>
<tr><td><code>/nu-rechnungen?von=&amp;bis=</code></td><td>Eingangsrechnungen der Nachunternehmer</td></tr>
<tr><td><code>/controlling?von=&amp;bis=</code></td><td>Gemeldete Monatswerte: Leistung, Ist-Kosten, Prognose, Kostenarten</td></tr></table>
<p>Seiten: <code>limit</code> (Standard 500, höchstens 5000) und <code>offset</code>. Datum als JJJJ-MM-TT. Antwort: <code>{ "daten": [...], "limit", "offset" }</code>. Höchstens ${JE_MINUTE} Anfragen pro Minute und Schlüssel.</p>
<h2>Fehler</h2><table><tr><td>400</td><td>Parameter falsch</td></tr><tr><td>401</td><td>Schlüssel fehlt, ungültig oder widerrufen</td></tr><tr><td>404</td><td>Nicht gefunden oder für diesen Schlüssel nicht freigegeben</td></tr><tr><td>429</td><td>Zu viele Anfragen</td></tr></table>
<h2>Webhooks</h2>
<p>Polaris meldet Ereignisse per <code>POST</code> an eine HTTPS-Adresse. Körper: <code>{ "ereignis", "zeit", "firma_id", "daten": { … } }</code> mit Kennungen und Eckwerten; Details über die API. Mit 2xx bestätigen, sonst bis zu sechs Versuche (nach 1, 4, 16, 64 und 256 Minuten). Doppelte erkennt man an <code>X-Polaris-Zustellung</code>.</p>
<table><tr><th>Ereignis</th><th>daten</th></tr>
<tr><td><code>projekt.angelegt</code>, <code>projekt.status</code></td><td>projekt_id, nummer, name bzw. status, vorher</td></tr>
<tr><td><code>angebot.freigegeben</code></td><td>projekt_id, stand_id, nummer, netto</td></tr>
<tr><td><code>vergabe.vergeben</code></td><td>projekt_id, vergabe_id, titel, summe, auftragnehmer</td></tr>
<tr><td><code>rechnung.gestellt</code></td><td>projekt_id, rechnung_id, nummer, art, datum, netto, brutto</td></tr>
<tr><td><code>nu_rechnung.eingegangen</code>, <code>nu_rechnung.freigegeben</code></td><td>projekt_id, nu_rechnung_id, vergabe_id, nummer, gefordert bzw. geprueft</td></tr>
<tr><td><code>bieterportal.abgabe</code></td><td>vergabe_id, bieter_id, absage, aenderung</td></tr>
<tr><td><code>leistungsmeldung.gemeldet</code></td><td>projekt_id, periode</td></tr>
<tr><td><code>test.ping</code></td><td>hinweis</td></tr></table>
<p>Signatur prüfen: <code>X-Polaris-Signatur: sha256=&lt;hex&gt;</code> ist HMAC-SHA256 des <b>unveränderten</b> Körpers mit dem Geheimnis des Webhooks.</p>
<pre>const erwartet = "sha256=" + crypto.createHmac("sha256", geheimnis).update(rohKoerper).digest("hex");
const erhalten = Buffer.from(String(req.headers["x-polaris-signatur"] || ""));
if (erhalten.length !== erwartet.length || !crypto.timingSafeEqual(Buffer.from(erwartet), erhalten)) return 401;</pre>
</body></html>`;
