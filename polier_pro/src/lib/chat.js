// Baustellen-Chat (supabase-baustellen-chat.sql): ein Chat je Baustelle für
// alle, die die Baustelle sehen dürfen. Ohne Netz geht eine Nachricht über den
// Ausgangskorb der Offline-Schicht (lib/offline.js) später raus.
import { sbClientMitToken, SUPABASE_URL } from "./supabase.js";
import { dateiSpeicher } from "./offlineSpeicher.js";

export const TABELLE = "baustellen_nachrichten";
const MAX_NACHRICHTEN = 300;

export function chatFehlerText(error) {
  const m = error?.message || "";
  if (/baustellen_nachrichten|schema cache|does not exist/i.test(m)) return "Der Chat ist noch nicht eingerichtet: supabase-baustellen-chat.sql im SQL-Editor ausführen.";
  if (/fetch|Netz|offline/i.test(m)) return "Ohne Netz und noch nicht auf diesem Handy gespeichert.";
  if (/row-level security|42501/i.test(m) || error?.code === "42501") return "Keine Berechtigung für diesen Chat.";
  return m || "Unbekannter Fehler";
}

// kanal: null = interner Chat, sonst die ID eines Nachunternehmer-Zugangs
export async function nachrichtenLaden(projektId, session, kanal = null) {
  const basis = () => sbClientMitToken(session).from(TABELLE).select("*").eq("projekt_id", projektId);
  let { data, error } = await (kanal ? basis().eq("nu_zugang_id", kanal) : basis().is("nu_zugang_id", null))
    .order("created_at", { ascending: false }).limit(MAX_NACHRICHTEN);
  // Ohne supabase-nu-chat.sql gibt es die Spalte noch nicht: dann nur der interne Chat
  if (error && !kanal && /nu_zugang_id/.test(error.message || "")) {
    ({ data, error } = await basis().order("created_at", { ascending: false }).limit(MAX_NACHRICHTEN));
  }
  if (error) throw new Error(kanal && /nu_zugang_id/.test(error.message || "") ? "Der Kanal für Nachunternehmer ist noch nicht eingerichtet: supabase-nu-chat.sql im SQL-Editor ausführen." : chatFehlerText(error));
  return sortieren(data || []);
}
export const imKanal = (n, kanal) => (n.nu_zugang_id || null) === (kanal || null);

export const sortieren = liste => [...liste].sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)) || Number(a.id) - Number(b.id));

export async function nachrichtSenden({ projektId, text, fotos = [], audio = null, antwortAuf = null, autorName = "", kanal = null }, session) {
  const zeile = {
    projekt_id: projektId, text: String(text || "").trim(), fotos, ...(audio ? { audio } : {}), ...(kanal ? { nu_zugang_id: kanal } : {}),
    antwort_auf: antwortAuf ?? null, autor_name: autorName, autor_id: session?.user?.id,
  };
  const { data, error } = await sbClientMitToken(session).from(TABELLE).insert(zeile).select();
  if (error) throw new Error(chatFehlerText(error));
  const n = data?.[0] || null;
  if (n && n.id < 1e15) pushAnstossen(session);   // vorläufige ID: kommt nach dem Abgleich
  return n;
}

export async function nachrichtAusblenden(id, session) {
  const { data, error } = await sbClientMitToken(session).from(TABELLE)
    .update({ geloescht_am: new Date().toISOString() }).eq("id", id).select();
  if (error) throw new Error(chatFehlerText(error));
  if (Array.isArray(data) && !data.length) throw new Error("Keine Berechtigung, diese Nachricht auszublenden.");
  return data?.[0] || null;
}

export async function nachrichtMitAufgabe(id, aufgabeId, session) {
  if (!id || !aufgabeId) return;
  await sbClientMitToken(session).from(TABELLE).update({ aufgabe_id: aufgabeId }).eq("id", id).select();
}

