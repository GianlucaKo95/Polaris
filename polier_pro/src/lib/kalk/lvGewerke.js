// LV aus Modell: Merkmale und Bausteine für Rohbau, Ausbau und Fassade.
// Gleiches Schema wie lib/kalk/lvAusPlan.js (dort registriert), Mengen aus
// lib/modellMengen.js. Texte herstellerneutral, keine Preise.

const z = v => String(v).replace(".", ",");
const DICKE = (wort, einheit = "cm") => t => {
  const re = new RegExp(`(?:${wort.source})[^,;.]{0,25}?(\\d{1,3}(?:[.,]\\d)?)\\s*(cm|mm)\\b|(\\d{1,3}(?:[.,]\\d)?)\\s*(cm|mm)\\b[^,;.]{0,12}?(?:${wort.source})`);
  const m = t.match(re);
  if (!m) return null;
  const v = Number((m[1] || m[3]).replace(",", ".")), e = m[2] || m[4];
  return { wert: einheit === "cm" && e === "mm" ? v / 10 : v, text: m[0].trim() };
};
const KG = t => { const m = t.match(/(\d{2,3})\s*kg\s*\/\s*m/); return m ? { wert: Number(m[1]), text: m[0] } : null; };

// ── Rohbau ──────────────────────────────────────────────────────────────
const ROHBAU = [
  { id: "beton", name: "Betongüte", werte: [["C20/25", "C20/25", /c\s?20\s?\/\s?25/], ["C25/30", "C25/30", /c\s?25\s?\/\s?30/], ["C30/37", "C30/37", /c\s?30\s?\/\s?37/], ["C35/45", "C35/45", /c\s?35\s?\/\s?45/]], standard: "C25/30" },
  { id: "bewehrung", name: "Bewehrung", zahl: KG, einheit: "kg/m³", standard: 100 },
  { id: "sichtbeton", name: "Sichtbeton", werte: [[false, "nein"], [true, "Sichtbeton SB2", /sichtbeton/]], standard: false },
  { id: "erdarbeiten", name: "Erdarbeiten", werte: [[false, "nicht enthalten"], [true, "Aushub und Verfüllung", /aushub|erdarbeit|baugrube|verfuell/]], standard: false },
  { id: "sauberkeit", name: "Sauberkeitsschicht", werte: [[true, "C12/15, 5 cm"], [false, "ohne", /ohne sauberkeit/]], standard: true },
  { id: "perimeter", name: "Dämmung unter Bodenplatte", werte: [[false, "ohne"], [true, "XPS lastabtragend", /perimeter|unter der bodenplatte|xps unter|lastabtragend/]], standard: false },
  { id: "perimeter_dicke", name: "Dicke Dämmung unten", zahl: DICKE(/perimeter\w*|xps|lastabtragend/), einheit: "cm", standard: 16 },
  { id: "treppen", name: "Treppen", werte: [["fertigteil", "Fertigteiltreppe", /fertigteiltreppe|ft-treppe|fertigteil/], ["ortbeton", "Ortbetontreppe", /ortbetontreppe|treppe\w* ortbeton/]], standard: "fertigteil" },
];

