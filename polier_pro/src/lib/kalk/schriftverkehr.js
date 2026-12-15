// Schriftverkehr nach VOB/B (2.33): Ein- und Ausgangsbuch je Projekt,
// Vorlagen für die Schreiben, die man auf der Baustelle braucht, und die
// Fristen, die daraus laufen – eigene und die des Auftraggebers.
//
// Bezüge (VOB/B 2016, BGB):
//   § 4 Abs. 3        Bedenken unverzüglich, möglichst vor Beginn, schriftlich
//   § 6 Abs. 1–4      Behinderung anzeigen, Fristverlängerung, Wegfall, Wiederaufnahmezuschlag
//   § 2 Abs. 5 / 6    Preisvereinbarung vor Ausführung / Ankündigung vor Beginn
//   § 12 Abs. 1       Abnahme binnen 12 Werktagen nach Verlangen; § 640 Abs. 2 BGB
//   § 16 Abs. 5 Nr. 3 Nachfrist bei Zahlungsverzug, Nr. 4 Arbeitseinstellung
//   § 16 Abs. 3 Nr. 5 Vorbehalt gegen Schlusszahlung binnen 28 Tagen, Begründung weitere 28 Tage
//   § 650f BGB        Bauhandwerkersicherung
// Werktage im Sinne der VOB/B sind Montag bis Samstag ohne gesetzliche
// Feiertage. Fristen beginnen am Tag nach dem Zugang (§ 187 BGB). Fällt das
// Ende einer Frist des Auftraggebers auf einen Samstag, Sonntag oder Feiertag,
// endet sie am nächsten Werktag (§ 193 BGB); eigene Fristen werden nicht
// verschoben, damit nichts zu spät rausgeht.
// Was im Vertrag steht, geht vor: jede Frist ist änderbar. Keine Rechtsberatung.

import { feiertage } from "../lohnvorerfassung.js";

const TAG = 86400000;
const d = iso => new Date(`${String(iso).slice(0, 10)}T12:00:00Z`);
const iso = x => x.toISOString().slice(0, 10);
export const plusTage = (s, n) => iso(new Date(+d(s) + n * TAG));
export const tageZwischen = (von, bis) => Math.round((+d(bis) - +d(von)) / TAG);

const ftCache = new Map();
const istFeiertag = (s, land) => {
  const j = Number(String(s).slice(0, 4)), k = `${j}-${land}`;
  if (!ftCache.has(k)) ftCache.set(k, feiertage(j, land));
  return Boolean(ftCache.get(k)[s]);
};
// Werktag nach VOB/B: Mo–Sa ohne Feiertag
export const istWerktag = (s, land = "NW") => d(s).getUTCDay() !== 0 && !istFeiertag(s, land);
const istArbeitstag = (s, land) => { const t = d(s).getUTCDay(); return t !== 0 && t !== 6 && !istFeiertag(s, land); };

export function werktageNach(start, n, land = "NW") {
  let x = start, c = 0;
  while (c < n) { x = plusTage(x, 1); if (istWerktag(x, land)) c++; }
  return x;
}
// Werktage im Zeitraum [von, bis)
export function werktageZwischen(von, bis, land = "NW") {
  let c = 0;
  for (let x = von; x < bis; x = plusTage(x, 1)) if (istWerktag(x, land)) c++;
  return c;
}
// § 193 BGB
export function aufWerktag(s, land = "NW") {
  let x = s;
  while (!istArbeitstag(x, land)) x = plusTage(x, 1);
  return x;
}

