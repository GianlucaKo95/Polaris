// KI-Prüfung von Verträgen und Nachträgen.
//
// Drei Prüfungen, jede mit festen Regeln (ohne KI, nachvollziehbar) und optional der KI:
//   Hauptvertrag  (Auftraggeber → wir):  Klauseln, die uns als Auftragnehmer belasten oder in AGB unwirksam sind
//   NU-Vertrag    (wir → Nachunternehmer): dieselben Grenzen, dazu das Durchstellen („back to back“):
//                 trägt der NU die Pflichten, die wir gegenüber dem Auftraggeber haben?
//   Nachtrag      (wir → Auftraggeber):   Anspruchsgrundlage, Anzeige und Ankündigung, Preisbasis, Doppelungen
//
// Die Kennwerte eines Vertrags (VOB/B, Vertragsstrafe, Gewährleistung, Sicherheiten, Zahlungsziele …)
// liest die KI aus dem Dokument; sie lassen sich von Hand korrigieren. Die Regeln laufen auf den
// Kennwerten, die KI ergänzt Klauseln mit Zitat und Fundstelle.
// Grenzen nach Rechtsprechung, Stand 2026; Hinweise sind keine Rechtsberatung.

import { rundeMenge } from "./lvBaum.js";

export const KENNWERTE = [
  { id: "vob", label: "VOB/B vereinbart", art: "ja" },
  { id: "vertragsstrafeTag", label: "Vertragsstrafe je Werktag", art: "zahl", einheit: "%" },
  { id: "vertragsstrafeMax", label: "Vertragsstrafe höchstens", art: "zahl", einheit: "%" },
  { id: "fertigstellung", label: "Fertigstellung", art: "datum" },
  { id: "gewaehrleistungJahre", label: "Mängelansprüche", art: "zahl", einheit: "Jahre" },
  { id: "sicherheitAusfuehrung", label: "Sicherheit Vertragserfüllung", art: "zahl", einheit: "%" },
  { id: "sicherheitMaengel", label: "Sicherheit Mängelansprüche", art: "zahl", einheit: "%" },
  { id: "zahlungszielAbschlag", label: "Zahlungsziel Abschläge", art: "zahl", einheit: "Tage" },
  { id: "zahlungszielSchluss", label: "Zahlungsziel Schlussrechnung", art: "zahl", einheit: "Tage" },
  { id: "payWhenPaid", label: "Zahlung erst nach Zahlung des Bauherrn", art: "ja" },
  { id: "stoffpreisgleitung", label: "Stoffpreisgleitung", art: "ja" },
  { id: "fiktiveAbnahmeAus", label: "Fiktive Abnahme ausgeschlossen", art: "ja" },
];
export const KENNWERT_LABEL = Object.fromEntries(KENNWERTE.map(k => [k.id, k.label]));
export const SCHWERE = { hoch: "Hoch", mittel: "Mittel", niedrig: "Hinweis" };
const RANG = { hoch: 0, mittel: 1, niedrig: 2 };
const zahl = v => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const de = x => String(rundeMenge(x)).replace(".", ",");
const b = (id, schwere, thema, text, empfehlung = "", quelle = "regel") => ({ id, schwere, thema, text, empfehlung, quelle });

