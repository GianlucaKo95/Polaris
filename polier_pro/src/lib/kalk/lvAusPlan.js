// LV aus Plan und Leistungsbeschreibung.
//
// 1. Merkmale: Jedes Profil (Flachdach, Steildach, Parkfläche) hat Merkmale mit
//    festen Auswahlwerten (Aufbau, Abdichtung, Dämmstoff, Oberfläche …). Die
//    Beschreibung in Klartext („Umkehrdach begrünt, Attika Zink“) wird nach
//    Schlüsselwörtern gelesen; „ohne …“ schaltet ab. Nicht genannte Merkmale
//    bekommen den Standardwert und stehen als Annahme in der Liste — nichts wird
//    still geraten.
// 2. Bausteine: Positionen mit Bedingung, Einheit, Mengenquelle (ID einer
//    Planmenge aus dem Plan-Assistenten, eine Frage an den Nutzer oder eine
//    feste Zahl) und herstellerneutralem Kurz- und Langtext.
// 3. LV: Titel und Positionen als LV-Knoten; jede Position trägt in
//    extra.plan ihre Mengenquelle und Plangeometrie für Aufmaß und Abschlag.
//
// Keine Preise: Kalkuliert wird danach mit der Vorkalkulation (Stammdaten,
// eigene Kalkulationen, Einheitspreiskatalog).

import { leererKnoten, rundeMenge } from "./lvBaum.js";
import { GEWERKE_MERKMALE, GEWERKE_BAUSTEINE } from "./lvGewerke.js";

const norm = s => String(s || "").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");

// Zahl mit Einheit in der Nähe eines Schlüsselworts (davor oder danach, ≤ 25 Zeichen,
// ohne Satzzeichen dazwischen). Ergebnis in cm.
const DICKE = wort => t => {
  const re = new RegExp(`(?:${wort.source})[^,;.]{0,25}?(\\d{1,3}(?:[.,]\\d)?)\\s*(cm|mm)\\b|(\\d{1,3}(?:[.,]\\d)?)\\s*(cm|mm)\\b[^,;.]{0,12}?(?:${wort.source})`);
  const m = t.match(re);
  if (!m) return null;
  const v = Number((m[1] || m[3]).replace(",", ".")), e = m[2] || m[4];
  return { wert: e === "mm" ? v / 10 : v, text: m[0].trim() };
};

// ── Merkmale ────────────────────────────────────────────────────────────
// werte: [wert, Bezeichnung, Schlüsselwörter (RegExp auf normalisierten Text)]
// zahl: Merkmal ist eine Zahl (Regex mit Gruppe 1 = Wert, optional Umrechnung)
// standard: Wert oder Funktion(werte, mengen) → Wert
const FLACHDACH = [
  { id: "sanierung", name: "Bestand", werte: [[false, "Neubau"], [true, "Sanierung (Altaufbau abtragen)", /sanier|altaufbau|abtrag|rueckbau|abriss|bestand/]], standard: false },
  { id: "aufbau", name: "Aufbau", werte: [["warmdach", "Warmdach", /warmdach|nicht beluefte/], ["umkehrdach", "Umkehrdach", /umkehrdach|duo-?dach|plusdach/]], standard: "warmdach" },
  { id: "abdichtung", name: "Abdichtung", werte: [
    ["bitumen", "Bitumen, zweilagig", /bitumen|schweissbahn|polymerbitumen|\bpyp|\bpye/],
    ["kunststoff", "Kunststoffbahn (FPO/PVC)", /kunststoff|\bfpo\b|\bpvc\b|\btpo\b|thermoplast/],
    ["epdm", "EPDM-Bahn", /epdm|elastomer|kautschuk/],
    ["fluessig", "Flüssigkunststoff, vollflächig", /fluessig\w* (flaechig|vollflaechig)|vollflaechig\w* fluessig|fluessigkunststoff auf der ganzen|ganz\w* fluessig/],
    ["wu", "keine (WU-Beton bauseits)", /\bwu\b|wu-beton|wu-dach|wasserundurchlaessig|weisse wanne/]], standard: "bitumen" },
  { id: "anschluesse", name: "Anschlüsse", werte: [["bahn", "mit der Dachbahn"], ["fluessig", "Flüssigabdichtung", /fluessigabdicht|fluessigkunststoff|fluessig an|\bfla\b|anschluesse fluessig/]],
    standard: w => (w.abdichtung === "fluessig" || w.abdichtung === "wu" ? "fluessig" : "bahn") },
  { id: "daemmung", name: "Dämmstoff", werte: [["eps", "EPS", /\beps\b|polystyrol(?!.*extrud)/], ["pir", "PIR/PUR", /\bpir\b|\bpur\b|polyurethan/], ["mineralwolle", "Mineralwolle", /mineralwolle|steinwolle|\bmw\b|nichtbrennbar/],
    ["xps", "XPS", /\bxps\b|extrud/], ["keine", "keine Dämmung", /ohne daemm|keine daemm|ungedaemmt/]], standard: w => (w.aufbau === "umkehrdach" ? "xps" : "eps") },
  { id: "dicke", name: "Dämmdicke", zahl: DICKE(/daemm\w*|\bxps\b|\beps\b|\bpir\b|\bpur\b|mineralwolle|steinwolle|umkehrdach/), einheit: "cm", standard: w => (w.aufbau === "umkehrdach" ? 20 : 16) },
  { id: "gefaelle", name: "Gefälle", werte: [[false, "ohne Gefälledämmung"], [true, "Gefälledämmung", /gefaelle/]], standard: false },
  { id: "oberflaeche", name: "Oberfläche", werte: [
    ["frei", "frei bewittert"], ["kies", "Kiesschüttung", /kiesdach|bekiest|kiesschuett|auflast kies|kies auf der flaeche/],
    ["extensiv", "Extensivbegrünung", /extensiv|begruen|gruendach|sedum/], ["intensiv", "Intensivbegrünung", /intensiv|dachgarten/],
    ["platten", "Plattenbelag auf Stelzlagern", /platten|terrasse|stelzlager|begehbar/]],
    standard: w => (w.aufbau === "umkehrdach" ? "kies" : "frei") },
  { id: "randstreifen", name: "Kiesrandstreifen", werte: [[true, "mit Kiesrandstreifen", /kiesrand|randstreifen|kiesstreifen/], [false, "ohne", /ohne (kies)?randstreifen|ohne kiesstreifen/]],
    standard: w => w.oberflaeche === "extensiv" || w.oberflaeche === "intensiv" },
  { id: "rand", name: "Dachrand", werte: [
    ["attika_zink", "Attikaabdeckung Titanzink", /attika\w*.{0,25}zink|zink\w*.{0,15}attika|titanzink/], ["attika_alu", "Attikaabdeckung Aluminium", /attika\w*.{0,25}alu|aluminium/],
    ["attika_kupfer", "Attikaabdeckung Kupfer", /kupfer/], ["dachrandprofil", "Dachrandprofil", /dachrandprofil|randprofil|traufprofil/], ["keiner", "kein Dachrand", /ohne (attika|dachrand)/]],
    standard: (w, m) => (m.attika_aussen ? "attika_zink" : "dachrandprofil") },
  { id: "entwaesserung", name: "Entwässerung", werte: [["gully", "Dachgully", /gull|dachablauf|dacheinlauf/], ["attikaablauf", "Attikaablauf (seitlich)", /attikaabl|attikaentw|seitlich\w* abl|speier/]], standard: "gully" },
  { id: "notueberlauf", name: "Notentwässerung", werte: [[true, "mit Notüberlauf", /notueberl|notablauf|notentw/], [false, "ohne", /ohne not/]], standard: true },
  { id: "lichtkuppel", name: "Lichtkuppeln", werte: [[false, "nur anschließen"], [true, "liefern und einbauen", /lichtkuppel\w* (liefern|neu|einbau|tauschen|erneuern)|neue lichtkuppel|rwa/]], standard: false },
  { id: "absturz", name: "Absturzsicherung", werte: [[false, "nicht enthalten"], ["seil", "Seilsicherungssystem", /seilsystem|seilsicherung|horizontal\w* seil|seil/], [true, "Einzelanschlagpunkte", /absturz|anschlag|sekurant|einzelanschlag/]], standard: false },
];

