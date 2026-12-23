// Eigene Checklisten und Formulare (supabase-checklisten.sql).
// Vorlagen pflegt das Büro, ausgefüllt wird am Handy (offline über
// lib/offline.js). Ein „Nein“ bei einem Feld mit mangel_bei_nein wird beim
// Abschließen zum Mangel. Die ausgefüllte Checkliste wird als PDF mit
// Firmenlogo gedruckt oder in der Projektakte abgelegt.
import { sbClientMitToken } from "./supabase.js";

export const FELDTYPEN = {
  ueberschrift: { label: "Zwischenüberschrift", eingabe: false },
  janein:       { label: "Ja / Nein", eingabe: true },
  auswahl:      { label: "Auswahl", eingabe: true },
  zahl:         { label: "Zahl mit Einheit", eingabe: true },
  text:         { label: "Text", eingabe: true },
  foto:         { label: "Foto", eingabe: true },
  unterschrift: { label: "Unterschrift", eingabe: true },
  datum:        { label: "Datum", eingabe: true },
};

export const ROLLEN_AUSFUELLEN = [
  ["geschaeftsfuehrer", "Geschäftsführung"], ["bauleiter", "Bauleitung"], ["polier", "Polier"],
  ["vorarbeiter", "Vorarbeiter"], ["facharbeiter", "Facharbeiter"],
];

let zaehler = 0;
export const neueFeldId = () => `f${Date.now().toString(36)}${(zaehler++).toString(36)}`;

export function neuesFeld(typ = "janein") {
  return { id: neueFeldId(), typ, label: "", pflicht: typ !== "ueberschrift" && typ !== "foto",
    ...(typ === "auswahl" ? { optionen: ["", ""] } : {}), ...(typ === "zahl" ? { einheit: "" } : {}),
    ...(typ === "janein" ? { mangel_bei_nein: false } : {}) };
}

// ── Vorlagen von Polaris (zum Kopieren und Anpassen) ──────────────────────
// Prüfpunkte aus der Praxis, keine Wiedergabe von Normtexten. Firmen passen
// sie an ihre eigenen Vorgaben an.
const j = (label, extra = {}) => ({ typ: "janein", label, pflicht: true, mangel_bei_nein: true, ...extra });
const u = label => ({ typ: "ueberschrift", label, pflicht: false });
const mitIds = felder => felder.map((f, i) => ({ id: `p${i + 1}`, ...f }));

