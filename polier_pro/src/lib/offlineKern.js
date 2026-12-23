// Offline-Schicht unter allen Supabase-Aufrufen (Phase 1 Baustellenorganisation).
//
// Alle Supabase-Clients bekommen diese fetch-Funktion. Sie macht drei Dinge:
// 1. Lesen: jede erfolgreiche Antwort wird je Nutzer zwischengespeichert. Ohne
//    Netz kommt der letzte Stand, überlagert mit den noch wartenden Änderungen.
// 2. Schreiben: Erfassungen der Baustelle (Mängel und Aufgaben, Stempeln,
//    Berichte, Regie, Unterweisungen, Wareneingang, Abschnitte, Fotos) gehen
//    ohne Netz in einen Ausgangskorb. Die App bekommt sofort eine Antwort wie
//    vom Server, neue Zeilen tragen eine vorläufige ID (ab 1e15).
// 3. Abgleich: sobald Netz da ist, wird der Korb der Reihe nach gesendet.
//    Vorläufige IDs werden durch die echten ersetzt, auch in späteren
//    Änderungen. Über client_id ist doppeltes Senden ausgeschlossen.
//
// Hier steht nur die Logik ohne Browser-Speicher, damit sie testbar ist. Der
// IndexedDB-Speicher liegt in offlineSpeicher.js, die Verdrahtung in offline.js.

export const TEMP_AB = 1e15;
export const istTempId = v => typeof v === "number" && v >= TEMP_AB && Number.isSafeInteger(v);

// Tabellen, die auf der Baustelle offline beschrieben werden dürfen. Alles
// andere (Angebote, Kalkulation, Freigaben, Verwaltung) bleibt online.
export const OFFLINE_TABELLEN = new Set([
  "aufgaben", "aufgaben_kommentare", "zeitbuchungen", "tagesberichte", "regieberichte", "as_unterweisungen",
  "baustellen_nachrichten", "checklisten", "besprechungen",
]);
export const SCHREIB_RPCS = new Set(["aufgabe_vorschlagen_erledigt", "wareneingang_melden", "abschnitt_melden"]);
export const LESE_RPCS = new Set(["wareneingang_offen", "abschnitt_achsen", "baustelle_plaene", "baustelle_plan_staende"]);
export const BUCKETS = new Set(["bautagebuch", "kalk-belege", "baustellen-chat"]);

const TITEL = {
  aufgaben: "Aufgabe oder Mangel", aufgaben_kommentare: "Kommentar", zeitbuchungen: "Zeitbuchung",
  tagesberichte: "Tagesbericht", regieberichte: "Regiebericht", as_unterweisungen: "Unterweisung",
  baustellen_nachrichten: "Chat-Nachricht", checklisten: "Checkliste", besprechungen: "Besprechungsprotokoll",
  aufgabe_vorschlagen_erledigt: "Fertigmeldung", wareneingang_melden: "Wareneingang", abschnitt_melden: "Abschnittsmeldung",
};

const KEINE_FILTER = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);

export function jwtSub(autorisierung) {
  const t = String(autorisierung || "").replace(/^Bearer\s+/i, "");
  const teil = t.split(".")[1];
  if (!teil) return null;
  try {
    const b64 = teil.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(teil.length / 4) * 4, "=");
    const text = typeof atob === "function" ? atob(b64) : Buffer.from(b64, "base64").toString("binary");
    return JSON.parse(text).sub || null;
  } catch { return null; }
}