// ── Arten ──────────────────────────────────────────────────────────────────
// frist: n + einheit (werktage | tage), wer (ag | wir), ab (zugang | datum | mitteilung)
// eingabe: Frist steht im Schreiben des AG und wird übernommen
export const ARTEN = [
  { art: "bedenken", richtung: "aus", label: "Bedenkenanmeldung", vob: "§ 4 Abs. 3 VOB/B", wichtig: true,
    hinweis: "Unverzüglich, möglichst vor Beginn der Arbeiten, schriftlich. Gegen die Art der Ausführung, vom AG gelieferte Stoffe oder Bauteile oder Leistungen anderer Unternehmer.",
    felder: [["leistung", "Betroffene Leistung oder Position"], ["bedenken", "Bedenken: was und warum", "lang"], ["folgen", "Mögliche Folgen", "lang"], ["vorschlag", "Vorschlag zur Abhilfe", "lang"]],
    frist: { n: 5, einheit: "werktage", wer: "ag", ab: "zugang", label: "Entscheidung des AG erbeten bis" },
    danach: "Entscheidung des AG nachhalten. Ordnungsgemäß angemeldet, haftet ihr für diesen Punkt grundsätzlich nicht (§ 13 Abs. 3 VOB/B). Nur nach Anordnung ausführen und die Anordnung schriftlich festhalten." },
  { art: "behinderung", richtung: "aus", label: "Behinderungsanzeige", vob: "§ 6 Abs. 1 VOB/B", wichtig: true,
    hinweis: "Unverzüglich schriftlich, sobald ihr euch behindert glaubt. Ohne Anzeige gibt es keine Fristverlängerung und keine Mehrkosten, außer die Behinderung war dem AG offenkundig.",
    felder: [["ursache", "Ursache der Behinderung", "lang"], ["seit", "Behindert seit", "datum"], ["auswirkung", "Betroffene Arbeiten und Auswirkungen", "lang"], ["dauer", "Voraussichtliche Dauer"], ["massnahmen", "Was der AG tun muss oder was ihr vorschlagt", "lang"]],
    offenBis: "behinderung_ende",
    danach: "Behinderung dokumentieren (Bautagebuch, Fotos, Personal und Geräte auf Stand-by). Wegfall anzeigen, sobald es weitergeht." },
  { art: "behinderung_ende", richtung: "aus", label: "Wegfall der Behinderung", vob: "§ 6 Abs. 3 und 4 VOB/B", bezugArt: "behinderung",
    hinweis: "Nach Wegfall die Arbeiten unverzüglich wieder aufnehmen und den AG benachrichtigen. Die Frist verlängert sich um die Dauer der Behinderung plus einen Zuschlag für die Wiederaufnahme.",
    felder: [["ende", "Behinderung entfallen am", "datum"], ["fortsetzung", "Arbeiten wieder aufgenommen am", "datum"], ["zuschlag", "Zuschlag für Wiederaufnahme (Werktage)", "zahl"], ["alter_termin", "Bisheriger Fertigstellungstermin", "datum"]] },
  { art: "mehrkosten", richtung: "aus", label: "Mehrkostenanzeige", vob: "§ 2 Abs. 5 und 6 VOB/B", wichtig: true,
    hinweis: "Zusätzliche Leistung: Anspruch vor Beginn der Ausführung ankündigen, sonst kann er entfallen (§ 2 Abs. 6). Geänderte Leistung: neuen Preis möglichst vor Ausführung vereinbaren (§ 2 Abs. 5).",
    felder: [["grund", "Grund", "grund"], ["anordnung_am", "Anordnung vom", "datum"], ["anordnung", "Angeordnet durch, wie (z. B. Bauleiter Müller, Baubesprechung)"], ["leistung", "Betroffene Leistung", "lang"], ["beginn", "Geplanter Ausführungsbeginn", "datum"], ["kosten", "Geschätzte Mehrkosten netto (€)", "zahl"]],
    frist: { n: 5, einheit: "werktage", wer: "ag", ab: "zugang", label: "Beauftragung erbeten bis" },
    danach: "Nachtragsangebot einreichen und Beauftragung nachhalten. Ohne Beauftragung nur nach schriftlicher Anordnung ausführen." },
  { art: "fertigstellung", richtung: "aus", label: "Fertigstellung und Abnahmeverlangen", vob: "§ 12 Abs. 1 VOB/B, § 640 Abs. 2 BGB", wichtig: true,
    hinweis: "Der AG muss binnen 12 Werktagen nach Zugang abnehmen. Verweigert er nicht bis Fristende unter Angabe eines Mangels, gilt das Werk als abgenommen (§ 640 Abs. 2 BGB).",
    felder: [["leistung", "Fertiggestellte Leistung (leer: gesamte Leistung)"], ["fertig_am", "Fertiggestellt am", "datum"], ["termin", "Vorschlag Abnahmetermin", "datum"]],
    frist: { n: 12, einheit: "werktage", wer: "ag", ab: "zugang", label: "Abnahme durch den AG bis" },
    danach: "Hat der AG weder abgenommen noch unter Angabe eines Mangels verweigert, gilt die Abnahme als erfolgt (§ 640 Abs. 2 BGB). Damit beginnen Gewährleistung und Schlussrechnung; Abnahmedatum in den Fristen eintragen." },
  { art: "zahlung", richtung: "aus", label: "Zahlungsaufforderung mit Nachfrist", vob: "§ 16 Abs. 5 Nr. 3 VOB/B",
    hinweis: "Nach Fälligkeit eine angemessene Nachfrist setzen. Danach Verzugszinsen und, wenn weiter nicht gezahlt wird, Arbeitseinstellung möglich.",
    felder: [["rechnung_nr", "Rechnungsnummer"], ["rechnung_datum", "Rechnungsdatum", "datum"], ["betrag", "Offener Betrag (€)", "zahl"], ["faellig_am", "Fällig seit", "datum"]],
    frist: { n: 10, einheit: "tage", wer: "ag", ab: "zugang", label: "Zahlung bis" },
    danach: "Zahlungseingang prüfen. Ohne Zahlung: Verzugszinsen berechnen; Arbeitseinstellung ist möglich (§ 16 Abs. 5 Nr. 4 VOB/B), vorher am besten schriftlich ankündigen." },
  { art: "sicherheit", richtung: "aus", label: "Sicherheitsverlangen", vob: "§ 650f BGB",
    hinweis: "Sicherheit für die noch nicht gezahlte Vergütung plus 10 % Nebenforderungen. Nicht gegenüber öffentlichen Auftraggebern und nicht beim Verbraucherbauvertrag.",
    felder: [["offen", "Noch nicht gezahlte Vergütung inkl. Nachträge (€)", "zahl"], ["betrag", "Verlangte Sicherheit (€)", "zahl"]],
    frist: { n: 10, einheit: "tage", wer: "ag", ab: "zugang", label: "Sicherheit bis" },
    danach: "Ohne Sicherheit dürft ihr die Leistung verweigern oder den Vertrag kündigen (§ 650f Abs. 5 BGB). Die Entscheidung schriftlich mitteilen." },
  { art: "vorbehalt", richtung: "aus", label: "Vorbehalt gegen Schlusszahlung", vob: "§ 16 Abs. 3 Nr. 5 VOB/B", wichtig: true, bezugArt: "ein_schlusszahlung",
    hinweis: "Binnen 28 Tagen nach Zugang der Mitteilung über die Schlusszahlung erklären, dann binnen weiterer 28 Tage prüfbar abrechnen oder eingehend begründen. Sonst sind Nachforderungen ausgeschlossen.",
    felder: [["mitteilung_am", "Mitteilung über die Schlusszahlung erhalten am", "datum"], ["schlussrechnung", "Schlussrechnung Nr."], ["offen", "Nicht gezahlt (€)", "zahl"], ["begruendung", "Begründung (kann nachgereicht werden)", "lang"]],
    frist: { n: 56, einheit: "tage", wer: "wir", ab: "mitteilung", label: "Prüfbare Rechnung oder Begründung bis" },
    danach: "Ohne prüfbare Rechnung oder eingehende Begründung wird der Vorbehalt hinfällig." },
  { art: "frei", richtung: "aus", label: "Freies Schreiben", vob: "", felder: [] },

  { art: "ein_anordnung", richtung: "ein", label: "Anordnung des AG", vob: "§ 1 Abs. 3 und 4 VOB/B",
    hinweis: "Bei zusätzlichen Leistungen die Mehrkosten vor Beginn der Ausführung ankündigen.",
    felder: [["inhalt", "Was wurde angeordnet", "lang"], ["beginn", "Ausführung geplant ab", "datum"]],
    frist: { n: 3, einheit: "tage", wer: "wir", ab: "datum", label: "Mehrkosten ankündigen bis" }, folge: ["mehrkosten", "bedenken"] },
  { art: "ein_maengel", richtung: "ein", label: "Mängelrüge", vob: "§ 4 Abs. 7, § 13 Abs. 5 VOB/B", eingabe: true,
    hinweis: "Mängel prüfen und fristgerecht antworten: Beseitigung zusagen oder begründet zurückweisen. Die schriftliche Rüge lässt für den gerügten Mangel eine neue Verjährung von 2 Jahren laufen (§ 13 Abs. 5 Nr. 1 VOB/B).",
    felder: [["maengel", "Gerügte Mängel", "lang"]],
    frist: { wer: "wir", label: "Mängelbeseitigung bis (laut Schreiben)" }, folge: ["frei", "bedenken"] },
  { art: "ein_fristsetzung", richtung: "ein", label: "Fristsetzung, Kündigungsandrohung", vob: "§ 5 Abs. 4, § 8 Abs. 3 VOB/B", eingabe: true,
    hinweis: "Ernst nehmen: Nach fruchtlosem Ablauf kann der AG den Auftrag entziehen. Vor Fristablauf antworten; liegt eine Behinderung vor, diese anzeigen.",
    felder: [["inhalt", "Was fordert der AG", "lang"]],
    frist: { wer: "wir", label: "Frist laut Schreiben" }, folge: ["behinderung", "frei"] },
  { art: "ein_schlusszahlung", richtung: "ein", label: "Mitteilung über Schlusszahlung", vob: "§ 16 Abs. 3 Nr. 2 und 5 VOB/B",
    hinweis: "Wenn nicht alles bezahlt ist: Vorbehalt binnen 28 Tagen erklären, sonst sind Nachforderungen ausgeschlossen.",
    felder: [["betrag", "Gezahlter Betrag (€)", "zahl"], ["offen", "Davon nicht bezahlt (€)", "zahl"]],
    frist: { n: 28, einheit: "tage", wer: "wir", ab: "datum", label: "Vorbehalt erklären bis" }, folge: ["vorbehalt"] },
  { art: "ein_sonstig", richtung: "ein", label: "Sonstiges Schreiben", vob: "", eingabe: true, felder: [["inhalt", "Inhalt kurz", "lang"]],
    frist: { wer: "wir", label: "Antwort bis" }, folge: ["frei"] },
];
export const ART = Object.fromEntries(ARTEN.map(a => [a.art, a]));
export const artLabel = a => ART[a]?.label || a;
export const MEHRKOSTEN_GRUENDE = [["zusaetzlich", "Zusätzliche Leistung (§ 2 Abs. 6 VOB/B)"], ["geaendert", "Geänderte Leistung (§ 2 Abs. 5 VOB/B)"]];

