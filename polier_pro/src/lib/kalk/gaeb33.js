// GAEB DA XML 3.3 für das Kalkulations-LV: Lesen (X81, X83, X84, X86) und Angebotsabgabe X84
// nach den Prüfkriterien des BVBS (Prüfdateien Bauausführung 2021/2024, AVA 2021).
//
// Lesen: echter XML-Baum statt Textsuche. Erfasst werden Titel mit ID und RNoPart, Positionen mit
// ID, RNoPart und RNoIndex (Index-Positionen wie 0010 A), Menge, Einheit, Bedarfs- und
// Wahlpositionen (Provis, ALNGroupNo/ALNSerNo), Pauschalen, Zuschlagspositionen (MarkupItem),
// Bieterangaben (TextComplement Kind="Bidder"), Unterbeschreibungen (SubDescr), Hinweise (Remark),
// Preise und Preisanteile, dazu der Kopf (Vergabenummern, BoQ-ID, Gliederung).
//
// Schreiben: X84 spiegelt die Struktur der Ausschreibung (gleiche IDs, Ordnungszahlen, Gliederung)
// und enthält je Position nur, was der Bieter beiträgt: Einheitspreis (UP), Gesamtbetrag (IT),
// Prozentsatz der Zuschlagspositionen, Antworten auf Bieterangaben und die Kennungen der
// Unterbeschreibungen. Summen je Titel und gesamt mit Umsatzsteuer. Wahlpositionen und
// Bedarfspositionen ohne Gesamtbetrag tragen IT 0 und zählen nicht zur Summe.

import { neueId, upMilli, gpCent, rundeMenge, rundeEp, inSumme, titelNachlassCent, titelIstAlternativ, titelPauschalCent } from "./lvBaum.js";

// ── XML ───────────────────────────────────────────────────────────────────
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const dekodieren = s => String(s).replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) =>
  e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e] ?? m);
// Adresse nach GAEB: Name1, Straße, PLZ und Ort sind Pflicht (Schema tgAddress), Längen begrenzt
export const adresseXml = (a = {}, ersatz = "k.A.") => `<Address><Name1>${esc(String(a.name || ersatz).slice(0, 40))}</Name1><Street>${esc(String(a.strasse || ersatz).slice(0, 40))}</Street>`
  + `<PCode>${esc(String(a.plz || ersatz).slice(0, 20))}</PCode><City>${esc(String(a.ort || ersatz).slice(0, 40))}</City></Address>`;
export const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Kleiner XML-Parser (GAEB-Dateien sind wohlgeformt). Knoten: { tag (ohne Präfix), attrs, kinder: [Knoten | String] }
export function xmlLesen(text) {
  const s = String(text).replace(/^﻿/, "");
  const wurzel = { tag: "#", attrs: {}, kinder: [] };
  const stapel = [wurzel];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(s))) {
    const oben = stapel[stapel.length - 1];
    if (m[1] != null) oben.kinder.push(m[1]);
    else if (m[2]) { if (stapel.length > 1) stapel.pop(); }
    else if (m[3]) {
      const attrs = {};
      for (const a of m[4].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1].replace(/^.*:/, "")] = dekodieren(a[2] ?? a[3]);
      const k = { tag: m[3].replace(/^.*:/, ""), attrs, kinder: [] };
      oben.kinder.push(k);
      if (!m[5]) stapel.push(k);
    } else if (m[6] != null && !m[0].startsWith("<")) { if (m[6].trim() || stapel.length > 2) oben.kinder.push(dekodieren(m[6])); }
  }
  return wurzel.kinder.find(k => typeof k === "object") || null;
}
const elemente = n => (n?.kinder || []).filter(k => typeof k === "object");
const kind = (n, tag) => elemente(n).find(k => k.tag === tag) || null;
const kinder = (n, tag) => elemente(n).filter(k => k.tag === tag);
const roh = n => (n ? n.kinder.map(k => (typeof k === "string" ? k : roh(k))).join("") : "");
const wert = (n, tag) => { const k = kind(n, tag); return k ? roh(k).trim() : null; };
const zahl = v => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);
const tief = (n, tag) => { if (!n) return null; for (const k of elemente(n)) { if (k.tag === tag) return k; const t = tief(k, tag); if (t) return t; } return null; };

