import { createClient } from "@supabase/supabase-js";

import { linkBasis } from "./plattform.js";
import { offlineFetch } from "./offline.js";
export const SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL || "https://DEIN-PROJEKT.supabase.co";

export const SUPABASE_ANON_KEY = import.meta.env?.VITE_SUPABASE_ANON_KEY || "DEIN-ANON-KEY";

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: false, // wir verwalten die Session selbst in localStorage
                            // (Format "polaris-session"), siehe useAuth
    autoRefreshToken: false,
  },
  global: { fetch: offlineFetch },
});

export function parsePath(path) {
  const [table, queryString] = path.split("?");
  const params = new URLSearchParams(queryString || "");
  return { table, params };
}

// Ohne Zeitlimit blieb ein hängender Request (Netzwerkaussetzer o.ä.) für
// immer offen — der Aufrufer sah dann dauerhaft seinen "Lädt…"-Zustand,
// ohne Fehler und ohne dass der Button je wieder nutzbar wurde.
const SB_TIMEOUT_MS = 15000;

export async function sbFetch(path, opts = {}) {
  try {
    const { table, params } = parsePath(path);
    const authToken = opts.headers?.Authorization?.replace("Bearer ", "");
    const nutzeEchtenToken = !!authToken && authToken !== SUPABASE_ANON_KEY;

    // Client mit dem passenden Token für diesen einen Request authentifizieren.
    // setSession() ist hier bewusst nicht global, sondern pro Aufruf über
    // eine Kopfzeile — das entspricht dem bisherigen Verhalten, wo jeder
    // sbFetch-Call sein eigenes Bearer-Token mitbrachte.
    const client = nutzeEchtenToken ? clientFuerToken(authToken) : supabase;

    const method = (opts.method || "GET").toUpperCase();
    let query = client.from(table);

    if (method === "GET") {
      query = query.select(params.get("select") || "*");
      for (const [key, value] of params.entries()) {
        if (key === "select") continue;
        if (key === "order") {
          const [col, dir] = value.split(".");
          query = query.order(col, { ascending: dir !== "desc" });
          continue;
        }
        if (key === "limit") { query = query.limit(Number(value)); continue; }
        // PostgREST-Operatoren: eq.X, gte.X, lte.X, neq.X
        const m = value.match(/^(eq|gte|lte|neq|gt|lt)\.(.*)$/);
        if (m) {
          const [, op, val] = m;
          query = query[op](key, val);
        }
      }
      const { data, error, status } = await query.abortSignal(AbortSignal.timeout(SB_TIMEOUT_MS));
      if (error) {
        if (status === 401 && nutzeEchtenToken) {
          window.dispatchEvent(new CustomEvent("polaris-auth-invalid"));
        }
        return null;
      }
      return data;
    }

    if (method === "POST") {
      const body = opts.body ? JSON.parse(opts.body) : {};
      const { data, error, status } = await query.insert(body).select().abortSignal(AbortSignal.timeout(SB_TIMEOUT_MS));
      if (error) {
        if (status === 401 && nutzeEchtenToken) {
          window.dispatchEvent(new CustomEvent("polaris-auth-invalid"));
        }
        return null;
      }
      return data;
    }

    if (method === "PATCH") {
      const body = opts.body ? JSON.parse(opts.body) : {};
      let updateQuery = query.update(body);
      for (const [key, value] of params.entries()) {
        const m = value.match(/^eq\.(.*)$/);
        if (m) updateQuery = updateQuery.eq(key, m[1]);
      }
      const { data, error, status } = await updateQuery.select().abortSignal(AbortSignal.timeout(SB_TIMEOUT_MS));
      if (error) {
        if (status === 401 && nutzeEchtenToken) {
          window.dispatchEvent(new CustomEvent("polaris-auth-invalid"));
        }
        return null;
      }
      return data;
    }

    if (method === "DELETE") {
      let delQuery = query.delete();
      for (const [key, value] of params.entries()) {
        const m = value.match(/^eq\.(.*)$/);
        if (m) delQuery = delQuery.eq(key, m[1]);
      }
      const { error, status } = await delQuery.abortSignal(AbortSignal.timeout(SB_TIMEOUT_MS));
      if (error) {
        if (status === 401 && nutzeEchtenToken) {
          window.dispatchEvent(new CustomEvent("polaris-auth-invalid"));
        }
        return null;
      }
      return [];
    }

    return null;
  } catch {
    return null;
  }
}

// Ein Client je Anmelde-Token statt eines neuen bei jeder Abfrage (jeder
// Client legt eigene Auth-Listener an). Gemerkt werden die letzten vier Tokens,
// nach einer Token-Erneuerung kommt der neue dazu und der älteste fällt weg.
const tokenClients = new Map();
function clientFuerToken(token) {
  let c = tokenClients.get(token);
  if (c) return c;
  c = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "sb-polaris-token-client" },
    global: { headers: { Authorization: `Bearer ${token}` }, fetch: offlineFetch },
  });
  tokenClients.set(token, c);
  if (tokenClients.size > 4) tokenClients.delete(tokenClients.keys().next().value);
  return c;
}

export function sbClientMitToken(session) {
  if (!session?.access_token) return supabase;
  return clientFuerToken(session.access_token);
}

// Ordnet einen fehlgeschlagenen Schreib-/Lösch-Versuch einer konkreten,
// für den Nutzer verständlichen Meldung zu, statt pauschal "Verbindung
// prüfen" zu zeigen — das verwirrt am meisten genau dann, wenn eine
// RLS-Policy (z.B. rollenbasiert) den Zugriff verweigert, nicht das Netz.
// Wichtig: Ein INSERT, das an "WITH CHECK" scheitert, wirft einen echten
// Postgrest-Error (Code 42501). Ein UPDATE/DELETE, das an "USING"
// scheitert, wirft dagegen KEINEN Error — die Zeile wird einfach lautlos
// nicht getroffen (0 Zeilen zurück). Beide Fälle müssen separat erkannt
// werden, sonst bleibt der zweite Fall (der hier häufigere) weiterhin nur
// "Verbindung prüfen".
function sbSchreibfehler(error, data, istAenderungAnBestehenderZeile) {
  if (error) {
    if (error.code === "42501" || /row-level security/i.test(error.message || "")) {
      return "Keine Berechtigung für diese Aktion.";
    }
    return error.message || "Unbekannter Fehler beim Speichern.";
  }
  if (istAenderungAnBestehenderZeile && Array.isArray(data) && data.length === 0) {
    return "Keine Berechtigung für diese Aktion.";
  }
  return null;
}