export const POLARIS_VORLAGEN = [
  {
    schluessel: "dachabnahme", name: "Dachabnahme Flachdach", gewerk: "Dach",
    beschreibung: "Abnahme einer Flachdachabdichtung vor Übergabe oder vor dem Folgegewerk.",
    felder: mitIds([
      u("Untergrund und Aufbau"),
      j("Dampfsperre geschlossen, Stöße und Anschlüsse verklebt"),
      j("Dämmung vollflächig, ohne Fugen und Hohlstellen"),
      j("Gefälle zu den Abläufen vorhanden, keine Pfützenbildung"),
      u("Abdichtung"),
      j("Nähte und Stöße geprüft (Prüfnadel/Sichtprüfung)"),
      j("Keine Blasen, Falten oder Beschädigungen"),
      j("An- und Abschlusshöhen an Wänden und Attika eingehalten"),
      { typ: "zahl", label: "Anschlusshöhe gemessen (geringste Stelle)", einheit: "cm", pflicht: false },
      u("Durchdringungen und Entwässerung"),
      j("Abläufe und Notüberläufe eingebaut, frei und angeschlossen"),
      j("Durchdringungen mit Manschetten oder Formteilen eingedichtet"),
      j("Attika- und Randabschlüsse montiert"),
      u("Abschluss"),
      j("Dachfläche gereinigt, Restmaterial entfernt"),
      { typ: "foto", label: "Fotos der Dachfläche", pflicht: false },
      { typ: "text", label: "Bemerkungen", pflicht: false },
      { typ: "unterschrift", label: "Unterschrift Polier", pflicht: true },
    ]),
  },
  {
    schluessel: "betonage", name: "Betonage-Protokoll", gewerk: "Beton",
    beschreibung: "Freigabe vor dem Betonieren und Aufzeichnung der Betonage.",
    felder: mitIds([
      u("Vor dem Betonieren"),
      j("Schalung maßhaltig, dicht und standsicher"),
      j("Bewehrung nach Plan verlegt, Abnahme erfolgt"),
      j("Betondeckung durch Abstandhalter gesichert"),
      j("Einbauteile, Aussparungen und Leerrohre gesetzt"),
      j("Schalung gereinigt und mit Trennmittel behandelt"),
      u("Betonage"),
      { typ: "text", label: "Bauteil", pflicht: true },
      { typ: "auswahl", label: "Festigkeitsklasse", optionen: ["C20/25", "C25/30", "C30/37", "C35/45", "andere"], pflicht: true },
      { typ: "text", label: "Lieferwerk und Lieferscheinnummern", pflicht: false },
      { typ: "zahl", label: "Menge", einheit: "m³", pflicht: true },
      { typ: "zahl", label: "Lufttemperatur bei Beginn", einheit: "°C", pflicht: true },
      j("Verdichtet (Rüttler) und Oberfläche abgezogen", { mangel_bei_nein: false }),
      j("Nachbehandlung veranlasst", { mangel_bei_nein: false }),
      { typ: "foto", label: "Fotos", pflicht: false },
      { typ: "unterschrift", label: "Unterschrift Polier", pflicht: true },
    ]),
  },
  {
    schluessel: "geruest", name: "Gerüstfreigabe", gewerk: "Gerüst",
    beschreibung: "Sichtprüfung vor der Benutzung durch die eigenen Leute.",
    felder: mitIds([
      j("Kennzeichnung mit Freigabe des Gerüsterstellers vorhanden"),
      j("Standfläche tragfähig, Fußplatten und Spindeln in Ordnung"),
      j("Verankerung vorhanden, keine Anker entfernt"),
      j("Beläge vollständig, ohne Lücken und gesichert"),
      j("Seitenschutz (Geländer, Zwischenholm, Bordbrett) vollständig"),
      j("Aufstiege und Leitergänge vorhanden und gesichert"),
      j("Wandabstand höchstens 30 cm oder Innenseitenschutz vorhanden"),
      j("Keine Überlastung durch gelagertes Material"),
      { typ: "foto", label: "Foto der Kennzeichnung", pflicht: false },
      { typ: "unterschrift", label: "Unterschrift", pflicht: true },
    ]),
  },
  {
    schluessel: "uebergabe", name: "Übergabe an den Kunden", gewerk: "Allgemein",
    beschreibung: "Gemeinsame Begehung bei Fertigstellung, mit Unterschrift beider Seiten.",
    felder: mitIds([
      { typ: "datum", label: "Datum der Begehung", pflicht: true },
      { typ: "text", label: "Anwesend", pflicht: true },
      j("Leistung vollständig erbracht"),
      j("Keine sichtbaren Mängel"),
      j("Baustelle geräumt und gereinigt", { mangel_bei_nein: false }),
      j("Unterlagen übergeben (Pläne, Wartungshinweise, Nachweise)", { mangel_bei_nein: false }),
      j("Schlüssel und Zugänge übergeben", { pflicht: false, mangel_bei_nein: false }),
      { typ: "text", label: "Restarbeiten und Vereinbarungen", pflicht: false },
      { typ: "foto", label: "Fotos", pflicht: false },
      { typ: "unterschrift", label: "Unterschrift Auftraggeber", pflicht: true },
      { typ: "unterschrift", label: "Unterschrift Auftragnehmer", pflicht: true },
    ]),
  },
];

// ── Ausfüllen ──────────────────────────────────────────────────────────────
// Antwort je Feld: janein → { wert: "ja"|"nein"|"entfaellt", bemerkung, fotos[] },
// sonst der Wert selbst (Text, Zahl, Datum, Option, Foto-Liste, Unterschrift).
export function istBeantwortet(feld, antwort) {
  if (antwort == null) return false;
  if (feld.typ === "janein") return !!antwort?.wert;
  if (feld.typ === "foto") return Array.isArray(antwort) && antwort.length > 0;
  if (feld.typ === "zahl") return antwort !== "" && !Number.isNaN(Number(String(antwort).replace(",", ".")));
  return String(antwort).trim() !== "";
}