const sb = w => (w.sichtbeton ? " Sichtbetonklasse SB2 nach DBV-Merkblatt, Schalhautklasse SHK 2, Ankerlöcher nach Plan." : "");
function bausteineRohbau(w, zahl, mengen) {
  const b = [
    { titel: "Baustelleneinrichtung", wenn: () => true, kurz: () => "Baustelleneinrichtung", einheit: "psch", menge: 1,
      lang: () => "Baustelleneinrichtung einschließlich Kran, Unterkünften, Strom- und Wasserversorgung einrichten, vorhalten und räumen." },
    { titel: "Erdarbeiten", wenn: v => v.erdarbeiten, kurz: () => "Baugrubenaushub, Boden laden und abfahren", einheit: "m³", menge: { frage: "Aushub Baugrube", einheit: "m³" },
      lang: () => "Boden der Baugrube profilgerecht lösen, laden und abfahren, Bodenklasse nach Baugrundgutachten, Entsorgung bzw. Verwertung nach Nachweis." },
    { titel: "Erdarbeiten", wenn: v => v.erdarbeiten, kurz: () => "Arbeitsraum verfüllen und verdichten", einheit: "m³", menge: { frage: "Verfüllung Arbeitsraum", einheit: "m³" },
      lang: () => "Arbeitsraum lagenweise mit geeignetem Boden verfüllen und verdichten, Verdichtungsgrad nach Gutachten." },
    { titel: "Gründung", wenn: v => v.sauberkeit, kurz: () => "Sauberkeitsschicht C12/15, d = 5 cm", einheit: "m²", menge: "bodenplatte_flaeche",
      lang: () => "Sauberkeitsschicht aus Beton C12/15, Dicke 5 cm, eben abgezogen, unter Bodenplatte und Fundamenten." },
    { titel: "Gründung", wenn: v => v.perimeter, kurz: v => `Wärmedämmung unter Bodenplatte, XPS, ${z(v.perimeter_dicke)} cm`, einheit: "m²", menge: "bodenplatte_flaeche",
      lang: v => `Lastabtragende Wärmedämmung aus XPS unter der Bodenplatte, Dicke ${z(v.perimeter_dicke)} cm, mit Zulassung für lastabtragende Anwendung, dicht gestoßen, mit PE-Folie als Trennlage.` },
    { titel: "Gründung", wenn: (v, m) => m.fundament_volumen > 0, kurz: v => `Fundamente Stahlbeton ${v.beton}`, einheit: "m³", menge: "fundament_volumen",
      lang: v => `Einzel- und Streifenfundamente aus Stahlbeton ${v.beton}, Expositionsklasse nach Statik, einschließlich Schalung soweit erforderlich, ohne Bewehrung.` },
    { titel: "Gründung", wenn: () => true, kurz: v => `Bodenplatte Stahlbeton ${v.beton}`, einheit: "m³", menge: "bodenplatte_volumen",
      lang: v => `Bodenplatte aus Stahlbeton ${v.beton}, Expositionsklasse nach Statik, Oberfläche maschinell abgezogen, ohne Bewehrung.` },
    { titel: "Gründung", wenn: () => true, kurz: () => "Randschalung Bodenplatte", einheit: "m", menge: "bodenplatte_rand",
      lang: () => "Randschalung der Bodenplatte, Höhe nach Plattendicke, einschließlich Vorhalten und Ausschalen." },
  ];
  for (const m of mengen.filter(x => x.meta?.art === "betonwand")) {
    const d = m.meta.dicke ? `, d = ${z(m.meta.dicke)} cm` : "";
    b.push({ titel: "Wände", wenn: () => true, kurz: v => `Stahlbetonwand ${v.beton}${d}`, einheit: "m³", menge: m.id,
      lang: v => `Wände aus Stahlbeton ${v.beton}${d}, Expositionsklasse nach Statik, ohne Schalung und Bewehrung.${sb(v)}` });
    b.push({ titel: "Wände", wenn: () => true, kurz: () => `Wandschalung${d}`, einheit: "m²", menge: `wand_beton_${m.meta.gruppe}_schalung`,
      lang: v => `Schalung für Stahlbetonwände${d}, beidseitig, einschließlich Abstellungen und Aussparungen bis 0,5 m².${sb(v)}` });
  }
  for (const m of mengen.filter(x => x.meta?.art === "mauerwerk")) {
    const d = m.meta.dicke ? `, d = ${z(m.meta.dicke)} cm` : "";
    b.push({ titel: "Wände", wenn: () => true, kurz: () => `Mauerwerk${m.meta.material ? ` ${m.meta.material}` : ""}${d}`, einheit: "m²", menge: m.id,
      lang: () => `Mauerwerk aus ${m.meta.material || "Mauersteinen nach Wahl des Planers"}${d}, Festigkeitsklasse und Mörtel nach Statik, in Dünnbett- bzw. Normalmörtel, Öffnungen über 2,5 m² übermessen nach VOB/C DIN 18330.` });
  }
  b.push(
    { titel: "Wände", wenn: (v, m) => m.stuerze > 0, kurz: () => "Fertigteilsturz", einheit: "Stk", menge: "stuerze",
      lang: () => "Sturz als Fertigteil (Flach- oder Kompaktsturz) passend zur Wanddicke, Auflagerlänge nach Zulassung, liefern und versetzen." },
    { titel: "Stützen und Unterzüge", wenn: (v, m) => m.stuetzen_volumen > 0, kurz: v => `Stützen Stahlbeton ${v.beton}`, einheit: "m³", menge: "stuetzen_volumen",
      lang: v => `Stützen aus Stahlbeton ${v.beton}, Querschnitt nach Plan, ohne Schalung und Bewehrung.${sb(v)}` },
    { titel: "Stützen und Unterzüge", wenn: (v, m) => m.stuetzen_schalung > 0, kurz: () => "Stützenschalung", einheit: "m²", menge: "stuetzen_schalung",
      lang: v => `Schalung für Stahlbetonstützen, Kanten gefast.${sb(v)}` },
    { titel: "Stützen und Unterzüge", wenn: (v, m) => m.traeger_volumen > 0, kurz: v => `Unterzüge Stahlbeton ${v.beton}`, einheit: "m³", menge: "traeger_volumen",
      lang: v => `Unterzüge und Überzüge aus Stahlbeton ${v.beton}, ohne Schalung und Bewehrung.${sb(v)}` },
    { titel: "Stützen und Unterzüge", wenn: (v, m) => m.traeger_schalung > 0, kurz: () => "Unterzugschalung", einheit: "m²", menge: "traeger_schalung",
      lang: () => "Schalung für Unterzüge, Seiten und Boden, einschließlich Abstützung." },
    { titel: "Decken", wenn: (v, m) => m.decke_volumen > 0, kurz: v => `Decken Stahlbeton ${v.beton}`, einheit: "m³", menge: "decke_volumen",
      lang: v => `Geschossdecken aus Stahlbeton ${v.beton}, Oberfläche abgezogen, ohne Schalung und Bewehrung.${sb(v)}` },
    { titel: "Decken", wenn: (v, m) => m.decke_flaeche > 0, kurz: () => "Deckenschalung", einheit: "m²", menge: "decke_flaeche",
      lang: v => `Schalung der Deckenunterseite einschließlich Abstützung, Öffnungen über 0,5 m² übermessen.${sb(v)}` },
    { titel: "Decken", wenn: (v, m) => m.decke_rand > 0, kurz: () => "Deckenrandschalung", einheit: "m", menge: "decke_rand",
      lang: () => "Randschalung der Decken, Höhe nach Deckendicke, einschließlich Abschalen von Aussparungen." },
    { titel: "Treppen", wenn: (v, m) => m.treppen_anzahl > 0, kurz: v => (v.treppen === "fertigteil" ? "Fertigteiltreppe" : "Ortbetontreppe"), einheit: "Stk", menge: "treppen_anzahl",
      lang: v => (v.treppen === "fertigteil"
        ? "Treppenlauf als Stahlbetonfertigteil nach Plan, mit Trittschallentkopplung an Podest und Wand, liefern und versetzen."
        : "Treppenlauf aus Stahlbeton in Ortbeton, einschließlich Schalung, ohne Bewehrung.") },
    { titel: "Bewehrung", wenn: (v, m) => m.beton_gesamt > 0, kurz: v => `Betonstahl B500, ca. ${v.bewehrung} kg/m³`, einheit: "t",
      menge: (v, m) => Math.round((m.beton_gesamt || 0) * v.bewehrung) / 1000,
      lang: v => `Betonstahl B500B als Stabstahl und Matten liefern, schneiden, biegen und verlegen, einschließlich Abstandhaltern. Menge vorläufig aus ${v.bewehrung} kg je m³ Beton, abgerechnet nach Stahlliste.` },
    { titel: "Stundenlohnarbeiten", wenn: () => true, kurz: () => "Stundenlohn Facharbeiter", einheit: "h", menge: 20, art: "bedarf",
      lang: () => "Stundenlohnarbeiten nur auf besondere Anordnung der Bauleitung, Facharbeiter." },
  );
  return b;
}