// Neue und geänderte Nachrichten live (Supabase Realtime, RLS gilt)
export function chatAbonnieren(projektId, session, onZeile) {
  if (!session?.access_token || !projektId) return () => {};
  const client = sbClientMitToken(session);
  try { client.realtime.setAuth(session.access_token); } catch { /* ältere Clients */ }
  const kanal = client.channel(`chat-${projektId}`)
    .on("postgres_changes", { event: "*", schema: "public", table: TABELLE, filter: `projekt_id=eq.${projektId}` },
      p => { if (p.new && p.new.id) onZeile(p.new); })
    .subscribe();
  return () => { try { client.removeChannel(kanal); } catch { /* egal */ } };
}

// Mitteilungen an die anderen der Baustelle (Edge Function baustellen-chat-push).
// Die Funktion sucht selbst alle eigenen, noch nicht gemeldeten Nachrichten,
// darum reicht ein Anstoß nach dem Senden und nach jedem Abgleich.
export function pushAnstossen(session) {
  if (!session?.access_token || !SUPABASE_URL || SUPABASE_URL.includes("DEIN")) return;
  fetch(`${SUPABASE_URL}/functions/v1/baustellen-chat-push`, {
    method: "POST", headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" }, body: "{}",
  }).catch(() => {});
}

// Gelesen-Stand je Gerät und Baustelle
const gelesenKey = projektId => `polaris-chat-gelesen-${projektId}`;
export function gelesenBis(projektId) {
  try { return localStorage.getItem(gelesenKey(projektId)) || ""; } catch { return ""; }
}
export function alsGelesen(projektId, nachrichten) {
  const letzte = nachrichten.at(-1)?.created_at;
  if (!letzte) return;
  try { localStorage.setItem(gelesenKey(projektId), letzte); } catch { /* privat */ }
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("polaris-chat-gelesen", { detail: projektId }));
}
// ── Nachunternehmer-Portal (ohne Konto) ────────────────────────────────────
export async function nuPortalNachrichten(token) {
  const { supabase } = await import("./supabase.js");
  const { data, error } = await supabase.rpc("nu_portal_nachrichten", { p_token: token });
  if (error) throw new Error(/nu_portal_nachrichten|schema cache/i.test(error.message || "") ? "Nachrichten sind noch nicht eingerichtet." : "Nachrichten konnten nicht geladen werden.");
  return data || [];
}
export async function nuPortalNachrichtSenden(token, { text, fotos = [], name }) {
  const { supabase, SUPABASE_ANON_KEY } = await import("./supabase.js");
  const { error } = await supabase.rpc("nu_portal_nachricht_senden", { p_token: token, p_text: text, p_fotos: fotos, p_name: name });
  if (error) throw new Error(/Namen|Leere|Fotos|Zu viele|ungültig/.test(error.message || "") ? error.message : "Nachricht konnte nicht gesendet werden.");
  fetch(`${SUPABASE_URL}/functions/v1/nu-portal-push`, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${SUPABASE_ANON_KEY}`, apikey: SUPABASE_ANON_KEY },
    body: JSON.stringify({ token, art: "chat" }),
  }).catch(() => {});
}

export function ungelesen(nachrichten, projektId, eigeneId) {
  const bis = gelesenBis(projektId);
  return nachrichten.filter(n => !n.geloescht_am && n.autor_id !== eigeneId && String(n.created_at) > bis).length;
}

export async function stummLaden(projektId, session) {
  const { data } = await sbClientMitToken(session).from("baustellen_chat_stumm").select("projekt_id").eq("projekt_id", projektId);
  return !!data?.length;
}
export async function stummSetzen(projektId, stumm, session) {
  const c = sbClientMitToken(session).from("baustellen_chat_stumm");
  const { error } = stumm
    ? await c.insert({ projekt_id: projektId, profil_id: session?.user?.id })
    : await c.delete().eq("projekt_id", projektId).eq("profil_id", session?.user?.id);
  if (error && !/duplicate/i.test(error.message || "")) throw new Error(chatFehlerText(error));
}

// Für die Anzeige: Nachrichten nach Tag gruppieren, aufeinanderfolgende
// Nachrichten derselben Person innerhalb von 5 Minuten zusammenfassen
export function chatGruppieren(nachrichten) {
  const tage = [];
  let tag = null, vorige = null;
  for (const n of nachrichten) {
    const d = String(n.created_at || "").slice(0, 10) || "heute";
    const lokal = n.created_at ? new Date(n.created_at).toLocaleDateString("sv-SE") : d;
    if (!tag || tag.datum !== lokal) { tag = { datum: lokal, nachrichten: [] }; tage.push(tag); vorige = null; }
    const folge = vorige && vorige.autor_id === n.autor_id && !vorige.geloescht_am
      && Math.abs(new Date(n.created_at) - new Date(vorige.created_at)) < 5 * 60000;
    tag.nachrichten.push({ ...n, folge: !!folge });
    vorige = n;
  }
  return tage;
}

export function tagText(datum, heute = new Date()) {
  const h = heute.toLocaleDateString("sv-SE");
  const g = new Date(heute.getTime() - 864e5).toLocaleDateString("sv-SE");
  if (datum === h) return "Heute";
  if (datum === g) return "Gestern";
  return new Date(`${datum}T12:00:00`).toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
}

// Handyfoto für den Chat: lange Kante 1600 px, JPEG, als Daten-URL in der Zeile
// (wie Fotos an Aufgaben), damit es ohne Netz mitgeschickt werden kann
export async function chatFoto(datei) {
  const alsUrl = b => new Promise((ok, nein) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = nein; r.readAsDataURL(b); });
  if (!datei?.type?.startsWith("image/") || typeof createImageBitmap === "undefined") return alsUrl(datei);
  try {
    const bild = await createImageBitmap(datei);
    const f = Math.min(1, 1600 / Math.max(bild.width, bild.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bild.width * f); c.height = Math.round(bild.height * f);
    c.getContext("2d").drawImage(bild, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.75);
  } catch { return alsUrl(datei); }
}

// ── Sprachnachrichten ──────────────────────────────────────────────────────
const AUDIO_BUCKET = "baustellen-chat";
const audioKey = pfad => `chat|${pfad}`;
const idbDa = () => typeof indexedDB !== "undefined";

// Bestes Format, das das Gerät aufnehmen kann (iPhone: MP4/AAC)
export function audioFormat() {
  if (typeof MediaRecorder === "undefined") return null;
  for (const t of ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"]) {
    try { if (MediaRecorder.isTypeSupported(t)) return t; } catch { /* weiter */ }
  }
  return "";
}

// Datei hochladen (ohne Netz: über den Ausgangskorb) und auf dem Handy
// behalten, damit sie sofort und offline abspielbar ist
export async function sprachnachrichtHochladen(blob, { firmaId, projektId }, session) {
  const typ = blob.type || "audio/mp4";
  const endung = /webm/.test(typ) ? "webm" : /ogg/.test(typ) ? "ogg" : "m4a";
  const pfad = `${firmaId}/${projektId}/${globalThis.crypto.randomUUID()}.${endung}`;
  if (idbDa()) await dateiSpeicher.setzen({ key: audioKey(pfad), nutzer: session?.user?.id || "", blob, ts: Date.now() }).catch(() => {});
  const { error } = await sbClientMitToken(session).storage.from(AUDIO_BUCKET).upload(pfad, blob, { contentType: typ });
  if (error) throw new Error(/bucket|not found/i.test(error.message || "") ? "Sprachnachrichten sind noch nicht eingerichtet: supabase-baustellen-chat.sql erneut ausführen." : "Sprachnachricht konnte nicht hochgeladen werden.");
  return { pfad, typ };
}

export async function sprachnachrichtHolen(pfad, session) {
  if (idbDa()) {
    const da = await dateiSpeicher.holen(audioKey(pfad)).catch(() => null);
    if (da?.blob) return da.blob;
  }
  const { data, error } = await sbClientMitToken(session).storage.from(AUDIO_BUCKET).download(pfad);
  if (error || !data) throw new Error("Sprachnachricht ist noch nicht auf diesem Handy und gerade nicht ladbar.");
  if (idbDa()) await dateiSpeicher.setzen({ key: audioKey(pfad), nutzer: session?.user?.id || "", blob: data, ts: Date.now() }).catch(() => {});
  return data;
}

export const dauerText = s => { const t = Math.round(s || 0); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