export function fehlendePflicht(felder, antworten) {
  return felder.filter(f => FELDTYPEN[f.typ]?.eingabe && f.pflicht && !istBeantwortet(f, antworten?.[f.id]));
}

export function fortschritt(felder, antworten) {
  const eingaben = felder.filter(f => FELDTYPEN[f.typ]?.eingabe);
  return { beantwortet: eingaben.filter(f => istBeantwortet(f, antworten?.[f.id])).length, gesamt: eingaben.length };
}

// Felder mit „Nein“, die zum Mangel werden sollen
export function maengelAusNein(felder, antworten) {
  return felder.filter(f => f.typ === "janein" && f.mangel_bei_nein && antworten?.[f.id]?.wert === "nein")
    .map(f => ({ feldId: f.id, titel: f.label, bemerkung: antworten[f.id].bemerkung || "", fotos: antworten[f.id].fotos || [] }));
}

export function vorlageFuerRolle(vorlage, rolle) {
  return vorlage.aktiv !== false && (!vorlage.rollen?.length || vorlage.rollen.includes(rolle) || rolle === "administrator");
}

// Vorlage prüfen, bevor sie gespeichert wird
export function vorlagePruefen(v) {
  const fehler = [];
  if (!String(v.name || "").trim()) fehler.push("Bitte einen Namen angeben.");
  const felder = v.felder || [];
  if (!felder.some(f => FELDTYPEN[f.typ]?.eingabe)) fehler.push("Die Vorlage braucht mindestens ein Feld zum Ausfüllen.");
  felder.forEach((f, i) => {
    if (!String(f.label || "").trim()) fehler.push(`Feld ${i + 1}: Bitte eine Beschriftung angeben.`);
    if (f.typ === "auswahl" && (f.optionen || []).filter(o => String(o).trim()).length < 2) fehler.push(`Feld ${i + 1}: Eine Auswahl braucht mindestens zwei Optionen.`);
  });
  if (!(v.rollen || []).length) fehler.push("Bitte mindestens eine Rolle wählen, die die Checkliste ausfüllen darf.");
  return fehler;
}

// Ergebnis einer KI-Analyse in saubere Felder überführen
export function felderAusKi(roh) {
  const liste = Array.isArray(roh) ? roh : [];
  return liste.map(f => {
    const typ = FELDTYPEN[f?.typ] ? f.typ : "janein";
    const feld = { ...neuesFeld(typ), label: String(f?.label || "").slice(0, 200), pflicht: typ === "ueberschrift" ? false : f?.pflicht !== false };
    if (typ === "auswahl") feld.optionen = (Array.isArray(f?.optionen) ? f.optionen : []).map(o => String(o).slice(0, 80)).filter(Boolean).slice(0, 12);
    if (typ === "zahl") feld.einheit = String(f?.einheit || "").slice(0, 12);
    if (typ === "janein") feld.mangel_bei_nein = !!f?.mangel_bei_nein;
    return feld;
  }).filter(f => f.label && (f.typ !== "auswahl" || f.optionen.length >= 2)).slice(0, 80);
}

// ── Datenbank ──────────────────────────────────────────────────────────────
const einrichten = "Checklisten sind noch nicht eingerichtet: supabase-checklisten.sql im SQL-Editor ausführen.";
function fehlerText(error, standard) {
  const m = error?.message || "";
  if (/checklisten|schema cache|does not exist/i.test(m)) return einrichten;
  if (/row-level security|42501/i.test(m)) return "Dafür fehlt dir die Berechtigung.";
  if (/abgeschlossene/i.test(m)) return "Die Checkliste ist abgeschlossen und lässt sich nicht mehr ändern.";
  if (/fetch|offline|Netz/i.test(m)) return "Ohne Netz und noch nicht auf diesem Handy gespeichert.";
  return m || standard;
}

export async function vorlagenLaden(session) {
  const { data, error } = await sbClientMitToken(session).from("checklisten_vorlagen").select("*").order("name");
  if (error) throw new Error(fehlerText(error, "Vorlagen konnten nicht geladen werden."));
  return data || [];
}

