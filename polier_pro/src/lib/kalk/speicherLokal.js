// Kalkulationsdaten ohne Server: für den Demo-Modus (ohne Supabase-Anmeldung)
// und die Testumgebung. Verhält sich wie speicherSupabase.js inkl. der
// Datenbankregeln (gesperrte Stände unveränderlich, Summe beim Sperren
// eingefroren, Protokoll), damit die Oberfläche in beiden Fällen gleich
// reagiert. Persistenz optional über ein localStorage-ähnliches Objekt.

import { neueId, summen } from "./lvBaum.js";

const SCHLUESSEL = "polaris-kalkulation-demo";
const jetzt = () => new Date().toISOString();
const kopie = x => JSON.parse(JSON.stringify(x));

function leer() {
  return { gesellschaften: [{ id: "g-haupt", name: "Hauptgesellschaft", parent_id: null, kuerzel: "" }], projekte: [], staende: [], knoten: [], ansaetze: [], vergaben: [], aufmass: [], nachtraege: [], rechnungen: [], nu_rechnungen: [], leistungsmeldungen: [], protokoll: [] };
}

// Regeln für den Schriftverkehr (auch als Trigger in supabase-schriftverkehr.sql)
const GESPERRT_NACH_VERSAND = ["art", "richtung", "betreff", "text", "felder", "partner", "datum", "bezug_id"];
export function schreibenPruefen(s, alt, finde, projektId, fehler) {
  if (!["aus", "ein"].includes(s.richtung)) fehler("Schreiben ungültig");
  if (!["entwurf", "versendet", "eingegangen", "erledigt", "storniert"].includes(s.status)) fehler("Schreiben ungültig");
  if (s.richtung === "ein" && s.status === "entwurf") fehler("Schreiben ungültig");
  if (s.bezug_id) { const b = finde(s.bezug_id); if (!b || b.kalk_projekt_id !== projektId) fehler("Das Bezugsschreiben gehört nicht zu diesem Projekt"); }
  if (s.richtung === "aus" && s.status !== "entwurf" && s.status !== "storniert") {
    if (!s.versand?.am || !s.versand?.art) fehler("Bitte Versandart und Versanddatum angeben");
    if (!String(s.text || "").trim()) fehler("Das Schreiben hat keinen Text");
  }
  if (!alt) return;
  if (alt.status === "storniert") {
    const ohne = x => { const { notiz, updated_at, created_at, kalk_projekt_id, nummer, ...rest } = x; return JSON.stringify(rest); }; // eslint-disable-line no-unused-vars
    if (ohne(alt) !== ohne({ ...alt, ...s })) fehler("Ein storniertes Schreiben lässt sich nicht mehr ändern");
  }
  if (alt.richtung === "aus" && alt.status !== "entwurf") {
    if (s.status === "entwurf") fehler("Ein versendetes Schreiben lässt sich nicht zurück in den Entwurf holen");
    if (GESPERRT_NACH_VERSAND.some(k => JSON.stringify(alt[k] ?? null) !== JSON.stringify(s[k] ?? null))
      || alt.versand?.am !== s.versand?.am || alt.versand?.art !== s.versand?.art)
      fehler("Versendete Schreiben bleiben unverändert; für Ergänzungen ein neues Schreiben anlegen");
  }
}