// ── Regeln für einen Vertrag (allein) ─────────────────────────────────────
// rolle: "an" = wir sind Auftragnehmer (Hauptvertrag), "ag" = wir sind Auftraggeber (NU-Vertrag)
export function vertragRegeln(kw = {}, rolle = "an") {
  const r = [];
  const wir = rolle === "an";
  const vt = zahl(kw.vertragsstrafeTag), vm = zahl(kw.vertragsstrafeMax);
  if (vt != null && vt > 0.3) r.push(b("strafe-tag", "hoch", "Vertragsstrafe", `${de(vt)} % je Werktag liegt über 0,3 %. In AGB ist das nach der Rechtsprechung regelmäßig unwirksam.`,
    wir ? "Kommt die Klausel vom Auftraggeber, entfällt die Strafe ganz. Nicht nachverhandeln, sondern dokumentieren." : "Auf 0,2 % je Werktag senken, sonst fällt die Strafe ganz weg."));
  if (vm != null && vm > 5) r.push(b("strafe-max", "hoch", "Vertragsstrafe", `Obergrenze ${de(vm)} % der Auftragssumme liegt über 5 % (BGH, VII ZR 210/01). In AGB unwirksam.`,
    wir ? "Die Klausel ist voraussichtlich unwirksam; im Streitfall darauf berufen." : "Obergrenze auf höchstens 5 % der Netto-Auftragssumme setzen."));
  if (vt != null && vt > 0 && vm == null) r.push(b("strafe-ohne-max", "hoch", "Vertragsstrafe", "Vertragsstrafe ohne Obergrenze. In AGB unwirksam.",
    wir ? "Voraussichtlich unwirksam; dokumentieren." : "Obergrenze von 5 % ergänzen."));
  const g = zahl(kw.gewaehrleistungJahre);
  if (g != null && g > 5) r.push(b("gewaehr-lang", wir ? "mittel" : "niedrig", "Mängelansprüche", `${de(g)} Jahre Verjährung liegen über der gesetzlichen Frist von 5 Jahren für Bauwerke.`,
    wir ? "Längere Frist an die Nachunternehmer durchstellen und im Preis berücksichtigen." : "Bei Flachdächern üblich; der NU wird es einpreisen."));
  const sa = zahl(kw.sicherheitAusfuehrung), sm = zahl(kw.sicherheitMaengel);
  if (sa != null && sa > 10) r.push(b("sicherheit-ausf", "hoch", "Sicherheiten", `Vertragserfüllungssicherheit ${de(sa)} % liegt über 10 %. In AGB regelmäßig unwirksam.`,
    wir ? "Voraussichtlich unwirksam; nur bis 10 % stellen." : "Auf höchstens 10 % senken."));
  if (sm != null && sm > 5) r.push(b("sicherheit-maengel", "hoch", "Sicherheiten", `Sicherheit für Mängelansprüche ${de(sm)} % liegt über 5 %. In AGB häufig unwirksam.`,
    wir ? "Voraussichtlich unwirksam; Ablösung durch Bürgschaft verlangen (§ 17 Abs. 3 VOB/B)." : "Auf 5 % senken."));
  if (sa != null && sm != null && sa + sm > 10 && sa <= 10 && sm <= 5) r.push(b("sicherheit-summe", "mittel", "Sicherheiten",
    `Vertragserfüllung ${de(sa)} % und Mängelansprüche ${de(sm)} % können sich nach der Abnahme überschneiden.`, "Regeln, dass die Vertragserfüllungssicherheit mit der Abnahme zurückgegeben wird."));
  const za = zahl(kw.zahlungszielAbschlag), zs = zahl(kw.zahlungszielSchluss);
  if (za != null && za > 30) r.push(b("ziel-abschlag", wir ? "hoch" : "mittel", "Zahlung", `Abschläge erst nach ${za} Tagen. Über 30 Tage ist in AGB unangemessen (§ 308 Nr. 1a BGB); VOB/B: 21 Tage.`,
    wir ? "Liquidität einplanen; die Klausel ist voraussichtlich unwirksam." : "Auf 21 Tage (VOB/B) ändern."));
  if (zs != null && zs > 60) r.push(b("ziel-schluss", "hoch", "Zahlung", `Schlusszahlung erst nach ${zs} Tagen. Über 60 Tage nur, wenn ausdrücklich vereinbart und nicht grob unbillig (§ 271a BGB).`, ""));
  else if (zs != null && zs > 30) r.push(b("ziel-schluss", "mittel", "Zahlung", `Schlusszahlung nach ${zs} Tagen; die VOB/B sieht 30 Tage vor.`, ""));
  if (kw.payWhenPaid === true) r.push(b("pay-when-paid", "hoch", "Zahlung", "Zahlung erst, wenn der Bauherr gezahlt hat. In AGB unwirksam (§ 307 BGB).",
    wir ? "Voraussichtlich unwirksam; Zahlung nach Fälligkeit verlangen." : "Streichen. Die Klausel hält nicht und schadet der Beziehung zum NU."));
  if (kw.fiktiveAbnahmeAus === true) r.push(b("abnahme", wir ? "mittel" : "niedrig", "Abnahme", "Die fiktive Abnahme ist ausgeschlossen; abgenommen wird nur förmlich.",
    wir ? "Förmliche Abnahme früh beantragen und den Termin schriftlich fordern." : ""));
  if (kw.vob === false) r.push(b("vob", "mittel", "Vertragsgrundlage", "Die VOB/B ist nicht vereinbart. Es gilt das BGB-Bauvertragsrecht (§§ 650a ff. BGB) mit eigenen Regeln für Nachträge.",
    "Anordnungen und Mehrvergütung nach § 650b und § 650c BGB behandeln."));
  return r;
}

