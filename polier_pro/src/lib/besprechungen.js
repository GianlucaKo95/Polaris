// Besprechungsprotokolle (supabase-plaene-protokolle.sql): Baubesprechung mit
// Teilnehmern und Punkten. Punkte der Art „aufgabe“ werden beim Abschließen
// zu Aufgaben mit Verantwortlichem und Frist (auch für Nachunternehmer).
// Offene Punkte wandern ins nächste Protokoll.
import { sbClientMitToken, SUPABASE_URL } from "./supabase.js";

export const PUNKT_ARTEN = { info: "Information", aufgabe: "Aufgabe", entscheidung: "Entscheidung" };
let z = 0;
export const neuePunktId = () => `b${Date.now().toString(36)}${(z++).toString(36)}`;
export const neuerPunkt = (art = "info") => ({ id: neuePunktId(), art, text: "", verantwortlich: "", frist: "", nu_zugang_id: null, aufgabe_id: null });
export const neuerTeilnehmer = () => ({ name: "", firma: "", email: "", anwesend: true });

// Entwurf für die nächste Besprechung: Teilnehmer übernehmen, offene Aufgaben-
// Punkte mitnehmen (erledigt = zugehörige Aufgabe abgeschlossen)
export function naechstesProtokoll(vorige, aufgabenStatus = new Map()) {
  const heute = new Date().toLocaleDateString("sv-SE");
  if (!vorige) return { nummer: 1, titel: "Baubesprechung", datum: heute, ort: "", teilnehmer: [], punkte: [] };
  const offen = (vorige.punkte || []).filter(p => p.art === "aufgabe" && String(p.text || "").trim()
    && !(p.aufgabe_id && aufgabenStatus.get(p.aufgabe_id) === "abgeschlossen"));
  return {
    nummer: (vorige.nummer || 0) + 1, titel: vorige.titel || "Baubesprechung", datum: heute, ort: vorige.ort || "",
    teilnehmer: (vorige.teilnehmer || []).map(t => ({ ...t, anwesend: true })),
    punkte: offen.map(p => ({ ...p, id: neuePunktId(), aus_nummer: p.aus_nummer || vorige.nummer })),
  };
}

export function protokollPruefen(b) {
  const f = [];
  if (!b.datum) f.push("Bitte ein Datum angeben.");
  const punkte = (b.punkte || []).filter(p => String(p.text || "").trim());
  if (!punkte.length) f.push("Das Protokoll hat noch keine Punkte.");
  punkte.forEach((p, i) => { if (p.art === "aufgabe" && !String(p.verantwortlich || "").trim() && !p.nu_zugang_id) f.push(`Punkt ${i + 1}: Wer ist verantwortlich?`); });
  return f;
}

// Punkte, für die beim Abschließen eine Aufgabe angelegt wird
export const neueAufgabenPunkte = b => (b.punkte || []).filter(p => p.art === "aufgabe" && String(p.text || "").trim() && !p.aufgabe_id);

const einrichten = "Besprechungsprotokolle sind noch nicht eingerichtet: supabase-plaene-protokolle.sql im SQL-Editor ausführen.";
function fehlerText(error, standard) {
  const m = error?.message || "";
  if (/besprechungen|schema cache|does not exist/i.test(m)) return einrichten;
  if (/row-level security|42501/i.test(m)) return "Protokolle schreiben Geschäftsführung, Bauleitung und Polier.";
  if (/abgeschlossene/i.test(m)) return "Das Protokoll ist abgeschlossen und lässt sich nicht mehr ändern.";
  if (/fetch|offline|Netz/i.test(m)) return "Ohne Netz und noch nicht auf diesem Handy gespeichert.";
  return m || standard;
}

export async function besprechungenLaden(projektId, session) {
  const { data, error } = await sbClientMitToken(session).from("besprechungen").select("*").eq("projekt_id", projektId).order("nummer", { ascending: false });
  if (error) throw new Error(fehlerText(error, "Protokolle konnten nicht geladen werden."));
  return data || [];
}

export async function besprechungAnlegen(entwurf, projektId, firmaId, session) {
  const { data, error } = await sbClientMitToken(session).from("besprechungen")
    .insert({ ...entwurf, projekt_id: projektId, firma_id: firmaId, erstellt_von: session?.user?.id }).select();
  if (error) throw new Error(fehlerText(error, "Protokoll konnte nicht angelegt werden."));
  return data?.[0];
}

export async function besprechungSpeichern(b, aenderung, session) {
  const { data, error } = await sbClientMitToken(session).from("besprechungen").update(aenderung).eq("id", b.id).select();
  if (error) throw new Error(fehlerText(error, "Protokoll konnte nicht gespeichert werden."));
  if (Array.isArray(data) && !data.length) throw new Error("Protokolle schreiben Geschäftsführung, Bauleitung und Polier.");
  return data?.[0] || { ...b, ...aenderung };
}

