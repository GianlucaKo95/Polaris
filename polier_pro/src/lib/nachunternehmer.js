// Zugang für Nachunternehmer (supabase-nachunternehmer.sql): ein Link je
// Baustelle und Nachunternehmer. Darüber sieht der Nachunternehmer nur die ihm
// zugewiesenen Mängel und Aufgaben und meldet sie mit Foto erledigt.
import { supabase, sbClientMitToken, SUPABASE_URL, SUPABASE_ANON_KEY } from "./supabase.js";
import { linkBasis, istNativ } from "./plattform.js";

const einrichten = "Der Nachunternehmer-Zugang ist noch nicht eingerichtet: supabase-nachunternehmer.sql im SQL-Editor ausführen.";
function fehlerText(error, standard) {
  const m = error?.message || "";
  if (/nu_zugaenge|nu_portal|nu_meldungen|schema cache|does not exist/i.test(m)) return einrichten;
  if (/row-level security|42501/i.test(m)) return "Dafür fehlt dir die Berechtigung.";
  return m || standard;
}

export const nuLink = token => `${linkBasis(true)}?nu=${token}`;

export async function nuZugaengeLaden(projektId, session) {
  const { data, error } = await sbClientMitToken(session).from("nu_zugaenge").select("*")
    .eq("projekt_id", projektId).order("name");
  if (error) throw new Error(fehlerText(error, "Nachunternehmer konnten nicht geladen werden."));
  return data || [];
}

export async function nuZugangAnlegen({ projektId, firmaId, name, kontakt = "", email = "", telefon = "", subId = null }, session) {
  if (!String(name || "").trim()) throw new Error("Bitte den Namen des Nachunternehmers angeben.");
  const { data, error } = await sbClientMitToken(session).from("nu_zugaenge")
    .insert({ projekt_id: projektId, firma_id: firmaId, name: name.trim(), kontakt, email: email.trim(), telefon, sub_id: subId })
    .select();
  if (error) throw new Error(fehlerText(error, "Zugang konnte nicht angelegt werden."));
  return data?.[0];
}

export async function nuZugangSperren(id, aktiv, session) {
  const { error } = await sbClientMitToken(session).from("nu_zugaenge").update({ aktiv }).eq("id", id);
  if (error) throw new Error(fehlerText(error, "Zugang konnte nicht geändert werden."));
}

export async function nuMeldungenLaden(aufgabeId, session) {
  const { data, error } = await sbClientMitToken(session).from("nu_meldungen").select("*")
    .eq("aufgabe_id", aufgabeId).order("created_at", { ascending: true });
  if (error) return [];
  return data || [];
}

// Link verschicken: Teilen-Menü am Handy, sonst E-Mail oder Zwischenablage
export async function nuLinkTeilen(zugang, projektName) {
  const url = nuLink(zugang.token);
  const text = `Hallo ${zugang.kontakt || zugang.name},\n\nüber diesen Link sehen Sie Ihre Mängel und Aufgaben auf der Baustelle ${projektName || ""} und können sie mit Foto als erledigt melden:\n${url}`;
  if (istNativ()) {
    const { Share } = await import("@capacitor/share");
    await Share.share({ title: `Baustelle ${projektName || ""}`, text, url }).catch(() => {});
    return "geteilt";
  }
  if (typeof navigator !== "undefined" && navigator.share) {
    try { await navigator.share({ title: `Baustelle ${projektName || ""}`, text, url }); return "geteilt"; }
    catch (e) { if (e?.name === "AbortError") return "abgebrochen"; }
  }
  try { await navigator.clipboard.writeText(url); return "kopiert"; } catch { return url; }
}

export function nuMailLink(zugang, projektName) {
  const url = nuLink(zugang.token);
  const betreff = encodeURIComponent(`Baustelle ${projektName || ""}: Ihre offenen Punkte`);
  const text = encodeURIComponent(`Hallo ${zugang.kontakt || zugang.name},\n\nüber diesen Link sehen Sie Ihre Mängel und Aufgaben und können sie mit Foto als erledigt melden:\n${url}\n`);
  return `mailto:${encodeURIComponent(zugang.email || "")}?subject=${betreff}&body=${text}`;
}

// ── Portal (ohne Konto) ────────────────────────────────────────────────────
export async function nuPortalDaten(token) {
  const { data, error } = await supabase.rpc("nu_portal_daten", { p_token: token });
  if (error) throw new Error(fehlerText(error, "Die Seite konnte nicht geladen werden."));
  return data;
}

export async function nuPortalMelden(token, { aufgabeId, art, text = "", fotos = [], name }) {
  const { error } = await supabase.rpc("nu_portal_melden", {
    p_token: token, p_aufgabe: aufgabeId, p_art: art, p_text: text, p_fotos: fotos, p_name: name,
  });
  if (error) throw new Error(fehlerText(error, "Die Meldung konnte nicht gesendet werden."));
  // Polier und Bauleitung sofort informieren (Edge Function nu-portal-push)
  fetch(`${SUPABASE_URL}/functions/v1/nu-portal-push`, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${SUPABASE_ANON_KEY}`, apikey: SUPABASE_ANON_KEY },
    body: JSON.stringify({ token, aufgabe_id: aufgabeId, art }),
  }).catch(() => {});
}

// Status für den Nachunternehmer in seinen Worten
export function nuStatus(a) {
  if (a.status === "abgeschlossen") return { text: "Abgenommen", farbe: "var(--green)" };
  if (a.status === "zur_pruefung") return { text: "Erledigt gemeldet, wird geprüft", farbe: "var(--text2)" };
  const zurueck = (a.meldungen || []).some(m => m.art === "erledigt");
  const ueber = a.faellig_am && String(a.faellig_am).slice(0, 10) < new Date().toLocaleDateString("sv-SE");
  if (zurueck) return { text: "Zurückgewiesen, bitte nachbessern", farbe: "var(--red)" };
  if (ueber) return { text: "Überfällig", farbe: "var(--red)" };
  return { text: "Offen", farbe: "var(--text2)" };
}