export function lokalSpeicher({ speicher = null, start = null, verzoegerung = 0 } = {}) {
  let d;
  try { d = speicher ? JSON.parse(speicher.getItem(SCHLUESSEL) || "null") : null; } catch { d = null; }
  if (!d) d = start ? { ...leer(), ...kopie(start) } : leer();
  if (!d.ansaetze) d.ansaetze = [];
  if (!d.vergaben) d.vergaben = [];
  for (const t of ["projekte", "staende", "knoten", "protokoll", "aufmass", "nachtraege", "rechnungen", "nu_rechnungen", "leistungsmeldungen", "abschnittsmeldungen", "plaene", "planstaende", "planversand", "bestellungen", "schriftverkehr"]) if (!d[t]) d[t] = [];
  // Meldungen kommen auch aus der App-Ansicht (eigene Speicher-Instanz im
  // selben Browser). Vor jedem Sichern mit dem gespeicherten Stand mischen,
  // damit keine Instanz die Meldungen der anderen überschreibt.
  const geloeschteMeldungen = new Set();
  const meldungenMischen = () => {
    let fremd = [];
    try { fremd = JSON.parse(speicher?.getItem(SCHLUESSEL) || "null")?.abschnittsmeldungen || []; } catch { fremd = []; }
    const je = new Map(d.abschnittsmeldungen.map(m => [m.id, m]));
    for (const m of fremd) { if (geloeschteMeldungen.has(m.id)) continue; const e = je.get(m.id); if (!e || String(m.updated_at) > String(e.updated_at)) je.set(m.id, m); }
    d.abschnittsmeldungen = [...je.values()];
    // Empfangsbestätigungen aus dem Planportal (anderer Tab, gleicher Browser) übernehmen
    let fremdVersand = [];
    try { fremdVersand = JSON.parse(speicher?.getItem(SCHLUESSEL) || "null")?.planversand || []; } catch { fremdVersand = []; }
    for (const f of fremdVersand) {
      const e = d.planversand.find(v => v.id === f.id);
      if (!e) continue;
      for (const k of ["geoeffnet_am", "bestaetigt_am", "bestaetigt_name"]) if (f[k] && !e[k]) e[k] = f[k];
    }
  };
  const sichern = () => { meldungenMischen(); try { speicher?.setItem(SCHLUESSEL, JSON.stringify(d)); } catch { /* voll */ } };
  const warte = () => (verzoegerung ? new Promise(r => setTimeout(r, verzoegerung)) : Promise.resolve());
  const fehler = text => { const e = new Error(text); e.nutzerText = text; throw e; };
  const protokoll = (tabelle, datensatz_id, kalk_projekt_id, stand_id, aktion, aenderung) =>
    d.protokoll.push({ id: d.protokoll.length + 1, folge: d.protokoll.length + 1, tabelle, datensatz_id, kalk_projekt_id, stand_id, aktion, aenderung, user_id: "demo", zeit: jetzt() });
  const stand = id => d.staende.find(s => s.id === id) || fehler("Stand nicht gefunden");
  const offen = id => { if (stand(id).gesperrt) fehler("Der Stand ist gesperrt. Für Änderungen einen neuen Stand anlegen."); };
  const standSumme = id => summen(d.knoten.filter(k => k.stand_id === id)).gesamt;

  // Tabelle mit Laden/Speichern/Löschen je Projekt, Protokoll und Regeln wie in der Datenbank
  function einfacheTabelle(name, tabelle, wort, { pruefen = () => {}, loeschenPruefen = () => {}, nummer = false } = {}) {
    return {
      async [`${name.replace(/_(\w)/g, (_, c) => c.toUpperCase())}Laden`](projektId) {
        await warte();
        return kopie(d[name].filter(x => x.kalk_projekt_id === projektId).sort((a, b) => (a.nummer ?? 0) - (b.nummer ?? 0) || String(a.created_at).localeCompare(String(b.created_at))));
      },
      async [`${wort}Speichern`](projektId, x) {
        await warte();
        const alt = d[name].find(y => y.id === x.id);
        pruefen(x, projektId, alt);
        const neu = { ...kopie(x), kalk_projekt_id: projektId, updated_at: jetzt() };
        if (alt) {
          const diff = {};
          for (const [k, w] of Object.entries(neu)) if (k !== "updated_at" && JSON.stringify(alt[k] ?? null) !== JSON.stringify(w ?? null)) diff[k] = [alt[k] ?? null, w];
          Object.assign(alt, neu);
          if (Object.keys(diff).length) protokoll(tabelle, x.id, projektId, x.stand_id || null, "aendern", diff);
        } else {
          if (nummer) neu.nummer = neu.nummer || Math.max(0, ...d[name].filter(y => y.kalk_projekt_id === projektId).map(y => y.nummer || 0)) + 1;
          neu.created_at = jetzt();
          d[name].push(neu);
          protokoll(tabelle, x.id, projektId, x.stand_id || null, "anlegen", { kurz: x.titel || x.nummer || "" });
        }
        sichern();
        return kopie(d[name].find(y => y.id === x.id));
      },
      async [`${wort}Loeschen`](id) {
        await warte();
        const x = d[name].find(y => y.id === id);
        if (!x) return;
        loeschenPruefen(x);
        d[name] = d[name].filter(y => y.id !== id);
        protokoll(tabelle, id, x.kalk_projekt_id, x.stand_id || null, "loeschen", { kurz: x.titel || x.nummer || "" });
        sichern();
      },
    };
  }

  return {
    art: "lokal",

    async gesellschaftenLaden() { await warte(); return kopie(d.gesellschaften); },

    async projekteLaden() {
      await warte();
      return d.projekte.map(p => {
        const st = d.staende.filter(s => s.kalk_projekt_id === p.id);
        const akt = st.find(s => s.id === p.aktueller_stand) || st.at(-1);
        return { ...kopie(p), staende_anzahl: st.length, summe: akt ? (akt.gesperrt ? Number(akt.summe_netto) : standSumme(akt.id)) : 0,
          positionen: akt ? d.knoten.filter(k => k.stand_id === akt.id && k.typ === "position").length : 0 };
      }).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
    },

    async projektAnlegen(felder) {
      await warte();
      const p = { id: neueId(), gesellschaft_id: d.gesellschaften[0].id, projekt_id: null, nummer: "", auftraggeber: "", ort: "",
        status: "anfrage", abgabe_am: null, verantwortlich: null, notiz: "", created_at: jetzt(), updated_at: jetzt(), ...felder };
      d.projekte.push(p);
      protokoll("kalk_projekte", p.id, p.id, null, "anlegen", { kurz: p.name });
      const s = { id: neueId(), kalk_projekt_id: p.id, art: "angebot", nummer: 1, bezeichnung: "Angebot", basis_id: null, gesperrt: false,
        freigabe_status: "offen", nachlass: 0, mwst: 19, summe_netto: null, altes_angebot_id: null, created_at: jetzt() };
      d.staende.push(s);
      p.aktueller_stand = s.id;
      sichern();
      return kopie(p);
    },

    async projektAendern(id, felder) {
      await warte();
      const p = d.projekte.find(x => x.id === id) || fehler("Projekt nicht gefunden");
      const diff = {};
      for (const [k, v] of Object.entries(felder)) if (p[k] !== v) diff[k] = [p[k] ?? null, v];
      Object.assign(p, felder, { updated_at: jetzt() });
      if (Object.keys(diff).length) protokoll("kalk_projekte", id, id, null, "aendern", diff);
      sichern();
      return kopie(p);
    },

    async projektLoeschen(id) {
      await warte();
      if (d.rechnungen.some(r => r.kalk_projekt_id === id && r.status !== "entwurf")) fehler("Ein Projekt mit gestellten Rechnungen kann nicht gelöscht werden");
      if (d.leistungsmeldungen.some(r => r.kalk_projekt_id === id && r.status === "gemeldet")) fehler("Ein Projekt mit gemeldeten Leistungsmeldungen kann nicht gelöscht werden");
      if (d.staende.some(s => s.kalk_projekt_id === id && s.gesperrt)) fehler("Ein Projekt mit gesperrten Ständen kann nicht gelöscht werden");
      const st = new Set(d.staende.filter(s => s.kalk_projekt_id === id).map(s => s.id));
      d.knoten = d.knoten.filter(k => !st.has(k.stand_id));
      d.ansaetze = d.ansaetze.filter(a => !st.has(a.stand_id));
      for (const t of ["vergaben", "aufmass", "nachtraege", "rechnungen", "nu_rechnungen", "leistungsmeldungen"]) d[t] = d[t].filter(v => v.kalk_projekt_id !== id);
      meldungenMischen();
      for (const m of d.abschnittsmeldungen) if (m.kalk_projekt_id === id) geloeschteMeldungen.add(m.id);
      d.abschnittsmeldungen = d.abschnittsmeldungen.filter(m => m.kalk_projekt_id !== id);
      d.staende = d.staende.filter(s => !st.has(s.id));
      d.projekte = d.projekte.filter(p => p.id !== id);
      sichern();
    },

    async staendeLaden(projektId) {
      await warte();
      return d.staende.filter(s => s.kalk_projekt_id === projektId).sort((a, b) => a.nummer - b.nummer)
        .map(s => ({ ...kopie(s), summe: s.gesperrt ? Number(s.summe_netto) : standSumme(s.id) }));
    },

    async knotenLaden(standId) {
      await warte();
      return kopie(d.knoten.filter(k => k.stand_id === standId));
    },

    async knotenSpeichern(standId, { neu = [], aendern = [], loeschen = [] }) {
      await warte();
      offen(standId);
      const s = stand(standId);
      const weg = new Set(loeschen);
      for (const k of d.knoten) if (weg.has(k.id) && k.stand_id === standId) protokoll("lv_knoten", k.id, s.kalk_projekt_id, standId, "loeschen", { kurz: k.kurztext });
      d.knoten = d.knoten.filter(k => !(weg.has(k.id) && k.stand_id === standId));
      d.ansaetze = d.ansaetze.filter(a => !(weg.has(a.knoten_id) && a.stand_id === standId));
      for (const a of aendern) {
        const k = d.knoten.find(x => x.id === a.id && x.stand_id === standId);
        if (!k) continue;
        const diff = {};
        for (const [f, v] of Object.entries(a.felder)) if (k[f] !== v) diff[f] = [k[f], v];
        Object.assign(k, a.felder, { updated_at: jetzt() });
        if (Object.keys(diff).length) protokoll("lv_knoten", k.id, s.kalk_projekt_id, standId, "aendern", diff);
      }
      for (const k of neu) {
        if (weg.has(k.id)) continue;
        d.knoten.push({ ...kopie(k), stand_id: standId, updated_at: jetzt() });
        protokoll("lv_knoten", k.id, s.kalk_projekt_id, standId, "anlegen", { kurz: k.kurztext });
      }
      const p = d.projekte.find(x => x.id === s.kalk_projekt_id);
      if (p) p.updated_at = jetzt();
      sichern();
    },

    async knotenImportieren(standId, knoten, anlass = "Import") {
      await warte();
      offen(standId);
      const s = stand(standId);
      for (const k of knoten) d.knoten.push({ ...kopie(k), stand_id: standId, updated_at: jetzt() });
      protokoll("lv_knoten", standId, s.kalk_projekt_id, standId, "anlegen", { kurz: `${anlass}: ${knoten.length} Zeilen` });
      sichern();
      return knoten.length;
    },

    async ansaetzeLaden(standId) {
      await warte();
      return kopie(d.ansaetze.filter(a => a.stand_id === standId));
    },

    async ansaetzeSpeichern(standId, { neu = [], aendern = [], loeschen = [] }) {
      await warte();
      offen(standId);
      const s = stand(standId);
      const weg = new Set(loeschen);
      d.ansaetze = d.ansaetze.filter(a => !(weg.has(a.id) && a.stand_id === standId));
      for (const ae of aendern) {
        const a = d.ansaetze.find(x => x.id === ae.id && x.stand_id === standId);
        if (!a) continue;
        const diff = {};
        for (const [f, v] of Object.entries(ae.felder)) if (a[f] !== v) diff[f] = [a[f], v];
        Object.assign(a, ae.felder);
        if (Object.keys(diff).length) protokoll("kalk_ansaetze", a.id, s.kalk_projekt_id, standId, "aendern", diff);
      }
      for (const a of neu) if (!weg.has(a.id)) { d.ansaetze.push({ ...kopie(a), stand_id: standId }); protokoll("kalk_ansaetze", a.id, s.kalk_projekt_id, standId, "anlegen", { kurz: a.bezeichnung }); }
      sichern();
    },

    async standAendern(id, felder) {
      await warte();
      const s = stand(id);
      if (s.gesperrt && ("nachlass" in felder || "mwst" in felder || "zuschlaege" in felder)) fehler("Ein gesperrter Stand bleibt unverändert");
      Object.assign(s, felder);
      protokoll("kalk_staende", id, s.kalk_projekt_id, id, "aendern", Object.fromEntries(Object.entries(felder).map(([k, v]) => [k, [null, v]])));
      sichern();
      return kopie(s);
    },

    async standSperren(id) {
      await warte();
      const s = stand(id);
      if (s.gesperrt) return kopie(s);
      Object.assign(s, { gesperrt: true, gesperrt_am: jetzt(), gesperrt_von: "demo", summe_netto: standSumme(id) });
      protokoll("kalk_staende", id, s.kalk_projekt_id, id, "aendern", { gesperrt: [false, true] });
      sichern();
      return kopie(s);
    },

    async standKopieren(basisId, art, bezeichnung = "") {
      await warte();
      const b = stand(basisId);
      const nr = Math.max(0, ...d.staende.filter(s => s.kalk_projekt_id === b.kalk_projekt_id).map(s => s.nummer)) + 1;
      const s = { id: neueId(), kalk_projekt_id: b.kalk_projekt_id, art, nummer: nr, bezeichnung, basis_id: b.id, gesperrt: false,
        freigabe_status: "offen", nachlass: b.nachlass, mwst: b.mwst, zuschlaege: kopie(b.zuschlaege || {}), summe_netto: null, altes_angebot_id: null, created_at: jetzt() };
      d.staende.push(s);
      const map = new Map();
      const alt = d.knoten.filter(k => k.stand_id === basisId);
      for (const k of alt) map.set(k.id, neueId());
      for (const k of alt) d.knoten.push({ ...kopie(k), id: map.get(k.id), parent_id: k.parent_id ? map.get(k.parent_id) : null, stand_id: s.id });
      for (const a of d.ansaetze.filter(x => x.stand_id === basisId)) d.ansaetze.push({ ...kopie(a), id: neueId(), knoten_id: map.get(a.knoten_id), stand_id: s.id });
      const p = d.projekte.find(x => x.id === b.kalk_projekt_id);
      p.aktueller_stand = s.id;
      p.updated_at = jetzt();
      protokoll("kalk_staende", s.id, p.id, s.id, "anlegen", { kurz: `${bezeichnung || art} aus Stand ${b.nummer}` });
      sichern();
      return kopie(s);
    },

    // Leerer Stand, z. B. für einen Nachtrag (aktueller Stand bleibt)
    async standAnlegen(projektId, { art = "nachtrag", bezeichnung = "" } = {}) {
      await warte();
      const basis = d.staende.filter(s => s.kalk_projekt_id === projektId);
      const vorlage = basis.find(s => s.art === "auftrag") || basis.at(-1) || {};
      const s = { id: neueId(), kalk_projekt_id: projektId, art, nummer: Math.max(0, ...basis.map(x => x.nummer)) + 1, bezeichnung, basis_id: null, gesperrt: false,
        freigabe_status: "offen", nachlass: vorlage.nachlass || 0, mwst: vorlage.mwst ?? 19, zuschlaege: kopie(vorlage.zuschlaege || {}), summe_netto: null, altes_angebot_id: null, created_at: jetzt() };
      d.staende.push(s);
      protokoll("kalk_staende", s.id, projektId, s.id, "anlegen", { kurz: bezeichnung || art });
      sichern();
      return kopie(s);
    },

    // ── Konzern und Export (Phase 7) ──
    async konzernDaten() {
      await warte();
      const auftrag = new Map();
      for (const st of [...d.staende].filter(x => x.art === "auftrag").sort((a, b) => a.nummer - b.nummer)) auftrag.set(st.kalk_projekt_id, st.gesperrt ? Number(st.summe_netto) : standSumme(st.id));
      return { meldungen: kopie(d.leistungsmeldungen.filter(m => m.status === "gemeldet")), auftragssummen: [...auftrag].map(([kalk_projekt_id, summe]) => ({ kalk_projekt_id, summe })) };
    },
    async exportDaten() {
      await warte();
      return kopie({ rechnungen: d.rechnungen, nuRechnungen: d.nu_rechnungen, vergaben: d.vergaben, meldungen: d.leistungsmeldungen });
    },

    // ── Abrechnung (Phase 5) ──
    async aufmassLaden(projektId) { await warte(); return kopie(d.aufmass.filter(a => a.kalk_projekt_id === projektId)); },
    async aufmassSpeichern(projektId, { neu = [], aendern = [], loeschen = [] }) {
      await warte();
      const pruefe = a => { if (!d.knoten.some(k => k.id === a.knoten_id && k.stand_id === a.stand_id) || !d.staende.some(s => s.id === a.stand_id && s.kalk_projekt_id === projektId)) fehler("Die Position gehört nicht zu diesem Stand oder Projekt"); };
      neu.forEach(pruefe);
      const weg = new Set(loeschen);
      d.aufmass = d.aufmass.filter(a => !weg.has(a.id));
      for (const { id, felder } of aendern) { const a = d.aufmass.find(x => x.id === id); if (a) { pruefe({ ...a, ...felder }); Object.assign(a, kopie(felder), { updated_at: jetzt() }); } }
      for (const a of neu) d.aufmass.push({ ...kopie(a), kalk_projekt_id: projektId, created_at: jetzt(), updated_at: jetzt() });
      sichern();
    },
    ...einfacheTabelle("nachtraege", "kalk_nachtraege", "nachtrag", {
      pruefen: (n, projektId) => { if (n.stand_id && !d.staende.some(s => s.id === n.stand_id && s.kalk_projekt_id === projektId)) fehler("Der Stand gehört nicht zu diesem Projekt"); },
      nummer: true }),
    ...einfacheTabelle("rechnungen", "kalk_rechnungen", "rechnung", {
      pruefen: (r, _p, alt) => {
        if (alt && alt.status !== "entwurf") {
          const felder = ["positionen", "summen", "netto", "brutto", "nummer", "art", "datum", "einbehalt_prozent", "mwst", "steuerschuld_umkehr", "leistung_bis"];
          if (felder.some(f => f in r && JSON.stringify(r[f] ?? null) !== JSON.stringify(alt[f] ?? null))) fehler("Die Rechnung ist gestellt und kann nicht mehr geändert werden. Bei Fehlern stornieren und neu stellen.");
          if (r.status === "entwurf") fehler("Eine gestellte Rechnung kann nicht zurück in den Entwurf");
        }
        if (r.nummer && r.status !== "storniert" && d.rechnungen.some(x => x.id !== r.id && x.nummer === r.nummer && x.status !== "storniert")) fehler("Diese Rechnungsnummer gibt es schon");
      },
      loeschenPruefen: r => { if (r.status !== "entwurf") fehler("Gestellte Rechnungen werden storniert, nicht gelöscht"); } }),
    ...einfacheTabelle("leistungsmeldungen", "kalk_leistungsmeldungen", "leistungsmeldung", {
      pruefen: (m, projektId, alt) => {
        if (!/^\d{4}-\d{2}-01$/.test(String(m.monat))) fehler("Monat muss der Erste des Monats sein");
        if (alt && alt.status === "gemeldet" && ["ist", "werte", "monat", "status"].some(f => f in m && JSON.stringify(m[f] ?? null) !== JSON.stringify(alt[f] ?? null))) fehler("Die Leistungsmeldung ist gemeldet und unveränderlich");
        if (d.leistungsmeldungen.some(x => x.id !== m.id && x.kalk_projekt_id === projektId && x.monat === m.monat)) fehler("Für diesen Monat gibt es schon eine Leistungsmeldung");
        if (m.status === "gemeldet" && alt?.status !== "gemeldet") m.gemeldet_am = jetzt();
      },
      loeschenPruefen: m => { if (m.status === "gemeldet") fehler("Gemeldete Leistungsmeldungen bleiben erhalten"); } }),
    async istStundenLaden(baustelleId) {
      await warte();
      return kopie((d.zeitbuchungen || []).filter(z => String(z.projekt_id) === String(baustelleId)));
    },
    ...einfacheTabelle("nu_rechnungen", "kalk_nu_rechnungen", "nuRechnung", {
      pruefen: (r, projektId) => { if (r.vergabe_id && !d.vergaben.some(v => v.id === r.vergabe_id && v.kalk_projekt_id === projektId)) fehler("Die Vergabe gehört nicht zu diesem Projekt"); } }),

    // ── Vergaben (Phase 4) ──
    async bieterAbgabenLaden(vergabeId) {
      await warte();
      const { demoAbgabenLaden } = await import("./bieterportal.js");
      return typeof localStorage === "undefined" ? [] : demoAbgabenLaden(vergabeId);
    },

    async vergabenLaden(projektId) {
      await warte();
      return kopie(d.vergaben.filter(v => v.kalk_projekt_id === projektId).sort((a, b) => a.nummer - b.nummer));
    },

    async vergabeSpeichern(projektId, v) {
      await warte();
      if (v.stand_id && !d.staende.some(s => s.id === v.stand_id && s.kalk_projekt_id === projektId)) fehler("Der Stand gehört nicht zu diesem Projekt");
      if (v.status === "vergeben" && !v.vergeben_an) fehler("Vergabe ohne Bieter");
      const alt = d.vergaben.find(x => x.id === v.id);
      const neu = { ...kopie(v), kalk_projekt_id: projektId, updated_at: jetzt() };
      if (alt) {
        const diff = {};
        for (const [k, w] of Object.entries(neu)) if (k !== "updated_at" && JSON.stringify(alt[k] ?? null) !== JSON.stringify(w ?? null)) diff[k] = [alt[k] ?? null, w];
        Object.assign(alt, neu);
        if (Object.keys(diff).length) protokoll("kalk_vergaben", v.id, projektId, v.stand_id, "aendern", diff);
      } else {
        neu.nummer = neu.nummer || Math.max(0, ...d.vergaben.filter(x => x.kalk_projekt_id === projektId).map(x => x.nummer)) + 1;
        neu.created_at = jetzt();
        d.vergaben.push(neu);
        protokoll("kalk_vergaben", v.id, projektId, v.stand_id, "anlegen", { kurz: v.titel });
      }
      sichern();
      return kopie(d.vergaben.find(x => x.id === v.id));
    },

    async vergabeLoeschen(id) {
      await warte();
      const v = d.vergaben.find(x => x.id === id);
      if (!v) return;
      d.vergaben = d.vergaben.filter(x => x.id !== id);
      protokoll("kalk_vergaben", id, v.kalk_projekt_id, v.stand_id, "loeschen", { kurz: v.titel });
      sichern();
    },

    // ── Bestellungen (2.30), Regeln wie in supabase-bestellungen.sql ──
    ...einfacheTabelle("bestellungen", "kalk_bestellungen", "bestellung", {
      pruefen: (b, projektId, alt) => {
        if (b.vergabe_id && !d.vergaben.some(v => v.id === b.vergabe_id && v.kalk_projekt_id === projektId)) fehler("Die Vergabe gehört nicht zu diesem Projekt");
        if (b.nummer != null && d.bestellungen.some(x => x.id !== b.id && x.kalk_projekt_id === projektId && x.nummer === b.nummer)) fehler("Die Bestellnummer ist schon vergeben");
        if (alt) {
          const frei = (alt.rechnungen || []).filter(r => r.status === "freigegeben");
          if (frei.some(r => !(b.rechnungen || []).some(x => JSON.stringify(x) === JSON.stringify(r)))) fehler("Freigegebene Rechnungen lassen sich nicht mehr ändern");
          if (alt.bestellt_am && (alt.rechnungen || []).length && JSON.stringify(alt.positionen) !== JSON.stringify(b.positionen))
            fehler("Nach der ersten Rechnung lassen sich die Bestellpositionen nicht mehr ändern; bitte eine Nachbestellung anlegen");
        }
      },
      loeschenPruefen: b => { if (b.bestellt_am) fehler("Eine verschickte Bestellung bleibt für den Nachweis erhalten; bitte stornieren"); },
    }),

    // ── Schriftverkehr (2.33), Regeln wie in supabase-schriftverkehr.sql ──
    ...einfacheTabelle("schriftverkehr", "kalk_schriftverkehr", "schreiben", {
      nummer: true,
      pruefen: (s, projektId, alt) => schreibenPruefen(s, alt, id => d.schriftverkehr.find(x => x.id === id), projektId, fehler),
      loeschenPruefen: s => { if (s.status !== "entwurf") fehler("Versendete und eingegangene Schreiben bleiben im Schriftverkehr; bitte stornieren"); },
    }),
    async schriftverkehrAlleLaden() {
      await warte();
      const offen = new Set(d.projekte.filter(p => p.status !== "archiviert").map(p => p.id));
      return kopie(d.schriftverkehr.filter(s => offen.has(s.kalk_projekt_id) && s.status !== "storniert"));
    },

    // Wareneingang auf der Baustelle (2.31): ohne Preise, Regeln wie wareneingang_melden
    async wareneingangOffen(baustelleId) {
      await warte();
      const projekte = new Set(d.projekte.filter(p => p.projekt_id != null && String(p.projekt_id) === String(baustelleId)).map(p => p.id));
      return kopie(d.bestellungen.filter(b => projekte.has(b.kalk_projekt_id) && b.bestellt_am && !b.storniert)
        .map(b => ({ id: b.id, nummer: b.nummer, titel: b.titel, lieferant: b.lieferant?.name || "", liefertermin: b.liefertermin, lieferadresse: b.lieferadresse, bemerkung: b.bemerkung,
          positionen: (b.positionen || []).map(({ key, artikelnummer, text, menge, einheit }) => ({ key, artikelnummer, text, menge, einheit })),
          lieferungen: (b.lieferungen || []).map(({ id, datum, lieferschein, mengen, erfasst_name, quelle }) => ({ id, datum, lieferschein, mengen, erfasst_name, quelle })) })));
    },
    async wareneingangMelden(baustelleId, bestellungId, eingabe) {
      await warte();
      const b = d.bestellungen.find(x => x.id === bestellungId);
      const p = b && d.projekte.find(x => x.id === b.kalk_projekt_id);
      if (!b || !p || String(p.projekt_id) !== String(baustelleId)) fehler("Die Bestellung gehört nicht zu dieser Baustelle");
      if (!b.bestellt_am || b.storniert) fehler("Die Bestellung ist nicht offen");
      const { wareneingangLieferung } = await import("./bestellung.js");
      let l;
      try { l = wareneingangLieferung(b, eingabe, { name: "Demo Polier" }); } catch (e) { fehler(e.message); }
      b.lieferungen = [...(b.lieferungen || []), l];
      b.updated_at = jetzt();
      protokoll("kalk_bestellungen", b.id, b.kalk_projekt_id, null, "aendern", { kurz: `Wareneingang ${l.lieferschein || ""}`.trim() });
      sichern();
      return kopie(l);
    },
    async wareneingangFoto(bestellungId, datei) {
      const { demoDateiSpeichern } = await import("./planDateien.js");
      const pfad = `wareneingang/demo/${bestellungId}/${neueId()}-${String(datei.name || "foto.jpg").replace(/[^A-Za-z0-9._-]+/g, "_").slice(-60)}`;
      await demoDateiSpeichern(pfad, datei);
      return { pfad, name: datei.name || "Foto" };
    },

    async belegHochladen(projektId, bestellungId, datei) {
      const { demoDateiSpeichern } = await import("./planDateien.js");
      const pfad = `demo/${projektId}/${bestellungId}/${neueId()}-${String(datei.name || "beleg").replace(/[^A-Za-z0-9._-]+/g, "_").slice(-60)}`;
      await demoDateiSpeichern(pfad, datei);
      return { pfad, name: datei.name || "Beleg" };
    },
    async belegUrl(pfad) {
      const { demoDateiLaden } = await import("./planDateien.js");
      const blob = await demoDateiLaden(pfad);
      return blob ? URL.createObjectURL(blob) : null;
    },
    // Eingangsrechnung für die Finanzen; im Demo-Modus dort, wo die Finanzen sie lesen
    async eingangsrechnungAnlegen(e) {
      await warte();
      const key = "polaris.eingangsrechnungen.demo";
      let l = [];
      try { l = JSON.parse(speicher?.getItem(key) || "[]"); } catch { l = []; }
      const z = { ...e, id: Date.now(), status: "offen", zahlungen: [] };
      try { speicher?.setItem(key, JSON.stringify([...l, z])); } catch { /* voll */ }
      return z;
    },

    // ── Planmanagement (2.28) ──
    async plaeneLaden(projektId) {
      await warte();
      meldungenMischen();
      const nur = l => kopie(l.filter(x => x.kalk_projekt_id === projektId));
      return { plaene: nur(d.plaene), staende: nur(d.planstaende), versand: nur(d.planversand) };
    },

    async planSpeichern(projektId, plan) {
      await warte();
      const nummer = String(plan.nummer || "").trim();
      if (!nummer) fehler("Bitte eine Plannummer angeben.");
      if (d.plaene.some(x => x.kalk_projekt_id === projektId && x.id !== plan.id && String(x.nummer).toUpperCase() === nummer.toUpperCase())) fehler(`Plan ${nummer} gibt es in diesem Projekt schon.`);
      const alt = d.plaene.find(x => x.id === plan.id);
      const neu = { titel: "", art: "sonstiges", geschoss: "", massstab: "", verfasser: "", notiz: "", ...kopie(plan), nummer, id: plan.id || neueId(), kalk_projekt_id: projektId, updated_at: jetzt() };
      if (alt) { Object.assign(alt, neu); protokoll("kalk_plaene", alt.id, projektId, null, "aendern", { kurz: nummer }); }
      else { neu.created_at = jetzt(); d.plaene.push(neu); protokoll("kalk_plaene", neu.id, projektId, null, "anlegen", { kurz: nummer }); }
      sichern();
      return kopie(d.plaene.find(x => x.id === neu.id));
    },

    async planLoeschen(id) {
      await warte();
      const p = d.plaene.find(x => x.id === id);
      if (!p) return;
      const ids = new Set(d.planstaende.filter(s => s.plan_id === id).map(s => s.id));
      if (d.planversand.some(v => v.staende.some(s => ids.has(s)))) fehler("Der Plan wurde schon verschickt und bleibt für den Nachweis erhalten.");
      const { demoDateiLoeschen } = await import("./planDateien.js");
      for (const s of d.planstaende.filter(x => x.plan_id === id)) if (s.datei_pfad) await demoDateiLoeschen(s.datei_pfad).catch(() => {});
      d.planstaende = d.planstaende.filter(s => s.plan_id !== id);
      d.plaene = d.plaene.filter(x => x.id !== id);
      protokoll("kalk_plaene", id, p.kalk_projekt_id, null, "loeschen", { kurz: p.nummer });
      sichern();
    },

    async planstandAnlegen(projektId, planId, felder, datei) {
      await warte();
      const p = d.plaene.find(x => x.id === planId && x.kalk_projekt_id === projektId) || fehler("Der Plan gehört nicht zu diesem Projekt");
      const index = String(felder.plan_index || "").trim().toLowerCase();
      if (d.planstaende.some(s => s.plan_id === planId && s.plan_index === index)) fehler(`${p.nummer} Index ${index || "–"} gibt es schon.`);
      const id = neueId();
      let pfad = null;
      if (datei) {
        const { dateiPfad } = await import("./plaene.js");
        const { demoDateiSpeichern } = await import("./planDateien.js");
        pfad = dateiPfad("demo", projektId, planId, id, datei.name);
        await demoDateiSpeichern(pfad, datei);
      }
      const s = { id, kalk_projekt_id: projektId, plan_id: planId, plan_index: index, datum: felder.datum || jetzt().slice(0, 10), aenderung: felder.aenderung || "",
        status: felder.status || "vorabzug", datei_pfad: pfad, datei_name: datei?.name || "", datei_groesse: datei?.size || null, datei_typ: datei?.type || "",
        freigegeben_am: felder.status === "freigegeben" ? jetzt() : null, created_at: jetzt(), updated_at: jetzt() };
      d.planstaende.push(s);
      protokoll("kalk_planstaende", id, projektId, null, "anlegen", { kurz: `${p.nummer} Index ${index || "–"}` });
      sichern();
      return kopie(s);
    },

    async planstaendeAendern(aenderungen) {
      await warte();
      for (const a of aenderungen) {
        const s = d.planstaende.find(x => x.id === a.id) || fehler("Planstand nicht gefunden");
        const diff = {};
        for (const [k, w] of Object.entries(a)) if (k !== "id" && JSON.stringify(s[k] ?? null) !== JSON.stringify(w ?? null)) diff[k] = [s[k] ?? null, w];
        if (a.status === "freigegeben" && s.status !== "freigegeben") a.freigegeben_am = a.freigegeben_am || jetzt();
        Object.assign(s, a, { updated_at: jetzt() });
        if (Object.keys(diff).length) protokoll("kalk_planstaende", s.id, s.kalk_projekt_id, null, "aendern", diff);
      }
      sichern();
      return kopie(d.planstaende.filter(s => aenderungen.some(a => a.id === s.id)));
    },

    async planstandLoeschen(id) {
      await warte();
      const s = d.planstaende.find(x => x.id === id);
      if (!s) return;
      if (d.planversand.some(v => v.staende.includes(id))) fehler("Der Planstand wurde schon verschickt und bleibt für den Nachweis erhalten.");
      if (s.datei_pfad) { const { demoDateiLoeschen } = await import("./planDateien.js"); await demoDateiLoeschen(s.datei_pfad).catch(() => {}); }
      d.planstaende = d.planstaende.filter(x => x.id !== id);
      protokoll("kalk_planstaende", id, s.kalk_projekt_id, null, "loeschen", { kurz: s.plan_index });
      sichern();
    },

    async planDateiUrl(stand) {
      if (!stand?.datei_pfad) return null;
      const { demoDateiLaden } = await import("./planDateien.js");
      const blob = await demoDateiLaden(stand.datei_pfad);
      return blob ? URL.createObjectURL(blob) : null;
    },

    async planVersenden(projektId, { empfaenger, staende, nachricht = "", tage = 180 }) {
      await warte();
      if (!staende?.length) fehler("Keine Pläne ausgewählt.");
      if (!String(empfaenger?.name || "").trim()) fehler("Bitte den Empfänger angeben.");
      for (const id of staende) if (!d.planstaende.some(s => s.id === id && s.kalk_projekt_id === projektId)) fehler("Ein Planstand gehört nicht zu diesem Projekt");
      const { neuesPlanToken } = await import("./plaene.js");
      const v = { id: neueId(), kalk_projekt_id: projektId, empfaenger: kopie(empfaenger), staende: [...staende],
        links: Object.fromEntries(staende.map(id => [id, `demo:${id}`])), token: neuesPlanToken(), nachricht,
        gueltig_bis: new Date(Date.now() + tage * 86400000).toISOString(), versendet_am: jetzt(), geoeffnet_am: null, bestaetigt_am: null, bestaetigt_name: null };
      d.planversand.push(v);
      protokoll("kalk_planversand", v.id, projektId, null, "anlegen", { kurz: `${staende.length} Pläne an ${empfaenger.name}` });
      sichern();
      return kopie(v);
    },

    async protokollLaden(projektId, { grenze = 200 } = {}) {
      await warte();
      return kopie(d.protokoll.filter(e => e.kalk_projekt_id === projektId).slice(-grenze).reverse());
    },

    async vergleichsKalkulationen({ ausserProjekt = null, grenze = 12 } = {}) {
      await warte();
      const aus = [];
      const projekte = new Set();
      // Je Projekt ein Stand: Nachkalkulation (Ist-Werte) vor allem anderen, sonst der neueste
      const rang = s => (s.art === "nachkalkulation" ? 0 : 1);
      for (const s of [...d.staende].sort((a, b) => rang(a) - rang(b) || String(b.created_at).localeCompare(String(a.created_at)) || b.nummer - a.nummer)) {
        if (s.kalk_projekt_id === ausserProjekt || projekte.has(s.kalk_projekt_id)) continue;
        const ansaetze = d.ansaetze.filter(a => a.stand_id === s.id);
        if (!ansaetze.length) continue;
        projekte.add(s.kalk_projekt_id);
        const ids = new Set(ansaetze.map(a => a.knoten_id));
        aus.push({ projektName: d.projekte.find(p => p.id === s.kalk_projekt_id)?.name || "", standNummer: s.nummer, istWerte: s.art === "nachkalkulation",
          knoten: kopie(d.knoten.filter(k => ids.has(k.id))), ansaetze: kopie(ansaetze) });
        if (aus.length >= grenze) break;
      }
      return aus;
    },

    // ── Gesellschaften und Rechte ──
    async gesellschaftSpeichern(g) {
      await warte();
      if (g.id) { const x = d.gesellschaften.find(y => y.id === g.id); Object.assign(x, g); sichern(); return kopie(x); }
      const neu = { id: neueId(), kuerzel: "", parent_id: null, aktiv: true, ...g };
      d.gesellschaften.push(neu);
      sichern();
      return kopie(neu);
    },
    async nutzerLaden() {
      await warte();
      return d.nutzer || [
        { id: "demo", vorname: "Demo", nachname: "Kalkulator", rolle: "administrator" },
        { id: "demo-bl", vorname: "Bea", nachname: "Bauleiterin", rolle: "bauleiter" },
        { id: "demo-po", vorname: "Paul", nachname: "Polier", rolle: "polier" },
      ];
    },
    async rechteLaden() { await warte(); return kopie(d.rechte || []); },
    async rechtSetzen(profilId, gesellschaftId, stufe) {
      await warte();
      d.rechte = (d.rechte || []).filter(r => !(r.profil_id === profilId && !r.kalk_projekt_id && (r.gesellschaft_id || null) === (gesellschaftId || null)));
      if (stufe) d.rechte.push({ id: neueId(), profil_id: profilId, gesellschaft_id: gesellschaftId || null, kalk_projekt_id: null, stufe });
      protokoll("kalk_rechte", profilId, null, null, stufe ? "anlegen" : "loeschen", { profil_id: profilId, gesellschaft_id: gesellschaftId || null, stufe: stufe || null });
      sichern();
    },
    // ── Konzern (2.20) ──
    async projektTeamLaden(projektId) { await warte(); return kopie((d.rechte || []).filter(r => r.kalk_projekt_id === projektId)); },
    async projektRechtSetzen(projektId, profilId, stufe) {
      await warte();
      d.rechte = (d.rechte || []).filter(r => !(r.profil_id === profilId && r.kalk_projekt_id === projektId));
      if (stufe) d.rechte.push({ id: neueId(), profil_id: profilId, gesellschaft_id: null, kalk_projekt_id: projektId, stufe });
      protokoll("kalk_rechte", profilId, projektId, null, stufe ? "anlegen" : "loeschen", { profil_id: profilId, stufe: stufe || null });
      sichern();
    },
    async freigabegrenzenLaden() { await warte(); return kopie(d.freigabegrenzen || []); },
    async freigabegrenzeSetzen(profilId, bis) {
      await warte();
      d.freigabegrenzen = (d.freigabegrenzen || []).filter(g => g.profil_id !== profilId);
      if (bis != null) d.freigabegrenzen.push({ profil_id: profilId, bis });
      protokoll("kalk_freigabegrenzen", profilId, null, null, bis != null ? "anlegen" : "loeschen", { profil_id: profilId, bis });
      sichern();
    },
    async ssoDomainsLaden() { await warte(); return kopie(d.ssoDomains || []); },
    async ssoDomainSpeichern(e) {
      await warte();
      const domain = String(e.domain).trim().toLowerCase();
      if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) fehler("Bitte eine Domain wie musterbau.de angeben.");
      if ((d.ssoDomains || []).some(x => x.domain === domain && x.id !== e.id)) fehler("SSO-Domain nicht gespeichert (schon vergeben?)");
      const neu = { id: e.id || neueId(), domain, standard_rolle: e.standard_rolle, aktiv: e.aktiv !== false };
      d.ssoDomains = [...(d.ssoDomains || []).filter(x => x.id !== neu.id), neu];
      protokoll("firmen_sso", neu.id, null, null, e.id ? "aendern" : "anlegen", e.id ? { aktiv: [null, neu.aktiv] } : { domain, standard_rolle: neu.standard_rolle });
      sichern(); return kopie(neu);
    },
    async ssoDomainLoeschen(id) {
      await warte();
      const x = (d.ssoDomains || []).find(s => s.id === id);
      d.ssoDomains = (d.ssoDomains || []).filter(s => s.id !== id);
      if (x) protokoll("firmen_sso", id, null, null, "loeschen", { domain: x.domain });
      sichern();
    },
    async protokollFirmaLaden({ grenze = 300, vor = null, tabelle = null, nutzer = null, projekt = null } = {}) {
      await warte();
      return kopie(d.protokoll.filter(e => (vor == null || (e.folge ?? e.id) < vor) && (!tabelle || e.tabelle === tabelle) && (!nutzer || e.user_id === nutzer) && (!projekt || e.kalk_projekt_id === projekt))
        .slice(-grenze).reverse());
    },
    // ── Schnittstellen (Demo: ohne Server, Zustellung wird nur vermerkt) ──
    async apiSchluesselLaden() { await warte(); return kopie(d.apiSchluessel || []); },
    async apiSchluesselAnlegen(name, gesellschaftId = null) {
      await warte();
      if (!String(name || "").trim()) fehler("Bitte einen Namen angeben");
      const b = new Uint8Array(30); globalThis.crypto.getRandomValues(b);
      const s = "plk_" + btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      const k = { id: neueId(), name: name.trim(), praefix: s.slice(0, 12), gesellschaft_id: gesellschaftId, erstellt_am: jetzt(), letzte_nutzung: null, widerrufen_am: null };
      d.apiSchluessel = [k, ...(d.apiSchluessel || [])];
      protokoll("kalk_api_schluessel", k.id, null, null, "anlegen", { kurz: k.name });
      sichern(); return s;
    },
    async apiSchluesselWiderrufen(id) {
      await warte();
      const k = (d.apiSchluessel || []).find(x => x.id === id);
      if (k && !k.widerrufen_am) { k.widerrufen_am = jetzt(); protokoll("kalk_api_schluessel", id, null, null, "aendern", { widerrufen_am: [null, k.widerrufen_am] }); }
      sichern();
    },
    async webhooksLaden() { await warte(); return kopie(d.webhooks || []); },
    async webhookSpeichern(w) {
      await warte();
      const url = String(w.url || "").trim();
      if (!/^https:\/\/[^/]+/.test(url) || /^https:\/\/(localhost|127\.|10\.|192\.168\.)/i.test(url)) fehler("Webhook nicht gespeichert (nur https, keine internen Adressen)");
      const b = new Uint8Array(24); globalThis.crypto.getRandomValues(b);
      const alt = (d.webhooks || []).find(x => x.id === w.id);
      const neu = { id: w.id || neueId(), url, ereignisse: w.ereignisse || [], aktiv: w.aktiv !== false, geheimnis: alt?.geheimnis || [...b].map(x => x.toString(16).padStart(2, "0")).join(""), erstellt_am: alt?.erstellt_am || jetzt() };
      d.webhooks = [...(d.webhooks || []).filter(x => x.id !== neu.id), neu];
      protokoll("kalk_webhooks", neu.id, null, null, alt ? "aendern" : "anlegen", alt ? { ereignisse: [alt.ereignisse, neu.ereignisse] } : { kurz: url });
      sichern(); return kopie(neu);
    },
    async webhookLoeschen(id) { await warte(); d.webhooks = (d.webhooks || []).filter(x => x.id !== id); sichern(); },
    async webhookTesten(id) {
      await warte();
      d.webhookAusgang = [{ id: (d.webhookAusgang?.length || 0) + 1, webhook_id: id, ereignis: "test.ping", erstellt_am: jetzt(), versuche: 6, status: null, fehler: "Demo: wird nicht gesendet", zugestellt_am: null }, ...(d.webhookAusgang || [])];
      sichern();
    },
    async webhookAusgangLaden({ grenze = 50 } = {}) { await warte(); return kopie((d.webhookAusgang || []).slice(0, grenze)); },
    async protokollPruefen() { await warte(); return { ok: true, eintraege: d.protokoll.length, letzter_hash: null, demo: true }; },
    // ── Abschnittsmeldungen von der Baustelle ──
    async abschnittAchsen(baustelleId) {
      await warte();
      const p = d.projekte.find(x => x.projekt_id != null && String(x.projekt_id) === String(baustelleId));
      return p?.planraster?.achsen?.length ? kopie({ kalk_projekt_id: p.id, achsen: p.planraster.achsen }) : null;
    },
    async abschnittMelden(baustelleId, satz, notiz = "", { name = "" } = {}) {
      await warte();
      const p = d.projekte.find(x => x.projekt_id != null && String(x.projekt_id) === String(baustelleId));
      if (!p?.planraster?.achsen?.length) fehler("Für diese Baustelle gibt es noch keine Kalkulation mit Planachsen");
      if (!String(satz || "").trim()) fehler("Bitte angeben, welcher Abschnitt fertig ist");
      meldungenMischen();
      const m = { id: neueId(), kalk_projekt_id: p.id, satz: String(satz).trim(), notiz: String(notiz || "").trim(), status: "offen",
        gemeldet_von: "demo", gemeldet_name: name || "Demo", gemeldet_am: jetzt(), bearbeitet_von: null, bearbeitet_am: null, antwort: "",
        created_at: jetzt(), updated_at: jetzt() };
      d.abschnittsmeldungen.push(m);
      sichern();
      return m.id;
    },
    async abschnittsmeldungenLaden(kalkProjektId) {
      await warte();
      meldungenMischen();
      return kopie(d.abschnittsmeldungen.filter(m => m.kalk_projekt_id === kalkProjektId).sort((a, b) => String(b.gemeldet_am).localeCompare(String(a.gemeldet_am))));
    },
    async abschnittsmeldungAendern(id, felder) {
      await warte();
      meldungenMischen();
      const m = d.abschnittsmeldungen.find(x => x.id === id) || fehler("Meldung nicht gefunden");
      if (felder.status && !["offen", "uebernommen", "abgelehnt"].includes(felder.status)) fehler("Unbekannter Status");
      for (const k of ["status", "antwort"]) if (k in felder) m[k] = felder[k];
      Object.assign(m, { bearbeitet_von: "demo", bearbeitet_am: jetzt(), updated_at: jetzt() });
      sichern();
      return kopie(m);
    },

    async meinRecht() { return 4; },
    async meinProjektRecht() { return 4; },

    // ── Migration ──
    async bereitsMigriert() {
      await warte();
      return new Set(d.staende.map(s => s.altes_angebot_id).filter(Boolean));
    },

    async planUebernehmen(plan, { onFortschritt } = {}) {
      let n = 0;
      for (const eintrag of plan) {
        let p = eintrag.projekt.projekt_id != null ? d.projekte.find(x => String(x.projekt_id) === String(eintrag.projekt.projekt_id)) : null;
        if (!p) {
          p = { id: neueId(), gesellschaft_id: d.gesellschaften[0].id, nummer: "", abgabe_am: null, verantwortlich: null, notiz: "",
            created_at: jetzt(), updated_at: jetzt(), ...eintrag.projekt };
          d.projekte.push(p);
        }
        let nr = Math.max(0, ...d.staende.filter(s => s.kalk_projekt_id === p.id).map(s => s.nummer));
        eintrag.staende.forEach((st, i) => {
          const s = { id: neueId(), kalk_projekt_id: p.id, art: st.art, nummer: ++nr, bezeichnung: st.bezeichnung, basis_id: null,
            gesperrt: false, freigabe_status: "offen", nachlass: st.nachlass, mwst: st.mwst, summe_netto: null,
            altes_angebot_id: st.altes_angebot_id, created_at: jetzt() };
          d.staende.push(s);
          for (const k of st.knoten) d.knoten.push({ ...kopie(k), stand_id: s.id });
          for (const a of st.ansaetze || []) d.ansaetze.push({ ...kopie(a), stand_id: s.id });
          if (st.zuschlaege) s.zuschlaege = kopie(st.zuschlaege);
          if (st.gesperrt) Object.assign(s, { gesperrt: true, gesperrt_am: jetzt(), summe_netto: standSumme(s.id) });
          if (i === eintrag.aktuellerStandIndex) p.aktueller_stand = s.id;
          protokoll("kalk_staende", s.id, p.id, s.id, "anlegen", { kurz: `Übernahme aus Angebot ${st.altes_angebot_id}` });
          onFortschritt?.(++n);
        });
      }
      sichern();
      return n;
    },
  };
}
