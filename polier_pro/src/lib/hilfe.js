// Hilfe-Bereich: das Handbuch (src/hilfe/handbuch.md) in Kapitel und
// Abschnitte zerlegen, durchsuchen und als einfache Blöcke darstellen.
// Bewusst nur das Markdown, das das Handbuch nutzt: Überschriften ## und ###,
// Absätze, Listen (auch Checklisten), Tabellen, Bilder, fett, kursiv, Code, Links.

// Kennung aus einer Überschrift: klein, ohne Sonderzeichen
export const kennung = text => normalisieren(text).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Für die Suche: klein, Umlaute und ß vereinheitlicht, Markdown-Zeichen raus
export function normalisieren(text) {
  return String(text || "").toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[*_`#>|]/g, " ");
}

// Handbuch → [{ id, titel, intro, abschnitte: [{ id, titel, md }] }]
export function kapitelZerlegen(md) {
  const kapitel = [];
  let kap = null, abs = null;
  for (const zeile of String(md || "").split("\n")) {
    const h2 = /^## (.+)$/.exec(zeile), h3 = /^### (.+)$/.exec(zeile);
    if (h2) { kap = { id: kennung(h2[1]), titel: h2[1].trim(), intro: "", abschnitte: [] }; kapitel.push(kap); abs = null; continue; }
    if (!kap) continue;
    if (h3) { abs = { id: `${kap.id}--${kennung(h3[1])}`, titel: h3[1].trim(), md: "" }; kap.abschnitte.push(abs); continue; }
    if (abs) abs.md += zeile + "\n"; else kap.intro += zeile + "\n";
  }
  for (const k of kapitel) { k.intro = k.intro.trim(); for (const a of k.abschnitte) a.md = a.md.trim(); }
  return kapitel;
}

// Abschnitt (oder Kapitel) zu einer Überschrift finden, für Sprünge aus dem Schnellstart
export function abschnittFinden(kapitel, titel) {
  const ziel = kennung(titel);
  for (const k of kapitel) {
    if (kennung(k.titel) === ziel) return { kapitelId: k.id, abschnittId: null };
    const a = k.abschnitte.find(x => kennung(x.titel) === ziel);
    if (a) return { kapitelId: k.id, abschnittId: a.id };
  }
  return null;
}

// Volltextsuche: jedes Wort muss vorkommen; Treffer in der Überschrift zählen mehr
export function suchen(kapitel, anfrage, max = 30) {
  const woerter = normalisieren(anfrage).split(/\s+/).filter(w => w.length > 1);
  if (!woerter.length) return [];
  const treffer = [];
  const pruefe = (k, titel, text, abschnittId) => {
    const t = normalisieren(titel), x = normalisieren(text);
    if (!woerter.every(w => t.includes(w) || x.includes(w))) return;
    const punkte = woerter.reduce((s, w) => s + (t.includes(w) ? 10 : 0) + Math.min(5, x.split(w).length - 1), 0);
    treffer.push({ kapitelId: k.id, kapitelTitel: k.titel, abschnittId, titel, auszug: auszug(text, woerter), punkte });
  };
  for (const k of kapitel) {
    pruefe(k, k.titel, k.intro, null);
    for (const a of k.abschnitte) pruefe(k, a.titel, a.md, a.id);
  }
  return treffer.sort((a, b) => b.punkte - a.punkte).slice(0, max);
}

// Kurzer Textausschnitt rund um das erste gefundene Wort
export function auszug(text, woerter, laenge = 140) {
  const rein = String(text || "").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\[[ xX]\]\s*/g, "").replace(/[*_`#>|]/g, "").replace(/^\s*[-\d.]+\s+/gm, "").replace(/\s+/g, " ").trim();
  const n = normalisieren(rein);
  let pos = -1;
  for (const w of woerter) { const p = n.indexOf(w); if (p >= 0 && (pos < 0 || p < pos)) pos = p; }
  if (pos < 0) return rein.slice(0, laenge) + (rein.length > laenge ? " …" : "");
  const start = Math.max(0, pos - 40);
  return (start > 0 ? "… " : "") + rein.slice(start, start + laenge).trim() + (start + laenge < rein.length ? " …" : "");
}

// Markdown → Blöcke: { art: "p"|"ul"|"ol"|"check"|"tabelle"|"bild"|"h4", … }
export function bloecke(md) {
  const zeilen = String(md || "").split("\n");
  const aus = [];
  let i = 0;
  const listenArt = z => /^\s*- \[[ xX]\] /.test(z) ? "check" : /^\s*[-*] /.test(z) ? "ul" : /^\s*\d+\. /.test(z) ? "ol" : null;
  while (i < zeilen.length) {
    const z = zeilen[i];
    if (!z.trim()) { i++; continue; }
    if (/^```/.test(z.trim())) {
      const code = [];
      i++;
      while (i < zeilen.length && !/^```/.test(zeilen[i].trim())) { code.push(zeilen[i]); i++; }
      i++;
      aus.push({ art: "code", text: code.join("\n") });
      continue;
    }
    const bild = /^!\[([^\]]*)\]\(([^)]+)\)\s*$/.exec(z.trim());
    if (bild) { aus.push({ art: "bild", alt: bild[1], src: bild[2] }); i++; continue; }
    if (/^#### /.test(z)) { aus.push({ art: "h4", text: z.slice(5).trim() }); i++; continue; }
    if (/^\s*\|/.test(z)) {
      const reihen = [];
      while (i < zeilen.length && /^\s*\|/.test(zeilen[i])) { reihen.push(zeilen[i]); i++; }
      const zellen = r => r.trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim());
      const kopf = zellen(reihen[0]);
      const rumpf = reihen.slice(1).filter(r => !/^\s*\|?\s*:?-{3,}/.test(r)).map(zellen);
      aus.push({ art: "tabelle", kopf, zeilen: rumpf });
      continue;
    }
    const art = listenArt(z);
    if (art) {
      const punkte = [];
      while (i < zeilen.length && listenArt(zeilen[i]) === art) {
        let text = zeilen[i].replace(/^\s*(- \[[ xX]\]|[-*]|\d+\.) /, "");
        i++;
        // Fortsetzungszeilen (eingerückt) gehören zum Punkt
        while (i < zeilen.length && /^\s{2,}\S/.test(zeilen[i]) && !listenArt(zeilen[i])) { text += " " + zeilen[i].trim(); i++; }
        punkte.push(text);
      }
      aus.push({ art, punkte });
      continue;
    }
    const absatz = [];
    while (i < zeilen.length && zeilen[i].trim() && !listenArt(zeilen[i]) && !/^\s*\|/.test(zeilen[i]) && !/^!\[/.test(zeilen[i].trim()) && !/^```/.test(zeilen[i].trim())) {
      absatz.push(zeilen[i].replace(/\\$/, "").trimEnd()); i++;
    }
    aus.push({ art: "p", zeilen: absatz });
  }
  return aus;
}

// Inline-Markdown → Teile: { t: "text"|"fett"|"kursiv"|"code"|"link", text, href? }
export function inline(text) {
  const teile = [];
  const muster = /(\*\*([^*]+)\*\*)|(`([^`]+)`)|(\[([^\]]+)\]\(([^)]+)\))|(<((?:https?:\/\/|mailto:)?[^>\s]+@[^>\s]+|https?:\/\/[^>\s]+)>)|(\*([^*\s][^*]*)\*)/g;
  let rest = 0, m;
  const s = String(text || "");
  while ((m = muster.exec(s))) {
    if (m.index > rest) teile.push({ t: "text", text: s.slice(rest, m.index) });
    if (m[1]) teile.push({ t: "fett", text: m[2] });
    else if (m[3]) teile.push({ t: "code", text: m[4] });
    else if (m[5]) teile.push({ t: "link", text: m[6], href: m[7] });
    else if (m[8]) teile.push({ t: "link", text: m[9].replace(/^mailto:/, ""), href: m[9].includes("@") && !m[9].startsWith("mailto:") ? `mailto:${m[9]}` : m[9] });
    else if (m[10]) teile.push({ t: "kursiv", text: m[11] });
    rest = muster.lastIndex;
  }
  if (rest < s.length) teile.push({ t: "text", text: s.slice(rest) });
  return teile;
}

// Welche Kapitel für welche Rolle zuerst wichtig sind (wie im Wegweiser)
export const KAPITEL_JE_ROLLE = {
  administrator:     ["Erste Schritte", "Verwaltung", "Häufige Fragen und Fehlerbehebung"],
  geschaeftsfuehrer: ["Controlling und Kosten", "Akquise und Arbeitsschutz im Büro", "Verwaltung"],
  bauleiter:         ["Baustellen im Büro", "Abrechnung", "Controlling und Kosten", "Pläne, Termine, Schriftverkehr und Fristen"],
  polier:            ["Baustellen-App für Polier, Vorarbeiter und Kolonne", "Arbeitsroutinen"],
  vorarbeiter:       ["Baustellen-App für Polier, Vorarbeiter und Kolonne", "Arbeitsroutinen"],
  facharbeiter:      ["Baustellen-App für Polier, Vorarbeiter und Kolonne"],
};