export const VERSANDARTEN = [
  ["einschreiben", "Einschreiben mit Rückschein"], ["bote", "Bote (mit Zeugen)"], ["uebergabe", "Übergabe gegen Unterschrift"],
  ["email", "E-Mail"], ["fax", "Fax mit Sendebericht"], ["post", "Brief"],
];
export const versandLabel = v => VERSANDARTEN.find(x => x[0] === v)?.[1] || v || "";
const NACHWEISBAR = new Set(["einschreiben", "bote", "uebergabe"]);

export const STATUS_LABEL = { entwurf: "Entwurf", versendet: "Versendet", eingegangen: "Eingegangen", erledigt: "Erledigt", storniert: "Storniert" };
export const nr = s => `${s?.richtung === "ein" ? "E" : "A"}-${String(s?.nummer ?? "").padStart(3, "0")}`;
const neueId = () => globalThis.crypto?.randomUUID?.() || `sv-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export function neuesSchreiben(art, { heute, projekt = {}, bezug = null, nachtrag = null } = {}) {
  const a = ART[art] || ART.frei;
  const s = {
    id: neueId(), richtung: a.richtung, art: a.art, status: a.richtung === "ein" ? "eingegangen" : "entwurf",
    datum: heute, betreff: "", partner: a.richtung === "aus" ? empfaengerAus(projekt) : { name: projekt.auftraggeber || "" },
    felder: {}, text: "", versand: {}, frist: null, frist_manuell: false, bezug_id: bezug?.id || null, nachtrag_id: nachtrag?.id || null,
    anlagen: [], erledigung: "", erledigt_am: null, notiz: "",
  };
  if (art === "mehrkosten") s.felder.grund = nachtrag?.grund === "geaendert" ? "geaendert" : "zusaetzlich";
  if (art === "behinderung_ende") s.felder.zuschlag = 2;
  if (bezug?.art === "ein_anordnung" && art === "mehrkosten") Object.assign(s.felder, { anordnung_am: bezug.datum, leistung: bezug.felder?.inhalt || "", beginn: bezug.felder?.beginn || "" });
  if (bezug?.art === "ein_schlusszahlung" && art === "vorbehalt") Object.assign(s.felder, { mitteilung_am: bezug.datum, offen: bezug.felder?.offen ?? "" });
  if (nachtrag && art === "mehrkosten") s.felder.leistung = s.felder.leistung || nachtrag.titel || "";
  if (a.richtung === "aus") s.betreff = betreffVorschlag(s, projekt);
  return s;
}

export function empfaengerAus(projekt = {}) {
  const r = projekt.rechnungsempfaenger || {};
  return { name: r.name || projekt.auftraggeber || "", ansprechpartner: r.ansprechpartner || "", strasse: r.strasse || "", plz: r.plz || "", ort: r.ort || "", email: r.email || "" };
}
export function betreffVorschlag(s, projekt = {}) {
  const a = ART[s.art];
  if (!a || s.art === "frei") return projekt.name ? `Bauvorhaben ${projekt.name}` : "";
  return `${a.label}${a.vob ? ` nach ${a.vob.split(",")[0]}` : ""}${projekt.name ? ` – ${projekt.name}` : ""}`;
}

// ── Fristen ────────────────────────────────────────────────────────────────
export const zugang = s => s?.versand?.zugang_am || s?.versand?.am || s?.datum || null;

// Frist eines Schreibens: { datum, wer, label, vorschau, manuell } oder null
export function fristBerechnen(s, { land = "NW", heute = null } = {}) {
  const a = ART[s?.art];
  if (!a) return null;
  const label = a.frist?.label || "Frist";
  const wer = a.frist?.wer || s.frist_wer || (s.richtung === "aus" ? "ag" : "wir");
  if (s.frist_manuell || a.eingabe || !a.frist?.n) {
    return s.frist ? { datum: s.frist, wer: s.frist_wer || wer, label, manuell: true } : null;
  }
  const f = a.frist;
  let start;
  if (f.ab === "mitteilung") start = s.felder?.mitteilung_am || null;
  else if (f.ab === "datum") start = s.datum;
  // Entwurf: zwei Tage Postlauf einrechnen, damit die im Brief genannte Frist nach Zugang nicht zu kurz ist
  else start = s.status === "entwurf" ? plusTage(heute || s.datum, 2) : zugang(s);
  if (!start) return null;
  let datum = f.einheit === "werktage" ? werktageNach(start, f.n, land) : plusTage(start, f.n);
  if (wer === "ag") datum = aufWerktag(datum, land);
  // Beim Versand wird die im Brief genannte Frist gespeichert; sie gilt, solange sie nicht kürzer als die gesetzliche ist
  if (s.status !== "entwurf" && f.ab === "zugang" && s.frist && s.frist > datum) datum = s.frist;
  return { datum, wer, label, vorschau: s.status === "entwurf" };
}

// Ist das Schreiben durch ein Folgeschreiben erledigt?
export function folgeVon(s, alle = []) {
  return alle.filter(x => x.bezug_id === s.id && x.status !== "storniert");
}
const verschickt = x => x.status === "versendet" || x.status === "erledigt";
export function erledigtDurchFolge(s, alle = []) {
  const a = ART[s.art];
  const f = folgeVon(s, alle).filter(verschickt);
  if (a?.offenBis) return f.some(x => x.art === a.offenBis);
  if (a?.folge?.length && s.art !== "ein_maengel" && s.art !== "ein_fristsetzung" && s.art !== "ein_sonstig") return f.some(x => a.folge.includes(x.art));
  return false;
}
export const istErledigt = (s, alle = []) => s.status === "erledigt" || s.status === "storniert" || erledigtDurchFolge(s, alle);

// Stand: null | entwurf | offen | bald | abgelaufen | laufend (Behinderung ohne Ende)
export function fristStand(s, heute, { alle = [], land = "NW", bald = 3 } = {}) {
  if (istErledigt(s, alle)) return null;
  if (s.status === "entwurf") return "entwurf";
  if (ART[s.art]?.offenBis) return "laufend";
  const f = fristBerechnen(s, { land, heute });
  if (!f) return null;
  const rest = tageZwischen(heute, f.datum);
  return rest < 0 ? "abgelaufen" : rest <= bald ? "bald" : "offen";
}

export function naechsterSchritt(s, heute, opt = {}) {
  const st = fristStand(s, heute, opt);
  const a = ART[s.art];
  if (!st || st === "entwurf") return null;
  const f = fristBerechnen(s, opt);
  if (st === "laufend") return a.danach || null;
  if (f?.wer === "ag") return st === "abgelaufen" ? `Frist des AG ist abgelaufen. ${a.danach || "Reaktion des AG prüfen und das Schreiben erledigen."}` : null;
  if (st === "abgelaufen") return `Eure Frist ist abgelaufen (${datumText(f.datum)}).${a.folge ? ` ${folgeHinweis(a)}` : ""}`;
  return a.folge ? folgeHinweis(a) : null;
}
const folgeHinweis = a => `Antwort: ${a.folge.map(x => ART[x].label).join(" oder ")}.`;

// Dauer einer Behinderung und Verlängerung der Ausführungsfrist (§ 6 Abs. 4)
export function verlaengerung(behinderung, ende, { land = "NW" } = {}) {
  const seit = behinderung?.felder?.seit || behinderung?.datum;
  const e = ende?.felder?.ende;
  if (!seit || !e || e < seit) return null;
  const dauer = werktageZwischen(seit, e, land);
  const zuschlag = Math.max(0, Math.round(Number(ende.felder?.zuschlag) || 0));
  const gesamt = dauer + zuschlag;
  const neuerTermin = ende.felder?.alter_termin ? werktageNach(ende.felder.alter_termin, gesamt, land) : null;
  return { dauer, zuschlag, gesamt, neuerTermin };
}

// ── Hinweise: was fehlt oder drängt ────────────────────────────────────────
export function hinweise({ schreiben = [], nachtraege = [], heute, land = "NW" }) {
  const h = [];
  const aktiv = schreiben.filter(s => s.status !== "storniert");
  for (const s of aktiv) {
    const st = fristStand(s, heute, { alle: schreiben, land });
    const f = fristBerechnen(s, { land, heute });
    if (st === "abgelaufen" && f?.wer === "wir") h.push({ stufe: "rot", id: s.id, text: `${nr(s)} ${artLabel(s.art)}: eure Frist ist am ${datumText(f.datum)} abgelaufen` });
    else if (st === "bald" && f?.wer === "wir") h.push({ stufe: "gelb", id: s.id, text: `${nr(s)} ${artLabel(s.art)}: ${f.label.toLowerCase()} ${datumText(f.datum)}` });
    else if (st === "abgelaufen" && f?.wer === "ag") h.push({ stufe: "gelb", id: s.id, text: `${nr(s)} ${artLabel(s.art)}: Frist des AG abgelaufen, nächsten Schritt prüfen` });
    else if (st === "laufend") h.push({ stufe: "info", id: s.id, text: `${nr(s)} Behinderung seit ${datumText(s.felder?.seit || s.datum)} noch nicht als entfallen angezeigt` });
    if (s.richtung === "aus" && verschickt(s) && ART[s.art]?.wichtig && !NACHWEISBAR.has(s.versand?.art) && !s.versand?.zugang_am)
      h.push({ stufe: "gelb", id: s.id, text: `${nr(s)} ${artLabel(s.art)}: Zugang nicht nachgewiesen (Rückschein, Bote oder Empfangsbestätigung eintragen)` });
    if (s.art === "mehrkosten" && verschickt(s) && s.felder?.grund === "zusaetzlich" && s.felder?.beginn && s.versand?.am && s.versand.am > s.felder.beginn)
      h.push({ stufe: "gelb", id: s.id, text: `${nr(s)} Mehrkosten erst nach Ausführungsbeginn angekündigt; Anspruch absichern (z. B. AG wusste davon)` });
    if (s.art === "vorbehalt" && s.felder?.mitteilung_am && (s.versand?.am || (s.status === "entwurf" ? heute : s.datum)) > plusTage(s.felder.mitteilung_am, 28))
      h.push({ stufe: "rot", id: s.id, text: `${nr(s)} Vorbehalt nach Ablauf der 28 Tage seit der Mitteilung über die Schlusszahlung` });
  }
  const angekuendigt = new Set(aktiv.filter(s => verschickt(s) && s.nachtrag_id).map(s => `${s.art}:${s.nachtrag_id}`));
  const behinderungAngezeigt = aktiv.some(s => s.art === "behinderung" && verschickt(s));
  for (const n of nachtraege) {
    if (["beauftragt", "teilweise", "abgelehnt", "zurueckgezogen"].includes(n.status)) continue;
    if (["zusaetzlich", "geaendert"].includes(n.grund) && !angekuendigt.has(`mehrkosten:${n.id}`) && !n.angemeldet_am)
      h.push({ stufe: "gelb", nachtrag: n.id, art: "mehrkosten", text: `Nachtrag ${n.nummer ?? ""} ${n.titel || ""}: Mehrkosten noch nicht schriftlich angekündigt`.replace(/\s+/g, " ") });
    if (n.grund === "behinderung" && !angekuendigt.has(`behinderung:${n.id}`) && !behinderungAngezeigt)
      h.push({ stufe: "rot", nachtrag: n.id, art: "behinderung", text: `Nachtrag ${n.nummer ?? ""} ${n.titel || ""}: keine Behinderungsanzeige im Schriftverkehr`.replace(/\s+/g, " ") });
  }
  const rang = { rot: 0, gelb: 1, info: 2 };
  return h.sort((a, b) => rang[a.stufe] - rang[b.stufe]);
}

export function uebersicht(schreiben = [], heute, { land = "NW" } = {}) {
  let eigeneOffen = 0, eigeneAbgelaufen = 0, agOffen = 0, behinderungen = 0, entwuerfe = 0;
  for (const s of schreiben) {
    const st = fristStand(s, heute, { alle: schreiben, land });
    if (!st) continue;
    if (st === "entwurf") { entwuerfe++; continue; }
    if (st === "laufend") { behinderungen++; continue; }
    const f = fristBerechnen(s, { land, heute });
    if (f.wer === "wir") { eigeneOffen++; if (st === "abgelaufen") eigeneAbgelaufen++; } else agOffen++;
  }
  return { eigeneOffen, eigeneAbgelaufen, agOffen, behinderungen, entwuerfe };
}

// Alle laufenden Fristen über Projekte, nach Datum
export function fristenListe(schreiben = [], heute, { land = "NW" } = {}) {
  const jeProjekt = new Map();
  for (const s of schreiben) { const k = s.kalk_projekt_id; if (!jeProjekt.has(k)) jeProjekt.set(k, []); jeProjekt.get(k).push(s); }
  const z = [];
  for (const s of schreiben) {
    const alle = jeProjekt.get(s.kalk_projekt_id);
    const st = fristStand(s, heute, { alle, land });
    if (!st || st === "entwurf") continue;
    const f = st === "laufend" ? null : fristBerechnen(s, { land, heute });
    z.push({ s, stand: st, frist: f, rest: f ? tageZwischen(heute, f.datum) : null, schritt: naechsterSchritt(s, heute, { alle, land }) });
  }
  return z.sort((a, b) => (a.frist?.datum || "9999").localeCompare(b.frist?.datum || "9999"));
}

// ── Text ───────────────────────────────────────────────────────────────────
export const datumText = s => (s ? d(s).toLocaleDateString("de-DE", { timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric" }) : "");
const euroText = n => (Number(n) || 0).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const t = (v, ersatz) => (String(v ?? "").trim() || ersatz);
const L = "[bitte ergänzen]";

export function textEntwurf(s, { projekt = {}, bezug = null, land = "NW", heute = null } = {}) {
  const f = s.felder || {};
  const fr = fristBerechnen(s, { land, heute });
  const frist = fr ? datumText(fr.datum) : L;
  const absaetze = [];
  const p = x => { if (x) absaetze.push(x); };
  switch (s.art) {
    case "bedenken":
      p("hiermit melden wir gemäß § 4 Abs. 3 VOB/B Bedenken gegen die vorgesehene Art der Ausführung an.");
      p(`Betroffene Leistung: ${t(f.leistung, L)}`);
      p(`Unsere Bedenken: ${t(f.bedenken, L)}`);
      if (f.folgen) p(`Mögliche Folgen: ${f.folgen}`);
      if (f.vorschlag) p(`Wir schlagen vor: ${f.vorschlag}`);
      p(`Bitte teilen Sie uns Ihre Entscheidung bis zum ${frist} schriftlich mit. Bis dahin führen wir die betroffenen Arbeiten nicht aus, soweit der übrige Bauablauf dies zulässt. Ordnen Sie die unveränderte Ausführung an, übernehmen wir für die angemeldeten Punkte keine Gewähr (§ 13 Abs. 3 VOB/B).`);
      break;
    case "behinderung":
      p("hiermit zeigen wir gemäß § 6 Abs. 1 VOB/B an, dass wir in der ordnungsgemäßen Ausführung unserer Leistungen behindert sind.");
      p([`Ursache: ${t(f.ursache, L)}`, `Behindert seit: ${f.seit ? datumText(f.seit) : L}`, `Betroffene Arbeiten: ${t(f.auswirkung, L)}`, `Voraussichtliche Dauer: ${t(f.dauer, "derzeit nicht absehbar")}`].join("\n"));
      if (f.massnahmen) p(f.massnahmen);
      p("Die Ausführungsfristen verlängern sich gemäß § 6 Abs. 2 VOB/B um die Dauer der Behinderung zuzüglich eines angemessenen Zuschlags für die Wiederaufnahme der Arbeiten (§ 6 Abs. 4 VOB/B). Mehrkosten nach § 6 Abs. 6 VOB/B und § 642 BGB behalten wir uns ausdrücklich vor.");
      p("Bitte schaffen Sie umgehend die Voraussetzungen für die Fortführung der Arbeiten. Den Wegfall der Behinderung zeigen wir Ihnen unverzüglich an.");
      break;
    case "behinderung_ende": {
      const v = verlaengerung(bezug, s, { land });
      p(`bezugnehmend auf unsere Behinderungsanzeige${bezug ? ` ${nr(bezug)} vom ${datumText(bezug.versand?.am || bezug.datum)}` : ""} teilen wir mit, dass die Behinderung am ${f.ende ? datumText(f.ende) : L} entfallen ist. Wir haben die Arbeiten am ${f.fortsetzung ? datumText(f.fortsetzung) : L} wieder aufgenommen (§ 6 Abs. 3 VOB/B).`);
      if (v) p(`Die Behinderung dauerte ${v.dauer} Werktage. Die Ausführungsfrist verlängert sich nach § 6 Abs. 4 VOB/B um diese Dauer zuzüglich ${v.zuschlag} Werktagen für die Wiederaufnahme, insgesamt um ${v.gesamt} Werktage.${v.neuerTermin ? ` Der Fertigstellungstermin verschiebt sich damit vom ${datumText(f.alter_termin)} auf den ${datumText(v.neuerTermin)}.` : ""}`);
      p("Mehrkosten aus der Behinderung behalten wir uns weiterhin vor.");
      break;
    }
    case "mehrkosten": {
      const anord = `Ihre Anordnung${f.anordnung_am ? ` vom ${datumText(f.anordnung_am)}` : ""}${f.anordnung ? ` (${f.anordnung})` : ""}`;
      if (f.grund === "geaendert") p(`durch ${anord} ändern sich die Grundlagen des Preises für folgende Leistung: ${t(f.leistung, L)}. Gemäß § 2 Abs. 5 VOB/B ist ein neuer Preis unter Berücksichtigung der Mehr- und Minderkosten zu vereinbaren; die Vereinbarung soll vor der Ausführung getroffen werden.`);
      else p(`${anord} betrifft eine im Vertrag nicht vorgesehene Leistung: ${t(f.leistung, L)}. Gemäß § 2 Abs. 6 Nr. 1 VOB/B kündigen wir hiermit vor Beginn der Ausführung unseren Anspruch auf besondere Vergütung an.`);
      if (f.beginn) p(`Die Ausführung ist ab dem ${datumText(f.beginn)} vorgesehen.`);
      p(Number(f.kosten) > 0 ? `Nach erster Schätzung entstehen Mehrkosten von rund ${euroText(f.kosten)} € netto. Ein Nachtragsangebot reichen wir kurzfristig nach.` : "Ein Nachtragsangebot reichen wir kurzfristig nach.");
      p(`Bitte bestätigen Sie die Beauftragung bis zum ${frist} schriftlich.`);
      break;
    }
    case "fertigstellung":
      p(`unsere vertraglichen Leistungen${f.leistung ? ` (${f.leistung})` : ""} sind am ${f.fertig_am ? datumText(f.fertig_am) : L} fertiggestellt worden. Wir teilen Ihnen dies hiermit schriftlich mit und verlangen die Abnahme gemäß § 12 Abs. 1 VOB/B.`);
      if (f.termin) p(`Als Termin für die gemeinsame Abnahme schlagen wir den ${datumText(f.termin)} vor.`);
      p(`Die Abnahme ist binnen 12 Werktagen nach Zugang dieses Schreibens durchzuführen. Wir setzen Ihnen hierfür eine Frist bis zum ${frist}. Verweigern Sie die Abnahme nicht bis zu diesem Tag unter Angabe mindestens eines Mangels, gilt das Werk als abgenommen (§ 640 Abs. 2 BGB).`);
      break;
    case "zahlung":
      p(`unsere Rechnung${f.rechnung_nr ? ` Nr. ${f.rechnung_nr}` : ""}${f.rechnung_datum ? ` vom ${datumText(f.rechnung_datum)}` : ""} über ${Number(f.betrag) > 0 ? `${euroText(f.betrag)} €` : L} ist seit dem ${f.faellig_am ? datumText(f.faellig_am) : L} fällig. Ein Zahlungseingang ist bei uns bisher nicht festzustellen.`);
      p(`Gemäß § 16 Abs. 5 Nr. 3 VOB/B setzen wir Ihnen hiermit eine Nachfrist bis zum ${frist}.`);
      p("Nach fruchtlosem Ablauf der Nachfrist stehen uns Verzugszinsen in Höhe der in § 288 Abs. 2 BGB angegebenen Zinssätze zu, und wir sind berechtigt, die Arbeiten bis zur Zahlung einzustellen (§ 16 Abs. 5 Nr. 4 VOB/B).");
      break;
    case "sicherheit": {
      const betrag = Number(f.betrag) > 0 ? f.betrag : Number(f.offen) > 0 ? Math.round(f.offen * 110) / 100 : 0;
      p(`gemäß § 650f BGB fordern wir Sie auf, uns für die noch nicht gezahlte Vergütung einschließlich der dazugehörigen Nachtragsvergütung Sicherheit in Höhe von ${betrag ? `${euroText(betrag)} €` : L} zu leisten. Darin enthalten sind 10 % für Nebenforderungen. Die Sicherheit kann auch durch eine Garantie oder ein sonstiges Zahlungsversprechen eines Kreditinstituts oder Kreditversicherers geleistet werden.`);
      p(`Für die Stellung der Sicherheit setzen wir Ihnen eine Frist bis zum ${frist}.`);
      p("Nach fruchtlosem Ablauf der Frist sind wir berechtigt, die Leistung zu verweigern oder den Vertrag zu kündigen (§ 650f Abs. 5 BGB).");
      break;
    }
    case "vorbehalt":
      p(`wir beziehen uns auf Ihre Mitteilung über die Schlusszahlung${f.mitteilung_am ? `, bei uns eingegangen am ${datumText(f.mitteilung_am)}` : ""}.`);
      p(`Gegen die Schlusszahlung erklären wir hiermit gemäß § 16 Abs. 3 Nr. 5 VOB/B den Vorbehalt für sämtliche nicht bezahlten Forderungen aus unserer Schlussrechnung${f.schlussrechnung ? ` Nr. ${f.schlussrechnung}` : ""}${Number(f.offen) > 0 ? ` in Höhe von ${euroText(f.offen)} €` : ""}.`);
      p(f.begruendung ? `Begründung: ${f.begruendung}` : "Die prüfbare Abrechnung bzw. eingehende Begründung der vorbehaltenen Forderungen reichen wir fristgerecht nach.");
      break;
    default:
      return s.text || "";
  }
  return ["Sehr geehrte Damen und Herren,", ...absaetze, "Mit freundlichen Grüßen"].join("\n\n");
}

const esc = x => String(x ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export function schreibenHtml(s, { projekt = {}, firma = {}, unterzeichner = "" } = {}) {
  const e = s.partner || {};
  const datum = s.versand?.am || s.datum;
  const va = s.versand?.art;
  const vorab = va === "email" ? `<p class="klein">per E-Mail${e.email ? ` an ${esc(e.email)}` : ""}</p>` : va && va !== "post" ? `<p class="klein">${esc(versandLabel(va))}</p>` : "";
  const zeilen = [["Bauvorhaben", [projekt.name, projekt.ort].filter(Boolean).join(", ")], ["Vertrag", projekt.vertragsnummer], ["Ihr Zeichen", projekt.bestellnummer], ["Unser Zeichen", nr(s)]]
    .filter(([, v]) => v).map(([k, v]) => `<tr><td>${k}</td><td>${esc(v)}</td></tr>`).join("");
  const text = esc(s.text || "").split(/\n{2,}/).map(a => `<p>${a.replace(/\n/g, "<br>")}</p>`).join("");
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>${esc(nr(s))} ${esc(s.betreff)}</title>
<style>body{font:10.5pt system-ui,sans-serif;color:#16181d;margin:18mm 20mm;line-height:1.45}.kopf{display:flex;justify-content:space-between;gap:24px;font-size:9pt;color:#555}
.an{margin:28px 0 24px;min-height:28mm}.klein{font-size:8.5pt;color:#555;margin:0 0 4px}h1{font-size:12pt;margin:0 0 8px;font-weight:600}
table{border-collapse:collapse;font-size:9.5pt;margin:0 0 16px}td{padding:1px 16px 1px 0;vertical-align:top}td:first-child{color:#555}p{margin:0 0 10px}
.fuss{margin-top:36px}</style></head><body>
<div class="kopf"><div><b style="color:#16181d">${esc(firma.name || "")}</b><br>${esc(firma.strasse || "")}<br>${esc([firma.plz, firma.ort].filter(Boolean).join(" "))}</div>
<div style="text-align:right">${esc([firma.ort, datumText(datum)].filter(Boolean).join(", "))}</div></div>
<div class="an">${vorab}${esc(e.name || "")}${e.ansprechpartner ? `<br>z. Hd. ${esc(e.ansprechpartner)}` : ""}${e.strasse ? `<br>${esc(e.strasse)}` : ""}${e.plz || e.ort ? `<br>${esc([e.plz, e.ort].filter(Boolean).join(" "))}` : ""}</div>
<h1>${esc(s.betreff || artLabel(s.art))}</h1>
<table>${zeilen}</table>
${text}
<div class="fuss">${esc(firma.name || "")}${unterzeichner ? `<br><br><br>${esc(unterzeichner)}` : ""}</div>
</body></html>`;
}