// ── Ausbau ──────────────────────────────────────────────────────────────
const AUSBAU = [
  { id: "estrich", name: "Estrich", werte: [["ze", "Zementestrich", /zementestrich|\bze\b|\bct\b/], ["ca", "Calciumsulfat-Fließestrich", /fliessestrich|calciumsulfat|anhydrit|\bca\b/], ["keiner", "kein Estrich", /ohne estrich|kein estrich/]], standard: "ze" },
  { id: "estrich_dicke", name: "Estrichdicke", zahl: DICKE(/estrich/), einheit: "cm", standard: 6.5 },
  { id: "fbh", name: "Fußbodenheizung", werte: [[false, "nein"], [true, "Heizestrich", /fussbodenheiz|fbh|heizestrich/]], standard: false },
  { id: "wand", name: "Wände", werte: [["gips", "Gipsputz Q2", /gipsputz|maschinenputz|innenputz/], ["kalkzement", "Kalkzementputz", /kalkzement|kalk-zement/], ["keiner", "kein Putz", /ohne (innen)?putz|kein putz|sichtmauerwerk/]], standard: "gips" },
  { id: "decke", name: "Decken", werte: [["spachtel", "Spachtelung Q2", /decke\w* spachtel|spachteln/], ["putz", "Deckenputz", /deckenputz/], ["abhang", "abgehängte Decke", /abgehaengt|abhangdecke|akustikdecke|unterdecke/], ["keine", "keine", /decke\w* (bleibt|ohne)/]], standard: "spachtel" },
  { id: "maler", name: "Maler", werte: [["dispersion", "Dispersionsfarbe", /dispersion/], ["silikat", "Silikatfarbe", /silikat/], ["keiner", "ohne", /ohne maler|ohne anstrich/]], standard: "dispersion" },
  { id: "boden", name: "Bodenbelag", werte: [["vinyl", "Designbelag (Vinyl)", /vinyl|designbelag|\blvt\b/], ["parkett", "Fertigparkett", /parkett/], ["fliesen", "Fliesen", /fliese\w* (im|in allen|ueberall)|feinsteinzeug/], ["teppich", "Teppich", /teppich/], ["linoleum", "Linoleum", /linoleum/], ["keiner", "kein Belag", /ohne (boden)?belag|kein belag/]], standard: "vinyl" },
  { id: "nassraum", name: "Nassräume", werte: [[true, "Abdichtung und Fliesen"], [false, "wie die übrigen Räume", /nassr\w* ohne fliesen/]], standard: true },
  { id: "tueren", name: "Innentüren", werte: [[false, "nicht enthalten"], [true, "liefern und einbauen", /innentuer|zimmertuer|tueren liefern|tueren einbauen/]], standard: false },
];
const BELAG = {
  vinyl: ["Designbelag (Vinyl) verkleben", "Designbelag aus Vinyl, Nutzschichtdicke mind. 0,55 mm, Nutzungsklasse 33, vollflächig verklebt, Format und Dekor nach Bemusterung."],
  parkett: ["Fertigparkett verkleben", "Mehrschicht-Fertigparkett, Nutzschicht mind. 3,5 mm, Eiche, vollflächig verklebt, Oberfläche werkseitig versiegelt bzw. geölt, Sortierung nach Bemusterung."],
  fliesen: ["Bodenfliesen im Dünnbett", "Bodenfliesen aus Feinsteinzeug, Format bis 60 × 60 cm, R10, im Dünnbett verlegt, verfugt, Farbe nach Bemusterung."],
  teppich: ["Textiler Bodenbelag verkleben", "Textiler Bodenbelag als Bahnenware bzw. Fliese, für Objektbereich geeignet, vollflächig verklebt."],
  linoleum: ["Linoleum verkleben", "Linoleum nach DIN EN ISO 24011, Dicke 2,5 mm, vollflächig verklebt, Nähte verschweißt."],
};
const B_AUSBAU = [
  { titel: "Baustelleneinrichtung", wenn: () => true, kurz: () => "Baustelleneinrichtung Ausbau", einheit: "psch", menge: 1, lang: () => "Baustelleneinrichtung für die Ausbaugewerke einrichten, vorhalten und räumen, einschließlich Schutz fertiger Bauteile." },
  { titel: "Trockenbau", wenn: (w, m) => m.trockenbau_flaeche > 0, kurz: () => "Metallständerwand, beidseitig beplankt", einheit: "m²", menge: "trockenbau_flaeche",
    lang: () => "Metallständerwand mit CW/UW-Profilen, beidseitig zweilagig mit Gipsplatten beplankt, Hohlraum mit Mineralwolle gedämmt, Oberflächen Q2 gespachtelt, Anforderungen an Schall- und Brandschutz nach Plan." },
  { titel: "Trockenbau", wenn: w => w.decke === "abhang", kurz: () => "Abgehängte Decke", einheit: "m²", menge: "decke_flaeche",
    lang: () => "Abgehängte Decke aus Gipsplatten bzw. Akustikplatten auf Metallunterkonstruktion, Abhängehöhe nach Plan, Revisionsöffnungen nach Angabe." },
  { titel: "Putz", wenn: w => w.wand !== "keiner", kurz: w => (w.wand === "gips" ? "Innenwandputz Gips, Q2" : "Innenwandputz Kalkzement"), einheit: "m²", menge: ["wand_flaeche"],
    lang: w => `Einlagiger Innenwandputz aus ${w.wand === "gips" ? "Gips- bzw. Kalkgipsmörtel, Oberfläche Q2 geglättet" : "Kalkzementmörtel, abgerieben"}, Dicke ca. 10 mm, einschließlich Eckschutzschienen. Öffnungen über 2,5 m² werden abgezogen.` },
  { titel: "Putz", wenn: w => w.decke === "putz", kurz: () => "Deckenputz", einheit: "m²", menge: "decke_flaeche",
    lang: () => "Deckenputz aus Gipsmörtel, Dicke ca. 5 mm, Oberfläche geglättet." },
  { titel: "Putz", wenn: w => w.decke === "spachtel", kurz: () => "Decken spachteln Q2", einheit: "m²", menge: "decke_flaeche",
    lang: () => "Betondecken (Fertigteil- bzw. Ortbeton) an Stößen und Fehlstellen spachteln und schleifen, Qualitätsstufe Q2." },
  { titel: "Estrich", wenn: w => w.estrich !== "keiner", kurz: w => `${w.estrich === "ze" ? "Zementestrich" : "Calciumsulfat-Fließestrich"} auf Dämmung, ${z(w.estrich_dicke)} cm${w.fbh ? ", Heizestrich" : ""}`, einheit: "m²", menge: "boden_gesamt",
    lang: w => `Schwimmender ${w.estrich === "ze" ? "Zementestrich CT-C25-F4" : "Calciumsulfat-Fließestrich CA-C25-F5"}, Nenndicke ${z(w.estrich_dicke)} cm${w.fbh ? " über den Heizrohren" : ""}, auf Wärme- und Trittschalldämmung, einschließlich Randdämmstreifen und PE-Folie. Dämmstoffdicke nach Wärmeschutznachweis.` },
  { titel: "Estrich", wenn: w => w.estrich !== "keiner", kurz: () => "Trittschalldämmung unter Estrich", einheit: "m²", menge: "boden_gesamt",
    lang: () => "Trittschalldämmung aus Mineralwolle bzw. EPS-T, dynamische Steifigkeit nach Schallschutznachweis, zweilagig mit versetzten Fugen." },
  { titel: "Nassräume", wenn: (w, m) => w.nassraum && m.boden_nass > 0, kurz: () => "Verbundabdichtung Boden Nassräume", einheit: "m²", menge: "boden_nass",
    lang: () => "Abdichtung im Verbund mit Fliesen nach DIN 18534, Wassereinwirkungsklasse W2-I, zweilagig, einschließlich Dichtbändern an Ecken und Fugen und Manschetten an Durchdringungen." },
  { titel: "Nassräume", wenn: (w, m) => w.nassraum && m.boden_nass > 0, kurz: () => "Bodenfliesen Nassräume, R10", einheit: "m²", menge: "boden_nass", lang: () => BELAG.fliesen[1] },
  { titel: "Nassräume", wenn: (w, m) => w.nassraum && m.wand_nass_fliesen > 0, kurz: () => "Wandfliesen Nassräume mit Abdichtung", einheit: "m²", menge: "wand_nass_fliesen",
    lang: () => "Wandfliesen im Dünnbett, Format bis 30 × 60 cm, verfugt, einschließlich Verbundabdichtung in den Spritzwasserbereichen nach DIN 18534. Höhe nach Fliesenplan, vorläufig 2,0 m." },
  { titel: "Nassräume", wenn: (w, m) => w.nassraum && m.umfang_nass > 0, kurz: () => "Elastische Anschlussfuge", einheit: "m", menge: "umfang_nass",
    lang: () => "Wartungsfuge aus Sanitärsilikon an Boden-Wand-Anschlüssen und Einbauteilen, farblich passend." },
  { titel: "Bodenbeläge", wenn: w => w.boden !== "keiner", kurz: w => BELAG[w.boden][0], einheit: "m²", menge: w => (w.nassraum ? "boden_trocken" : "boden_gesamt"), lang: w => BELAG[w.boden][1] },
  { titel: "Bodenbeläge", wenn: w => w.boden !== "keiner", kurz: () => "Untergrund spachteln für Belag", einheit: "m²", menge: w => (w.nassraum ? "boden_trocken" : "boden_gesamt"),
    lang: () => "Estrich grundieren und vollflächig spachteln, Dicke bis 3 mm, nach Prüfung der Belegreife (CM-Messung)." },
  { titel: "Bodenbeläge", wenn: w => w.boden !== "keiner" && w.boden !== "fliesen", kurz: () => "Sockelleiste", einheit: "m", menge: w => (w.nassraum ? "umfang_trocken" : "umfang_gesamt"),
    lang: () => "Sockelleiste passend zum Belag, Höhe ca. 60 mm, geklebt bzw. geclipst, Ecken auf Gehrung." },
  { titel: "Malerarbeiten", wenn: w => w.maler !== "keiner", kurz: w => `Anstrich Wände ${w.maler === "silikat" ? "Silikatfarbe" : "Dispersionsfarbe"}`, einheit: "m²", menge: w => (w.nassraum ? "wand_trocken" : "wand_flaeche"),
    lang: w => `Wandflächen grundieren und zweimal mit ${w.maler === "silikat" ? "Silikat-Innenfarbe" : "Dispersionsfarbe, Nassabriebklasse 2, Deckvermögen Klasse 1"} streichen, Farbton weiß bzw. nach Angabe.` },
  { titel: "Malerarbeiten", wenn: w => w.maler !== "keiner" && w.decke !== "keine", kurz: () => "Anstrich Decken", einheit: "m²", menge: "decke_flaeche",
    lang: () => "Deckenflächen grundieren und zweimal mit Dispersionsfarbe streichen, weiß." },
  { titel: "Türen", wenn: (w, m) => w.tueren && m.tueren_innen > 0, kurz: () => "Innentür mit Zarge", einheit: "Stk", menge: "tueren_innen",
    lang: () => "Innentür als Röhrenspan-Türblatt, Oberfläche CPL bzw. Lack, mit Umfassungszarge, Drückergarnitur Edelstahl und Bundbartschloss, Maße nach Türliste, liefern und einbauen." },
  { titel: "Stundenlohnarbeiten", wenn: () => true, kurz: () => "Stundenlohn Facharbeiter Ausbau", einheit: "h", menge: 10, art: "bedarf",
    lang: () => "Stundenlohnarbeiten nur auf besondere Anordnung der Bauleitung, Facharbeiter." },
];