const STEILDACH = [
  { id: "sanierung", name: "Bestand", werte: [[false, "Neubau"], [true, "Neueindeckung (Altdeckung abbrechen)", /sanier|neueindeck|umdeck|abbruch|altdeckung|bestand|abriss/]], standard: false },
  { id: "deckung", name: "Deckung", werte: [
    ["ziegel", "Tondachziegel", /ziegel(?!.*beton)|tondach|pfanne/], ["betondachstein", "Betondachstein", /betondachstein|dachstein|betonpfanne/],
    ["biber", "Biberschwanz", /biber/], ["schiefer", "Schiefer", /schiefer/], ["blech", "Metall-Stehfalz", /stehfalz|falzblech|blechdach|doppelstehfalz|zinkdach|kupferdach/]], standard: "ziegel" },
  { id: "unterdeckung", name: "Unterdeckung", werte: [[true, "diffusionsoffene Unterdeckbahn", /unterdeck|unterspann/], [false, "ohne", /ohne unterdeck/]], standard: true },
  { id: "daemmung", name: "Dämmung", werte: [["keine", "keine", /ohne daemm/], ["zwischensparren", "Zwischensparren", /zwischensparren/], ["aufsparren", "Aufsparren", /aufsparren/]], standard: "keine" },
  { id: "dicke", name: "Dämmdicke", zahl: DICKE(/daemm\w*|sparren|mineralwolle|\bpir\b|holzfaser/), einheit: "cm", standard: 20 },
  { id: "rinne", name: "Dachrinne", werte: [["zink", "Titanzink", /zink/], ["kupfer", "Kupfer", /kupfer/], ["keine", "ohne Rinne", /ohne rinne/]], standard: "zink" },
  { id: "dachfenster", name: "Dachfenster", werte: [[false, "nur anschließen"], [true, "liefern und einbauen", /dachfenster\w* (liefern|neu|einbau|tauschen)|neue dachfenster|wohnraumfenster/]], standard: false },
  { id: "schneefang", name: "Schneefang", werte: [[false, "nicht enthalten"], [true, "Schneefanggitter", /schneefang/]], standard: false },
];

const PARK = [
  { id: "system", name: "System", werte: [
    ["os8", "OS 8 (starr, befahrbar)", /os\s*8|os-8|epoxid/], ["os11a", "OS 11a (rissüberbrückend, zweischichtig)", /os\s*11\s*a|os-11a/],
    ["os11b", "OS 11b (rissüberbrückend, einschichtig)", /os\s*11\s*b|os-11b|os\s*11(?!\s*a)/], ["os10", "OS 10 (Dichtschicht mit Schutzschicht)", /os\s*10/],
    ["gussasphalt", "Abdichtung + Gussasphalt", /gussasphalt|asphalt/], ["pflaster", "Abdichtung + Pflaster", /pflaster/]], standard: "os11b" },
  { id: "fahrgasse", name: "Fahrgasse", werte: [["gleich", "wie Stellplätze"], ["os11a", "OS 11a", /fahrgass\w*.{0,20}os\s*11\s*a/], ["os11b", "OS 11b", /fahrgass\w*.{0,20}os\s*11\s*b/]], standard: "gleich" },
  { id: "untergrund", name: "Untergrund", werte: [["kugelstrahlen", "Kugelstrahlen", /kugelstrahl|strahl/], ["fraesen", "Fräsen", /fraes/], ["schleifen", "Schleifen", /schleif/]], standard: "kugelstrahlen" },
  { id: "hohlkehle", name: "Wandanschluss", werte: [[true, "Hohlkehle + Sockel", /hohlkehl|sockel/], [false, "ohne", /ohne (hohlkehl|sockel)/]], standard: true },
  { id: "markierung", name: "Markierung", werte: [[true, "Stellplatzmarkierung", /markier/], [false, "ohne", /ohne markier/]], standard: true },
  { id: "nummern", name: "Nummerierung", werte: [[false, "ohne"], [true, "Stellplatznummern", /nummer|beschrift/]], standard: false },
];

export const MERKMALE = { flachdach: FLACHDACH, steildach: STEILDACH, parkflaeche: PARK, ...GEWERKE_MERKMALE };

// Beschreibung lesen. mengen: { id: Menge } (für Standardwerte, z. B. Attika vorhanden)
export function leistungVerstehen(profil, text, mengen = {}) {
  const t = ` ${norm(text)} `;
  const defs = MERKMALE[profil] || [];
  const werte = {}, erkannt = {}, annahmen = [];
  // Treffer zählt nicht, wenn direkt davor „ohne“ steht (außer die Regel selbst meint „ohne“)
  const trifft = re => {
    const g = new RegExp(re.source, "g");
    for (const m of t.matchAll(g)) {
      if (/ohne/.test(re.source) || !/ohne\s+(\w+\s+)?$/.test(t.slice(Math.max(0, m.index - 14), m.index))) return m[0].trim();
    }
    return null;
  };
  for (const d of defs) {
    if (d.zahl) {
      const z = d.zahl(t);
      if (z) { werte[d.id] = z.wert; erkannt[d.id] = z.text; }
      continue;
    }
    // ausdrückliche „ohne …“-Werte haben Vorrang
    const reihenfolge = [...d.werte.filter(([, , re]) => re && /ohne/.test(re.source)), ...d.werte.filter(([, , re]) => re && !/ohne/.test(re.source))];
    for (const [wert, , re] of reihenfolge) {
      const tr = trifft(re);
      if (tr) { werte[d.id] = wert; erkannt[d.id] = tr; break; }
    }
  }
  for (const d of defs) {
    if (d.id in werte) continue;
    werte[d.id] = typeof d.standard === "function" ? d.standard(werte, mengen) : d.standard;
    annahmen.push(d.id);
  }
  // Umkehrdach braucht XPS
  if (werte.aufbau === "umkehrdach" && werte.daemmung !== "xps" && werte.daemmung !== "keine") { werte.daemmung = "xps"; if (!annahmen.includes("daemmung")) annahmen.push("daemmung"); }
  return { werte, erkannt, annahmen };
}

export function merkmalText(profil, id, wert) {
  const d = (MERKMALE[profil] || []).find(x => x.id === id);
  if (!d) return String(wert);
  if (d.zahl) return `${String(wert).replace(".", ",")} ${d.einheit}`;
  return (d.werte.find(w => w[0] === wert) || [wert, String(wert)])[1];
}

