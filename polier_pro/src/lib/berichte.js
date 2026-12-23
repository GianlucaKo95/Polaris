// Berichtsbaukasten: Mängelliste, Fotobericht, Abnahmeprotokoll und
// Baustellenstatus aus den Daten der Baustelle. Jeder Bericht ist erst ein
// neutrales Modell (Titel, Abschnitte mit Text, Tabellen, Bildern); daraus
// entstehen PDF (berichtHtml) und Word (lib/berichtDocx.js).

export const BERICHTSARTEN = {
  maengel:  { label: "Mängelliste", text: "Mängel mit Status, Verantwortlichem, Frist und auf Wunsch Fotos und Lage im Plan" },
  fotos:    { label: "Fotobericht", text: "Fotos aus Tagesberichten und Mängeln eines Zeitraums, nach Tagen" },
  abnahme:  { label: "Abnahmeprotokoll", text: "Vorlage für die gemeinsame Abnahme mit offenen Restmängeln und Unterschriftsfeldern" },
  status:   { label: "Baustellenstatus", text: "Stand der Aufgaben und Mängel, Überfälliges und die letzten Tagesberichte" },
};

const STATUS = { offen: "Offen", in_arbeit: "In Arbeit", zur_pruefung: "Zur Prüfung", abgeschlossen: "Erledigt", blockiert: "Blockiert" };
const PRIO = { niedrig: "Niedrig", mittel: "Mittel", hoch: "Hoch", kritisch: "Kritisch" };
const tag = iso => String(iso || "").slice(0, 10);
export const datumDe = iso => (iso ? new Date(`${tag(iso)}T12:00:00`).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }) : "");
const imZeitraum = (iso, von, bis) => (!von || tag(iso) >= von) && (!bis || tag(iso) <= bis);
const istFoto = s => typeof s === "string" && /^(data:image|https?:)/.test(s);

export const STANDARD_FILTER = { von: "", bis: "", status: "offen", nurMaengel: true, zustaendig: "", fotos: true, plan: false };

// Mängel/Aufgaben nach Filter
export function aufgabenFiltern(aufgaben, f) {
  return aufgaben.filter(a => {
    if (f.nurMaengel && !a.ist_mangel) return false;
    if (f.status === "offen" && a.status === "abgeschlossen") return false;
    if (f.status === "erledigt" && a.status !== "abgeschlossen") return false;
    if (f.zustaendig && (a.zustaendig || "") !== f.zustaendig) return false;
    if ((f.von || f.bis) && !imZeitraum(a.created_at || a.erstellt_am, f.von, f.bis)) return false;
    return true;
  }).sort((x, y) => String(x.faellig_am || "9999").localeCompare(String(y.faellig_am || "9999")) || String(x.created_at || "").localeCompare(String(y.created_at || "")));
}

function zeitraumText(f) {
  if (f.von && f.bis) return `${datumDe(f.von)} bis ${datumDe(f.bis)}`;
  if (f.von) return `ab ${datumDe(f.von)}`;
  if (f.bis) return `bis ${datumDe(f.bis)}`;
  return "";
}