export async function sbAufgabeSpeichern(a, projektId, session, istNeu) {
  if (!session?.access_token || !projektId) return { daten: null, fehler: "Keine gültige Sitzung." };
  const payload = {
    projekt_id:         projektId,
    titel:               a.titel || "",
    typ:                 a.typ || "allgemein",
    status:               a.status || "offen",
    prioritaet:          a.prioritaet || "mittel",
    faellig_am:          a.faellig_am || null,
    zustaendig:          a.zustaendig || "",
    soll_stunden:        a.soll_stunden ?? null,
    dauer_tage:          a.dauer_tage ?? null,
    mindest_mitarbeiter: a.mindest_mitarbeiter ?? null,
    maximal_mitarbeiter: a.maximal_mitarbeiter ?? null,
    abhaengig_von:       Array.isArray(a.abhaengig_von) ? a.abhaengig_von.filter(id => typeof id === "number" && (id < 1e12 || id >= 1e15)) : [],
    beschreibung:        a.beschreibung || "",
    fotos:               a.fotos || [],
    behebung_fotos:      a.behebung_fotos || [],
    ist_mangel:          !!a.ist_mangel,
    mangel_verursacher:  a.mangel_verursacher || "",
    plan_x:              a.plan_x ?? null,
    plan_y:              a.plan_y ?? null,
    plan_bild_url:       a.plan_bild_url || null,
    m2:                  a.m2 || 0,
    betonsorte:          a.betonsorte || "",
    festigkeit:          a.festigkeit ?? null,
    budget_pos:          a.budget_pos || "",
    kolonne_id:          typeof a.kolonne_id === "number" && a.kolonne_id < 1e12 ? a.kolonne_id : null,
    // Nur senden, wenn bekannt (Spalte aus supabase-nachunternehmer.sql)
    ...(a.nu_zugang_id !== undefined ? { nu_zugang_id: a.nu_zugang_id || null } : {}),
    // Plan aus dem Planregister (supabase-plaene-protokolle.sql)
    ...(a.plan_id !== undefined ? { plan_id: a.plan_id || null, plan_stand_id: a.plan_stand_id || null, plan_index: a.plan_index || null } : {}),
  };
  try {
    const client = sbClientMitToken(session);
    const query = istNeu
      ? client.from("aufgaben").insert(payload).select()
      : client.from("aufgaben").update(payload).eq("id", a.id).select();
    const { data, error } = await query;
    const fehler = sbSchreibfehler(error, data, !istNeu);
    if (fehler) return { daten: null, fehler };
    return { daten: data?.[0] || null, fehler: null };
  } catch { return { daten: null, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

export async function sbAufgabeLoeschen(id, session) {
  if (!session?.access_token) return { ok: false, fehler: "Keine gültige Sitzung." };
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("aufgaben").delete().eq("id", id).select();
    const fehler = sbSchreibfehler(error, data, true);
    return { ok: !fehler, fehler };
  } catch { return { ok: false, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

// Facharbeiter/Vorarbeiter dürfen Aufgaben nicht direkt abschließen — diese
// beiden RPCs laufen serverseitig als SECURITY DEFINER und prüfen Rolle +
// Firma selbst, ganz ohne UPDATE-Grant auf die aufgaben-Tabelle für diese
// Rollen. Die RPCs werfen bei fehlender Berechtigung bereits eine konkrete
// Meldung (raise exception) — die wird hier durchgereicht statt verworfen.
// behebungFotos: Nachweis-Foto(s), dass ein Mangel tatsächlich behoben
// wurde — bisher lief die Bestätigung durch eine leitende Rolle komplett
// blind auf Zuruf. Optional (null bei normalen, nicht-Mangel-Aufgaben).
export async function sbAufgabeVorschlagen(id, session, behebungFotos = null) {
  if (!session?.access_token) return { ok: false, fehler: "Keine gültige Sitzung." };
  try {
    const client = sbClientMitToken(session);
    const { error } = await client.rpc("aufgabe_vorschlagen_erledigt",
      { p_aufgabe_id: id, p_behebung_fotos: behebungFotos });
    return { ok: !error, fehler: error ? (error.message || "Vorschlag fehlgeschlagen.") : null };
  } catch { return { ok: false, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

export async function sbAufgabeVorschlagEntscheiden(id, akzeptiert, session) {
  if (!session?.access_token) return { ok: false, fehler: "Keine gültige Sitzung." };
  try {
    const client = sbClientMitToken(session);
    const { error } = await client.rpc("aufgabe_vorschlag_entscheiden", { p_aufgabe_id: id, p_akzeptiert: akzeptiert });
    return { ok: !error, fehler: error ? (error.message || "Entscheidung fehlgeschlagen.") : null };
  } catch { return { ok: false, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

export async function sbKommentareLaden(aufgabeId, session) {
  if (!session?.access_token || !aufgabeId) return [];
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("aufgaben_kommentare")
      .select("*").eq("aufgabe_id", aufgabeId).order("created_at", { ascending: true });
    if (error) return [];
    return data || [];
  } catch { return []; }
}

export async function sbKommentarSpeichern(text, aufgabeId, firmaId, profilId, session) {
  if (!session?.access_token || !aufgabeId || !firmaId) return { daten: null, fehler: "Keine gültige Sitzung." };
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("aufgaben_kommentare")
      .insert({ aufgabe_id: aufgabeId, firma_id: firmaId, erstellt_von: profilId || null, text })
      .select();
    const fehler = sbSchreibfehler(error, data, false);
    if (fehler) return { daten: null, fehler };
    return { daten: data?.[0] || null, fehler: null };
  } catch { return { daten: null, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

export async function sbKommentarLoeschen(id, session) {
  if (!session?.access_token) return { ok: false, fehler: "Keine gültige Sitzung." };
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("aufgaben_kommentare").delete().eq("id", id).select();
    const fehler = sbSchreibfehler(error, data, true);
    return { ok: !fehler, fehler };
  } catch { return { ok: false, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

// Liefert ein { profilId: "Vorname Nachname" }-Lookup für eine Menge
// Kommentar-Autoren — ein einzelner Request für alle auf einmal statt
// eines Requests pro Kommentar.
export async function sbProfileNamenLaden(ids, session) {
  if (!session?.access_token || !ids?.length) return {};
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("profile").select("id,vorname,nachname").in("id", ids);
    if (error) return {};
    return Object.fromEntries((data || []).map(p =>
      [p.id, [p.vorname, p.nachname].filter(Boolean).join(" ") || "Unbekannt"]));
  } catch { return {}; }
}

export async function sbKolonneSpeichern(k, projektId, session, istNeu) {
  if (!session?.access_token || !projektId) return { daten: null, fehler: "Keine gültige Sitzung." };
  const payload = {
    projekt_id:   projektId,
    name:         k.name || "",
    vorarbeiter:  k.vorarbeiter || "",
    mitarbeiter:  k.mitarbeiter || [],
  };
  try {
    const client = sbClientMitToken(session);
    const query = istNeu
      ? client.from("kolonnen").insert(payload).select()
      : client.from("kolonnen").update(payload).eq("id", k.id).select();
    const { data, error } = await query;
    const fehler = sbSchreibfehler(error, data, !istNeu);
    if (fehler) return { daten: null, fehler };
    return { daten: data?.[0] || null, fehler: null };
  } catch { return { daten: null, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

export async function sbKolonneLoeschen(id, session) {
  if (!session?.access_token) return { ok: false, fehler: "Keine gültige Sitzung." };
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("kolonnen").delete().eq("id", id).select();
    const fehler = sbSchreibfehler(error, data, true);
    return { ok: !fehler, fehler };
  } catch { return { ok: false, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

// ── Abwesenheiten (Urlaub/Krankheit) ──
// firma_id/profile_id/status werden serverseitig per BEFORE-INSERT-Trigger
// gesetzt/überschrieben (siehe Migration abwesenheiten_urlaub_krankheit) —
// hier wird nur das geschickt, was der jeweilige Vorgang tatsächlich
// braucht, der Rest ist ohnehin nicht vertrauenswürdig vom Client.
export async function sbUrlaubBeantragen({ vonDatum, bisDatum, notiz }, session) {
  if (!session?.access_token) return { daten: null, fehler: "Keine gültige Sitzung." };
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("abwesenheiten")
      .insert({ typ: "urlaub", von_datum: vonDatum, bis_datum: bisDatum, notiz: notiz || null })
      .select();
    const fehler = sbSchreibfehler(error, data, false);
    if (fehler) return { daten: null, fehler };
    return { daten: data?.[0] || null, fehler: null };
  } catch { return { daten: null, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

export async function sbKrankheitErfassen({ profileId, vonDatum, bisDatum, notiz }, session) {
  if (!session?.access_token || !profileId) return { daten: null, fehler: "Keine gültige Sitzung." };
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("abwesenheiten")
      .insert({ typ: "krankheit", profile_id: profileId, von_datum: vonDatum, bis_datum: bisDatum, notiz: notiz || null })
      .select();
    const fehler = sbSchreibfehler(error, data, false);
    if (fehler) return { daten: null, fehler };
    return { daten: data?.[0] || null, fehler: null };
  } catch { return { daten: null, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

export async function sbUrlaubEntscheiden(id, genehmigt, notiz, session) {
  if (!session?.access_token) return { ok: false, fehler: "Keine gültige Sitzung." };
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("abwesenheiten")
      .update({ status: genehmigt ? "genehmigt" : "abgelehnt", notiz: notiz || null })
      .eq("id", id).select();
    const fehler = sbSchreibfehler(error, data, true);
    return { ok: !fehler, fehler };
  } catch { return { ok: false, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

export async function sbAbwesenheitLoeschen(id, session) {
  if (!session?.access_token) return { ok: false, fehler: "Keine gültige Sitzung." };
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("abwesenheiten").delete().eq("id", id).select();
    const fehler = sbSchreibfehler(error, data, true);
    return { ok: !fehler, fehler };
  } catch { return { ok: false, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

// ── Kundenportal: Bauherren-Freigabe-Link ──
export async function sbKundenportalLaden(projektId, session) {
  if (!session?.access_token || !projektId) return null;
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("kundenportal_freigaben")
      .select("id, token, aktiv").eq("projekt_id", projektId).eq("aktiv", true)
      .order("created_at", { ascending: false }).limit(1);
    if (error) return null;
    return data?.[0] || null;
  } catch { return null; }
}

export async function sbKundenportalErstellen(projektId, firmaId, profilId, session) {
  if (!session?.access_token || !projektId || !firmaId) return { daten: null, fehler: "Keine gültige Sitzung." };
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("kundenportal_freigaben")
      .insert({ projekt_id: projektId, firma_id: firmaId, erstellt_von: profilId || null })
      .select("id, token, aktiv");
    const fehler = sbSchreibfehler(error, data, false);
    if (fehler) return { daten: null, fehler };
    return { daten: data?.[0] || null, fehler: null };
  } catch { return { daten: null, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

export async function sbKundenportalDeaktivieren(id, session) {
  if (!session?.access_token) return { ok: false, fehler: "Keine gültige Sitzung." };
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("kundenportal_freigaben")
      .update({ aktiv: false }).eq("id", id).select();
    const fehler = sbSchreibfehler(error, data, true);
    return { ok: !fehler, fehler };
  } catch { return { ok: false, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

// Öffentlicher Abruf ohne Session — läuft über eine SECURITY DEFINER-RPC,
// die gezielt nur die für den Kunden freigegebenen, kuratierten Felder
// liefert (kein Zugriff auf echte Tabellen für anon, siehe Migration).
// _v5 statt der alten kundenportal_daten/_v2/_v3/_v4: liefert zusätzlich die
// versendeten/bezahlten Rechnungen (Abschlags-/Schlussrechnungen) der
// Aufträge dieses Projekts samt einer eventuell bereits vorliegenden
// Kundenbestätigung — neue Funktion statt DROP+CREATE, siehe
// einladung_pruefen_v2/v3 bzw. angebot_freigabe_*_v2 für denselben, aus
// früheren Migrationen bekannten Workaround.
export async function sbKundenportalDaten(token) {
  try {
    const { data, error } = await supabase.rpc("kundenportal_daten_v5", { p_token: token });
    if (error || !data?.length) return null;
    return data[0];
  } catch { return null; }
}

// Lässt den Kunden ohne Login über denselben Kundenportal-Token die
// Bauabnahme erklären oder verweigern — analog sbAngebotEntscheiden, nur
// ohne eigene Freigabe-Tabelle (Projekt kommt aus kundenportal_freigaben).
// Einmalig: ein zweiter Aufruf für dasselbe Projekt schlägt mit der
// RPC-eigenen Fehlermeldung fehl ("bereits abgenommen").
export async function sbKundenportalAbnahmeEntscheiden(token, { entscheidung, name, signatur, grund, dokument }) {
  try {
    const { data, error } = await supabase.rpc("kundenportal_abnahme_entscheiden", {
      p_token: token,
      p_entscheidung: entscheidung,
      p_name: name || "",
      p_signatur: signatur || null,
      p_grund: grund || null,
      p_dokument: dokument || null,
    });
    if (error) return { ok: false, hash: null, fehler: error.message || "Senden fehlgeschlagen." };
    return { ok: true, hash: data, fehler: null };
  } catch { return { ok: false, hash: null, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

// Lässt den Kunden ohne Login über denselben Kundenportal-Token den
// Leistungsstand EINER Rechnung bestätigen oder beanstanden — analog
// sbKundenportalAbnahmeEntscheiden, aber pro Rechnung statt einmal pro
// Projekt (siehe rechnung_bestaetigungen-Tabelle). Einmalig: ein zweiter
// Aufruf für dieselbe Rechnung schlägt mit der RPC-eigenen Fehlermeldung
// fehl ("bereits beantwortet").
export async function sbKundenportalRechnungBestaetigen(token, { rechnungId, entscheidung, name, signatur, grund }) {
  try {
    const { data, error } = await supabase.rpc("kundenportal_rechnung_bestaetigen", {
      p_token: token,
      p_rechnung_id: rechnungId,
      p_entscheidung: entscheidung,
      p_name: name || "",
      p_signatur: signatur || null,
      p_grund: grund || null,
    });
    if (error) return { ok: false, hash: null, fehler: error.message || "Senden fehlgeschlagen." };
    return { ok: true, hash: data, fehler: null };
  } catch { return { ok: false, hash: null, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

// ── Projekt-Dokumente (Firma -> Kunde, PDF-Downloads im Kundenportal) ──────
// Normale, session-gebundene Tabellenzugriffe (RLS statt RPC) — der Upload
// passiert durch eingeloggtes Personal, kein anon-Zugriff nötig.
export async function sbProjektDokumenteLaden(projektId, session) {
  if (!session?.access_token || !projektId) return [];
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("projekt_dokumente")
      .select("id, dateiname, hochgeladen_am").eq("projekt_id", projektId)
      .order("hochgeladen_am", { ascending: false });
    if (error) return [];
    return data || [];
  } catch { return []; }
}

export async function sbProjektDokumentHochladen(projektId, firmaId, profilId, dateiname, daten, session) {
  if (!session?.access_token || !projektId || !firmaId) return { ok: false, fehler: "Keine gültige Sitzung." };
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("projekt_dokumente")
      .insert({ projekt_id: projektId, firma_id: firmaId, dateiname, daten, hochgeladen_von: profilId || null })
      .select("id, dateiname, hochgeladen_am");
    const fehler = sbSchreibfehler(error, data, false);
    if (fehler) return { ok: false, fehler };
    return { ok: true, daten: data?.[0] || null, fehler: null };
  } catch { return { ok: false, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

export async function sbProjektDokumentLoeschen(id, session) {
  if (!session?.access_token) return { ok: false, fehler: "Keine gültige Sitzung." };
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("projekt_dokumente").delete().eq("id", id).select();
    const fehler = sbSchreibfehler(error, data, true);
    return { ok: !fehler, fehler };
  } catch { return { ok: false, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

// Lässt den Bauherrn ohne Login über denselben Token selbst einen Mangel
// melden — ebenfalls eine SECURITY DEFINER-RPC (kundenportal_mangel_melden),
// die Token+aktiv serverseitig prüft und einen einfachen Rate-Limit
// (10 Meldungen/Projekt/Stunde) durchsetzt, siehe Migration. error ist bei
// Ablehnung (ungültiger Link, leerer Titel, Rate-Limit) die RPC-eigene
// deutschsprachige Fehlermeldung aus der Postgres-Exception.
export async function sbKundenportalMangelMelden(token, { titel, beschreibung, kontakt, fotos, dokumente }) {
  try {
    const { error } = await supabase.rpc("kundenportal_mangel_melden", {
      p_token: token,
      p_titel: titel || "",
      p_beschreibung: beschreibung || "",
      p_kontakt: kontakt || null,
      p_fotos: fotos || [],
      p_dokumente: dokumente || [],
    });
    if (error) return { ok: false, fehler: error.message || "Melden fehlgeschlagen." };
    // Bewusst nicht awaited und ohne Fehlerbehandlung nach außen — die
    // Meldung selbst ist zu diesem Zeitpunkt bereits gespeichert (siehe
    // RPC oben), der Push ist rein additiv. Schlägt er fehl (keine VAPID-
    // Keys konfiguriert, niemand abonniert, Netzwerkfehler), soll der
    // Kunde trotzdem die normale Erfolgsbestätigung sehen statt eines
    // irreführenden Fehlers für etwas, das mit seiner Meldung gar nichts
    // mehr zu tun hat.
    supabase.functions.invoke("kundenportal-mangel-push", { body: { token, titel } }).catch(() => {});
    return { ok: true, fehler: null };
  } catch { return { ok: false, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

// Läuft noch ohne Session (anon) — der Mitarbeiter hat ja gerade erst den
// Einladungslink geöffnet. Siehe supabase/functions/einladung-benutzername-
// registrieren/index.ts: legt per SERVICE_ROLE_KEY ein sofort bestätigtes
// Konto mit synthetischer Adresse an UND löst die Einladung ein — der
// Client muss sich danach nur noch ganz normal mit der zurückgegebenen
// E-Mail + dem eingegebenen Passwort einloggen (sbSignIn).
export async function sbEinladungBenutzernameRegistrieren(token, passwort) {
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/einladung-benutzername-registrieren`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, passwort }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, fehler: data?.error || `Registrierung fehlgeschlagen (${res.status})`, email: null };
    return { ok: true, fehler: null, email: data.email };
  } catch { return { ok: false, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen.", email: null }; }
}

// Live-Verfügbarkeitsprüfung während der Eingabe in EinladungGenerieren.jsx
// (der Administrator vergibt den Benutzernamen), noch bevor überhaupt ein
// Konto angelegt wird — die verbindliche Prüfung läuft trotzdem serverseitig
// nochmal in einladung_einloesen_v2 (Race zwischen dieser Prüfung und der
// tatsächlichen Registrierung). _v2 prüft pro Firma statt global — zwei
// Firmen dürfen seit "@firma<firma_id>.polaris.local" denselben
// Benutzernamen vergeben, da die synthetische Adresse sie ohnehin
// unterscheidet. Die alte benutzername_verfuegbar(text) bleibt als
// ungenutztes Überbleibsel stehen (kein DROP nötig, einfach nicht mehr
// aufgerufen).
export async function sbBenutzernameVerfuegbar(benutzername, firmaId) {
  try {
    const { data, error } = await supabase.rpc("benutzername_verfuegbar_v2", {
      p_benutzername: benutzername, p_firma_id: firmaId,
    });
    if (error) return null; // unbekannt statt fälschlich "verfügbar"
    return !!data;
  } catch { return null; }
}

// Login-Auflösung für Benutzername-Konten (siehe useAuth.js) — da ein
// Benutzername jetzt in mehreren Firmen vorkommen kann, liefert diese RPC
// alle dazu passenden synthetischen Adressen (in der Praxis fast immer
// genau eine); der Client probiert sie nacheinander mit dem eingegebenen
// Passwort durch.
export async function sbBenutzernameLoginEmails(benutzername) {
  try {
    const { data, error } = await supabase.rpc("benutzername_login_emails", { p_benutzername: benutzername });
    if (error) return [];
    return (data || []).map(r => r.email);
  } catch { return []; }
}

// Nur für profile.rolle = 'administrator', und nur für Nutzer der eigenen
// Firma (serverseitig geprüft) — setzt das Passwort direkt, ohne E-Mail-
// Link. Für Benutzername-Konten (kein echtes Postfach) der einzige Weg,
// ein vergessenes Passwort zurückzusetzen; siehe supabase/functions/
// admin-passwort-zuruecksetzen/index.ts.
export async function sbAdminPasswortZuruecksetzen(profilId, neuesPasswort, session) {
  if (!session?.access_token) return { ok: false, fehler: "Keine gültige Sitzung." };
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/admin-passwort-zuruecksetzen`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ profilId, neuesPasswort }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, fehler: data?.error || `Zurücksetzen fehlgeschlagen (${res.status})` };
    return { ok: true, fehler: null };
  } catch { return { ok: false, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

// Startet den ERSTEN Abo-Abschluss (Trial → zahlender Kunde) für Starter
// oder Pro — siehe supabase/functions/stripe-checkout-session für den
// Grund, warum ein späterer Wechsel/Kündigen stattdessen über
// sbStripePortalOeffnen läuft. Nur für administrator/geschaeftsfuehrer
// (serverseitig geprüft). Liefert die Stripe-Checkout-URL zum Weiterleiten.
export async function sbStripeCheckoutStarten(plan, session, intervall = "monat") {
  if (!session?.access_token) return { url: null, fehler: "Keine gültige Sitzung." };
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/stripe-checkout-session`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ plan, intervall, returnUrl: window.location.href }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.url) return { url: null, fehler: data?.error || `Checkout fehlgeschlagen (${res.status})` };
    return { url: data.url, fehler: null };
  } catch { return { url: null, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

// Für alles NACH dem ersten Checkout: Zahlungsmittel ändern, Plan
// wechseln, Baustellen-Overage-Menge anpassen, kündigen — alles im von
// Stripe selbst gehosteten Customer Portal, siehe supabase/functions/
// stripe-portal-session.
export async function sbStripePortalOeffnen(session) {
  if (!session?.access_token) return { url: null, fehler: "Keine gültige Sitzung." };
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/stripe-portal-session`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ returnUrl: window.location.href }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.url) return { url: null, fehler: data?.error || `Portal-Link fehlgeschlagen (${res.status})` };
    return { url: data.url, fehler: null };
  } catch { return { url: null, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

// Nur für Nutzer mit profile.ist_supervisor = true (serverseitig in der
// Edge Function geprüft, hier nur die Weiterleitung) — legt für eine neue
// Kundenfirma das allererste Admin-Konto per E-Mail-Einladung an, siehe
// supabase/functions/supervisor-nutzer-einladen/index.ts für die komplette
// Erklärung, warum danach keine weitere App-Logik mehr nötig ist.
//
// Per fetch() statt supabase.functions.invoke() — wie ki-proxy/firma-
// recherche oben: invoke() kapselt einen Nicht-2xx-Status als generischen
// FunctionsHttpError, dessen .message NICHT die eigene JSON-Fehlermeldung
// der Function enthält. Für diese Funktion muss der Supervisor aber genau
// diese Meldung sehen (z.B. "Für diese E-Mail-Adresse existiert bereits
// ein Konto."), nicht nur "non-2xx status code".
export async function sbSupervisorNutzerEinladen(email, session) {
  if (!session?.access_token) return { ok: false, fehler: "Keine gültige Sitzung." };
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/supervisor-nutzer-einladen`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ email, redirectTo: linkBasis() }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, fehler: data?.error || `Einladung fehlgeschlagen (${res.status})` };
    return { ok: true, fehler: null };
  } catch { return { ok: false, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

// Cross-tenant-Liste ALLER Firmen (Name, Plan, Status, Sperre) — nur für
// profile.ist_supervisor, serverseitig per supervisor_firmen_liste()-RPC
// geprüft (SECURITY DEFINER, umgeht die normale firma_id-RLS bewusst,
// liefert aber ausschließlich Abo-/Status-Felder, keine operativen Daten).
export async function sbSupervisorFirmenListe(session) {
  if (!session?.access_token) return null;
  try {
    const client = sbClientMitToken(session);
    // _v2 liefert zusätzlich max_baustellen/aktive_baustellen (Baustellen-
    // Limit pro Firma) — v1 bleibt als ungenutztes Überbleibsel bestehen,
    // eine zusätzliche RETURNS-TABLE-Spalte hätte ein DROP FUNCTION vor dem
    // Neuanlegen verlangt (siehe bekannte Migrations-Tool-Einschränkung).
    const { data, error } = await client.rpc("supervisor_firmen_liste_v2");
    if (error) return null;
    return data || [];
  } catch { return null; }
}

// Plan-Definitionen (Preis, inkludierte Baustellen, Features) kommen aus der
// DB (public.plan_config), nicht mehr aus einer Frontend-Konstante — die
// Tabelle hat nur SELECT-Policies (authenticated UND anon, siehe Migration
// plan_config_oeffentlich_lesbar — die Registrierung läuft vor dem Login,
// braucht also Lesezugriff ohne Session), ist also vom Client aus nie
// änderbar. sbClientMitToken(session) fällt bei fehlender Session von
// selbst auf den anon-Client zurück, kein eigener Fall nötig.
export async function sbPlanConfigListe(session) {
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("plan_config").select("*");
    if (error) return null;
    return data || [];
  } catch { return null; }
}

// DB-Zeile aus plan_config auf die Anzeige-Form bringen, die alle
// Plan-Screens (Supervisor, PlanGuard, FirmenView, Registrierung) erwarten.
// Ein Objekt {plan: anzeige} daraus bauen via
// Object.fromEntries(rows.map(r => [r.plan, planConfigAnzeige(r)])).
export function planConfigAnzeige(row) {
  const preis =
    row.preis_monat == null ? "individuell" :
    Number(row.preis_monat) === 0 ? "kostenlos · 14 Tage" :
    `${Math.round(Number(row.preis_monat))} € / Monat netto`;
  return {
    label: row.label,
    preis,
    icon: row.icon || "",
    inklusiveBaustellen: row.baustellen_inklusive,
    // Jahrespreis = 10 Monatspreise (2 Monate gratis), wie in Stripe
    preisJahr: Number(row.preis_monat) > 0
      ? `${Math.round(Number(row.preis_monat) * 10).toLocaleString("de-DE")} € / Jahr netto`
      : null,
    preisJeWeitere: row.preis_je_weitere_baustelle != null
      ? `${Math.round(Number(row.preis_je_weitere_baustelle))} € / Monat`
      : null,
    features: row.features || [],
  };
}

// maxBaustellen: undefined/null = nicht ändern, -1 = explizit auf
// "unbegrenzt" setzen, sonst die neue Zahl — siehe Kommentar in der
// Migration zu supervisor_firma_aktualisieren (ein reines COALESCE in der
// RPC könnte "unbegrenzt setzen" sonst nicht von "nicht anfassen"
// unterscheiden, weil beides null wäre).
export async function sbSupervisorFirmaAktualisieren(firmaId, { plan, planStatus, trialEndsAt, planEndsAt, gesperrt, maxBaustellen }, session) {
  if (!session?.access_token) return { ok: false, fehler: "Keine gültige Sitzung." };
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.rpc("supervisor_firma_aktualisieren", {
      p_firma_id: firmaId,
      p_plan: plan ?? null,
      p_plan_status: planStatus ?? null,
      p_trial_ends_at: trialEndsAt ?? null,
      p_plan_ends_at: planEndsAt ?? null,
      p_gesperrt: gesperrt ?? null,
      p_max_baustellen: maxBaustellen ?? null,
    });
    if (error) return { ok: false, fehler: error.message || "Aktualisierung fehlgeschlagen." };
    if (!data) return { ok: false, fehler: "Firma nicht gefunden." };
    return { ok: true, fehler: null };
  } catch { return { ok: false, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

export async function sbSubSpeichern(s, firmaId, session, istNeu) {
  if (!session?.access_token || !firmaId) return null;
  const payload = {
    firma_id:    firmaId,
    name:        s.name || "",
    kontakt:     s.kontakt || "",
    telefon:     s.telefon || "",
    email:       s.email || "",
    gewerke:     s.gewerke || [],
    stundensatz: s.stundensatz || 0,
    status:      s.status || "aktiv",
  };
  try {
    const client = sbClientMitToken(session);
    const query = istNeu
      ? client.from("subunternehmer").insert(payload).select()
      : client.from("subunternehmer").update(payload).eq("id", s.id).select();
    const { data, error } = await query;
    if (error) return null;
    return data?.[0] || null;
  } catch { return null; }
}

export async function sbSubLoeschen(id, session) {
  if (!session?.access_token) return false;
  try {
    const client = sbClientMitToken(session);
    const { error } = await client.from("subunternehmer").delete().eq("id", id);
    return !error;
  } catch { return false; }
}

// ── Angebot-Freigabe: Kunden-Link zum Online-Annehmen/Ablehnen ──
export async function sbAngebotFreigabeLaden(angebotId, session) {
  if (!session?.access_token || !angebotId) return null;
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("angebot_freigaben")
      .select("id, token, aktiv").eq("angebot_id", angebotId).eq("aktiv", true)
      .order("created_at", { ascending: false }).limit(1);
    if (error) return null;
    return data?.[0] || null;
  } catch { return null; }
}

export async function sbAngebotFreigabeErstellen(angebotId, firmaId, profilId, session) {
  if (!session?.access_token || !angebotId || !firmaId) return { daten: null, fehler: "Keine gültige Sitzung." };
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("angebot_freigaben")
      .insert({ angebot_id: angebotId, firma_id: firmaId, erstellt_von: profilId || null })
      .select("id, token, aktiv");
    const fehler = sbSchreibfehler(error, data, false);
    if (fehler) return { daten: null, fehler };
    return { daten: data?.[0] || null, fehler: null };
  } catch { return { daten: null, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

export async function sbAngebotFreigabeDeaktivieren(id, session) {
  if (!session?.access_token) return { ok: false, fehler: "Keine gültige Sitzung." };
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("angebot_freigaben")
      .update({ aktiv: false }).eq("id", id).select();
    const fehler = sbSchreibfehler(error, data, true);
    return { ok: !fehler, fehler };
  } catch { return { ok: false, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

// Authentifizierter Abruf des vollständigen Entscheidungs-Nachweises
// (inkl. Unterschrift/Hash/IP) für GF/Admin — normale RLS-gelesene
// Zeile (angebot_freigaben_lesen), kein RPC nötig. Mehrere Freigaben-
// Zeilen pro Angebot sind möglich (Link deaktiviert+neu erstellt), daher
// die zuletzt entschiedene nehmen.
export async function sbAngebotFreigabeNachweisLaden(angebotId, session) {
  if (!session?.access_token || !angebotId) return null;
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("angebot_freigaben")
      .select("entscheidung, entschieden_am, entschieden_name, entschieden_signatur, entschieden_hash, entschieden_ip, entschieden_inhalt, ablehnungsgrund")
      .eq("angebot_id", angebotId).not("entscheidung", "is", null)
      .order("entschieden_am", { ascending: false }).limit(1);
    if (error) return null;
    return data?.[0] || null;
  } catch { return null; }
}

// Öffentlicher, kuratierter Abruf ohne Session — über eine SECURITY
// DEFINER-RPC, analog sbKundenportalDaten (kein anon-Zugriff auf die
// echte angebote-Tabelle, siehe Migration).
export async function sbAngebotFreigabeDaten(token) {
  try {
    // _v2: die ursprüngliche Funktion hatte kein ablehnungsgrund-Feld, und
    // Postgres lässt eine RETURNS TABLE-Spaltenliste nicht per CREATE OR
    // REPLACE ändern (bräuchte DROP FUNCTION zuerst) — neue, versionierte
    // Funktion statt Ersetzen, nach demselben Muster wie bereits
    // einladung_pruefen_v2/v3 in dieser Codebase.
    const { data, error } = await supabase.rpc("angebot_freigabe_daten_v2", { p_token: token });
    if (error || !data?.length) return null;
    return data[0];
  } catch { return null; }
}

// Lässt den Kunden ohne Login über denselben Token das Angebot annehmen
// oder ablehnen — SECURITY DEFINER-RPC prüft Token/Status/Gültigkeit
// serverseitig und berechnet den DOC-Hash selbst (siehe Migration), damit
// der Hash tatsächlich beweiskräftig bleibt statt vom Client übernommen
// zu werden. error ist bei Ablehnung die RPC-eigene deutschsprachige
// Fehlermeldung (ungültiger Link, bereits beantwortet, abgelaufen, …).
export async function sbAngebotEntscheiden(token, { entscheidung, name, signatur, grund }) {
  try {
    // _v2: neuer p_grund-Parameter (Ablehnungsgrund) + Inhalts-Snapshot +
    // Sperren bei Annahme — aus demselben Grund wie oben eine neue
    // Funktion statt eines In-Place-Ersetzens.
    const { data, error } = await supabase.rpc("angebot_freigabe_entscheiden_v2", {
      p_token: token,
      p_entscheidung: entscheidung,
      p_name: name || "",
      p_signatur: signatur || null,
      p_grund: grund || null,
    });
    if (error) return { ok: false, hash: null, fehler: error.message || "Senden fehlgeschlagen." };
    return { ok: true, hash: data, fehler: null };
  } catch { return { ok: false, hash: null, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

// Spaltenname aus einem PostgREST-/Postgres-Fehler zu einer fehlenden Spalte
export function fehlendeSpalte(error, kandidaten) {
  const text = `${error?.message || ""} ${error?.details || ""}`;
  if (!/column/i.test(text)) return null;
  return kandidaten.find(k => new RegExp(`['"\\s.]${k}['"\\s]`).test(` ${text} `)) || null;
}

export async function sbAngebotSpeichern(a, projektId, session, istNeu) {
  if (!session?.access_token || !projektId) return null;
  const payload = {
    projekt_id:  projektId,
    titel:       a.titel || "",
    empfaenger:  a.empfaenger || "",
    datum:       a.datum || new Date().toLocaleDateString("sv-SE"),
    gueltig_bis: a.gueltig_bis || null,
    positionen:  a.positionen || [],
    rabatt:      a.rabatt || 0,
    mwst:        a.mwst ?? 19,
    status:      a.status || "entwurf",
  };
  // Optionale Spalten aus supabase-kalkulation.sql (Nachtragsbezug, interne
  // Freigabe durch den GF). Fehlen sie in einer Installation noch, wird ohne
  // sie erneut gespeichert, damit das Angebot selbst nicht verloren geht —
  // die beiden Angaben bleiben dann nur bis zum Neuladen erhalten.
  const optional = {};
  if (a.nachtrag_zu !== undefined) optional.nachtrag_zu = a.nachtrag_zu;
  if (a.interne_freigabe !== undefined) optional.interne_freigabe = a.interne_freigabe;
  if (a.endsumme !== undefined) optional.endsumme = a.endsumme;
  if (a.nachtrag_info !== undefined) optional.nachtrag_info = a.nachtrag_info;
  if (a.preisstand !== undefined) optional.preisstand = a.preisstand; // Projektpreise / Urkalkulation (lib/preisstand.js)
  if (a.anschreiben !== undefined) optional.anschreiben = a.anschreiben; // Angebotsschreiben (lib/anschreiben.js)
  if (a.submission !== undefined) optional.submission = a.submission;   // Submissionsergebnis (lib/submission.js)
  try {
    const client = sbClientMitToken(session);
    const schreiben = p => istNeu
      ? client.from("angebote").insert(p).select()
      : client.from("angebote").update(p).eq("id", a.id).select();
    // Fehlt eine optionale Spalte, nur diese weglassen (nicht alle), damit
    // z.B. der Preisstand nicht verloren geht, weil "anschreiben" noch fehlt.
    const mit = { ...optional };
    let { data, error } = await schreiben({ ...payload, ...mit });
    for (let i = 0; error && i < Object.keys(optional).length; i++) {
      const spalte = fehlendeSpalte(error, Object.keys(mit));
      if (!spalte) break;
      delete mit[spalte];
      ({ data, error } = await schreiben({ ...payload, ...mit }));
    }
    if (error && Object.keys(mit).length) ({ data, error } = await schreiben(payload));
    if (error) return null;
    // Nicht gespeicherte optionale Werte bleiben bis zum Neuladen im Zustand
    return data?.[0] ? { ...optional, ...data[0] } : null;
  } catch { return null; }
}

// Baufortschritt (Leistungsstand % je Position eines angenommenen Angebots)
// liegt bewusst NICHT in angebote.positionen, sondern in einer eigenen
// Tabelle — ein angenommenes Angebot wird gesperrt (angebote.gesperrt), der
// Leistungsstand muss aber während der ganzen Bauzeit änderbar bleiben
// (siehe lib/rechnung.js). upsert über den unique-Index (angebot_id,
// position_id): neu erfasste Positionen legen die Zeile an, eine Änderung
// am bestehenden Prozentsatz überschreibt sie.
export async function sbBaufortschrittSpeichern(angebotId, projektId, positionId, prozent, profilId, session) {
  if (!session?.access_token || !angebotId || !projektId) return { daten: null, fehler: "Keine gültige Sitzung." };
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("baufortschritt")
      .upsert({
        angebot_id: angebotId, projekt_id: projektId, position_id: positionId,
        prozent: Math.max(0, Math.min(100, Number(prozent) || 0)),
        aktualisiert_von: profilId || null,
        updated_at: new Date().toISOString(),
      }, { onConflict: "angebot_id,position_id" })
      .select();
    const fehler = sbSchreibfehler(error, data, false);
    return { daten: fehler ? null : (data?.[0] || null), fehler };
  } catch { return { daten: null, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

export async function sbBaufortschrittLaden(angebotId, session) {
  if (!session?.access_token || !angebotId) return [];
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("baufortschritt").select("*").eq("angebot_id", angebotId);
    if (error) return [];
    return data || [];
  } catch { return []; }
}

// Rechnungen (Abschlags-/Schlussrechnungen nach Baufortschritt, siehe
// lib/rechnung.js) — Snapshot-Zeilen, daher kein Payload-Mapping auf
// Einzelfelder wie bei sbAngebotSpeichern: r trägt bereits exakt die
// Spalten der Tabelle.
export async function sbRechnungSpeichern(r, projektId, session, istNeu) {
  if (!session?.access_token || !projektId) return { daten: null, fehler: "Keine gültige Sitzung." };
  const payload = {
    projekt_id: projektId,
    angebot_id: r.angebot_id,
    typ: r.typ || "abschlag",
    nummer: r.nummer || "",
    datum: r.datum || new Date().toLocaleDateString("sv-SE"),
    status: r.status || "entwurf",
    positionen_snapshot: r.positionen_snapshot || [],
    netto_betrag: r.netto_betrag || 0,
    sicherheitseinbehalt_prozent: r.sicherheitseinbehalt_prozent || 0,
    mwst: r.mwst ?? 19,
  };
  try {
    const client = sbClientMitToken(session);
    const query = istNeu
      ? client.from("rechnungen").insert({ ...payload, erstellt_von: r.erstellt_von || null }).select()
      : client.from("rechnungen").update(payload).eq("id", r.id).select();
    const { data, error } = await query;
    const fehler = sbSchreibfehler(error, data, !istNeu);
    return { daten: fehler ? null : (data?.[0] || null), fehler };
  } catch { return { daten: null, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

export async function sbRechnungenLaden(angebotId, session) {
  if (!session?.access_token || !angebotId) return [];
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("rechnungen").select("*")
      .eq("angebot_id", angebotId).order("created_at", { ascending: true });
    if (error) return [];
    return data || [];
  } catch { return []; }
}

export async function sbRechnungLoeschen(id, session) {
  if (!session?.access_token || !id) return false;
  try {
    const client = sbClientMitToken(session);
    const { error } = await client.from("rechnungen").delete().eq("id", id);
    return !error;
  } catch { return false; }
}

// Vom Kunden im Portal bereits beantwortete Leistungsstand-Bestätigungen zu
// den übergebenen Rechnungen (siehe kundenportal_rechnung_bestaetigen-RPC
// unten) — rein lesend für die interne Rechnungen-Ansicht, damit Polier/
// Admin sehen, ob/wie der Kunde reagiert hat.
export async function sbRechnungBestaetigungenLaden(rechnungIds, session) {
  if (!session?.access_token || !rechnungIds?.length) return [];
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("rechnung_bestaetigungen").select("*")
      .in("rechnung_id", rechnungIds);
    if (error) return [];
    return data || [];
  } catch { return []; }
}

// Budget-Positionen + Stundensatz liegen (anders als Aufgaben/Kolonnen/
// Angebote) direkt als Spalten auf der projekte-Zeile, da es pro Baustelle
// nur je eine Liste bzw. einen Wert gibt — keine eigene Tabelle nötig.
export async function sbProjektKostenSpeichern(projektId, budgetPositionen, stundensatz, session) {
  if (!session?.access_token || !projektId) return false;
  try {
    const client = sbClientMitToken(session);
    const { error } = await client.from("projekte")
      .update({ budget_positionen: budgetPositionen, stundensatz })
      .eq("id", projektId);
    return !error;
  } catch { return false; }
}

// Einheitspreise + LV-Vorlagen sind Firmen-weite Konfiguration (nicht
// projektgebunden), deshalb auf der firmen-Zeile statt einer eigenen Tabelle.
// kalkulationspreise: Lohn-/Material-/Geräte-/Fremdleistungs-Stammdaten für
// die EP-Kalkulation (anders als einheitspreise, das fertige Verkaufs-EP
// pro Gewerk sind) — gleiche Ablage, gleiches Muster. standardZuschlaege:
// firmenweites Standard-Zuschlagsschema (siehe lib/kalkulation.js), wird bei
// "Aus Ausschreibung generieren" automatisch auf die Mutter-LV-Preise
// angewendet (lib/mutterlv.js).
export async function sbFirmaParameterSpeichern(firmaId, einheitspreise, lvVorlagen, angebotVorlage, tagebuchVorlage, session, kalkulationspreise, standardZuschlaege) {
  if (!session?.access_token || !firmaId) return false;
  try {
    const client = sbClientMitToken(session);
    const payload = { einheitspreise, lv_vorlagen: lvVorlagen, angebot_vorlage: angebotVorlage, tagebuch_vorlage: tagebuchVorlage };
    if (kalkulationspreise !== undefined) payload.kalkulationspreise = kalkulationspreise;
    if (standardZuschlaege !== undefined) payload.standard_zuschlaege = standardZuschlaege;
    const { error } = await client.from("firmen")
      .update(payload)
      .eq("id", firmaId);
    return !error;
  } catch { return false; }
}

// Stammpositionen (Rezeptur je Einheit, lib/stammpositionen.js) bewusst
// in einem eigenen Update statt in sbFirmaParameterSpeichern: fehlt die
// Spalte firmen.stammpositionen (supabase-kalkulation.sql noch nicht
// eingespielt), schlägt nur dieses Update fehl, nicht das Speichern aller
// übrigen Parameter.
export async function sbFirmaStammpositionenSpeichern(firmaId, stammpositionen, session) {
  if (!session?.access_token || !firmaId) return false;
  try {
    const client = sbClientMitToken(session);
    const { error } = await client.from("firmen").update({ stammpositionen }).eq("id", firmaId);
    return !error;
  } catch { return false; }
}

// Freigaberegeln (Kompetenzgrenze Polier, lib/angebotRegeln.js) — eigenes
// Update aus demselben Grund wie sbFirmaStammpositionenSpeichern.
export async function sbFirmaAngebotRegelnSpeichern(firmaId, angebotRegeln, session) {
  if (!session?.access_token || !firmaId) return false;
  try {
    const client = sbClientMitToken(session);
    const { error } = await client.from("firmen").update({ angebot_regeln: angebotRegeln }).eq("id", firmaId);
    return !error;
  } catch { return false; }
}

export async function sbBerichtSpeichern(b, projektId, session) {
  if (!session?.access_token || !projektId) return { daten: null, fehler: "Keine gültige Sitzung." };
  const payload = {
    projekt_id:      projektId,
    datum:           b.datumRaw || new Date().toLocaleDateString("sv-SE"),
    wetter:          b.wetter || "",
    wetter_data:     b.wetterData || null,
    arbeiter:        b.arbeiter || 0,
    taetigkeit:      b.taetigkeit || "",
    besonderheiten:  b.besonderheiten || "",
    material:        b.material || "",
    maengel_anzahl:  b.maengel || 0,
    bilder:          b.bilder || [],
  };
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("tagesberichte").insert(payload).select();
    const fehler = sbSchreibfehler(error, data, false);
    if (fehler) return { daten: null, fehler };
    return { daten: data?.[0] || null, fehler: null };
  } catch { return { daten: null, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

// Schreibt den beim revisionssicheren Export berechneten Inhalts-Hash ins
// audit_log — vorher wurde er nur aufs PDF gedruckt, aber nie irgendwo
// gespeichert, sodass "revisionssicher" nicht wirklich nachprüfbar war.
// Absichtlich nur INSERT (siehe audit_log-RLS-Policies): ein nachträglich
// änderbares Audit-Log widerspräche dem Zweck.
export async function sbDokumentHashSpeichern({ firmaId, profilId, hash, berichtId, datum }, session) {
  if (!session?.access_token || !firmaId) return false;
  try {
    const client = sbClientMitToken(session);
    const { error } = await client.from("audit_log").insert({
      firma_id: firmaId,
      profil_id: profilId || null,
      aktion: "tagesbericht_export",
      objekt_typ: "tagesbericht",
      objekt_id: berichtId != null ? String(berichtId) : null,
      details: { hash, datum },
    });
    return !error;
  } catch { return false; }
}

// Alle Kommentare eines Projekts, unbegrenzt (anders als die auf 40 gekappte
// Variante in App.jsx für den laufenden KI-Chat-Kontext) — der
// Baustellenabschluss braucht die vollständige Historie, nicht nur die
// letzten Einträge.
export async function sbAlleProjektKommentare(projektId, session) {
  if (!session?.access_token || !projektId) return [];
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("aufgaben_kommentare")
      .select("*, aufgaben!inner(projekt_id, titel), autor:erstellt_von(vorname, nachname)")
      .eq("aufgaben.projekt_id", projektId)
      .order("created_at", { ascending: true });
    if (error) return [];
    return data || [];
  } catch { return []; }
}

// Setzt ein Projekt auf archiviert + speichert die beim Abschluss erzeugte
// Akte (Zusammenfassung/Entscheidungen von der KI, siehe
// kiBaustellenabschluss) dauerhaft — läuft über die normale
// projekte_update-RLS-Policy (administrator/geschaeftsfuehrer/polier/
// vorarbeiter), keine eigene RPC nötig.
export async function sbProjektAbschliessen(projektId, { akte, dokumentId }, session) {
  if (!session?.access_token || !projektId) return { ok: false, fehler: "Keine gültige Sitzung." };
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("projekte").update({
      archiviert: true,
      abschluss_datum: new Date().toISOString(),
      abschluss_von: session.user?.id || null,
      abschluss_akte: akte,
      abschluss_dokument_id: dokumentId,
    }).eq("id", projektId).select();
    const fehler = sbSchreibfehler(error, data, true);
    if (fehler) return { ok: false, fehler };
    return { ok: true, fehler: null };
  } catch { return { ok: false, fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen." }; }
}

// Abgeschlossene (archivierte) Baustellen einer Firma, neueste zuerst.
export async function sbArchivListe(firmaId, session) {
  if (!session?.access_token || !firmaId) return [];
  try {
    const client = sbClientMitToken(session);
    const { data, error } = await client.from("projekte").select("*")
      .eq("firma_id", firmaId).eq("archiviert", true)
      .order("abschluss_datum", { ascending: false });
    if (error) return [];
    return data || [];
  } catch { return []; }
}

// Analog zu sbDokumentHashSpeichern, aber für den Baustellenabschluss-
// Export (eigene aktion/objekt_typ im audit_log statt "tagesbericht").
export async function sbAbschlussDokumentHashSpeichern({ firmaId, profilId, hash, projektId }, session) {
  if (!session?.access_token || !firmaId) return false;
  try {
    const client = sbClientMitToken(session);
    const { error } = await client.from("audit_log").insert({
      firma_id: firmaId,
      profil_id: profilId || null,
      aktion: "baustellenabschluss_export",
      objekt_typ: "projekt",
      objekt_id: projektId != null ? String(projektId) : null,
      details: { hash },
    });
    return !error;
  } catch { return false; }
}

export async function sbSignIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    return { error: error.name, error_description: error.message, msg: error.message };
  }
  return {
    access_token:  data.session?.access_token,
    refresh_token: data.session?.refresh_token,
    expires_in:    data.session?.expires_in,
    user:          data.user,
  };
}

export async function sbSignOut(token) {
  // token-Parameter bleibt für Signatur-Kompatibilität erhalten, wird vom
  // offiziellen Client nicht gebraucht (nutzt intern die eigene Session).
  await supabase.auth.signOut();
}

// Gibt { profil, sessionUngueltig } statt nur profil|null zurück: ein
// fehlgeschlagener Request kann entweder heißen "Token vom Server wirklich
// abgelehnt" (status 401 — Session ist tot) oder "gerade nicht erreichbar"
// (Netzwerkfehler, Timeout, 5xx — Session ist weiterhin gültig, nur der
// Check ist fehlgeschlagen). useAuth.js darf nur im ersten Fall abmelden,
// sonst würde ein Funkloch auf der Baustelle wie ein Logout wirken.
export async function sbGetProfile(token, userId) {
  const client = sbClientMitToken({ access_token: token });
  // Explizit nach der eigenen id filtern statt sich allein auf RLS + limit(1)
  // zu verlassen: die "profile_eigenes"-Policy lässt Administrator/Bauleiter/
  // Polier-Rollen ALLE Profile sehen (nicht nur das eigene), damit sie in der
  // Nutzerverwaltung das Team einsehen können. Ohne dieses eq() lieferte
  // limit(1) ohne order() irgendeine für die Rolle sichtbare Zeile — in der
  // Praxis meist das zuerst angelegte Profil (den ursprünglichen Admin) —
  // wodurch neu eingeladene Bauleiter/Polier/Administrator-Nutzer nach dem
  // Login fälschlich im Konto des ursprünglichen Admins landeten.
  let query = client.from("profile").select("*");
  query = userId ? query.eq("id", userId) : query.limit(1);
  try {
    const { data, error, status } = await query;
    if (error) return { profil: null, sessionUngueltig: status === 401 };
    return { profil: data?.[0] || null, sessionUngueltig: false };
  } catch {
    return { profil: null, sessionUngueltig: false };
  }
}

// Testmail der Fristen-Erinnerung an den angemeldeten Administrator bzw.
// Geschäftsführer (supabase/functions/fristen-erinnerung). Per fetch, damit
// die Fehlermeldung der Function ankommt (siehe sbSupervisorNutzerEinladen).
export async function sbErinnerungTestmail(session) {
  if (!session?.access_token) return { ok: false, fehler: "Nur mit Anmeldung möglich" };
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/fristen-erinnerung`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${session.access_token}` },
      body: JSON.stringify({ test: true }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 404) return { ok: false, fehler: "Die Funktion fristen-erinnerung ist noch nicht deployt" };
    if (!res.ok) return { ok: false, fehler: data?.fehler || `Fehlgeschlagen (${res.status})` };
    return { ok: true, ...data };
  } catch { return { ok: false, fehler: "Verbindung fehlgeschlagen" }; }
}

// ── Regiebericht per Link (1.78) ──
// Der Auftraggeber hat kein Konto: beide Aufrufe laufen über den anonymen
// Client und eine SECURITY-DEFINER-Funktion, die nur den einen Bericht zum
// Token herausgibt bzw. ändert (siehe supabase-kalkulation.sql).
export async function sbRegieFreigabeDaten(token) {
  try {
    const { data, error } = await supabase.rpc("regie_freigabe_daten", { p_token: token });
    if (error) return { fehler: error.message };
    return data ? { daten: data } : { fehler: "Link nicht gültig" };
  } catch { return { fehler: "Verbindung fehlgeschlagen" }; }
}

export async function sbRegieFreigabeEntscheiden(token, { entscheidung, name, bild, grund }) {
  try {
    const { data, error } = await supabase.rpc("regie_freigabe_entscheiden", {
      p_token: token, p_entscheidung: entscheidung, p_name: name || "", p_signatur: bild || null, p_grund: grund || null,
    });
    if (error) return { fehler: error.message || "Senden fehlgeschlagen" };
    return { status: data };
  } catch { return { fehler: "Verbindung fehlgeschlagen. Bitte erneut versuchen" }; }
}

// ── Bieterportal (ohne Login): Angebot für ein Vergabepaket abgeben ──
// Server: kalk_bieterportal_daten / kalk_bieterportal_abgeben (SECURITY DEFINER,
// prüfen Token, Frist und Status; Budgetpreise kommen nicht mit).
export async function sbBieterportalDaten(token) {
  const { data, error } = await supabase.rpc("kalk_bieterportal_daten", { p_token: token });
  if (error) throw new Error(error.message || "Laden fehlgeschlagen.");
  return data || null;
}

export async function sbBieterportalAbgeben(token, abgabe) {
  const { data, error } = await supabase.rpc("kalk_bieterportal_abgeben", { p_token: token, p_abgabe: abgabe });
  if (error) throw new Error(error.message || "Senden fehlgeschlagen.");
  return data;
}

// Planportal (2.28): Empfänger öffnet Pläne ohne Konto und bestätigt den Empfang
export async function sbPlanportalDaten(token) {
  const { data, error } = await supabase.rpc("kalk_planportal_daten", { p_token: token });
  if (error) throw new Error(error.message || "Laden fehlgeschlagen.");
  return data || null;
}

export async function sbPlanportalBestaetigen(token, name) {
  const { data, error } = await supabase.rpc("kalk_planportal_bestaetigen", { p_token: token, p_name: name });
  if (error) throw new Error(error.message || "Bestätigen fehlgeschlagen.");
  return data;
}