export async function vorlageSpeichern(v, firmaId, session) {
  const zeile = { name: v.name.trim(), beschreibung: v.beschreibung || "", gewerk: v.gewerk || "", felder: v.felder,
    rollen: v.rollen, quelle: v.quelle || "eigen", aktiv: v.aktiv !== false };
  const db = sbClientMitToken(session).from("checklisten_vorlagen");
  const { data, error } = v.id
    ? await db.update(zeile).eq("id", v.id).select()
    : await db.insert({ ...zeile, firma_id: firmaId }).select();
  if (error) throw new Error(fehlerText(error, "Vorlage konnte nicht gespeichert werden."));
  if (!data?.length) throw new Error("Dafür fehlt dir die Berechtigung.");
  return data[0];
}

export async function vorlageLoeschen(id, session) {
  const { error } = await sbClientMitToken(session).from("checklisten_vorlagen").delete().eq("id", id);
  if (error) throw new Error(fehlerText(error, "Vorlage konnte nicht gelöscht werden."));
}

export async function checklistenLaden(projektId, session) {
  const { data, error } = await sbClientMitToken(session).from("checklisten").select("*")
    .eq("projekt_id", projektId).order("created_at", { ascending: false }).limit(200);
  if (error) throw new Error(fehlerText(error, "Checklisten konnten nicht geladen werden."));
  return data || [];
}

export async function checklisteAnlegen({ projektId, firmaId, vorlage, abschnitt = "", name = "" }, session) {
  const { data, error } = await sbClientMitToken(session).from("checklisten").insert({
    projekt_id: projektId, firma_id: firmaId, vorlage_id: vorlage.id ?? null, vorlage_name: vorlage.name,
    felder: vorlage.felder, antworten: {}, abschnitt, ausgefuellt_name: name, ausgefuellt_von: session?.user?.id,
  }).select();
  if (error) throw new Error(fehlerText(error, "Checkliste konnte nicht angelegt werden."));
  return data?.[0];
}

export async function checklisteSpeichern(c, aenderung, session) {
  const { data, error } = await sbClientMitToken(session).from("checklisten").update(aenderung).eq("id", c.id).select();
  if (error) throw new Error(fehlerText(error, "Checkliste konnte nicht gespeichert werden."));
  if (Array.isArray(data) && !data.length) throw new Error("Dafür fehlt dir die Berechtigung.");
  return data?.[0] || { ...c, ...aenderung };
}

export async function checklisteLoeschen(id, session) {
  const { error } = await sbClientMitToken(session).from("checklisten").delete().eq("id", id);
  if (error) throw new Error(fehlerText(error, "Checkliste konnte nicht gelöscht werden."));
}

// ── PDF ────────────────────────────────────────────────────────────────────
const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const datumDe = iso => (iso ? new Date(iso).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }) : "");
const JANEIN = { ja: "Ja", nein: "Nein", entfaellt: "Entfällt" };