export function berichtModell(art, { projekt, aufgaben = [], berichte = [], filter = STANDARD_FILTER, heute = new Date().toLocaleDateString("sv-SE") }) {
  const kopf = { projekt: projekt?.name || "", ort: [projekt?.adresse, [projekt?.plz, projekt?.ort].filter(Boolean).join(" ")].filter(Boolean).join(", "), datum: datumDe(heute) };

  if (art === "maengel") {
    const liste = aufgabenFiltern(aufgaben, filter);
    const ueber = liste.filter(a => a.faellig_am && tag(a.faellig_am) < heute && a.status !== "abgeschlossen").length;
    const abschnitte = [{
      absaetze: [`${liste.length} ${filter.nurMaengel ? (liste.length === 1 ? "Mangel" : "Mängel") : "Einträge"}${filter.status === "offen" ? ", offen" : filter.status === "erledigt" ? ", erledigt" : ""}${ueber ? `, davon ${ueber} überfällig` : ""}.${zeitraumText(filter) ? ` Erfasst ${zeitraumText(filter)}.` : ""}`],
      tabelle: { kopf: ["Nr.", "Mangel", "Status", "Verantwortlich", "Frist"], breiten: [6, 44, 14, 22, 14],
        zeilen: liste.map((a, i) => [String(i + 1), a.titel || "", STATUS[a.status] || a.status || "", a.zustaendig || a.mangel_verursacher || "",
          a.faellig_am ? datumDe(a.faellig_am) + (tag(a.faellig_am) < heute && a.status !== "abgeschlossen" ? " (überfällig)" : "") : ""]) },
    }];
    if (filter.fotos || filter.plan) {
      liste.forEach((a, i) => {
        const bilder = [
          ...(filter.fotos ? (a.fotos || []).filter(istFoto).map((src, k) => ({ src, text: `Foto ${k + 1}` })) : []),
          ...(filter.plan && a.plan_bild_url ? [{ src: a.plan_bild_url, text: `Lage im Plan${a.plan_index ? `, Index ${a.plan_index}` : ""}`, markierung: a.plan_x != null ? { x: a.plan_x, y: a.plan_y } : null }] : []),
        ];
        if (!bilder.length && !a.beschreibung) return;
        abschnitte.push({ ueberschrift: `${i + 1}. ${a.titel || ""}`, absaetze: [a.beschreibung, a.prioritaet ? `Priorität: ${PRIO[a.prioritaet] || a.prioritaet}` : ""].filter(Boolean), bilder });
      });
    }
    return { titel: filter.nurMaengel ? "Mängelliste" : "Aufgabenliste", ...kopf, abschnitte };
  }

  if (art === "fotos") {
    const jeTag = new Map();
    const dazu = (d, b) => { if (!imZeitraum(d, filter.von, filter.bis)) return; const k = tag(d); jeTag.set(k, [...(jeTag.get(k) || []), b]); };
    for (const b of berichte) for (const src of (b.bilder || []).filter(istFoto)) dazu(b.datum, { src, text: String(b.taetigkeit || "Tagesbericht").split("\n")[0].slice(0, 120) });
    for (const a of aufgaben) for (const src of (a.fotos || []).filter(istFoto)) dazu(a.created_at, { src, text: `${a.ist_mangel ? "Mangel" : "Aufgabe"}: ${a.titel || ""}` });
    const tage = [...jeTag.keys()].sort();
    const anzahl = tage.reduce((s, k) => s + jeTag.get(k).length, 0);
    return { titel: "Fotobericht", ...kopf, abschnitte: [
      { absaetze: [`${anzahl} Fotos${zeitraumText(filter) ? `, ${zeitraumText(filter)}` : ""}.`] },
      ...tage.map(k => ({ ueberschrift: datumDe(k), bilder: jeTag.get(k) })),
    ] };
  }

  if (art === "abnahme") {
    const rest = aufgaben.filter(a => a.ist_mangel && a.status !== "abgeschlossen");
    return { titel: "Abnahmeprotokoll", ...kopf, abschnitte: [
      { ueberschrift: "Bauvorhaben", tabelle: { kopf: ["", ""], breiten: [30, 70], ohneKopf: true, zeilen: [
        ["Baustelle", kopf.projekt], ["Ort", kopf.ort], ["Auftraggeber", projekt?.auftraggeber || projekt?.kunde || ""], ["Datum der Begehung", ""], ["Anwesend", ""],
      ] } },
      { ueberschrift: "Ergebnis", absaetze: ["☐ Die Leistung wird abgenommen.", "☐ Die Leistung wird unter Vorbehalt der unten genannten Mängel abgenommen.", "☐ Die Abnahme wird verweigert. Gründe:"] },
      { ueberschrift: `Offene Mängel (${rest.length})`, ...(rest.length
        ? { tabelle: { kopf: ["Nr.", "Mangel", "Frist zur Beseitigung"], breiten: [6, 64, 30], zeilen: rest.map((a, i) => [String(i + 1), a.titel || "", a.faellig_am ? datumDe(a.faellig_am) : ""]) } }
        : { absaetze: ["Bei der Erstellung dieses Protokolls sind keine offenen Mängel erfasst."] }) },
      { ueberschrift: "Weitere Vereinbarungen", absaetze: ["", "", ""] },
      { unterschriften: ["Auftraggeber", "Auftragnehmer"] },
    ] };
  }

  // status
  const alle = aufgaben;
  const fertig = alle.filter(a => a.status === "abgeschlossen").length;
  const offeneMaengel = alle.filter(a => a.ist_mangel && a.status !== "abgeschlossen");
  const ueber = alle.filter(a => a.faellig_am && tag(a.faellig_am) < heute && a.status !== "abgeschlossen");
  const letzte = [...berichte].sort((x, y) => String(y.datum).localeCompare(String(x.datum))).slice(0, 7);
  return { titel: "Baustellenstatus", ...kopf, abschnitte: [
    { tabelle: { kopf: ["Kennzahl", "Wert"], breiten: [60, 40], zeilen: [
      ["Aufgaben und Mängel erledigt", alle.length ? `${fertig} von ${alle.length} (${Math.round(fertig / alle.length * 100)} %)` : "keine erfasst"],
      ["Offene Mängel", String(offeneMaengel.length)], ["Überfällig", String(ueber.length)],
      ["Zur Prüfung gemeldet", String(alle.filter(a => a.status === "zur_pruefung").length)],
    ] } },
    ...(ueber.length ? [{ ueberschrift: "Überfällig", tabelle: { kopf: ["Eintrag", "Verantwortlich", "Frist"], breiten: [56, 26, 18],
      zeilen: ueber.map(a => [a.titel || "", a.zustaendig || "", datumDe(a.faellig_am)]) } }] : []),
    ...(letzte.length ? [{ ueberschrift: "Letzte Tagesberichte", tabelle: { kopf: ["Datum", "Tätigkeiten", "Besonderheiten"], breiten: [14, 50, 36],
      zeilen: letzte.map(b => [datumDe(b.datum), String(b.taetigkeit || "").slice(0, 400), String(b.besonderheiten || "").slice(0, 300)]) } }] : []),
  ] };
}