// Welche Art Anfrage ist das? lesen | schreiben | durch (unverändert durchreichen)
export function einordnen(url, methode, basisUrl) {
  if (!basisUrl || !String(url).startsWith(basisUrl)) return { art: "durch" };
  const pfad = new URL(url).pathname;
  let m = pfad.match(/^\/rest\/v1\/rpc\/([^/]+)$/);
  if (m) {
    if (LESE_RPCS.has(m[1])) return { art: "lesen", typ: "rpc", rpc: m[1] };
    if (SCHREIB_RPCS.has(m[1]) && methode === "POST") return { art: "schreiben", typ: "rpc", rpc: m[1] };
    return { art: "durch" };
  }
  m = pfad.match(/^\/rest\/v1\/([^/]+)$/);
  if (m) {
    if (methode === "GET") return { art: "lesen", typ: "rest", tabelle: m[1] };
    if (["POST", "PATCH", "DELETE"].includes(methode) && OFFLINE_TABELLEN.has(m[1])) return { art: "schreiben", typ: "rest", tabelle: m[1] };
    return { art: "durch" };
  }
  m = pfad.match(/^\/storage\/v1\/object\/([^/]+)\/(.+)$/);
  if (m && (methode === "POST" || methode === "PUT") && BUCKETS.has(m[1])) {
    return { art: "schreiben", typ: "upload", bucket: m[1], pfad: decodeURIComponent(m[2]) };
  }
  return { art: "durch" };
}

// Vorläufige IDs durch echte ersetzen, in Werten und in der Adresse
export function idsErsetzen(wert, karte) {
  if (!karte?.size) return wert;
  if (typeof wert === "number") return karte.has(wert) ? karte.get(wert) : wert;
  if (Array.isArray(wert)) return wert.map(w => idsErsetzen(w, karte));
  if (wert && typeof wert === "object") {
    const neu = {};
    for (const [k, v] of Object.entries(wert)) neu[k] = idsErsetzen(v, karte);
    return neu;
  }
  return wert;
}
export function urlIdsErsetzen(url, karte) {
  if (!karte?.size) return url;
  return String(url).replace(/\d{16}/g, s => (karte.has(Number(s)) ? String(karte.get(Number(s))) : s));
}
export function enthaeltTempId(wert) {
  if (istTempId(wert)) return true;
  if (Array.isArray(wert)) return wert.some(enthaeltTempId);
  if (wert && typeof wert === "object") return Object.values(wert).some(enthaeltTempId);
  return false;
}
export const urlEnthaeltTempId = url => (String(url).match(/\d{16}/g) || []).some(s => istTempId(Number(s)));

// eq-Filter einer PostgREST-Adresse, z. B. { projekt_id: "12" }
export function eqFilter(url) {
  const f = {};
  for (const [k, v] of new URL(url).searchParams) {
    if (KEINE_FILTER.has(k) || !v.startsWith("eq.")) continue;
    f[k] = v.slice(3);
  }
  return f;
}
const passt = (zeile, f) => Object.entries(f).every(([k, v]) => k in zeile && String(zeile[k]) === v);

// Zeilen einer Leseantwort mit den wartenden Änderungen derselben Tabelle überlagern
export function ueberlagern(zeilen, { tabelle, url }, korb) {
  const f = eqFilter(url);
  let aus = [...zeilen];
  for (const op of korb) {
    if (op.typ !== "rest" || op.tabelle !== tabelle) continue;
    if (op.methode === "POST") {
      const neu = (op.zeilen || []).filter(z => passt(z, f) && !aus.some(r => r.id === z.id));
      aus = [...neu, ...aus];
      continue;
    }
    const id = eqFilter(op.url).id;
    if (id == null) continue;
    if (op.methode === "PATCH") aus = aus.map(r => (String(r.id) === id ? { ...r, ...op.koerper } : r));
    if (op.methode === "DELETE") aus = aus.filter(r => String(r.id) !== id);
  }
  return aus;
}

function textUeberlagern(text, e, url, korb) {
  if (e.typ !== "rest" || !korb.some(o => o.tabelle === e.tabelle)) return text;
  try {
    const d = JSON.parse(text);
    if (Array.isArray(d)) return JSON.stringify(ueberlagern(d, { tabelle: e.tabelle, url }, korb));
    if (d && typeof d === "object") return JSON.stringify(ueberlagern([d], { tabelle: e.tabelle, url }, korb)[0] ?? d);
  } catch { /* kein JSON */ }
  return text;
}