// ── Durchstellen: NU-Vertrag gegen den Hauptvertrag ───────────────────────
export function durchstellenRegeln(nu = {}, haupt = {}) {
  const r = [];
  const hv = zahl(haupt.vertragsstrafeTag), nv = zahl(nu.vertragsstrafeTag);
  if (hv && !nv) r.push(b("ds-strafe", "hoch", "Durchstellen", `Wir zahlen dem Auftraggeber ${de(hv)} % je Werktag Vertragsstrafe, der NU-Vertrag sieht keine vor.`,
    "Vertragsstrafe mit eigenem Termin für den NU vereinbaren (bis 0,2 % je Werktag, höchstens 5 %)."));
  const hg = zahl(haupt.gewaehrleistungJahre), ng = zahl(nu.gewaehrleistungJahre);
  if (hg != null && ng != null && ng < hg) r.push(b("ds-gewaehr", "hoch", "Durchstellen", `Der NU haftet ${de(ng)} Jahre, wir dem Auftraggeber ${de(hg)} Jahre.`,
    `Mängelansprüche gegen den NU auf mindestens ${de(hg)} Jahre ab unserer Abnahme durch den Auftraggeber stellen.`));
  else if (hg != null && ng != null && ng === hg) r.push(b("ds-gewaehr-start", "mittel", "Durchstellen", `Gleiche Frist von ${de(hg)} Jahren. Die Frist des NU beginnt aber meist früher, mit unserer Abnahme seiner Leistung.`,
    "Beginn der Frist an die Abnahme durch den Auftraggeber koppeln oder 3 Monate länger vereinbaren."));
  const hs = zahl(haupt.sicherheitMaengel), ns = zahl(nu.sicherheitMaengel);
  if (hs && !ns) r.push(b("ds-sicherheit", "mittel", "Durchstellen", `Wir stellen dem Auftraggeber ${de(hs)} % Sicherheit für Mängelansprüche, vom NU ist keine vereinbart.`, "Sicherheit von bis zu 5 % vereinbaren."));
  if (haupt.fertigstellung && nu.fertigstellung && nu.fertigstellung > haupt.fertigstellung) r.push(b("ds-termin", "hoch", "Durchstellen",
    `Der NU muss erst am ${datumDe(nu.fertigstellung)} fertig sein, wir schulden die Fertigstellung am ${datumDe(haupt.fertigstellung)}.`, "NU-Termin vor unseren Termin legen, mit Puffer für Abnahme und Restarbeiten."));
  if (haupt.vob === true && nu.vob === false) r.push(b("ds-vob", "mittel", "Durchstellen", "Mit dem Auftraggeber gilt die VOB/B, mit dem NU nicht. Nachträge und Abnahme laufen dann nach unterschiedlichen Regeln.", "VOB/B auch im NU-Vertrag vereinbaren."));
  if (nu.stoffpreisgleitung === true && haupt.stoffpreisgleitung !== true) r.push(b("ds-stoffpreis", "mittel", "Durchstellen", "Der NU bekommt Stoffpreisgleitung, wir vom Auftraggeber nicht. Preissteigerungen bleiben bei uns.", "Gleitung streichen oder vom Auftraggeber verlangen."));
  const hz = zahl(haupt.zahlungszielAbschlag), nz = zahl(nu.zahlungszielAbschlag);
  if (hz != null && nz != null && nz < hz) r.push(b("ds-ziel", "niedrig", "Liquidität", `Wir zahlen den NU nach ${nz} Tagen, der Auftraggeber zahlt uns nach ${hz} Tagen.`, "Liquidität für die Lücke einplanen."));
  return r;
}