export function checklisteHtml(c, projekt, firma) {
  const a = c.antworten || {};
  const zeilen = (c.felder || []).map(f => {
    const w = a[f.id];
    if (f.typ === "ueberschrift") return `<tr><td colspan="2" class="ue">${esc(f.label)}</td></tr>`;
    let inhalt = "";
    if (f.typ === "janein") {
      inhalt = `<b class="${w?.wert === "nein" ? "nein" : ""}">${esc(JANEIN[w?.wert] || "–")}</b>${w?.bemerkung ? `<div class="bem">${esc(w.bemerkung)}</div>` : ""}`
        + (w?.fotos?.length ? `<div class="fotos">${w.fotos.map(src => `<img src="${src}"/>`).join("")}</div>` : "");
    } else if (f.typ === "foto") {
      inhalt = (Array.isArray(w) && w.length) ? `<div class="fotos">${w.map(src => `<img src="${src}"/>`).join("")}</div>` : "–";
    } else if (f.typ === "unterschrift") {
      inhalt = w ? `<img class="sig" src="${w}"/>` : "–";
    } else if (f.typ === "zahl") {
      inhalt = w !== undefined && w !== "" ? `${esc(String(w).replace(".", ","))} ${esc(f.einheit || "")}` : "–";
    } else if (f.typ === "datum") {
      inhalt = w ? esc(datumDe(w)) : "–";
    } else {
      inhalt = w ? esc(w).replace(/\n/g, "<br/>") : "–";
    }
    return `<tr><td class="f">${esc(f.label)}${f.pflicht ? "" : ""}</td><td>${inhalt}</td></tr>`;
  }).join("");
  const logo = firma?.logo ? `<img class="logo" src="${firma.logo}"/>` : "";
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; } body { font-family: Helvetica, Arial, sans-serif; color: #16181D; font-size: 11pt; margin: 0; padding: 18mm 16mm; width: 210mm; }
  .kopf { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #16181D; padding-bottom: 8px; margin-bottom: 14px; }
  .logo { max-height: 48px; max-width: 160px; object-fit: contain; } h1 { font-size: 17pt; margin: 0 0 4px; } .meta { color: #555; font-size: 10pt; line-height: 1.5; }
  table { width: 100%; border-collapse: collapse; } td { border-bottom: 1px solid #DDD; padding: 6px 4px; vertical-align: top; }
  td.f { width: 55%; } td.ue { font-weight: bold; background: #F2F2F2; padding-top: 10px; }
  .nein { color: #B42318; } .bem { color: #444; font-size: 10pt; margin-top: 2px; }
  .fotos img { width: 32%; margin: 4px 1% 0 0; border-radius: 3px; } .sig { max-height: 60px; }
  .fuss { margin-top: 14px; color: #777; font-size: 9pt; }
  </style></head><body>
  <div class="kopf"><div><h1>${esc(c.vorlage_name)}</h1><div class="meta">
    ${esc(projekt?.name || "")}${c.abschnitt ? ` · ${esc(c.abschnitt)}` : ""}<br/>
    ${c.status === "abgeschlossen" ? `Abgeschlossen am ${esc(datumDe(c.abgeschlossen_am || c.updated_at))}` : "Entwurf"}${c.ausgefuellt_name ? ` · ${esc(c.ausgefuellt_name)}` : ""}
  </div></div>${logo}</div>
  <table>${zeilen}</table>
  <div class="fuss">${esc(firma?.name || "")} · erstellt mit Polaris</div>
  </body></html>`;
}

// ── Bautagebuch ────────────────────────────────────────────────────────────
// Abgeschlossene Checklisten stehen am Tag ihres Abschlusses im Bautagebuch
// (Ansicht und alle Exporte). Schlüssel: Datum JJJJ-MM-TT in Ortszeit.
export const tagDerCheckliste = c => new Date(c.abgeschlossen_am || c.updated_at || c.created_at).toLocaleDateString("sv-SE");

export function checklistenJeTag(liste) {
  const m = new Map();
  for (const c of liste || []) {
    if (c.status !== "abgeschlossen") continue;
    const t = tagDerCheckliste(c);
    m.set(t, [...(m.get(t) || []), c]);
  }
  return m;
}

// Eine Zeile je Checkliste für Tagesbericht, PDF und Word
export function checklisteZeile(c) {
  const a = c.antworten || {};
  const pruef = (c.felder || []).filter(f => f.typ === "janein");
  const nein = pruef.filter(f => a[f.id]?.wert === "nein").length;
  const uhr = c.abgeschlossen_am ? new Date(c.abgeschlossen_am).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) : "";
  const teile = [
    pruef.length ? `${pruef.length} Prüfpunkte` : null,
    pruef.length ? (nein ? `${nein} × Nein` : "alle in Ordnung") : null,
    c.maengel?.length ? `${c.maengel.length} ${c.maengel.length === 1 ? "Mangel" : "Mängel"} angelegt` : null,
  ].filter(Boolean);
  const kopf = `${c.vorlage_name}${c.abschnitt ? ` (${c.abschnitt})` : ""}${c.ausgefuellt_name || uhr ? `, ${[c.ausgefuellt_name, uhr && `${uhr} Uhr`].filter(Boolean).join(", ")}` : ""}`;
  return teile.length ? `${kopf}: ${teile.join(", ")}` : kopf;
}