// ── HTML für die PDF ───────────────────────────────────────────────────────
const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function fussText(firma) {
  return [firma?.name, [firma?.adresse, [firma?.plz, firma?.ort].filter(Boolean).join(" ")].filter(Boolean).join(", "), firma?.telefon, firma?.email].filter(Boolean).join(" · ");
}

export function berichtHtml(m, firma) {
  const logo = firma?.logo ? `<img class="logo" src="${firma.logo}"/>` : "";
  const abschnitt = a => {
    let h = a.ueberschrift ? `<h2>${esc(a.ueberschrift)}</h2>` : "";
    for (const p of a.absaetze || []) h += p ? `<p>${esc(p).replace(/\n/g, "<br/>")}</p>` : `<p class="linie">&nbsp;</p>`;
    if (a.tabelle) {
      const t = a.tabelle;
      h += `<table>${t.ohneKopf ? "" : `<tr>${t.kopf.map((k, i) => `<th style="width:${t.breiten?.[i] || ""}%">${esc(k)}</th>`).join("")}</tr>`}`
        + t.zeilen.map(z => `<tr>${z.map((c, i) => `<td${t.ohneKopf && i === 0 ? ' class="lbl"' : ""}>${esc(c).replace(/\n/g, "<br/>") || "&nbsp;"}</td>`).join("")}</tr>`).join("") + "</table>";
    }
    if (a.bilder?.length) {
      h += `<div class="bilder">${a.bilder.map(b => `<figure><div class="rahmen"><img src="${b.src}" crossorigin="anonymous"/>${b.markierung ? `<span class="pin" style="left:${b.markierung.x}%;top:${b.markierung.y}%"></span>` : ""}</div><figcaption>${esc(b.text)}</figcaption></figure>`).join("")}</div>`;
    }
    if (a.unterschriften) {
      h += `<div class="sig">${a.unterschriften.map(s => `<div><div class="sl"></div>Ort, Datum, Unterschrift ${esc(s)}</div>`).join("")}</div>`;
    }
    return `<section>${h}</section>`;
  };
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; } body { font-family: Helvetica, Arial, sans-serif; color: #16181D; font-size: 10.5pt; margin: 0; padding: 18mm 16mm; width: 210mm; }
  .kopf { display: flex; justify-content: space-between; border-bottom: 2px solid #16181D; padding-bottom: 8px; margin-bottom: 12px; }
  .logo { max-height: 48px; max-width: 160px; object-fit: contain; } h1 { font-size: 17pt; margin: 0 0 4px; } .meta { color: #555; line-height: 1.5; }
  h2 { font-size: 12pt; margin: 16px 0 6px; } p { margin: 4px 0; line-height: 1.45; } p.linie { border-bottom: 1px solid #BBB; height: 22px; }
  table { width: 100%; border-collapse: collapse; margin: 6px 0; } th, td { text-align: left; border-bottom: 1px solid #DDD; padding: 5px 4px; vertical-align: top; }
  th { font-size: 9pt; color: #555; font-weight: normal; } td.lbl { color: #555; width: 30%; }
  .bilder { display: flex; flex-wrap: wrap; gap: 3%; } figure { width: 31%; margin: 6px 0; } .rahmen { position: relative; }
  figure img { width: 100%; border-radius: 3px; display: block; } figcaption { font-size: 8.5pt; color: #555; margin-top: 2px; }
  .pin { position: absolute; width: 12px; height: 12px; margin: -6px 0 0 -6px; border-radius: 6px; background: #D92D20; border: 2px solid #fff; }
  .sig { display: flex; gap: 10%; margin-top: 36px; } .sig > div { flex: 1; font-size: 9pt; color: #555; } .sl { border-bottom: 1px solid #16181D; height: 40px; margin-bottom: 4px; }
  .fuss { margin-top: 16px; color: #777; font-size: 8.5pt; border-top: 1px solid #DDD; padding-top: 6px; }
  </style></head><body>
  <div class="kopf"><div><h1>${esc(m.titel)}</h1><div class="meta">${esc(m.projekt)}${m.ort ? `<br/>${esc(m.ort)}` : ""}<br/>Stand ${esc(m.datum)}</div></div>${logo}</div>
  ${m.abschnitte.map(abschnitt).join("")}
  <div class="fuss">${esc(fussText(firma))}</div>
  </body></html>`;
}