// ── Nachtrag ──────────────────────────────────────────────────────────────
// n: Nachtrag; knoten/ansaetze: LV des Nachtrags; auftrag: Knoten des Auftrags-LV; kw: Kennwerte des Hauptvertrags
export function nachtragRegeln(n, { knoten = [], ansaetze = [], auftrag = [], kw = {} } = {}) {
  const r = [];
  const pos = knoten.filter(k => k.typ === "position");
  const norm = t => String(t || "").trim().toLowerCase().replace(/\s+/g, " ");
  const imAuftrag = new Map();
  for (const k of auftrag) if (k.typ === "position") imAuftrag.set(`${norm(k.kurztext)}|${norm(k.einheit)}`, k);
  const bgb = kw.vob === false;

  if (n.grund === "zusaetzlich" && !n.angemeldet_am) r.push(b("ankuendigung", "hoch", "Anspruchsgrundlage", bgb
    ? "Bei BGB-Verträgen braucht die Mehrvergütung eine Anordnung des Bestellers (§ 650b BGB). Sie ist nicht dokumentiert."
    : "Für zusätzliche Leistungen muss der Anspruch vor Beginn der Ausführung angekündigt werden (§ 2 Abs. 6 Nr. 1 VOB/B). Ein Datum der Anmeldung fehlt.",
    "Anmeldung schriftlich nachholen und das Datum eintragen. Ohne Ankündigung nur noch über § 2 Abs. 8 VOB/B."));
  if (n.grund === "behinderung" && !n.angemeldet_am) r.push(b("behinderungsanzeige", "hoch", "Anspruchsgrundlage",
    "Mehrkosten aus Behinderung setzen eine unverzügliche schriftliche Behinderungsanzeige voraus (§ 6 Abs. 1 VOB/B). Ein Datum fehlt.",
    "Behinderungsanzeige mit Datum hinterlegen; Ursache, Dauer und betroffene Arbeiten dokumentieren."));
  if (n.grund === "behinderung") r.push(b("behinderung-nachweis", "mittel", "Nachweis",
    "Für Mehrkosten aus Behinderung verlangt die Rechtsprechung einen bauablaufbezogenen Nachweis: Soll-Ablauf, Störung, Ist-Ablauf.", "Terminplan (Reiter Termine) mit Soll und Ist beilegen."));
  if (n.grund === "geaendert" && !/anordn|plan|weisung|verlang|ge[äa]ndert|änderung/i.test(n.begruendung || "")) r.push(b("anordnung", "mittel", "Anspruchsgrundlage",
    "Bei geänderter Leistung (§ 2 Abs. 5 VOB/B) muss eine Anordnung des Auftraggebers belegt sein. Die Begründung nennt keine.",
    "Wer hat wann was angeordnet? Plan, Mail oder Baustellenprotokoll mit Datum nennen."));
  if (!String(n.begruendung || "").trim()) r.push(b("begruendung", "mittel", "Begründung", "Die Begründung fehlt. Der Auftraggeber prüft den Nachtrag dem Grunde nach zuerst.", ""));
  if (!pos.length) r.push(b("lv-leer", "hoch", "Preis", "Der Nachtrag hat noch kein LV.", "Positionen anlegen und kalkulieren."));
  const ohnePreis = pos.filter(k => !(Number(k.ep) > 0) && Number(k.menge));
  if (ohnePreis.length) r.push(b("ohne-preis", "hoch", "Preis", `${ohnePreis.length} Positionen ohne Einheitspreis: ${ohnePreis.slice(0, 3).map(k => k.oz || k.kurztext).join(", ")}${ohnePreis.length > 3 ? " …" : ""}.`, "Kalkulieren, bevor der Nachtrag angeboten wird."));
  const mitAnsatz = new Set(ansaetze.map(a => a.knoten_id));
  const ohneKalk = pos.filter(k => Number(k.ep) > 0 && !mitAnsatz.has(k.id));
  if (ohneKalk.length) r.push(b("ohne-kalk", "niedrig", "Preisbasis", `${ohneKalk.length} Positionen haben einen Preis, aber keine Kalkulation.`,
    "Für § 2 Abs. 5 und 6 VOB/B die tatsächlich erforderlichen Kosten mit Zuschlägen nachweisen (Ansätze im Nachtrags-LV)."));

  for (const k of pos) {
    const a = imAuftrag.get(`${norm(k.kurztext)}|${norm(k.einheit)}`);
    const pv = k.extra?.planVergleich;
    if (n.grund === "zusaetzlich" && a && !pv) r.push(b(`doppelt-${k.id}`, "mittel", "Abgrenzung",
      `„${k.kurztext}“ ist bereits als OZ ${a.oz} beauftragt. Eine zusätzliche Leistung liegt nur vor, wenn sie im Vertrag nicht enthalten ist.`, "Als Mengenmehrung abrechnen oder den Unterschied zur beauftragten Leistung begründen."));
    if (n.grund === "menge" && a) {
      const auftragMenge = Number(a.menge) || 0;
      const mehr = Number(k.menge) || 0;
      const proz = auftragMenge ? mehr / auftragMenge : null;
      if (proz != null && Math.abs(proz) <= 0.1) r.push(b(`unter10-${k.id}`, "hoch", "Anspruchsgrundlage",
        `OZ ${a.oz}: ${de(Math.abs(proz) * 100)} % ${mehr >= 0 ? "Mehr" : "Minder"}menge. Ein neuer Preis kommt erst bei über 10 % in Betracht (§ 2 Abs. 3 VOB/B).`, "Zum Vertragspreis abrechnen; kein Nachtrag nötig."));
      if (proz != null && Math.abs(proz) > 0.1 && Number(k.ep) > 0 && Number(a.ep) > 0) {
        const diff = (Number(k.ep) - Number(a.ep)) / Number(a.ep);
        if (Math.abs(diff) > 0.15) r.push(b(`ep-${k.id}`, "mittel", "Preisbasis",
          `OZ ${a.oz}: neuer Preis ${de(k.ep)} € weicht ${de(Math.round(diff * 100))} % vom Vertragspreis ${de(a.ep)} € ab. Der neue Preis gilt nur für die Menge über 110 % und ist aus den tatsächlichen Mehr- oder Minderkosten zu bilden.`, ""));
      }
    }
    if ((n.grund === "geaendert" || pv) && a && Number(k.ep) > 0 && Number(a.ep) > 0 && Math.abs(Number(k.ep) - Number(a.ep)) > 0.005 && (Number(k.menge) || 0) !== 0
      && k.kurztext === a.kurztext) r.push(b(`fortschreibung-${k.id}`, "niedrig", "Preisbasis",
      `OZ ${a.oz}: Preis ${de(k.ep)} € statt Vertragspreis ${de(a.ep)} € für dieselbe Leistung.`, "Abweichung mit geänderten Kosten begründen, sonst den Vertragspreis ansetzen."));
  }
  if (n.status === "angeboten" && n.betrag_angeboten == null) r.push(b("betrag", "niedrig", "Formales", "Der Nachtrag ist angeboten, aber kein angebotener Betrag erfasst.", ""));
  return sortieren(r);
}