// Adresse ohne Sortierung, Parameter geordnet: dieselbe Liste wird gefunden,
// egal in welcher Reihenfolge die App die Filter gesetzt hat
export function cacheAdresse(url) {
  const u = new URL(url);
  const p = [...u.searchParams].filter(([k]) => k !== "order").sort(([a, x], [b, y]) => (a + x).localeCompare(b + y));
  return `${u.pathname}?${new URLSearchParams(p)}`;
}

// Speicher im Arbeitsspeicher, für Tests und als Notlösung ohne IndexedDB
export function speicherImSpeicher() {
  let seq = 0, nr = 0;
  const korb = new Map(), cache = new Map(), ids = new Map(), fehler = new Map(), meta = new Map();
  return {
    korbAlle: async () => [...korb.values()].sort((a, b) => a.seq - b.seq),
    korbHinzu: async op => { const s = ++seq; korb.set(s, { ...op, seq: s }); return s; },
    korbEntfernen: async s => { korb.delete(s); },
    cacheHolen: async k => cache.get(k) || null,
    cacheSetzen: async e => { cache.set(e.key, e); },
    cacheAlle: async nutzer => [...cache.values()].filter(e => e.nutzer === nutzer),
    cacheLeeren: async nutzer => { for (const [k, e] of cache) if (!nutzer || e.nutzer === nutzer) cache.delete(k); },
    idsAlle: async () => [...ids.values()],
    idSetzen: async (temp, echt) => { ids.set(temp, { temp, echt }); },
    fehlerAlle: async () => [...fehler.values()].sort((a, b) => a.nr - b.nr),
    fehlerHinzu: async e => { const n = ++nr; fehler.set(n, { ...e, nr: n }); },
    fehlerEntfernen: async n => { fehler.delete(n); },
    metaHolen: async k => meta.get(k),
    metaSetzen: async (k, v) => { meta.set(k, v); },
  };
}

const SICHERE_KOPFZEILEN = ["content-type", "prefer", "accept", "accept-profile", "content-profile", "apikey", "x-client-info", "x-upsert", "cache-control"];

function istNetzfehler(e) {
  return e?.name === "AbortError" || e?.name === "TimeoutError" || e instanceof TypeError;
}

function meldungAus(text, status) {
  try {
    const d = JSON.parse(text);
    const m = d.message || d.error || d.msg;
    if (d.code === "42501" || /row-level security/i.test(m || "")) return "Keine Berechtigung für diese Aktion.";
    if (m) return String(m).slice(0, 300);
  } catch { /* kein JSON */ }
  return `Der Server hat abgelehnt (HTTP ${status}).`;
}

function beschreibung(op) {
  const titel = TITEL[op.tabelle || op.rpc] || (op.typ === "upload" ? "Foto" : "Eintrag");
  const name = op.koerper && typeof op.koerper === "object" && !Array.isArray(op.koerper) ? op.koerper.titel || op.koerper.taetigkeit || op.koerper.text || op.koerper.vorlage_name : null;
  const was = op.methode === "DELETE" ? "Löschen" : op.methode === "PATCH" ? "Änderung" : null;
  return [titel, was].filter(Boolean).join(", ") + (name ? ` „${String(name).slice(0, 60)}“` : "");
}

async function koerperSichern(k) {
  if (typeof FormData !== "undefined" && k instanceof FormData) return { formdata: [...k.entries()] };
  if (k instanceof ArrayBuffer) return new Uint8Array(k);
  return k;
}
function koerperWiederherstellen(k) {
  if (k && typeof k === "object" && Array.isArray(k.formdata)) {
    const fd = new FormData();
    for (const [n, v] of k.formdata) (typeof v === "string" ? fd.append(n, v) : fd.append(n, v, v.name || "datei"));
    return fd;
  }
  return k;
}