// ── Bausteine ───────────────────────────────────────────────────────────
// { titel, wenn(w, m), kurz(w), lang(w), einheit, menge: "planId" | ["planId", …] | { frage, einheit } | Zahl, art?, faktor? }
const MAT_ATTIKA = { attika_zink: "Titanzink, 0,8 mm", attika_alu: "Aluminium, 2,0 mm, pulverbeschichtet", attika_kupfer: "Kupfer, 0,7 mm" };
const ABD = {
  bitumen: ["Bitumenabdichtung zweilagig", "Dachabdichtung zweilagig aus Polymerbitumenbahnen: Unterlage Polymerbitumen-Schweißbahn mit Glasgewebeeinlage, Oberlage Polymerbitumen-Schweißbahn PYE PV 200 S5, beschiefert. Nähte und Stöße überlappt und verschweißt. Ausführung nach Flachdachrichtlinie und DIN 18531."],
  kunststoff: ["Kunststoffdachbahn FPO/PVC", "Dachabdichtung einlagig aus homogener bzw. vliesunterseitig kaschierter Kunststoffdachbahn (FPO oder PVC-P), Dicke mind. 1,5 mm, mechanisch befestigt nach Windsogberechnung. Nähte heißluftverschweißt und geprüft. Ausführung nach Flachdachrichtlinie und DIN 18531."],
  epdm: ["EPDM-Dachbahn", "Dachabdichtung aus EPDM-Elastomerbahn, Dicke mind. 1,3 mm, möglichst in großen Bahnen, verklebt bzw. mechanisch befestigt nach Windsogberechnung. Stöße mit systemgerechtem Fügeband. Ausführung nach Flachdachrichtlinie und DIN 18531."],
  fluessig: ["Flüssigabdichtung vollflächig", "Dachabdichtung aus Flüssigkunststoff mit Vlieseinlage, vollflächig auf vorbereitetem und grundiertem Untergrund, Trockenschichtdicke nach abP, mind. 2,1 mm. Ausführung nach Flachdachrichtlinie und DIN 18531."],
};
const DAEMM = { eps: "EPS 035 DAA dh", pir: "PIR 023 DAA dh, alukaschiert", mineralwolle: "Mineralwolle 040 DAA ds, nichtbrennbar A1", xps: "XPS 035 DUK, für Umkehrdach zugelassen" };