export const sortieren = l => [...l].sort((x, y) => RANG[x.schwere] - RANG[y.schwere]);
function datumDe(d) { const [j, m, t] = String(d).slice(0, 10).split("-"); return t ? `${Number(t)}.${Number(m)}.${j}` : String(d); }

// ── KI ────────────────────────────────────────────────────────────────────
const KW_SCHEMA = Object.fromEntries(KENNWERTE.map(k => [k.id, k.art === "ja" ? { type: ["boolean", "null"] } : k.art === "datum" ? { type: ["string", "null"], description: "JJJJ-MM-TT" } : { type: ["number", "null"] }]));
export const VERTRAG_WERKZEUG = {
  name: "vertrag_pruefen",
  description: "Gibt die Kennwerte des Bauvertrags und die kritischen Klauseln zurück.",
  input_schema: {
    type: "object",
    properties: {
      kennwerte: { type: "object", properties: KW_SCHEMA, description: "Nur was im Dokument steht; sonst null. Prozente als Zahl (0,2 % → 0.2)." },
      vertragspartner: { type: "string" },
      klauseln: { type: "array", items: { type: "object", properties: {
        thema: { type: "string" }, fundstelle: { type: "string", description: "Paragraf, Ziffer oder Seite" },
        zitat: { type: "string", description: "Kurzer wörtlicher Auszug, höchstens 200 Zeichen" },
        schwere: { type: "string", enum: ["hoch", "mittel", "niedrig"] },
        bewertung: { type: "string" }, empfehlung: { type: "string" },
      }, required: ["thema", "schwere", "bewertung"] } },
      leistungsluecken: { type: "array", items: { type: "string" }, description: "Nur NU-Vertrag: Positionen unseres Pakets, die der Vertrag nicht erfasst, oder Leistungen, die er zusätzlich verlangt" },
    },
    required: ["kennwerte", "klauseln"],
  },
};
export function vertragPrompt(rolle) {
  return [
    "Du prüfst deutsche Bauverträge für ein Bauunternehmen. Rechtsgrundlagen: VOB/B 2016, BGB §§ 305–310 (AGB-Kontrolle), §§ 631 ff., 650a ff. BGB, Rechtsprechung des BGH.",
    rolle === "an"
      ? "Das Dokument ist der Vertrag mit unserem Auftraggeber. Wir sind Auftragnehmer. Finde Klauseln, die uns belasten, vom Gesetz oder der VOB/B abweichen oder in AGB unwirksam sind."
      : "Das Dokument ist unser Vertrag mit einem Nachunternehmer. Wir sind Auftraggeber. Finde Klauseln, die in AGB unwirksam wären (dann fallen sie weg und schaden uns), Lücken gegenüber unseren Pflichten aus dem Hauptvertrag, und Abweichungen vom beauftragten Leistungsumfang.",
    "Melde nur, was im Dokument steht. Zitiere kurz und wörtlich, nenne die Fundstelle. Schwere hoch = Geld- oder Haftungsrisiko oder unwirksam; mittel = abweichend, verhandeln; niedrig = Hinweis.",
    "Klauseln, die der Standardlage entsprechen, nicht melden. Schreibe sachlich und knapp auf Deutsch.",
  ].join("\n");
}