export async function besprechungLoeschen(id, session) {
  const { error } = await sbClientMitToken(session).from("besprechungen").delete().eq("id", id);
  if (error) throw new Error(fehlerText(error, "Protokoll konnte nicht gelöscht werden."));
}

// Versand per E-Mail mit PDF im Anhang (Edge Function protokoll-versand)
export async function protokollVersenden(b, pdfDatenUrl, dateiname, session) {
  const an = (b.teilnehmer || []).filter(t => /@/.test(t.email || "")).map(t => t.email.trim());
  if (!an.length) throw new Error("Bei keinem Teilnehmer ist eine E-Mail-Adresse eingetragen.");
  const r = await fetch(`${SUPABASE_URL}/functions/v1/protokoll-versand`, {
    method: "POST", headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ besprechung_id: b.id, pdf: String(pdfDatenUrl).replace(/^data:[^,]+,/, ""), dateiname }),
  }).catch(() => null);
  if (!r) throw new Error("Ohne Netz lässt sich das Protokoll nicht versenden.");
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.fehler || (r.status === 404 ? "Der Versand ist noch nicht eingerichtet: Function protokoll-versand deployen." : "Versand fehlgeschlagen."));
  return d;
}

// ── PDF ────────────────────────────────────────────────────────────────────
const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const datumDe = iso => (iso ? new Date(`${String(iso).slice(0, 10)}T12:00:00`).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }) : "");

export function protokollHtml(b, projekt, firma, nuNamen = new Map()) {
  const punkte = (b.punkte || []).filter(p => String(p.text || "").trim());
  const tn = (b.teilnehmer || []).filter(t => t.name);
  const logo = firma?.logo ? `<img class="logo" src="${firma.logo}"/>` : "";
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; } body { font-family: Helvetica, Arial, sans-serif; color: #16181D; font-size: 10.5pt; margin: 0; padding: 18mm 16mm; width: 210mm; }
  .kopf { display: flex; justify-content: space-between; border-bottom: 2px solid #16181D; padding-bottom: 8px; margin-bottom: 12px; }
  .logo { max-height: 48px; max-width: 160px; object-fit: contain; } h1 { font-size: 16pt; margin: 0 0 4px; } .meta { color: #555; line-height: 1.5; }
  h2 { font-size: 11.5pt; margin: 14px 0 6px; } table { width: 100%; border-collapse: collapse; } th, td { text-align: left; border-bottom: 1px solid #DDD; padding: 5px 4px; vertical-align: top; }
  th { font-size: 9pt; color: #555; font-weight: normal; } .nr { width: 28px; color: #777; } .art { width: 84px; } .wer { width: 120px; } .bis { width: 72px; }
  .vorher { color: #777; font-size: 9pt; } .fuss { margin-top: 14px; color: #777; font-size: 9pt; }
  </style></head><body>
  <div class="kopf"><div><h1>${esc(b.titel)} Nr. ${esc(b.nummer)}</h1><div class="meta">${esc(projekt?.name || "")}<br/>${esc(datumDe(b.datum))}${b.ort ? ` · ${esc(b.ort)}` : ""}</div></div>${logo}</div>
  ${tn.length ? `<h2>Teilnehmer</h2><table><tr><th>Name</th><th>Firma</th><th>Anwesend</th></tr>${tn.map(t => `<tr><td>${esc(t.name)}</td><td>${esc(t.firma)}</td><td>${t.anwesend ? "ja" : "entschuldigt"}</td></tr>`).join("")}</table>` : ""}
  <h2>Punkte</h2>
  <table><tr><th class="nr">Nr.</th><th class="art">Art</th><th>Inhalt</th><th class="wer">Verantwortlich</th><th class="bis">Frist</th></tr>
  ${punkte.map((p, i) => `<tr><td class="nr">${i + 1}</td><td class="art">${esc(PUNKT_ARTEN[p.art] || "")}</td><td>${esc(p.text).replace(/\n/g, "<br/>")}${p.aus_nummer ? `<div class="vorher">aus Protokoll Nr. ${esc(p.aus_nummer)}</div>` : ""}</td>
    <td class="wer">${esc(p.nu_zugang_id ? nuNamen.get(p.nu_zugang_id) || p.verantwortlich : p.verantwortlich)}</td><td class="bis">${esc(datumDe(p.frist))}</td></tr>`).join("")}
  </table>
  <div class="fuss">${esc(firma?.name || "")}${firma?.telefon ? ` · ${esc(firma.telefon)}` : ""}${firma?.email ? ` · ${esc(firma.email)}` : ""}</div>
  </body></html>`;
}