const B_FLACH = [
  { titel: "Baustelleneinrichtung", wenn: () => true, kurz: () => "Baustelleneinrichtung", einheit: "psch", menge: 1,
    lang: () => "Baustelleneinrichtung einrichten, vorhalten und nach Abschluss der Arbeiten räumen, einschließlich Materialtransport auf das Dach, Lagerflächen und Entsorgungscontainer." },
  { titel: "Untergrund und Rückbau", wenn: w => w.sanierung, kurz: () => "Altaufbau abtragen und entsorgen", einheit: "m²", menge: "dach",
    lang: () => "Vorhandenen Dachaufbau (Abdichtung, Dämmung, Dampfsperre, ggf. Kies) bis auf die tragende Unterkonstruktion abtragen, laden, abfahren und nach Abfallarten getrennt fachgerecht entsorgen. Schadstoffverdacht ist vorher anzuzeigen." },
  { titel: "Untergrund und Rückbau", wenn: () => true, kurz: () => "Untergrund vorbereiten", einheit: "m²", menge: "dach",
    lang: () => "Tragenden Untergrund besenrein säubern, lose Teile, Grate und Mörtelreste entfernen, Ebenheit und Trockenheit prüfen. Bedenken sind vor Beginn schriftlich anzuzeigen." },
  { titel: "Untergrund und Rückbau", wenn: w => w.abdichtung !== "wu" && w.abdichtung !== "fluessig", kurz: () => "Voranstrich", einheit: "m²", menge: "dach",
    lang: () => "Bitumen-Voranstrich auf Betonuntergrund, deckend und gleichmäßig aufbringen, vollständig ablüften lassen." },
  { titel: "Dachaufbau", wenn: w => w.aufbau === "warmdach", kurz: () => "Dampfsperre", einheit: "m²", menge: "dach",
    lang: () => "Dampfsperre aus Elastomerbitumen-Schweißbahn mit Alu-Verbundeinlage (sd ≥ 1500 m) vollflächig auf Voranstrich, Stöße verschweißt, an Aufkantungen bis Oberkante Dämmung hochgeführt." },
  { titel: "Dachaufbau", wenn: w => w.aufbau === "warmdach" && w.daemmung !== "keine", kurz: w => `Wärmedämmung ${DAEMM[w.daemmung] || ""}${w.gefaelle ? ", im Gefälle" : `, ${String(w.dicke).replace(".", ",")} cm`}`.replace(" ,", ","), einheit: "m²", menge: "dach",
    lang: w => `Wärmedämmung aus ${DAEMM[w.daemmung] || w.daemmung}${w.gefaelle ? `, als Gefälledämmung nach Verlegeplan, Gefälle mind. 2 %, Mindestdicke ${String(w.dicke).replace(".", ",")} cm` : `, Dicke ${String(w.dicke).replace(".", ",")} cm`}, im Verband dicht gestoßen verlegt, lagesicher befestigt bzw. verklebt.` },
  { titel: "Dachaufbau", wenn: w => w.abdichtung !== "wu", kurz: w => ABD[w.abdichtung][0], einheit: "m²", menge: "dach", lang: w => ABD[w.abdichtung][1] },
  { titel: "Dachaufbau", wenn: w => w.aufbau === "umkehrdach", kurz: w => `Wärmedämmung Umkehrdach ${DAEMM.xps}, ${String(w.dicke).replace(".", ",")} cm`, einheit: "m²", menge: "dach",
    lang: w => `Wärmedämmung aus extrudiertem Polystyrol (${DAEMM.xps}), Dicke ${String(w.dicke).replace(".", ",")} cm, einlagig mit Stufenfalz lose auf der Abdichtung verlegt, dicht gestoßen. Bauaufsichtliche Zulassung für Umkehrdach${w.oberflaeche === "extensiv" || w.oberflaeche === "intensiv" ? " mit Begrünung" : ""}.` },
  { titel: "Dachaufbau", wenn: w => w.aufbau === "umkehrdach", kurz: () => "Wasserableitende Trennlage Umkehrdach", einheit: "m²", menge: "dach",
    lang: () => "Wasserableitende, diffusionsoffene Trennlage für Umkehrdächer lose auf der Dämmung verlegt, Überlappung mind. 30 cm, an Rändern und Durchdringungen hochgeführt." },
  { titel: "Dachaufbau", wenn: (w, m) => w.daemmung !== "keine" && (m.attika_innen > 0) && w.rand !== "dachrandprofil" && w.rand !== "keiner", kurz: () => "Wärmedämmung an Attika und aufgehenden Bauteilen", einheit: "m²", menge: { frage: "Fläche Dämmung an Attiken/aufgehenden Bauteilen", einheit: "m²" },
    lang: () => "Wärmedämmung an Innenseiten von Attiken und aufgehenden Bauteilen, senkrecht, einlagig verklebt, Dicke nach Wärmeschutznachweis." },
  { titel: "Anschlüsse", wenn: (w, m) => m.attika_innen > 0, kurz: w => (w.anschluesse === "fluessig" ? "Flüssigabdichtung Attika und Wandanschlüsse, Abwicklung bis 50 cm" : "Anschluss Attika und aufgehende Bauteile, Abwicklung bis 50 cm"), einheit: "m", menge: "attika_innen",
    lang: w => (w.anschluesse === "fluessig"
      ? "Anschlussabdichtung aus Flüssigkunststoff mit Vlieseinlage an Attiken und aufgehenden Bauteilen, Untergrund vorbereiten und grundieren, Anschlusshöhe mind. 15 cm über Oberfläche Belag, Abwicklung bis 50 cm, oberer Abschluss mechanisch gesichert bzw. unter der Abdeckung."
      : "Anschluss der Dachabdichtung an Attiken und aufgehende Bauteile, zweilagig in Bahnenstreifen, Anschlusshöhe mind. 15 cm über Oberfläche Belag, Abwicklung bis 50 cm, oberer Abschluss mit Klemmschiene oder unter der Abdeckung.") },
  { titel: "Anschlüsse", wenn: (w, m) => m.attika_innen > 0 && w.oberflaeche !== "frei", kurz: () => "Abdeckung Anschluss (UV-Schutzblech)", einheit: "m", menge: "attika_innen",
    lang: () => "Abdeckung des Anschlusses an Attiken und aufgehenden Bauteilen mit UV-Schutzblech aus Verbundblech, Abwicklung bis 40 cm, oben eingehängt bzw. befestigt, unten bis in die Schutzlage geführt." },
  { titel: "Anschlüsse", wenn: w => !!w.absturz, kurz: w => (w.anschluesse === "fluessig" ? "Flüssigabdichtung an Anschlagpunkten" : "Anschluss an Anschlagpunkte"), einheit: "Stk", menge: w => ({ frage: w.absturz === "seil" ? "Anzahl Stützen Seilsystem" : "Anzahl Anschlagpunkte", einheit: "Stk" }),
    lang: w => `Abdichtung der Fußplatten bzw. Stützen von Anschlageinrichtungen ${w.anschluesse === "fluessig" ? "mit Flüssigkunststoff und Vlieseinlage" : "mit Manschette bzw. Bahnenstreifen"}, umlaufend.` },
  { titel: "Anschlüsse", wenn: w => w.anschluesse === "fluessig", kurz: () => "Flüssigabdichtung an Abläufen", einheit: "Stk", menge: w => ({ frage: w.entwaesserung === "attikaablauf" ? "Anzahl Attikaabläufe" : "Anzahl Dachabläufe", einheit: "Stk" }),
    lang: () => "Anschluss der Abläufe an die Abdichtung mit Flüssigkunststoff und Vlieseinlage, Flansch vorbereiten und grundieren, umlaufend." },
  { titel: "Anschlüsse", wenn: (w, m) => m.oeffnungen > 0, kurz: w => (w.anschluesse === "fluessig" ? "Flüssigabdichtung an Lichtkuppel/Ausstieg" : "Anschluss an Lichtkuppel/Ausstieg"), einheit: "m", menge: "oeffnungen_umfang",
    lang: w => `Anschluss der Abdichtung an Aufsetzkränze von Lichtkuppeln, Dachausstiegen und Oberlichtern ${w.anschluesse === "fluessig" ? "aus Flüssigkunststoff mit Vlieseinlage" : "mit Bahnenstreifen zweilagig"}, umlaufend, Anschlusshöhe mind. 15 cm.` },
  { titel: "Anschlüsse", wenn: (w, m) => m.oeffnungen > 0 && w.lichtkuppel, kurz: () => "Lichtkuppel mit Aufsetzkranz liefern und einbauen", einheit: "Stk", menge: "oeffnungen",
    lang: () => "Lichtkuppel, zweischalig, mit gedämmtem Aufsetzkranz (Höhe nach Dachaufbau) liefern, auf der Rohbauöffnung lagesicher befestigen und an die Abdichtung anschließen. Lichte Weite nach Rohbauöffnung." },
  { titel: "Anschlüsse", wenn: (w, m) => m.df_sw > 0, kurz: () => "Rohrdurchführung Entlüftung abdichten", einheit: "Stk", menge: "df_sw",
    lang: w => `Durchdringung (Entlüftungsleitung) durch die Dachfläche ${w.anschluesse === "fluessig" ? "mit Flüssigkunststoff und Vlieseinlage" : "mit systemgerechter Manschette bzw. Flansch"} an die Abdichtung anschließen, Anschlusshöhe mind. 15 cm.` },
  { titel: "Anschlüsse", wenn: (w, m) => m.df_rlt > 0, kurz: () => "Rohrdurchführung Lüftung abdichten", einheit: "Stk", menge: "df_rlt",
    lang: w => `Durchdringung (Lüftungsleitung) durch die Dachfläche ${w.anschluesse === "fluessig" ? "mit Flüssigkunststoff und Vlieseinlage" : "mit systemgerechter Manschette bzw. Flansch"} an die Abdichtung anschließen, einschließlich Regenhaube.` },
  { titel: "Anschlüsse", wenn: (w, m) => m.df_pv > 0, kurz: () => "Kabeldurchführung (Elektro/PV) abdichten", einheit: "Stk", menge: "df_pv",
    lang: () => "Kabeldurchführung als Schwanenhals bzw. Kabeldurchführungshaube liefern, setzen und an die Abdichtung anschließen." },
  { titel: "Dachrand und Klempnerarbeiten", wenn: w => w.rand.startsWith("attika") && w.daemmung !== "keine", kurz: () => "Wärmedämmung auf der Attikakrone", einheit: "m", menge: "attika_mitte",
    lang: () => "Wärmedämmung auf der Attikakrone unter der Unterkonstruktion, Breite nach Attika, Dicke nach Wärmeschutznachweis, verklebt." },
  { titel: "Dachrand und Klempnerarbeiten", wenn: w => w.rand.startsWith("attika"), kurz: () => "Unterkonstruktion Attikaabdeckung", einheit: "m", menge: "attika_mitte",
    lang: () => "Unterkonstruktion für Attikaabdeckung aus Holzwerkstoffplatten (BFU 100, mind. 24 mm) mit Gefälle zur Dachseite, auf der Attika befestigt, Breite nach Attika." },
  { titel: "Dachrand und Klempnerarbeiten", wenn: w => w.rand.startsWith("attika"), kurz: w => `Attikaabdeckung ${MAT_ATTIKA[w.rand]}`, einheit: "m", menge: "attika_aussen",
    lang: w => `Attikaabdeckung aus ${MAT_ATTIKA[w.rand]}, Zuschnitt nach Attikabreite, Tropfkanten beidseitig, mit Haften auf der Unterkonstruktion befestigt, Längenausdehnung berücksichtigt, Stöße mit Schiebenähten bzw. Dehnungsausgleichern.` },
  { titel: "Dachrand und Klempnerarbeiten", wenn: (w, m) => w.rand.startsWith("attika") && m.attika_ecken > 0, kurz: () => "Zulage Ecke Attikaabdeckung", einheit: "Stk", menge: "attika_ecken", art: "zulage",
    lang: () => "Zulage zur Attikaabdeckung für Eckausbildung (Außen- oder Innenecke), werkstattgefertigt bzw. auf der Baustelle gelötet." },
  { titel: "Dachrand und Klempnerarbeiten", wenn: w => w.rand === "attika_zink" || w.rand === "attika_kupfer", kurz: () => "Zulage Dehnungsausgleicher Attikaabdeckung", einheit: "Stk", menge: { frage: "Anzahl Dehnungsausgleicher", einheit: "Stk" }, art: "zulage",
    lang: () => "Zulage zur Attikaabdeckung für Dehnungsausgleicher mit Gummieinlage, Abstand nach Fachregeln (Klempnerfachregeln)." },
  { titel: "Dachrand und Klempnerarbeiten", wenn: w => w.rand === "dachrandprofil", kurz: () => "Dachrandprofil", einheit: "m", menge: "attika_innen",
    lang: () => "Dachrandprofil aus Aluminium, mit Abdichtungsanschluss, auf Unterkonstruktion befestigt, Stöße mit Verbindern, Ecken werkseitig." },
  { titel: "Entwässerung", wenn: w => w.entwaesserung === "gully", kurz: () => "Dachgully DN 100 mit Aufstockelement", einheit: "Stk", menge: w => ({ frage: w.entwaesserung === "attikaablauf" ? "Anzahl Attikaabläufe" : "Anzahl Dachabläufe", einheit: "Stk" }),
    lang: () => "Wärmegedämmter Dachgully DN 100 mit Aufstockelement und Flansch für die Abdichtung, an die bauseitige Grundleitung angeschlossen, mit Laubfangkorb bzw. Kiesfang." },
  { titel: "Entwässerung", wenn: w => w.entwaesserung === "attikaablauf", kurz: () => "Attikaablauf DN 100", einheit: "Stk", menge: { frage: "Anzahl Attikaabläufe", einheit: "Stk" },
    lang: () => "Attikaablauf DN 100 (seitlicher Ablauf) mit Anschlussflansch für die Abdichtung, durch die Attika geführt und an das Fallrohr angeschlossen." },
  { titel: "Entwässerung", wenn: w => w.entwaesserung === "attikaablauf", kurz: w => `Regenfallrohr ${w.rand === "attika_kupfer" ? "Kupfer" : "Titanzink"} DN 100`, einheit: "m", menge: { frage: "Länge Fallrohre", einheit: "m" },
    lang: w => `Regenfallrohr DN 100 aus ${w.rand === "attika_kupfer" ? "Kupfer" : "Titanzink"} mit Rohrschellen, Bögen und Anschluss an Attikaablauf und Standrohr bzw. Grundleitung.` },
  { titel: "Entwässerung", wenn: w => w.notueberlauf, kurz: () => "Notüberlauf DN 100", einheit: "Stk", menge: { frage: "Anzahl Notüberläufe", einheit: "Stk" },
    lang: () => "Notüberlauf DN 100 durch die Attika mit Anschlussflansch, Anstauhöhe nach Entwässerungsberechnung DIN 1986-100, frei auslaufend." },
  { titel: "Oberfläche", wenn: w => w.oberflaeche === "kies", kurz: () => "Schutzvlies", einheit: "m²", menge: "dach",
    lang: () => "Schutzvlies aus Polyester/Polypropylen, mind. 300 g/m², lose verlegt, Überlappung 10 cm." },
  { titel: "Oberfläche", wenn: w => w.oberflaeche === "kies", kurz: () => "Kiesschüttung 16/32, 5 cm", einheit: "m²", menge: "dach",
    lang: () => "Kiesschüttung aus gewaschenem Rundkies 16/32 mm als Auflast, Schichtdicke mind. 5 cm bzw. nach Windsogberechnung, gleichmäßig verteilt." },
  { titel: "Oberfläche", wenn: w => w.oberflaeche === "extensiv" || w.oberflaeche === "intensiv", kurz: () => "Dachfläche säubern", einheit: "m²", menge: "dach",
    lang: () => "Dachfläche vor Aufbringen der Begrünung besenrein säubern." },
  { titel: "Oberfläche", wenn: w => w.oberflaeche === "extensiv" || w.oberflaeche === "intensiv" || w.oberflaeche === "platten", kurz: () => "Schutz- und Speichervlies", einheit: "m²", menge: "dach",
    lang: () => "Schutz- und Speichervlies, ca. 500 g/m², lose verlegt, Überlappung 10 cm, als Schutz der Abdichtung bzw. Trennlage." },
  { titel: "Oberfläche", wenn: (w, m) => (w.oberflaeche === "extensiv" || w.oberflaeche === "intensiv") && m.anschluss_gesamt > 0, kurz: () => "Schutzlage an Rändern hochführen", einheit: "m", menge: "anschluss_gesamt",
    lang: () => "Schutzlage aus Vorposition an Dachrändern, Attiken und Aufsetzkränzen bis Oberkante Begrünungsaufbau hochführen." },
  { titel: "Oberfläche", wenn: w => w.oberflaeche === "extensiv" || w.oberflaeche === "intensiv", kurz: () => "Drän- und Wasserspeicherelement", einheit: "m²", menge: "dach",
    lang: () => "Drän- und Wasserspeicherelement aus Kunststoff, Höhe ca. 25 mm, lose verlegt, Stöße überlappt." },
  { titel: "Oberfläche", wenn: w => w.oberflaeche === "extensiv" || w.oberflaeche === "intensiv", kurz: () => "Filtervlies", einheit: "m²", menge: "dach",
    lang: () => "Filtervlies, ca. 150 g/m², lose auf dem Dränelement verlegt, Überlappung 20 cm, an Rändern hochgeführt." },
  { titel: "Oberfläche", wenn: w => w.randstreifen && (w.oberflaeche === "extensiv" || w.oberflaeche === "intensiv"), kurz: () => "Kiesrandstreifen 16/32", einheit: "m", menge: ["rand_mitte"],
    lang: w => `Kiesrandstreifen aus Rundkies 16/32 mm entlang Attika und aufgehenden Bauteilen, Breite ca. ${w._rs ? String(w._rs).replace(".", ",") : "50"} cm, Höhe nach Substrat.` },
  { titel: "Oberfläche", wenn: w => w.randstreifen && (w.oberflaeche === "extensiv" || w.oberflaeche === "intensiv"), kurz: () => "Kiesleiste", einheit: "m", menge: "randgrenze",
    lang: () => "Kiesleiste als L-Profil aus Aluminium, gelocht, zur Trennung von Kiesrandstreifen und Vegetationsfläche, lose verlegt." },
  { titel: "Oberfläche", wenn: w => w.oberflaeche === "extensiv", kurz: () => "Extensivsubstrat, 10 cm", einheit: "m²", menge: ["feld", "dach"],
    lang: () => "Extensivsubstrat nach FLL-Dachbegrünungsrichtlinie, Schichtdicke im verdichteten Zustand ca. 10 cm, liefern und gleichmäßig aufbringen." },
  { titel: "Oberfläche", wenn: w => w.oberflaeche === "intensiv", kurz: () => "Intensivsubstrat, 25 cm", einheit: "m²", menge: ["feld", "dach"],
    lang: () => "Intensivsubstrat nach FLL-Dachbegrünungsrichtlinie, Schichtdicke im verdichteten Zustand ca. 25 cm, liefern und gleichmäßig aufbringen." },
  { titel: "Oberfläche", wenn: w => w.oberflaeche === "extensiv", kurz: () => "Ansaat Sedumsprossen", einheit: "m²", menge: ["feld", "dach"],
    lang: () => "Extensivbegrünung durch Ansaat von Sedumsprossen und Saatgutmischung, gleichmäßig ausbringen und angießen." },
  { titel: "Oberfläche", wenn: w => w.oberflaeche === "extensiv" || w.oberflaeche === "intensiv", kurz: () => "Fertigstellungspflege", einheit: "m²", menge: ["feld", "dach"],
    lang: () => "Fertigstellungspflege bis zur Abnahmereife nach FLL (Deckungsgrad), einschließlich Wässern und Nachsaat." },
  { titel: "Oberfläche", wenn: w => w.oberflaeche === "extensiv" || w.oberflaeche === "intensiv", kurz: () => "Entwicklungspflege, 1 Jahr", einheit: "m²", menge: ["feld", "dach"],
    lang: () => "Entwicklungspflege für ein Jahr nach Abnahme: Wässern bei Bedarf, Düngen, Entfernen von Fremdaufwuchs, Kontrolle der Abläufe, mind. 2 Pflegegänge." },
  { titel: "Oberfläche", wenn: w => w.oberflaeche === "extensiv" || w.oberflaeche === "intensiv", kurz: () => "Kontrollschacht über Abläufen", einheit: "Stk", menge: w => ({ frage: w.entwaesserung === "attikaablauf" ? "Anzahl Attikaabläufe" : "Anzahl Dachabläufe", einheit: "Stk" }),
    lang: () => "Kontrollschacht aus Kunststoff mit Deckel über Dachabläufen, Höhe nach Aufbau, mit Kiesumrandung." },
  { titel: "Oberfläche", wenn: w => w.oberflaeche === "platten", kurz: () => "Plattenbelag auf Stelzlagern", einheit: "m²", menge: "dach",
    lang: () => "Plattenbelag aus Betonwerkstein- bzw. Keramikplatten (Format nach Wahl des AG) auf höhenverstellbaren Stelzlagern, Fugenbreite ca. 4 mm, Ränder geschnitten." },
  { titel: "Absturzsicherung", wenn: w => w.absturz === "seil", kurz: () => "Seilsicherungssystem, horizontal", einheit: "m", menge: ["seil_2m"],
    lang: () => "Horizontales Seilsicherungssystem nach DIN EN 795 Typ C aus Edelstahlseil mit End-, Zwischen- und Kurvenstützen, Spannelement, Kraftbegrenzer und Seilgleitern, auf der Tragkonstruktion befestigt, mit Dokumentation und Kennzeichnung." },
  { titel: "Absturzsicherung", wenn: w => w.absturz === true, kurz: () => "Anschlageinrichtung (Einzelanschlagpunkt)", einheit: "Stk", menge: { frage: "Anzahl Anschlagpunkte", einheit: "Stk" },
    lang: () => "Anschlageinrichtung als Einzelanschlagpunkt nach DIN EN 795, auf der Tragkonstruktion befestigt und in die Abdichtung eingebunden, mit Dokumentation und Kennzeichnung." },
  { titel: "Stundenlohnarbeiten", wenn: () => true, kurz: () => "Stundenlohn Facharbeiter", einheit: "h", menge: 10, art: "bedarf",
    lang: () => "Stundenlohnarbeiten nur auf besondere Anordnung der Bauleitung, Facharbeiter, einschließlich Werkzeug und Kleingerät." },
  { titel: "Stundenlohnarbeiten", wenn: () => true, kurz: () => "Stundenlohn Helfer", einheit: "h", menge: 10, art: "bedarf",
    lang: () => "Stundenlohnarbeiten nur auf besondere Anordnung der Bauleitung, Helfer." },
];