export async function vertragKiPruefen({ rolle, anhang, text, rufeKi, dokumentInhalt, haupt = null, paket = null }) {
  const kontext = [];
  if (haupt) kontext.push(`Unsere Kennwerte aus dem Hauptvertrag mit dem Auftraggeber:\n${KENNWERTE.filter(k => haupt[k.id] != null).map(k => `- ${k.label}: ${haupt[k.id]}${k.einheit ? ` ${k.einheit}` : ""}`).join("\n") || "- keine erfasst"}`);
  if (paket?.zeilen?.length) kontext.push(`Beauftragter Leistungsumfang des Pakets „${paket.titel}“:\n${paket.zeilen.slice(0, 300).map(z => `- ${z.oz || ""} ${z.kurztext} (${de(z.menge || 0)} ${z.einheit || ""})`).join("\n")}`);
  const inhalt = [...dokumentInhalt(anhang, text), ...(kontext.length ? [{ type: "text", text: kontext.join("\n\n") }] : [])];
  const a = await rufeKi(vertragPrompt(rolle), [{ role: "user", content: inhalt }], [VERTRAG_WERKZEUG], { type: "tool", name: VERTRAG_WERKZEUG.name });
  const input = (a?.content || []).find(x => x.type === "tool_use" && x.name === VERTRAG_WERKZEUG.name)?.input;
  if (!input) throw new Error("Die KI konnte den Vertrag nicht prüfen");
  return kiAuswerten(input);
}

export function kiAuswerten(input) {
  const kennwerte = {};
  for (const k of KENNWERTE) {
    const v = input?.kennwerte?.[k.id];
    if (v == null) continue;
    if (k.art === "ja" && typeof v === "boolean") kennwerte[k.id] = v;
    if (k.art === "zahl" && Number.isFinite(Number(v))) kennwerte[k.id] = Number(v);
    if (k.art === "datum" && /^\d{4}-\d{2}-\d{2}$/.test(String(v))) kennwerte[k.id] = String(v);
  }
  const klauseln = (input?.klauseln || []).filter(x => x?.thema && SCHWERE[x.schwere] && x.bewertung).slice(0, 40)
    .map((x, i) => ({ id: `ki-${i}`, schwere: x.schwere, thema: String(x.thema), text: String(x.bewertung), empfehlung: String(x.empfehlung || ""),
      zitat: String(x.zitat || "").slice(0, 240), fundstelle: String(x.fundstelle || ""), quelle: "ki" }));
  const luecken = (input?.leistungsluecken || []).filter(Boolean).slice(0, 30)
    .map((t, i) => ({ id: `luecke-${i}`, schwere: "mittel", thema: "Leistungsumfang", text: String(t), empfehlung: "", quelle: "ki" }));
  return { kennwerte, partner: String(input?.vertragspartner || ""), befunde: [...klauseln, ...luecken] };
}