export function offlineKern({
  speicher, basisFetch, basisUrl, istOnline = () => true, token = () => null,
  jetzt = () => Date.now(), uuid = () => globalThis.crypto.randomUUID(), zeitlimit = 20000, lesezeit = 15000,
}) {
  let karte = null;
  let letzteTemp = 0;
  let laeuft = false;
  let status = { online: true, wartend: 0, laeuft: false, fehler: [], wartendeIds: new Set() };
  const hoerer = new Set();

  const ladeKarte = async () => {
    if (!karte) karte = new Map((await speicher.idsAlle()).map(e => [e.temp, e.echt]));
    return karte;
  };
  const neueTempId = () => { letzteTemp = Math.max(jetzt() * 1000, letzteTemp + 1); return letzteTemp; };
  const aktNutzer = () => jwtSub(token());
  const korbVon = async nutzer => (await speicher.korbAlle()).filter(o => o.nutzer === nutzer);
  const clientIdFehlt = async () => !!(await speicher.metaHolen("client_id_fehlt"));

  async function melden() {
    const nutzer = aktNutzer();
    const korb = nutzer ? await korbVon(nutzer) : [];
    const wartendeIds = new Set();
    for (const op of korb) {
      for (const id of op.tempIds || []) wartendeIds.add(id);
      if (op.typ === "rest" && op.methode !== "POST") {
        const id = eqFilter(op.url).id;
        if (id != null) wartendeIds.add(Number.isNaN(Number(id)) ? id : Number(id));
      }
    }
    const fehler = nutzer ? (await speicher.fehlerAlle()).filter(f => f.nutzer === nutzer) : [];
    status = { online: istOnline(), wartend: korb.length, laeuft, fehler, wartendeIds };
    for (const h of hoerer) { try { h(status); } catch { /* Hörer-Fehler ignorieren */ } }
    return status;
  }

  async function mitZeit(url, init, ms) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    if (init?.signal) {
      if (init.signal.aborted) ctrl.abort();
      else init.signal.addEventListener("abort", () => ctrl.abort(), { once: true });
    }
    try { return await basisFetch(url, { ...init, signal: ctrl.signal }); }
    finally { clearTimeout(t); }
  }

  const antwort = (status, daten, extra = {}) => new Response(
    daten === undefined || status === 204 ? null : JSON.stringify(daten),
    { status, headers: { "content-type": "application/json", "x-polaris-offline": "1", ...extra } });

  // Letzter bekannter Stand einer Zeile, aus dem Zwischenspeicher und dem Korb
  async function zeileFinden(nutzer, tabelle, id, korb) {
    let gefunden = null;
    for (const e of await speicher.cacheAlle(nutzer)) {
      if (e.tabelle !== tabelle) continue;
      try {
        const d = JSON.parse(e.text);
        const z = (Array.isArray(d) ? d : [d]).find(r => r && String(r.id) === String(id));
        if (z && (!gefunden || e.ts > gefunden.ts)) gefunden = { z, ts: e.ts };
      } catch { /* kein JSON */ }
    }
    const basis = gefunden ? [gefunden.z] : [];
    const url = `${basisUrl}/rest/v1/${tabelle}?id=eq.${id}`;
    return ueberlagern(basis, { tabelle, url }, korb)[0] || null;
  }

  async function lesen(url, init, kopf, e, nutzer) {
    const objekt = (kopf.get("accept") || "").includes("vnd.pgrst.object");
    const key = `${nutzer}|${cacheAdresse(url)}|${e.typ === "rpc" ? init.body || "" : ""}|${objekt ? "o" : "a"}`;
    let res = null;
    if (istOnline()) {
      try { res = await mitZeit(url, init, lesezeit); } catch (err) { if (!istNetzfehler(err)) throw err; }
    }
    if (res && res.status < 500) {
      if (res.ok) {
        const text = await res.clone().text();
        await speicher.cacheSetzen({ key, nutzer, tabelle: e.tabelle || null, text, ts: jetzt(),
          kopf: { "content-type": res.headers.get("content-type") || "application/json", ...(res.headers.get("content-range") ? { "content-range": res.headers.get("content-range") } : {}) } }).catch(() => {});
        const korb = await korbVon(nutzer);
        if (korb.length && e.typ === "rest") {
          return new Response(textUeberlagern(text, e, url, korb), { status: res.status, headers: res.headers });
        }
      }
      return res;
    }
    const c = await speicher.cacheHolen(key);
    if (!c) {
      if (res) return res;
      throw new TypeError("Offline und noch kein gespeicherter Stand");
    }
    const korb = await korbVon(nutzer);
    return new Response(textUeberlagern(c.text, e, url, korb),
      { status: 200, headers: { ...c.kopf, "x-polaris-offline": "1", "x-polaris-stand": String(c.ts) } });
  }

  async function schreiben(url, init, kopf, e, nutzer) {
    const k = await ladeKarte();
    const methode = (init.method || "GET").toUpperCase();
    url = urlIdsErsetzen(url, k);
    let json = null;
    if (e.typ !== "upload" && typeof init.body === "string" && init.body) {
      try { json = idsErsetzen(JSON.parse(init.body), k); } catch { json = null; }
    }

    // Neue Zeilen bekommen eine client_id, damit ein wiederholtes Senden nichts doppelt anlegt
    let clientIds = null;
    if (e.typ === "rest" && methode === "POST" && json && typeof json === "object" && !(await clientIdFehlt())) {
      const zeilen = Array.isArray(json) ? json : [json];
      clientIds = zeilen.map(z => z.client_id || uuid());
      const mit = zeilen.map((z, i) => ({ ...z, client_id: clientIds[i] }));
      json = Array.isArray(json) ? mit : mit[0];
      const u = new URL(url);
      const spalten = u.searchParams.get("columns");
      if (spalten && !spalten.includes("client_id")) { u.searchParams.set("columns", `${spalten},"client_id"`); url = u.toString(); }
    }
    const ohneClientId = () => {
      clientIds = null;
      const weg = z => { const { client_id, ...rest } = z; return rest; };
      json = Array.isArray(json) ? json.map(weg) : weg(json);
      const u = new URL(url);
      const sp = u.searchParams.get("columns");
      if (sp) { u.searchParams.set("columns", sp.replace(/,?"client_id"/, "")); url = u.toString(); }
    };

    const korb = await korbVon(nutzer);
    const direkt = istOnline() && korb.length === 0 && !urlEnthaeltTempId(url) && !enthaeltTempId(json);
    if (direkt) {
      try {
        let res = await mitZeit(url, { ...init, body: json != null ? JSON.stringify(json) : init.body }, zeitlimit);
        if (res.status === 400 && clientIds && /client_id/.test(await res.clone().text())) {
          await speicher.metaSetzen("client_id_fehlt", true);
          ohneClientId();
          res = await mitZeit(url, { ...init, body: JSON.stringify(json) }, zeitlimit);
        }
        return res;
      } catch (err) {
        if (!istNetzfehler(err)) throw err;
      }
    }

    // In den Ausgangskorb und sofort wie der Server antworten
    const kopfSicher = {};
    for (const n of SICHERE_KOPFZEILEN) if (kopf.get(n) != null) kopfSicher[n] = kopf.get(n);
    const op = {
      nutzer, typ: e.typ, tabelle: e.tabelle || null, rpc: e.rpc || null, bucket: e.bucket || null,
      methode, url, kopf: kopfSicher, ts: jetzt(), clientIds,
      koerper: e.typ === "upload" ? await koerperSichern(init.body) : (json ?? init.body ?? null),
    };
    const objekt = (kopf.get("accept") || "").includes("vnd.pgrst.object");
    const darstellen = /return=representation/.test(kopf.get("prefer") || "");
    const iso = new Date(jetzt()).toISOString();
    let daten;
    if (e.typ === "rest" && methode === "POST") {
      const zeilen = (Array.isArray(json) ? json : [json]).map(z => ({ created_at: iso, ...z, id: neueTempId() }));
      op.zeilen = zeilen;
      op.tempIds = zeilen.map(z => z.id);
      daten = zeilen;
    } else if (e.typ === "rest") {
      const id = eqFilter(url).id;
      const basis = id != null ? await zeileFinden(nutzer, e.tabelle, id, korb) : null;
      daten = methode === "PATCH"
        ? [{ ...(basis || {}), ...(json || {}), id: basis?.id ?? (Number.isNaN(Number(id)) ? id : Number(id)) }]
        : basis ? [basis] : [];
    }
    await speicher.korbHinzu(op);
    await melden();

    if (e.typ === "upload") return antwort(200, { Id: uuid(), Key: `${e.bucket}/${e.pfad}` });
    if (e.typ === "rpc") return antwort(200, null);
    if (!darstellen) return antwort(methode === "POST" ? 201 : 204, undefined);
    return antwort(methode === "POST" ? 201 : 200, objekt ? daten[0] ?? null : daten);
  }

  async function offlineFetch(input, init = {}) {
    if (typeof input !== "string" && !(input instanceof URL)) return basisFetch(input, init);
    const url = String(input);
    const methode = (init.method || "GET").toUpperCase();
    const e = einordnen(url, methode, basisUrl);
    if (e.art === "durch") return basisFetch(input, init);
    const kopf = new Headers(init.headers || {});
    const nutzer = jwtSub(kopf.get("authorization"));
    if (!nutzer) return basisFetch(input, init);
    return e.art === "lesen" ? lesen(url, init, kopf, e, nutzer) : schreiben(url, init, kopf, e, nutzer);
  }

  async function fehlerAblegen(op, meldung, art = "fehler") {
    await speicher.fehlerHinzu({ nutzer: op.nutzer, art, titel: beschreibung(op), meldung, ts: jetzt(), op });
  }

  async function senden(op, url, koerper, t) {
    const headers = { ...op.kopf, Authorization: `Bearer ${t}` };
    if (op.typ === "upload") return mitZeit(url, { method: op.methode, headers, body: koerperWiederherstellen(koerper) }, zeitlimit * 3);
    if (op.typ === "rest" && op.methode === "POST" && op.clientIds) {
      const u = new URL(url);
      u.searchParams.set("on_conflict", "client_id");
      url = u.toString();
      const prefer = new Set(String(headers.prefer || "").split(",").map(s => s.trim()).filter(Boolean).filter(p => !p.startsWith("return=") && !p.startsWith("resolution=")));
      prefer.add("return=representation"); prefer.add("resolution=ignore-duplicates");
      headers.prefer = [...prefer].join(",");
      delete headers.accept;
    }
    return mitZeit(url, { method: op.methode, headers, body: koerper == null ? undefined : typeof koerper === "string" ? koerper : JSON.stringify(koerper) }, zeitlimit);
  }

  async function idsZuordnen(op, res, t) {
    let zeilen = [];
    try { const d = await res.json(); zeilen = Array.isArray(d) ? d : d ? [d] : []; } catch { /* leer */ }
    for (let i = 0; i < op.tempIds.length; i++) {
      const cid = op.clientIds?.[i];
      let echt = cid ? zeilen.find(z => z.client_id === cid)?.id : zeilen[i]?.id;
      if (echt == null && cid) {
        const r = await mitZeit(`${basisUrl}/rest/v1/${op.tabelle}?client_id=eq.${cid}&select=id`,
          { headers: { apikey: op.kopf.apikey, Authorization: `Bearer ${t}` } }, lesezeit);
        if (r.ok) echt = (await r.json())[0]?.id;
      }
      if (echt != null) { karte.set(op.tempIds[i], echt); await speicher.idSetzen(op.tempIds[i], echt); }
    }
  }

  async function abgleichen() {
    if (laeuft || !istOnline()) return 0;
    const t = token();
    const nutzer = jwtSub(t);
    if (!nutzer) return 0;
    laeuft = true;
    await melden();
    let uebertragen = 0;
    try {
      await ladeKarte();
      for (const op of await korbVon(nutzer)) {
        const url = urlIdsErsetzen(op.url, karte);
        let koerper = op.typ === "upload" ? op.koerper : idsErsetzen(op.koerper, karte);
        if (urlEnthaeltTempId(url) || (op.typ !== "upload" && enthaeltTempId(koerper))) {
          await fehlerAblegen(op, "Gehört zu einem Eintrag, der nicht übertragen werden konnte.");
          await speicher.korbEntfernen(op.seq);
          continue;
        }
        // Im Büro schon abgeschlossen: eine ältere Offline-Änderung öffnet nicht wieder
        let hinweis = null;
        if (op.typ === "rest" && op.methode === "PATCH" && op.tabelle === "aufgaben" && koerper && typeof koerper === "object" && "status" in koerper) {
          const id = eqFilter(url).id;
          let r;
          try {
            r = await mitZeit(`${basisUrl}/rest/v1/aufgaben?id=eq.${id}&select=status`, { headers: { apikey: op.kopf.apikey, Authorization: `Bearer ${t}` } }, lesezeit);
          } catch { break; }
          const jetzigerStatus = r.ok ? (await r.json())[0]?.status : null;
          if (jetzigerStatus === "abgeschlossen" && koerper.status !== "abgeschlossen") {
            const { status: _weg, ...rest } = koerper;
            koerper = rest;
            hinweis = "Im Büro schon als erledigt bestätigt. Dein Status wurde nicht übernommen, die übrigen Änderungen schon.";
          }
        }
        let res;
        try { res = await senden(op, url, koerper, t); } catch { break; }
        if (res.status === 401 || res.status === 408 || res.status === 429 || res.status >= 500) break;
        if (!res.ok) {
          const text = await res.text();
          if (op.typ === "upload" && (res.status === 409 || /duplicate|already exists/i.test(text))) {
            await speicher.korbEntfernen(op.seq); uebertragen++; continue;
          }
          if (res.status === 400 && op.clientIds && /client_id|ON CONFLICT/i.test(text)) {
            await speicher.metaSetzen("client_id_fehlt", true);
            const weg = z => { const { client_id, ...rest } = z; return rest; };
            const ohne = { ...op, clientIds: null, koerper: Array.isArray(koerper) ? koerper.map(weg) : weg(koerper),
              url: op.url.replace(/(%2C|,)(%22|")client_id(%22|")/, "") };
            try { res = await senden(ohne, urlIdsErsetzen(ohne.url, karte), ohne.koerper, t); } catch { break; }
            if (res.status === 401 || res.status >= 500) break;
            if (res.ok) {
              if (op.tempIds?.length) await idsZuordnen(ohne, res, t);
              await speicher.korbEntfernen(op.seq); uebertragen++; continue;
            }
            await fehlerAblegen(op, meldungAus(await res.text(), res.status));
            await speicher.korbEntfernen(op.seq);
            continue;
          }
          await fehlerAblegen(op, meldungAus(text, res.status));
          await speicher.korbEntfernen(op.seq);
          continue;
        }
        if (op.tempIds?.length) await idsZuordnen(op, res, t);
        if (hinweis) await fehlerAblegen(op, hinweis, "hinweis");
        await speicher.korbEntfernen(op.seq);
        uebertragen++;
      }
    } finally {
      laeuft = false;
      await melden();
    }
    return uebertragen;
  }

  return {
    fetch: offlineFetch,
    abgleichen,
    melden,
    status: () => status,
    abonnieren: h => { hoerer.add(h); h(status); return () => hoerer.delete(h); },
    istWartend: id => status.wartendeIds.has(id),
    fehlerVerwerfen: async nr => { await speicher.fehlerEntfernen(nr); await melden(); },
    cacheLeeren: async nutzer => speicher.cacheLeeren(nutzer),
  };
}