const DECK = { ziegel: "Tondachziegel", betondachstein: "Betondachsteine", biber: "Biberschwanzziegel", schiefer: "Naturschiefer (Deutsche Deckung)", blech: "Doppelstehfalz aus Titanzink" };
const B_STEIL = [
  { titel: "Baustelleneinrichtung", wenn: () => true, kurz: () => "Baustelleneinrichtung", einheit: "psch", menge: 1, lang: () => "Baustelleneinrichtung einrichten, vorhalten und räumen, einschließlich Materialtransport und Entsorgungscontainer." },
  { titel: "Rückbau", wenn: w => w.sanierung, kurz: () => "Altdeckung abbrechen und entsorgen", einheit: "m²", menge: "dach",
    lang: () => "Vorhandene Dacheindeckung einschließlich Lattung, Konterlattung und Unterdeckung abbrechen, laden, abfahren und fachgerecht entsorgen. Schadstoffverdacht (z. B. Asbest) ist vorher anzuzeigen." },
  { titel: "Dämmung", wenn: w => w.daemmung === "zwischensparren", kurz: w => `Zwischensparrendämmung, ${String(w.dicke).replace(".", ",")} cm`, einheit: "m²", menge: "dach",
    lang: w => `Zwischensparrendämmung aus Mineralwolle WLS 035, Dicke ${String(w.dicke).replace(".", ",")} cm, klemmend und fugenlos zwischen den Sparren eingebaut.` },
  { titel: "Dämmung", wenn: w => w.daemmung === "zwischensparren", kurz: () => "Dampfbremse", einheit: "m²", menge: "dach",
    lang: () => "Feuchtevariable Dampfbremse raumseitig, Stöße und Anschlüsse luftdicht verklebt nach DIN 4108-7." },
  { titel: "Dämmung", wenn: w => w.daemmung === "aufsparren", kurz: w => `Aufsparrendämmung PIR, ${String(w.dicke).replace(".", ",")} cm`, einheit: "m²", menge: "dach",
    lang: w => `Aufsparrendämmsystem aus PIR mit kaschierter Oberseite als Unterdeckung, Dicke ${String(w.dicke).replace(".", ",")} cm, mit Systemschrauben durch die Konterlattung befestigt, einschließlich Dampfsperre auf Schalung.` },
  { titel: "Eindeckung", wenn: w => w.unterdeckung && w.daemmung !== "aufsparren", kurz: () => "Unterdeckbahn diffusionsoffen", einheit: "m²", menge: "dach",
    lang: () => "Diffusionsoffene Unterdeckbahn (sd ≤ 0,2 m) auf den Sparren bzw. der Schalung, Überdeckungen verklebt, regensicher an Traufe, Ortgang und Durchdringungen." },
  { titel: "Eindeckung", wenn: w => w.deckung !== "blech", kurz: () => "Konterlattung", einheit: "m²", menge: "dach", lang: () => "Konterlattung 30/50 mm, Sortierklasse S10, imprägniert, auf den Sparren befestigt." },
  { titel: "Eindeckung", wenn: w => w.deckung !== "blech" && w.deckung !== "schiefer", kurz: () => "Traglattung", einheit: "m²", menge: "dach", lang: () => "Traglattung 30/50 mm, Sortierklasse S10, Lattweite nach Deckmaterial und Dachneigung." },
  { titel: "Eindeckung", wenn: w => w.deckung === "schiefer" || w.deckung === "blech", kurz: () => "Vollschalung", einheit: "m²", menge: "dach", lang: () => "Vollschalung aus Nadelholzbrettern 24 mm, gespundet, auf Konterlattung bzw. Sparren." },
  { titel: "Eindeckung", wenn: () => true, kurz: w => `Dacheindeckung ${DECK[w.deckung]}`, einheit: "m²", menge: "dach",
    lang: w => `Dacheindeckung mit ${DECK[w.deckung]} nach Herstellervorgaben und Fachregeln des Dachdeckerhandwerks, Klammerung nach Windsogberechnung, Farbe nach Bemusterung.` },
  { titel: "Eindeckung", wenn: (w, m) => m.first > 0 || m.first_grat > 0, kurz: () => "Firstausbildung trocken", einheit: "m", menge: ["first"],
    lang: () => "Firstausbildung als Trockenfirst mit Firstrolle bzw. -band, Firstlattenhalter und Formteilen (First, Anfang, Ende), belüftet." },
  { titel: "Eindeckung", wenn: (w, m) => m.grat > 0, kurz: () => "Gratausbildung trocken", einheit: "m", menge: "grat", lang: () => "Gratausbildung trocken mit Gratrolle bzw. -band, Gratlattenhalter und Formteilen, einschließlich Walmkappe." },
  { titel: "Eindeckung", wenn: (w, m) => m.kehle > 0, kurz: () => "Kehle mit Kehlblech", einheit: "m", menge: "kehle", lang: () => "Kehlausbildung als Metallkehle aus Titanzink auf Kehlschalung, Deckmaterial eingeschnitten, einschließlich Kehlschalung." },
  { titel: "Eindeckung", wenn: (w, m) => m.ortgang > 0, kurz: () => "Ortgangausbildung", einheit: "m", menge: "ortgang", lang: w => (w.deckung === "blech" ? "Ortgangausbildung mit Ortgangprofil aus dem Deckmaterial." : "Ortgangausbildung mit Ortgangziegeln bzw. -steinen links und rechts, einschließlich Befestigung.") },
  { titel: "Eindeckung", wenn: (w, m) => m.traufe > 0, kurz: () => "Traufausbildung mit Lüftungs- und Vogelschutz", einheit: "m", menge: "traufe", lang: () => "Traufausbildung mit Traufbohle bzw. Traufblech, Lüftungsgitter und Vogelschutz, Unterdeckung in die Rinne geführt." },
  { titel: "Klempnerarbeiten", wenn: (w, m) => w.rinne !== "keine" && m.traufe > 0, kurz: w => `Dachrinne halbrund, ${w.rinne === "kupfer" ? "Kupfer" : "Titanzink"}`, einheit: "m", menge: "traufe",
    lang: w => `Hängedachrinne halbrund aus ${w.rinne === "kupfer" ? "Kupfer" : "Titanzink"}, Größe nach Entwässerungsberechnung, mit Rinnenhaltern im Abstand ≤ 90 cm, Gefälle zum Ablauf, einschließlich Rinnenböden und Stutzen.` },
  { titel: "Klempnerarbeiten", wenn: w => w.rinne !== "keine", kurz: w => `Fallrohr ${w.rinne === "kupfer" ? "Kupfer" : "Titanzink"} DN 100`, einheit: "m", menge: { frage: "Länge Fallrohre", einheit: "m" },
    lang: w => `Regenfallrohr DN 100 aus ${w.rinne === "kupfer" ? "Kupfer" : "Titanzink"} mit Rohrschellen, Bögen und Anschluss an das Standrohr bzw. die Grundleitung.` },
  { titel: "Einbauteile", wenn: (w, m) => m.oeffnungen > 0 && w.dachfenster, kurz: () => "Dachfenster liefern und einbauen", einheit: "Stk", menge: "oeffnungen",
    lang: () => "Wohndachfenster (Größe nach Plan) einschließlich Eindeckrahmen, Dämm- und Anschlussset liefern und einbauen, luftdicht und regensicher angeschlossen." },
  { titel: "Einbauteile", wenn: (w, m) => m.oeffnungen > 0 && !w.dachfenster, kurz: () => "Anschluss an Dachfenster/Gauben", einheit: "Stk", menge: "oeffnungen", lang: () => "Anschluss der Eindeckung und Unterdeckung an bauseitige Dachfenster bzw. Gauben, regensicher." },
  { titel: "Einbauteile", wenn: w => w.schneefang, kurz: () => "Schneefanggitter", einheit: "m", menge: "traufe", lang: () => "Schneefanggitter mit Stützen, auf die Deckung abgestimmt, nach Schneelastzone befestigt." },
  { titel: "Stundenlohnarbeiten", wenn: () => true, kurz: () => "Stundenlohn Facharbeiter", einheit: "h", menge: 10, art: "bedarf", lang: () => "Stundenlohnarbeiten nur auf besondere Anordnung der Bauleitung, Facharbeiter." },
  { titel: "Stundenlohnarbeiten", wenn: () => true, kurz: () => "Stundenlohn Helfer", einheit: "h", menge: 10, art: "bedarf", lang: () => "Stundenlohnarbeiten nur auf besondere Anordnung der Bauleitung, Helfer." },
];