// ── Fassade ─────────────────────────────────────────────────────────────
const FASSADE = [
  { id: "system", name: "System", werte: [["wdvs", "WDVS", /wdvs|waermedaemmverbund|verbundsystem/], ["vhf", "Vorgehängte hinterlüftete Fassade", /vorgehaengt|hinterlueft|\bvhf\b|faserzement|alu-?kassette|holzfassade/], ["klinker", "Verblendmauerwerk", /klinker|verblend|vormauer/], ["putz", "Außenputz ohne Dämmung", /aussenputz|nur putz|ohne daemm/]], standard: "wdvs" },
  { id: "daemmstoff", name: "Dämmstoff", werte: [["eps", "EPS 035", /\beps\b|polystyrol/], ["mineralwolle", "Mineralwolle", /mineralwolle|steinwolle|nichtbrennbar|\bmw\b/], ["holzfaser", "Holzfaser", /holzfaser/]], standard: w => (w.system === "vhf" || w.system === "klinker" ? "mineralwolle" : "eps") },
  { id: "dicke", name: "Dämmdicke", zahl: DICKE(/daemm\w*|\beps\b|mineralwolle|holzfaser|wdvs/), einheit: "cm", standard: 16 },
  { id: "oberputz", name: "Oberputz", werte: [["silikonharz", "Silikonharzputz", /silikonharz/], ["mineral", "Mineralputz", /mineralputz|mineralisch/], ["silikat", "Silikatputz", /silikatputz/]], standard: "silikonharz" },
  { id: "brandriegel", name: "Brandriegel", werte: [[false, "nein"], [true, "Brandriegel Mineralwolle", /brandriegel|brandschutzriegel/]], standard: (w, m) => w.system === "wdvs" && w.daemmstoff === "eps" && (m.gebaeudehoehe || 0) > 7 },
  { id: "fensterbank", name: "Fensterbänke", werte: [["alu", "Aluminium", /fensterbank\w* alu|alu\w* fensterbank/], ["naturstein", "Naturstein", /naturstein|granit/], ["keine", "nicht enthalten", /ohne fensterb/]], standard: "alu" },
  { id: "sockel", name: "Sockel", werte: [[true, "Sockeldämmung XPS"], [false, "ohne", /ohne sockel/]], standard: true },
  { id: "geruest", name: "Gerüst", werte: [[true, "Fassadengerüst"], [false, "bauseits", /geruest bauseits|ohne geruest/]], standard: true },
  { id: "fenster", name: "Fenster", werte: [[false, "nur anschließen"], [true, "liefern und einbauen", /fenster\w* (liefern|einbauen|neu|tauschen)|neue fenster/]], standard: false },
];
const DS = { eps: "EPS 035", mineralwolle: "Mineralwolle 035, nichtbrennbar A1", holzfaser: "Holzfaserdämmplatte 040" };
const OP = { silikonharz: "Silikonharzputz", mineral: "mineralischer Edelputz", silikat: "Silikatputz" };
const B_FASSADE = [
  { titel: "Baustelleneinrichtung", wenn: () => true, kurz: () => "Baustelleneinrichtung Fassade", einheit: "psch", menge: 1, lang: () => "Baustelleneinrichtung einrichten, vorhalten und räumen, einschließlich Schutzabdeckungen von Fenstern und Türen." },
  { titel: "Gerüst", wenn: w => w.geruest, kurz: () => "Fassadengerüst, Lastklasse 3, 4 Wochen", einheit: "m²", menge: "geruest",
    lang: () => "Fassadengerüst als Arbeits- und Schutzgerüst, Lastklasse 3, Breitenklasse W09, einschließlich Seitenschutz und Verankerung, Gebrauchsüberlassung 4 Wochen. Abrechnung nach DIN 18451." },
  { titel: "Gerüst", wenn: w => w.geruest, kurz: () => "Gerüst, Gebrauchsüberlassung je weitere Woche", einheit: "m²", menge: "geruest", art: "bedarf",
    lang: () => "Gebrauchsüberlassung des Fassadengerüsts je weitere angefangene Woche." },
  { titel: "Untergrund", wenn: () => true, kurz: () => "Untergrund prüfen und vorbereiten", einheit: "m²", menge: "fassade_netto",
    lang: () => "Untergrund auf Tragfähigkeit und Ebenheit prüfen, lose Teile entfernen, Unebenheiten bis 1 cm ausgleichen, Bedenken schriftlich anzeigen." },
  { titel: "Sockel", wenn: w => w.sockel && w.system !== "klinker", kurz: w => `Sockeldämmung XPS/Perimeter, ${z(w.dicke)} cm`, einheit: "m²", menge: "sockel_flaeche",
    lang: w => `Sockel- und Perimeterdämmung aus XPS bzw. Perimeterplatten, Dicke ${z(w.dicke)} cm, verklebt, bis 30 cm unter Gelände, mit Sockelputz bzw. Sockelbeschichtung.` },
  { titel: "Sockel", wenn: w => w.system === "wdvs", kurz: () => "Sockelabschlussprofil", einheit: "m", menge: "sockel_laenge",
    lang: () => "Sockelabschlussprofil aus Aluminium mit Tropfkante, auf die Dämmdicke abgestimmt, mit Verbindern." },
  // WDVS
  { titel: "Wärmedämmverbundsystem", wenn: w => w.system === "wdvs", kurz: w => `WDVS Dämmung ${DS[w.daemmstoff]}, ${z(w.dicke)} cm`, einheit: "m²", menge: "fassade_netto",
    lang: w => `Wärmedämmverbundsystem mit allgemeiner bauaufsichtlicher Zulassung: Dämmplatten aus ${DS[w.daemmstoff]}, Dicke ${z(w.dicke)} cm, verklebt und nach Zulassung gedübelt, Öffnungen über 2,5 m² werden abgezogen.` },
  { titel: "Wärmedämmverbundsystem", wenn: w => w.system === "wdvs" && w.brandriegel, kurz: () => "Brandriegel Mineralwolle", einheit: "m", menge: { frage: "Länge Brandriegel", einheit: "m" },
    lang: () => "Umlaufender Brandriegel aus Mineralwolle, Höhe 20 cm, vollflächig verklebt und gedübelt, nach Zulassung des WDVS." },
  { titel: "Wärmedämmverbundsystem", wenn: w => w.system === "wdvs", kurz: () => "Laibungsdämmung", einheit: "m", menge: "laibung",
    lang: w => `Dämmung der Fenster- und Türlaibungen, Dicke 3 bis 4 cm, ${DS[w.daemmstoff]}, Laibungstiefe bis 25 cm, einschließlich Armierung und Kantenschutz.` },
  { titel: "Wärmedämmverbundsystem", wenn: w => w.system === "wdvs" || w.system === "putz", kurz: () => "Armierungsschicht mit Gewebe", einheit: "m²", menge: "fassade_netto",
    lang: () => "Armierungsschicht aus Armierungsmörtel mit vollflächig eingebettetem Glasfasergewebe, Überlappung 10 cm, Diagonalarmierung an Öffnungsecken." },
  { titel: "Wärmedämmverbundsystem", wenn: w => w.system === "wdvs" || w.system === "putz", kurz: w => `Oberputz ${OP[w.oberputz]}, 2 mm`, einheit: "m²", menge: "fassade_netto",
    lang: w => `Oberputz als ${OP[w.oberputz]}, Korn 2 mm, gerieben, durchgefärbt, Farbton nach Bemusterung, Hellbezugswert ≥ 20.` },
  { titel: "Wärmedämmverbundsystem", wenn: w => w.system === "wdvs", kurz: () => "Kantenschutzprofil mit Gewebe", einheit: "m", menge: "ecken",
    lang: () => "Kantenschutzprofil mit Gewebe an Gebäudeecken, in die Armierung eingebettet." },
  { titel: "Wärmedämmverbundsystem", wenn: w => w.system === "wdvs", kurz: () => "Fensteranschlussprofil", einheit: "m", menge: "fenster_umfang",
    lang: () => "Anputzleiste mit Gewebe und Dichtband als schlagregendichter Anschluss an Fenster- und Türrahmen." },
  // VHF
  { titel: "Vorgehängte Fassade", wenn: w => w.system === "vhf", kurz: () => "Unterkonstruktion Aluminium", einheit: "m²", menge: "fassade_netto",
    lang: () => "Unterkonstruktion aus Aluminium-Wandhaltern mit thermischer Trennung und Tragprofilen, Verankerung nach statischem Nachweis." },
  { titel: "Vorgehängte Fassade", wenn: w => w.system === "vhf", kurz: w => `Dämmung ${DS[w.daemmstoff]}, ${z(w.dicke)} cm, vlieskaschiert`, einheit: "m²", menge: "fassade_netto",
    lang: w => `Wärmedämmung aus ${DS[w.daemmstoff]}, Dicke ${z(w.dicke)} cm, vlieskaschiert, zwischen den Wandhaltern gedübelt, Hinterlüftung mind. 2 cm.` },
  { titel: "Vorgehängte Fassade", wenn: w => w.system === "vhf", kurz: () => "Fassadenbekleidung", einheit: "m²", menge: "fassade_netto",
    lang: () => "Fassadenbekleidung aus Faserzementtafeln bzw. Metallkassetten nach Bemusterung, sichtbar bzw. verdeckt befestigt, Fugenbild nach Plan." },
  { titel: "Vorgehängte Fassade", wenn: w => w.system === "vhf", kurz: () => "Laibungsbekleidung", einheit: "m", menge: "laibung",
    lang: () => "Bekleidung der Fenster- und Türlaibungen aus dem Bekleidungsmaterial bzw. Aluminiumblech, Laibungstiefe bis 30 cm." },
  { titel: "Vorgehängte Fassade", wenn: w => w.system === "vhf", kurz: () => "Eckausbildung", einheit: "m", menge: "ecken", lang: () => "Ausbildung der Gebäudeecken mit Eckprofil bzw. auf Gehrung." },
  // Klinker
  { titel: "Verblendmauerwerk", wenn: w => w.system === "klinker", kurz: w => `Kerndämmung ${DS[w.daemmstoff]}, ${z(w.dicke)} cm`, einheit: "m²", menge: "fassade_netto",
    lang: w => `Kerndämmung aus ${DS[w.daemmstoff]}, Dicke ${z(w.dicke)} cm, für zweischaliges Mauerwerk zugelassen, dicht gestoßen.` },
  { titel: "Verblendmauerwerk", wenn: w => w.system === "klinker", kurz: () => "Verblendmauerwerk Klinker NF, 11,5 cm", einheit: "m²", menge: "fassade_netto",
    lang: () => "Verblendschale aus Vollklinker NF, d = 11,5 cm, im Läuferverband, mit Luftschichtankern nach DIN EN 1996, Fugenglattstrich, Dehnfugen nach Plan, einschließlich Abfangungen soweit im Plan." },
  { titel: "Verblendmauerwerk", wenn: w => w.system === "klinker", kurz: () => "Rollschicht bzw. Grenadierschicht über Öffnungen", einheit: "m", menge: "fensterbank",
    lang: () => "Sturzausbildung als Grenadier- bzw. Rollschicht mit Abfangkonsole, Länge je Öffnung plus Auflager." },
  // Putzfassade ohne Dämmung
  { titel: "Außenputz", wenn: w => w.system === "putz", kurz: () => "Unterputz Kalkzement, 15 mm", einheit: "m²", menge: "fassade_netto",
    lang: () => "Außenunterputz aus Kalkzement-Leichtputz, Dicke 15 mm, auf vorbereitetem Mauerwerk." },
  // Anschlüsse
  { titel: "Anschlüsse", wenn: w => w.fensterbank !== "keine", kurz: w => `Fensterbank außen ${w.fensterbank === "alu" ? "Aluminium" : "Naturstein"}`, einheit: "m", menge: "fensterbank",
    lang: w => (w.fensterbank === "alu"
      ? "Außenfensterbank aus Aluminium, pulverbeschichtet, Ausladung passend zur Dämmdicke, mit Gleitabschlüssen und Antidröhnbelag, Gefälle mind. 5°."
      : "Außenfensterbank aus Naturstein (Granit), 3 cm, mit Tropfkante, in Mörtel versetzt, Gefälle mind. 5°.") },
  { titel: "Fenster", wenn: (w, m) => w.fenster && m.fenster_anzahl > 0, kurz: () => "Fenster liefern und einbauen", einheit: "Stk", menge: "fenster_anzahl",
    lang: () => "Fenster aus Kunststoff bzw. Holz-Aluminium, Dreifachverglasung Uw ≤ 0,95 W/(m²K), Maße nach Fensterliste, Einbau nach RAL-Leitfaden mit innen luftdichtem und außen schlagregendichtem Anschluss." },
  { titel: "Stundenlohnarbeiten", wenn: () => true, kurz: () => "Stundenlohn Facharbeiter Fassade", einheit: "h", menge: 10, art: "bedarf",
    lang: () => "Stundenlohnarbeiten nur auf besondere Anordnung der Bauleitung, Facharbeiter." },
];

export const GEWERKE_MERKMALE = { rohbau: ROHBAU, ausbau: AUSBAU, fassade: FASSADE };
export const GEWERKE_BAUSTEINE = { rohbau: bausteineRohbau, ausbau: B_AUSBAU, fassade: B_FASSADE };
export const GEWERKE_BEISPIEL = {
  rohbau: "z. B. Beton C30/37, Bewehrung 110 kg/m³, Fertigteiltreppen, XPS unter der Bodenplatte 12 cm, Aushub mit ausschreiben",
  ausbau: "z. B. Zementestrich 6,5 cm mit Fußbodenheizung, Gipsputz, Parkett, Nassräume gefliest, Innentüren liefern",
  fassade: "z. B. WDVS Mineralwolle 18 cm, Silikonharzputz, Alu-Fensterbänke, Gerüst mit ausschreiben",
};