// Fließtext: Absätze (<p>, <br/>, <div>) als Zeilenumbrüche, Bieterangaben als Lücke „…“
export function textAus(n, { bieterLuecke = "…" } = {}) {
  const teile = [];
  const lauf = k => {
    if (typeof k === "string") { teile.push(k.replace(/\s+/g, " ")); return; }
    if (k.tag === "br") { teile.push("\n"); return; }
    if (k.tag === "image") return;
    if (k.tag === "TextComplement") {
      const cap = roh(kind(k, "ComplCaption")).trim(), body = roh(kind(k, "ComplBody")).trim(), tail = roh(kind(k, "ComplTail")).trim();
      teile.push([cap, k.attrs.Kind === "Bidder" ? (body && !/^\.+$/.test(body) ? body : bieterLuecke) : body, tail].filter(Boolean).join(" "));
      return;
    }
    if (k.tag === "td" && teile.length && !/[\n\t ]$/.test(String(teile.at(-1)))) teile.push("  ");
    const block = k.tag === "p" || k.tag === "div" || k.tag === "tr";
    if (block && teile.length && !String(teile.at(-1)).endsWith("\n")) teile.push("\n");
    k.kinder.forEach(lauf);
    if (block) teile.push("\n");
  };
  if (n) n.kinder.forEach(lauf);
  return teile.join("").split("\n").map(z => z.replace(/[ \t]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// ── Lesen ─────────────────────────────────────────────────────────────────
function itemLesen(it) {
  const desc = kind(it, "Description");
  const ct = kind(desc, "CompleteText");
  const detail = kind(ct, "DetailTxt");
  const outl = tief(kind(ct, "OutlineText"), "TextOutlTxt");
  const bieter = [];
  for (const tc of detail ? alleTC(detail) : []) {
    bieter.push({ markLbl: tc.attrs.MarkLbl || "", kind: tc.attrs.Kind || "", caption: roh(kind(tc, "ComplCaption")).trim(), tail: roh(kind(tc, "ComplTail")).trim(),
      body: roh(kind(tc, "ComplBody")).trim() });
  }
  const sub = kinder(it, "SubDescr").map(sd => ({ no: wert(sd, "SubDNo") || "", qty: zahl(wert(sd, "Qty")), qu: wert(sd, "QU") || "",
    text: textAus(kind(kind(kind(sd, "Description"), "CompleteText"), "DetailTxt")) || textAus(kind(sd, "Description")) }));
  const upComp = {};
  for (let i = 1; i <= 6; i++) { const v = zahl(wert(it, `UPComp${i}`)); if (v != null) upComp[i] = v; }
  const langtext = textAus(detail);
  const kurz = textAus(outl);
  return {
    art: it.tag === "MarkupItem" ? "markup" : "item", id: it.attrs.ID || "", rno: it.attrs.RNoPart || "", index: it.attrs.RNoIndex || "",
    qty: zahl(wert(it, "Qty")) ?? zahl(wert(it, "PredQty")), qtyTBD: wert(it, "QtyTBD") === "Yes", qu: wert(it, "QU") || "",
    provis: wert(it, "Provis") || "", aln: wert(it, "ALNGroupNo") != null ? { gruppe: wert(it, "ALNGroupNo"), ser: wert(it, "ALNSerNo") } : null,
    lumpSum: wert(it, "LumpSumItem") === "Yes", hourIt: wert(it, "HourIt") === "Yes", notAppl: wert(it, "NotAppl") === "Yes",
    kurztext: kurz || langtext.split("\n")[0] || "", langtext, bieter: bieter.filter(b => b.kind === "Bidder"), sub,
    up: zahl(wert(it, "UP")), it: zahl(wert(it, "IT")), upComp, rabatt: zahl(wert(it, "DiscountPcnt")), markupIt: wert(it, "MarkupIt") === "Yes",
    refs: kinder(it, "MarkupSubQty").map(m => ({ idRef: kind(m, "RefItem")?.attrs.IDRef || "", subQty: zahl(wert(m, "SubQty")) })).filter(r => r.idRef),
    markupType: wert(it, "MarkupType") || "", markup: zahl(wert(it, "Markup")), itMarkup: zahl(wert(it, "ITMarkup")),
    stlk: elemente(desc).find(k => k.tag === "StLNo" && k.attrs.Type === "StLK") ? roh(elemente(desc).find(k => k.tag === "StLNo" && k.attrs.Type === "StLK")).trim() : null,
  };
}
function alleTC(n) { const l = []; const lauf = k => { for (const c of elemente(k)) { if (c.tag === "TextComplement") l.push(c); else lauf(c); } }; lauf(n); return l; }

function bodyLesen(body) {
  const l = [];
  for (const k of elemente(body)) {
    if (k.tag === "BoQCtgy") {
      const tot = kind(k, "Totals");
      l.push({ art: "ctgy", id: k.attrs.ID || "", rno: k.attrs.RNoPart || "", alnb: wert(k, "ALNBGroupNo") != null ? { gruppe: wert(k, "ALNBGroupNo"), ser: wert(k, "ALNBSerNo") } : null, lbl: textAus(kind(k, "LblTx")), kinder: bodyLesen(kind(k, "BoQBody")),
        total: zahl(wert(tot, "Total")), nachlassPcnt: zahl(wert(tot, "DiscountPcnt")), nachlassAmt: zahl(wert(tot, "DiscountAmt")), totAfterDisc: zahl(wert(tot, "TotAfterDisc")), lsum: zahl(wert(tot, "TotalLSUM")) });
    }
    else if (k.tag === "Itemlist") for (const it of elemente(k)) {
      if (it.tag === "Remark") l.push({ art: "remark", id: it.attrs.ID || "", text: textAus(kind(kind(kind(it, "Description"), "CompleteText"), "DetailTxt")) || textAus(it) });
      else if (it.tag === "Item" || it.tag === "MarkupItem") l.push(itemLesen(it));
    }
    else if (k.tag === "Remark") l.push({ art: "remark", id: k.attrs.ID || "", text: textAus(kind(kind(kind(k, "Description"), "CompleteText"), "DetailTxt")) || textAus(k) });
  }
  return l;
}

export function gaebLesen(text) {
  const g = xmlLesen(text);
  if (!g || g.tag !== "GAEB") throw new Error("Keine GAEB-DA-XML-Datei");
  const award = kind(g, "Award");
  const boq = kind(award, "BoQ");
  if (!boq) throw new Error("Die Datei enthält kein Leistungsverzeichnis (BoQ)");
  const info = kind(boq, "BoQInfo");
  const own = kind(award, "OWN");
  const totals = kind(info, "Totals");
  const kopf = {
    version: wert(kind(g, "GAEBInfo"), "Version") || "", dp: zahl(wert(award, "DP")),
    namePrj: wert(kind(g, "PrjInfo"), "NamePrj") || "", lblPrj: wert(kind(g, "PrjInfo"), "LblPrj") || "",
    dpNo: wert(own, "DPNo") || wert(kind(award, "CTR"), "DPNo") || "", awardNo: wert(own, "AwardNo") || wert(kind(award, "CTR"), "AwardNo") || "",
    auftraggeber: wert(kind(own, "Address"), "Name1") || "",
    boqId: boq.attrs.ID || "", name: wert(info, "Name") || "", lblBoq: wert(info, "LblBoQ") || "",
    bkdn: kinder(info, "BoQBkdn").map(b => ({ type: wert(b, "Type"), lbl: wert(b, "LblBoQBkdn"), length: zahl(wert(b, "Length")), num: wert(b, "Num"), alignment: wert(b, "Alignment") })),
    upKomp: Object.fromEntries([1, 2, 3, 4, 5, 6].map(i => [i, wert(info, `LblUPComp${i}`)]).filter(([, v]) => v)),
    total: zahl(wert(totals, "Total")), vat: zahl(wert(totals, "VAT")),
  };
  return { kopf, baum: bodyLesen(kind(boq, "BoQBody")) };
}

// ── In Kalkulations-Knoten ────────────────────────────────────────────────
const ozVon = (pfad, index) => [...pfad, ...(index ? [index] : [])].join(".");
export function gaebInKnoten({ kopf, baum }) {
  const knoten = [];
  const lauf = (liste, parent, pfad) => {
    let sort = 0;
    for (const e of liste) {
      sort += 1024;
      if (e.art === "ctgy") {
        const t = { id: neueId(), parent_id: parent, sort, typ: "titel", oz: [...pfad, e.rno].join("."), art: "normal", kurztext: e.lbl || `Titel ${e.rno}`, langtext: "",
          menge: 0, einheit: "", ep: 0, rabatt: 0, stlk: null,
          extra: { gaeb: { id: e.id, rno: e.rno, ...(e.nachlassPcnt ? { nachlass: { pcnt: e.nachlassPcnt } } : e.nachlassAmt ? { nachlass: { amt: e.nachlassAmt } } : {}), ...(e.alnb ? { alnb: e.alnb } : {}), ...(e.lsum != null ? { lsum: e.lsum } : {}) } } };
        knoten.push(t);
        lauf(e.kinder, t.id, [...pfad, e.rno]);
      } else if (e.art === "remark") {
        if (!e.text) continue;
        const [kurz, ...rest] = e.text.split("\n");
        knoten.push({ id: neueId(), parent_id: parent, sort, typ: "hinweis", oz: "", art: "normal", kurztext: kurz.slice(0, 500), langtext: rest.join("\n").trim(),
          menge: 0, einheit: "", ep: 0, rabatt: 0, stlk: null, extra: { gaeb: { id: e.id, remark: true } } });
      } else {
        const markup = e.art === "markup";
        const alternativ = e.aln && e.aln.ser != null && String(e.aln.ser) !== "0";
        // Entfallene Positionen (NotAppl) zählen wie Bedarfspositionen ohne Gesamtbetrag nicht zur Summe
        const art = markup ? "pauschal" : alternativ ? "alternativ" : e.notAppl || e.provis === "WithoutTotal" ? "bedarf" : e.provis === "WithTotal" ? "bedarf_mit" : e.lumpSum ? "pauschal" : "normal";
        const g = { id: e.id, rno: e.rno, ...(e.index ? { index: e.index } : {}), ...(e.aln ? { aln: e.aln } : {}), ...(e.provis ? { provis: e.provis } : {}),
          ...(e.bieter.length ? { bieter: e.bieter.map(b => ({ markLbl: b.markLbl, caption: b.caption, tail: b.tail, antwort: /^\.+$/.test(b.body) ? "" : b.body })) } : {}),
          ...(e.sub.length ? { sub: e.sub } : {}), ...(markup ? { markup: { typ: e.markupType || "AllInCat", prozent: e.markup, ...(e.refs.length ? { refs: e.refs } : {}) } } : {}),
          ...(e.markupIt ? { markupIt: true } : {}), ...(e.notAppl ? { notAppl: true } : {}), ...(e.lumpSum ? { lumpSum: true } : {}),
          ...(Object.keys(e.upComp).length ? { upComp: e.upComp } : {}), ...(e.qtyTBD ? { qtyTBD: true } : {}), ...(e.hourIt ? { hourIt: true } : {}) };
        const subText = e.sub.length ? `\n\n${e.sub.map(s => `Unterbeschreibung ${s.no}${s.qty != null ? ` (${String(rundeMenge(s.qty)).replace(".", ",")} ${s.qu})` : ""}: ${s.text}`).join("\n")}` : "";
        knoten.push({ id: neueId(), parent_id: parent, sort, typ: "position", oz: ozVon([...pfad, e.rno], e.index), art,
          kurztext: (e.kurztext || "").slice(0, 500), langtext: (e.langtext === e.kurztext ? "" : e.langtext) + subText,
          menge: markup ? 1 : rundeMenge(e.qty ?? 0), einheit: markup ? "%" : e.qu, ep: markup ? 0 : rundeEp(e.up ?? 0), rabatt: markup ? 0 : Number(e.rabatt) || 0, stlk: e.stlk || null, extra: { gaeb: g } });
      }
    }
  };
  lauf(baum, null, []);
  return { knoten, kopf: { ...kopf, baum: undefined } };
}

// Zuschlagspositionen (MarkupItem) nach Art der Basis, wie in den BVBS-Prüfdateien:
//   AllInCat      vorstehende Positionen derselben Liste seit dem letzten Zuschlagsblock
//                 (zwei Zuschläge direkt hintereinander haben dieselbe Basis)
//   IdentAsMark   alle als zuschlagspflichtig gekennzeichneten Positionen der Liste (MarkupIt)
//   ListInSubQty  die genannten Positionen (RefItem), auf Wunsch mit eigener Teilmenge
// Liefert Basis je Zuschlagsposition in Cent.
export function zuschlagBasen(knoten) {
  const basen = new Map();
  const nachParent = new Map(), nachGaebId = new Map();
  for (const k of knoten) {
    const p = k.parent_id || null; if (!nachParent.has(p)) nachParent.set(p, []); nachParent.get(p).push(k);
    if (k.extra?.gaeb?.id) nachGaebId.set(k.extra.gaeb.id, k);
  }
  for (const liste of nachParent.values()) {
    liste.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
    let offen = 0, nachZuschlag = false;
    const markiert = liste.filter(k => k.typ === "position" && k.extra?.gaeb?.markupIt && inSumme(k)).reduce((s, k) => s + gpCent(k), 0);
    for (const k of liste) {
      if (k.typ !== "position") continue;
      const m = k.extra?.gaeb?.markup;
      if (m) {
        let b = offen;
        if (m.typ === "IdentAsMark") b = markiert;
        if (m.typ === "ListInSubQty") b = (m.refs || []).reduce((s, r) => {
          const ref = nachGaebId.get(r.idRef);
          return ref ? s + (r.subQty != null ? gpCent({ ...ref, menge: r.subQty }) : gpCent(ref)) : s;
        }, 0);
        basen.set(k.id, b);
        nachZuschlag = true;
        continue;
      }
      if (nachZuschlag) { offen = 0; nachZuschlag = false; }
      if (inSumme(k)) offen += gpCent(k);
    }
  }
  return basen;
}

// Betrag der Zuschlagspositionen als EP (Menge 1) nachziehen. Liefert Änderungen.
export function zuschlaegeNachziehen(knoten) {
  const basen = zuschlagBasen(knoten);
  const aendern = [];
  for (const k of knoten) {
    const m = k.extra?.gaeb?.markup;
    if (k.typ !== "position" || !m) continue;
    const basis = basen.get(k.id) || 0;
    const ep = Math.round(basis * (Number(m.prozent) || 0) / 100) / 100;
    if (Math.abs((Number(k.ep) || 0) - ep) > 0.0001 || Number(k.menge) !== 1 || m.basis !== basis / 100)
      aendern.push({ id: k.id, felder: { ep, menge: 1, extra: { ...k.extra, gaeb: { ...k.extra.gaeb, markup: { ...m, basis: basis / 100 } } } } });
  }
  return { aendern };
}

// ── X84 schreiben ─────────────────────────────────────────────────────────
const f3 = m => (Number(m) / 1000).toFixed(3);   // UP aus Zehntelcent
const f2 = c => (Number(c) / 100).toFixed(2);
const tc = (markLbl, antwort) => (String(antwort ?? "").trim()
  ? `<TextComplement MarkLbl="${esc(markLbl)}" Kind="Bidder"><ComplBody><span>${esc(antwort)}</span></ComplBody></TextComplement>`
  : `<TextComplement MarkLbl="${esc(markLbl)}" Kind="Bidder" Empty="Yes"><ComplBody><span/></ComplBody></TextComplement>`);

// knoten: Kalkulations-LV; kopf: aus gaebLesen (oder leer bei eigenem LV);
// optionen: { bieter: { name, strasse, plz, ort }, mwst, nachlass, datum, zeit, phase }
export function x84Schreiben(knoten, kopf = {}, { bieter = {}, mwst = 19, nachlass = 0, datum = new Date().toLocaleDateString("sv-SE"), zeit = new Date().toTimeString().slice(0, 8), phase = 84 } = {}) {
  const warnungen = [];
  let n = 0;
  const genId = p => `${p}${(++n).toString(16).toUpperCase().padStart(6, "0")}`;
  const nachParent = new Map();
  for (const k of knoten) { const p = k.parent_id || null; if (!nachParent.has(p)) nachParent.set(p, []); nachParent.get(p).push(k); }
  for (const l of nachParent.values()) l.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  const tiefe = { titel: 0, item: 4, index: false };
  const rnoTitel = t => t.extra?.gaeb?.rno || String(t.oz || "").split(".").pop() || "";
  const rnoPos = k => k.extra?.gaeb?.rno || (k.extra?.gaeb?.index ? String(k.oz).split(".").slice(-2)[0] : String(k.oz || "").split(".").pop()) || "";
  let positionen = 0;

  const basen = zuschlagBasen(knoten);
  const itemXml = k => {
    const markupBasis = basen.get(k.id) || 0;
    const g = k.extra?.gaeb || {};
    const idx = g.index ? ` RNoIndex="${esc(g.index)}"` : "";
    if (g.index) tiefe.index = true;
    const rno = rnoPos(k);
    tiefe.item = Math.max(tiefe.item, rno.length);
    positionen++;
    if (g.markup) {
      const pz = g.markup.prozent == null || g.markup.prozent === "" ? NaN : Number(g.markup.prozent);
      if (!Number.isFinite(pz)) warnungen.push(`Zuschlagsposition ${k.oz}: Prozentsatz fehlt`);
      const it = Math.round(markupBasis * (Number.isFinite(pz) ? pz : 0) / 100);
      return { xml: `<MarkupItem ID="${esc(g.id || genId("MI"))}" RNoPart="${esc(rno)}"${idx}><ITMarkup>${f2(markupBasis)}</ITMarkup><Markup>${(Number.isFinite(pz) ? pz : 0).toFixed(2)}</Markup><IT>${f2(it)}</IT></MarkupItem>`, it, zaehlt: true };
    }
    const zaehlt = inSumme(k);
    const it = zaehlt ? gpCent(k) : 0;
    if (zaehlt && !(Number(k.ep) > 0) && Number(k.menge)) warnungen.push(`Position ${k.oz}: kein Einheitspreis`);
    const komp = g.upComp && Object.keys(g.upComp).length ? Object.entries(g.upComp).map(([i, v]) => `<UPComp${i}>${Number(v).toFixed(3)}</UPComp${i}>`).join("") : "";
    for (const b of g.bieter || []) if (!String(b.antwort || "").trim()) warnungen.push(`Position ${k.oz}: Bieterangabe ${b.markLbl}${b.caption ? ` „${b.caption}“` : ""} ist leer`);
    const desc = (g.bieter || []).length ? `<Description><CompleteText><DetailTxt>${g.bieter.map(b => tc(b.markLbl, b.antwort)).join("")}</DetailTxt></CompleteText></Description>` : "";
    const sub = (g.sub || []).map(s => `<SubDescr><SubDNo>${esc(s.no)}</SubDNo></SubDescr>`).join("");
    const nl = Number(k.rabatt) ? `<DiscountPcnt>${Number(k.rabatt).toFixed(2)}</DiscountPcnt>` : "";
    const up = Number(k.rabatt) ? BigInt(Math.round(Number(k.ep) * 1000)) : upMilli(k);
    return { xml: `<Item ID="${esc(g.id || genId("IT"))}" RNoPart="${esc(rno)}"${idx}><UP>${f3(up)}</UP>${komp}${nl}<IT>${f2(it)}</IT>${desc}${sub}</Item>`, it, zaehlt };
  };

  const bodyXml = (parent, ebene) => {
    let xml = "<BoQBody>", summe = 0, items = "";
    const flush = () => { if (items) { xml += `<Itemlist>${items}</Itemlist>`; items = ""; } };
    let liste = nachParent.get(parent) || [];
    // GAEB erlaubt auf einer Ebene entweder Titel oder Positionen: lose Positionen neben Titeln
    // kommen in einen eigenen Titel „Sonstige Positionen“
    if (liste.some(k => k.typ === "titel") && liste.some(k => k.typ === "position")) {
      const lose = liste.filter(k => k.typ === "position");
      const nrn = new Set(liste.filter(k => k.typ === "titel").map(rnoTitel));
      let rno = "99"; for (let i = 99; i > 0 && nrn.has(String(i)); i--) rno = String(i - 1).padStart(2, "0");
      const sammel = { id: `__sammel_${parent ?? "wurzel"}`, parent_id: parent, typ: "titel", sort: Infinity, oz: rno, kurztext: "Sonstige Positionen", extra: { gaeb: { rno } } };
      nachParent.set(sammel.id, lose.map(k => ({ ...k, parent_id: sammel.id })));
      liste = [...liste.filter(k => k.typ !== "position"), sammel];
      warnungen.push(`${lose.length} Positionen ohne Titel stehen neben Titeln; sie gehen als Titel ${rno} „Sonstige Positionen“ in die Datei.`);
    }
    for (const k of liste) {
      if (k.typ === "titel") {
        flush();
        tiefe.titel = Math.max(tiefe.titel, ebene + 1);
        const inner = bodyXml(k.id, ebene + 1);
        const lsum = titelPauschalCent(k);
        const basis = lsum ?? inner.summe;
        const nl = titelNachlassCent(k, basis);
        const n = k.extra?.nachlass || k.extra?.gaeb?.nachlass;
        if (!titelIstAlternativ(k)) summe += basis - nl;
        const nlXml = (lsum != null ? `<TotalLSUM>${f2(lsum)}</TotalLSUM>` : "")
          + (nl ? (n.pcnt != null && Number(n.pcnt) ? `<DiscountPcnt>${Number(n.pcnt).toFixed(2)}</DiscountPcnt>` : `<DiscountAmt>${f2(nl)}</DiscountAmt>`) + `<TotAfterDisc>${f2(basis - nl)}</TotAfterDisc>` : "");
        xml += `<BoQCtgy ID="${esc(k.extra?.gaeb?.id || genId("CT"))}" RNoPart="${esc(rnoTitel(k))}">${inner.xml}<Totals><Total>${f2(inner.summe)}</Total>${nlXml}</Totals></BoQCtgy>`;
      } else if (k.typ === "position") {
        const r = itemXml(k);
        items += r.xml;
        if (r.zaehlt) summe += r.it;
      }
    }
    flush();
    return { xml: `${xml}</BoQBody>`, summe };
  };
  const { xml: body, summe } = bodyXml(null, 0);

  const bkdn = kopf.bkdn?.length ? kopf.bkdn : [
    ...Array.from({ length: Math.max(1, tiefe.titel) }, () => ({ type: "BoQLevel", length: 2, num: "Yes" })),
    { type: "Item", length: tiefe.item, num: "Yes" }, ...(tiefe.index ? [{ type: "Index", length: 1, num: "No", alignment: "left" }] : [])];
  const bkdnXml = bkdn.map(b => `<BoQBkdn><Type>${esc(b.type)}</Type>${b.lbl ? `<LblBoQBkdn>${esc(b.lbl)}</LblBoQBkdn>` : ""}<Length>${b.length}</Length><Num>${esc(b.num || "Yes")}</Num>${b.alignment ? `<Alignment>${esc(b.alignment)}</Alignment>` : ""}</BoQBkdn>`).join("");
  const nl = Math.round(summe * (Number(nachlass) || 0) / 100);
  const netto = summe - nl;
  const ust = Math.round(netto * (Number(mwst) || 0) / 100);
  const totals = `<Totals><Total>${f2(summe)}</Total>${nl ? `<DiscountPcnt>${Number(nachlass).toFixed(2)}</DiscountPcnt><DiscountAmt>${f2(nl)}</DiscountAmt><TotAfterDisc>${f2(netto)}</TotAfterDisc>` : ""}<VAT>${Number(mwst).toFixed(2)}</VAT><VATAmount>${f2(ust)}</VATAmount><TotalGross>${f2(netto + ust)}</TotalGross></Totals>`;
  const adr = adresseXml({ name: bieter.name || "Bieter", ...bieter });
  if (!bieter.strasse || !bieter.plz || !bieter.ort) warnungen.push("Anschrift des Bieters unvollständig (Firmendaten): in der Datei steht „k.A.“.");
  const text = `<?xml version="1.0" encoding="UTF-8"?>
<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA${phase}/3.3"><GAEBInfo><Version>3.3</Version><VersDate>2021-05</VersDate><Date>${datum}</Date><Time>${zeit}</Time><ProgSystem>Polaris</ProgSystem><ProgName>Polaris Kalkulation</ProgName></GAEBInfo>`
    + `<PrjInfo><NamePrj>${esc(String(kopf.namePrj || kopf.lblPrj || "Angebot").slice(0, 60))}</NamePrj>${kopf.lblPrj ? `<LblPrj>${esc(String(kopf.lblPrj).slice(0, 100))}</LblPrj>` : ""}</PrjInfo>`
    + `<Award><DP>${phase}</DP><AwardInfo><Cur>EUR</Cur><CurLbl>Euro</CurLbl></AwardInfo><CTR>${adr}${kopf.dpNo ? `<DPNo>${esc(String(kopf.dpNo).slice(0, 60))}</DPNo>` : ""}${kopf.awardNo ? `<AwardNo>${esc(String(kopf.awardNo).slice(0, 60))}</AwardNo>` : ""}</CTR>`
    + `<BoQ ID="${esc(kopf.boqId || genId("BQ"))}"><BoQInfo><Name>${esc(String(kopf.name || "LV").slice(0, 20))}</Name>${bkdnXml}${totals}</BoQInfo>${body}</BoQ></Award></GAEB>
`;
  return { text, warnungen, positionen, summe: summe / 100, netto: netto / 100, brutto: (netto + ust) / 100 };
}

// Preise aus einer Angebotsabgabe (X84) oder Auftragserteilung (X86) in ein bestehendes LV übernehmen.
// Zuordnung über die GAEB-ID, sonst über die Ordnungszahl. Liefert Änderungen und Zähler.
export function preiseUebernehmen(knoten, gaeb) {
  const nachId = new Map(), nachOz = new Map();
  const lauf = (b, p) => { for (const e of b) {
    if (e.art === "ctgy") { nachId.set(e.id, e); nachOz.set("T" + [...p, e.rno].join("."), e); lauf(e.kinder, [...p, e.rno]); }
    else if (e.art !== "remark") { nachId.set(e.id, e); nachOz.set([...p, e.rno, ...(e.index ? [e.index] : [])].join("."), e); }
  } };
  lauf(gaeb.baum, []);
  const aendern = [];
  let gefunden = 0;
  for (const k of knoten) {
    if (k.typ !== "position" && k.typ !== "titel") continue;
    const e = (k.extra?.gaeb?.id && nachId.get(k.extra.gaeb.id)) || nachOz.get(k.typ === "titel" ? `T${k.oz}` : k.oz);
    if (!e) continue;
    const g = { ...(k.extra?.gaeb || {}) };
    const felder = {};
    if (k.typ === "titel") {
      if (e.lsum != null) g.lsum = e.lsum; else delete g.lsum;
      if (e.nachlassPcnt) g.nachlass = { pcnt: e.nachlassPcnt }; else if (e.nachlassAmt) g.nachlass = { amt: e.nachlassAmt }; else delete g.nachlass;
    } else {
      gefunden++;
      if (e.art === "markup") { if (g.markup) g.markup = { ...g.markup, prozent: e.markup }; }
      else { felder.ep = rundeEp(e.up ?? 0); felder.rabatt = Number(e.rabatt) || 0; }
      if (g.bieter?.length && e.bieter?.length) g.bieter = g.bieter.map(b => { const a = e.bieter.find(x => x.markLbl === b.markLbl); return a && !/^\.+$|^''$/.test(a.body) ? { ...b, antwort: a.body } : b; });
    }
    aendern.push({ id: k.id, felder: { ...felder, extra: { ...k.extra, gaeb: g } } });
  }
  return { aendern, gefunden };
}