const OS = {
  os8: ["Oberflächenschutzsystem OS 8", "Oberflächenschutzsystem OS 8 (starr, befahrbar) auf Epoxidharzbasis nach DIN EN 1504-2 / RL-SIB: Grundierung, Verlaufbeschichtung, abgestreut, Kopfversiegelung, Farbe nach Wahl des AG."],
  os11a: ["Oberflächenschutzsystem OS 11a", "Oberflächenschutzsystem OS 11a (rissüberbrückend, befahrbar, zweischichtig) nach DIN EN 1504-2 / RL-SIB: Grundierung, elastische Schwimmschicht, Verschleißschicht abgestreut, Deckversiegelung."],
  os11b: ["Oberflächenschutzsystem OS 11b", "Oberflächenschutzsystem OS 11b (rissüberbrückend, befahrbar, einschichtig) nach DIN EN 1504-2 / RL-SIB: Grundierung, elastische Verschleißschicht abgestreut, Deckversiegelung."],
  os10: ["Oberflächenschutzsystem OS 10", "Oberflächenschutzsystem OS 10: Dichtungsschicht als Abdichtung mit Schutz- und Verschleißschicht, befahrbar."],
};
const B_PARK = [
  { titel: "Baustelleneinrichtung", wenn: () => true, kurz: () => "Baustelleneinrichtung", einheit: "psch", menge: 1, lang: () => "Baustelleneinrichtung einrichten, vorhalten und räumen, einschließlich Absperrung der Arbeitsbereiche und Verkehrsführung." },
  { titel: "Untergrund", wenn: w => w.untergrund === "kugelstrahlen", kurz: () => "Untergrund kugelstrahlen", einheit: "m²", menge: "flaeche", lang: () => "Betonuntergrund kugelstrahlen bis zur Entfernung der Zementschlämme und loser Bestandteile, Abtrag absaugen und entsorgen, Haftzugfestigkeit ≥ 1,5 N/mm² prüfen." },
  { titel: "Untergrund", wenn: w => w.untergrund === "fraesen", kurz: () => "Untergrund fräsen", einheit: "m²", menge: "flaeche", lang: () => "Betonuntergrund fräsen, Abtrag aufnehmen und entsorgen, anschließend absaugen." },
  { titel: "Untergrund", wenn: w => w.untergrund === "schleifen", kurz: () => "Untergrund schleifen", einheit: "m²", menge: "flaeche", lang: () => "Betonuntergrund schleifen und absaugen." },
  { titel: "Untergrund", wenn: () => true, kurz: () => "Ausbrüche und Fehlstellen reprofilieren", einheit: "m²", menge: { frage: "Fläche Reprofilierung", einheit: "m²" }, art: "bedarf", lang: () => "Ausbrüche und Fehlstellen mit PCC-Mörtel reprofilieren, Schichtdicke bis 2 cm." },
  { titel: "Beschichtung", wenn: w => w.system.startsWith("os") && (w.fahrgasse === "gleich"), kurz: w => OS[w.system][0], einheit: "m²", menge: "flaeche", lang: w => OS[w.system][1] },
  { titel: "Beschichtung", wenn: w => w.system.startsWith("os") && w.fahrgasse !== "gleich", kurz: w => `${OS[w.system][0]}, Stellplätze`, einheit: "m²", menge: ["stellplatzflaeche", "flaeche"], lang: w => OS[w.system][1] },
  { titel: "Beschichtung", wenn: w => w.system.startsWith("os") && w.fahrgasse !== "gleich", kurz: w => `${OS[w.fahrgasse][0]}, Fahrgassen`, einheit: "m²", menge: ["fahrgasse"], lang: w => OS[w.fahrgasse][1] },
  { titel: "Abdichtung und Belag", wenn: w => w.system === "gussasphalt" || w.system === "pflaster", kurz: () => "Abdichtung Bitumenschweißbahn einlagig", einheit: "m²", menge: "flaeche", lang: () => "Grundierung und Abdichtung aus Polymerbitumen-Schweißbahn einlagig, vollflächig verschweißt, nach DIN 18532 für befahrene Flächen." },
  { titel: "Abdichtung und Belag", wenn: w => w.system === "gussasphalt", kurz: () => "Gussasphalt-Schutzschicht und Deckschicht", einheit: "m²", menge: "flaeche", lang: () => "Gussasphalt als Schutzschicht 35 mm und Deckschicht 35 mm, abgestreut, nach ZTV-ING." },
  { titel: "Abdichtung und Belag", wenn: w => w.system === "pflaster", kurz: () => "Pflasterbelag in Splittbett", einheit: "m²", menge: "flaeche", lang: () => "Drainfähige Bettung und Betonsteinpflaster, Format nach Wahl des AG, Fugen mit Fugensand." },
  { titel: "Anschlüsse", wenn: w => w.hohlkehle, kurz: () => "Hohlkehle und Sockelbeschichtung", einheit: "m", menge: "rand", lang: () => "Hohlkehle aus Epoxidharzmörtel an Wänden und Stützen, Sockelbeschichtung bis 15 cm Höhe systemgleich." },
  { titel: "Anschlüsse", wenn: (w, m) => m.ablaeufe > 0, kurz: () => "Bodenablauf an Beschichtung anschließen", einheit: "Stk", menge: "ablaeufe", lang: () => "Vorhandenen Bodenablauf freilegen, reinigen und an das Beschichtungssystem anschließen." },
  { titel: "Anschlüsse", wenn: () => true, kurz: () => "Fugenausbildung", einheit: "m", menge: { frage: "Länge Bewegungsfugen", einheit: "m" }, lang: () => "Bewegungsfugen ausbilden: Flanken vorbereiten, Hinterfüllprofil, elastische Fugenmasse bzw. Fugenprofil befahrbar." },
  { titel: "Markierung", wenn: (w, m) => w.markierung && m.markierung > 0, kurz: () => "Stellplatzmarkierung, 12 cm", einheit: "m", menge: "markierung", lang: () => "Stellplatzmarkierung, Linienbreite 12 cm, mit systemverträglicher Markierungsbeschichtung, Farbe weiß." },
  { titel: "Markierung", wenn: (w, m) => w.nummern && m.stellplaetze > 0, kurz: () => "Stellplatznummer", einheit: "Stk", menge: "stellplaetze", lang: () => "Stellplatznummerierung mit Schablone, Schrifthöhe 40 cm." },
  { titel: "Stundenlohnarbeiten", wenn: () => true, kurz: () => "Stundenlohn Facharbeiter", einheit: "h", menge: 10, art: "bedarf", lang: () => "Stundenlohnarbeiten nur auf besondere Anordnung der Bauleitung, Facharbeiter." },
  { titel: "Stundenlohnarbeiten", wenn: () => true, kurz: () => "Stundenlohn Helfer", einheit: "h", menge: 10, art: "bedarf", lang: () => "Stundenlohnarbeiten nur auf besondere Anordnung der Bauleitung, Helfer." },
];