export function mailText(s) {
  return { betreff: `${s.betreff || artLabel(s.art)} (${nr(s)})`, text: s.text || "" };
}

// ── KI: Entwurf aus Sachverhalt ausformulieren ─────────────────────────────
export const SCHREIBEN_WERKZEUG = {
  name: "schreiben_abgeben",
  description: "Gibt den ausformulierten Brieftext ab.",
  input_schema: {
    type: "object",
    properties: {
      text: { type: "string", description: "Brieftext von der Anrede bis „Mit freundlichen Grüßen“, Absätze durch Leerzeilen getrennt" },
      fehlende_angaben: { type: "array", items: { type: "string" }, description: "Was für ein belastbares Schreiben noch fehlt" },
    },
    required: ["text", "fehlende_angaben"],
  },
};
export function schreibenKiPrompt() {
  return `Du formulierst für ein deutsches Bauunternehmen (Auftragnehmer) ein Schreiben an den Auftraggeber im VOB/B-Vertrag.
- Sachlich, bestimmt, höflich. Kurze Absätze, keine Floskelketten, keine Ausrufezeichen, keine Drohungen über das Rechtliche hinaus.
- Übernimm alle Daten, Fristen, Beträge und Paragrafen aus dem Entwurf unverändert. Ändere keine Frist.
- Erfinde keine Tatsachen. Fehlt etwas Wichtiges (Datum, Ursache, betroffene Leistung, wer angeordnet hat), lass „[bitte ergänzen]“ stehen und nenne es unter fehlende_angaben.
- Beziehe die Angaben zum Sachverhalt konkret ein (was, wo, seit wann, Folgen für Bauablauf und Kosten).
- Keine Rechtsberatung, keine Paragrafen, die nicht im Entwurf stehen, außer es ist eindeutig derselbe Zusammenhang.
Rufe genau einmal ${SCHREIBEN_WERKZEUG.name} auf. Deutsch.`;
}
export async function schreibenKi({ s, projekt = {}, sachverhalt = "", rufeKi }) {
  const a = ART[s.art] || {};
  const angaben = (a.felder || []).map(([k, l]) => `${l}: ${s.felder?.[k] ?? ""}`).join("\n");
  const inhalt = `Projekt: ${projekt.name || ""}${projekt.auftraggeber ? `, Auftraggeber ${projekt.auftraggeber}` : ""}
Art: ${a.label || "Schreiben"}${a.vob ? ` (${a.vob})` : ""}
Betreff: ${s.betreff || ""}
Angaben:
${angaben || "keine"}
Sachverhalt in Stichworten: ${sachverhalt || "keine weiteren"}
Entwurf:
${s.text || ""}`;
  const r = await rufeKi(schreibenKiPrompt(), [{ role: "user", content: inhalt }], [SCHREIBEN_WERKZEUG], { type: "tool", name: SCHREIBEN_WERKZEUG.name });
  const input = (r?.content || []).find(b => b.type === "tool_use" && b.name === SCHREIBEN_WERKZEUG.name)?.input;
  if (!input?.text) throw new Error("Die KI hat keinen Text geliefert");
  return { text: String(input.text).trim(), fehlend: (input.fehlende_angaben || []).map(String) };
}

// Zahl für das Menü: eigene Fristen, die abgelaufen sind oder in 3 Tagen ablaufen
export function dringendeFristen(schreiben = [], heute, opt = {}) {
  return fristenListe(schreiben, heute, opt).filter(z => z.frist?.wer === "wir" && (z.stand === "abgelaufen" || z.stand === "bald")).length;
}