// Gesamtergebnis: Regeln auf den (ggf. korrigierten) Kennwerten + KI-Klauseln, ohne Doppelungen je Thema-Regel
export function vertragErgebnis({ rolle, kennwerte = {}, haupt = null, kiBefunde = [] }) {
  const regeln = [...vertragRegeln(kennwerte, rolle), ...(rolle === "ag" && haupt ? durchstellenRegeln(kennwerte, haupt) : [])];
  const alle = sortieren([...regeln, ...kiBefunde]);
  return { befunde: alle, anzahl: { hoch: alle.filter(x => x.schwere === "hoch").length, mittel: alle.filter(x => x.schwere === "mittel").length, niedrig: alle.filter(x => x.schwere === "niedrig").length } };
}

// ── KI für Nachträge: Begründung prüfen und schärfen ─────────────────────
export const NACHTRAG_WERKZEUG = {
  name: "nachtrag_pruefen",
  description: "Gibt Befunde zum Nachtrag und eine verbesserte Begründung zurück.",
  input_schema: { type: "object", properties: {
    befunde: { type: "array", items: { type: "object", properties: { thema: { type: "string" }, schwere: { type: "string", enum: ["hoch", "mittel", "niedrig"] }, bewertung: { type: "string" }, empfehlung: { type: "string" } }, required: ["thema", "schwere", "bewertung"] } },
    begruendung: { type: "string", description: "Überarbeitete Begründung für das Nachtragsangebot, sachlich, ohne erfundene Tatsachen; fehlende Angaben als [eckige Klammer]" },
  }, required: ["befunde", "begruendung"] },
};
export async function nachtragKiPruefen({ n, knoten, auftrag, kw, gruendeLabel, rufeKi }) {
  const pos = knoten.filter(k => k.typ === "position").slice(0, 200).map(k => `- ${k.oz} ${k.kurztext}: ${de(k.menge)} ${k.einheit} × ${de(k.ep)} €`).join("\n");
  const lv = auftrag.filter(k => k.typ === "position").slice(0, 400).map(k => `- ${k.oz} ${k.kurztext} (${de(k.menge)} ${k.einheit}, ${de(k.ep)} €)`).join("\n");
  const text = [`Nachtrag ${n.nummer}: ${n.titel}`, `Grund: ${gruendeLabel[n.grund] || n.grund}`, `Angemeldet am: ${n.angemeldet_am || "nicht angemeldet"}`,
    `Vertrag: ${kw.vob === false ? "BGB-Bauvertrag" : "VOB/B"}`, `Begründung bisher:\n${n.begruendung || "(leer)"}`, `Positionen des Nachtrags:\n${pos || "(keine)"}`, `Beauftragtes LV (Auszug):\n${lv}`].join("\n\n");
  const system = "Du prüfst Nachtragsangebote eines Bauunternehmens an den Auftraggeber nach VOB/B 2016 bzw. §§ 650b, 650c BGB. Prüfe dem Grunde nach (Anspruchsgrundlage, Anordnung, Ankündigung, Abgrenzung zum Vertragssoll) und der Höhe nach (Preisbasis, Doppelungen). Melde nur echte Schwachstellen. Erfinde keine Tatsachen; markiere fehlende Angaben in [eckigen Klammern]. Deutsch, sachlich, knapp.";
  const a = await rufeKi(system, [{ role: "user", content: [{ type: "text", text }] }], [NACHTRAG_WERKZEUG], { type: "tool", name: NACHTRAG_WERKZEUG.name });
  const input = (a?.content || []).find(x => x.type === "tool_use" && x.name === NACHTRAG_WERKZEUG.name)?.input;
  if (!input) throw new Error("Die KI konnte den Nachtrag nicht prüfen");
  return {
    befunde: (input.befunde || []).filter(x => x?.thema && SCHWERE[x.schwere] && x.bewertung).slice(0, 20)
      .map((x, i) => ({ id: `ki-${i}`, schwere: x.schwere, thema: String(x.thema), text: String(x.bewertung), empfehlung: String(x.empfehlung || ""), quelle: "ki" })),
    begruendung: String(input.begruendung || "").trim(),
  };
}