// Ein Profil kann statt einer Liste eine Funktion (werte, mengenZahl, mengen) → Liste haben,
// wenn die Positionen von den Mengen abhängen (Rohbau: je Wanddicke eine Position).
export const BAUSTEINE = { flachdach: B_FLACH, steildach: B_STEIL, parkflaeche: B_PARK, ...GEWERKE_BAUSTEINE };

// ── LV erzeugen ─────────────────────────────────────────────────────────
// mengen: [{ id, menge, bezug, name }] aus dem Plan-Assistenten
// antworten: { "Frage": Zahl } — Antworten auf offene Mengenfragen
export function lvErzeugen(profil, werte, mengen = [], { antworten = {}, randstreifen, titelNrStart = 0, sortStart = 0 } = {}) {
  const nachId = Object.fromEntries(mengen.map(m => [m.id, m]));
  const zahl = Object.fromEntries(mengen.map(m => [m.id, m.menge]));
  const w = { ...werte, _rs: randstreifen };
  const knoten = [], fragen = [], titelId = new Map();
  let tNr = titelNrStart;
  const posNr = new Map();
  const liste = typeof BAUSTEINE[profil] === "function" ? BAUSTEINE[profil](w, zahl, mengen) : BAUSTEINE[profil] || [];
  for (const b of liste) {
    if (!b.wenn(w, zahl)) continue;
    let menge = 0, quelle = null, plan = null;
    const spec = typeof b.menge === "function" ? b.menge(w, zahl) : b.menge;
    if (typeof spec === "number") { menge = spec; quelle = typeof b.menge === "function" ? "berechnet" : "fest"; }
    else if (typeof spec === "string" || Array.isArray(spec)) {
      const id = [spec].flat().find(i => nachId[i]?.menge > 0);
      if (id) { menge = nachId[id].menge; quelle = nachId[id].name; plan = { mengeId: id, bezug: nachId[id].bezug }; }
      else { quelle = "fehlt im Plan"; fragen.push({ frage: `Menge für „${b.kurz(w)}“`, einheit: b.einheit }); }
    } else if (spec?.frage) {
      const a = Number(antworten[spec.frage]);
      if (a > 0) { menge = a; quelle = "Angabe"; }
      else { quelle = "offen"; if (!fragen.some(f => f.frage === spec.frage)) fragen.push({ frage: spec.frage, einheit: spec.einheit }); }
    }
    if (!titelId.has(b.titel)) {
      tNr++;
      const t = leererKnoten("titel", { kurztext: b.titel, oz: String(tNr).padStart(2, "0"), sort: sortStart + (tNr - titelNrStart) * 1024 });
      titelId.set(b.titel, t.id); knoten.push(t); posNr.set(t.id, 0);
    }
    const parent = titelId.get(b.titel), n = posNr.get(parent) + 1;
    posNr.set(parent, n);
    const tOz = knoten.find(k => k.id === parent).oz;
    knoten.push(leererKnoten("position", {
      parent_id: parent, sort: n * 1024, oz: `${tOz}.${String(n * 10).padStart(4, "0")}`, art: b.art || "normal",
      kurztext: b.kurz(w), langtext: b.lang(w), einheit: b.einheit, menge: rundeMenge(menge),
      extra: { ausPlan: { profil, quelle, ...(plan ? { mengeId: plan.mengeId } : {}) }, ...(plan ? { plan: { bezug: plan.bezug } } : {}) },
    }));
  }
  return { knoten, fragen, positionen: knoten.filter(k => k.typ === "position").length };
}
