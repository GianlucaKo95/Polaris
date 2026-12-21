// Kalkulationsdaten in Supabase (Tabellen aus supabase-kalkulation-v2.sql).
// Gleiche Schnittstelle wie speicherLokal.js. Rechte, Sperren und Protokoll
// setzt die Datenbank durch; hier wird nur gelesen und geschrieben.

import { sbClientMitToken } from "../supabase.js";

const KNOTEN_FELDER = ["id", "parent_id", "sort", "typ", "oz", "art", "kurztext", "langtext", "menge", "einheit", "ep", "rabatt", "stlk", "extra"];
const BLOCK = 500;
const AUFMASS_FELDER = ["id", "stand_id", "knoten_id", "blatt", "ort", "bezeichnung", "formel", "menge", "abzug", "quelle", "toleranz", "datum", "sort"];
const NACHTRAG_FELDER = ["id", "stand_id", "nummer", "titel", "grund", "status", "begruendung", "angemeldet_am", "angeboten_am", "beauftragt_am", "betrag_angeboten", "betrag_beauftragt", "extra"];
const RECHNUNG_FELDER = ["id", "nummer", "art", "lfd_nr", "datum", "leistung_von", "leistung_bis", "status", "positionen", "summen", "netto", "brutto", "einbehalt_prozent", "mwst", "steuerschuld_umkehr", "bezahlt_am", "bezahlt_betrag", "notiz"];
const NU_RECHNUNG_FELDER = ["id", "vergabe_id", "nummer", "art", "datum", "eingang", "status", "positionen", "gefordert", "geprueft", "pruefung", "notiz"];
const VERGABE_FELDER = ["id", "stand_id", "nummer", "titel", "art", "status", "frist", "zeilen", "bieter", "vergeben_an", "vergeben_am", "vergabe_summe", "budget_summe", "auftrag", "notiz"];
const SCHREIBEN_FELDER = ["id", "nummer", "richtung", "art", "status", "datum", "betreff", "partner", "felder", "text", "versand", "frist", "frist_manuell", "frist_wer", "bezug_id", "nachtrag_id", "anlagen", "erledigung", "erledigt_am", "notiz"];
const BESTELLUNG_FELDER = ["id", "vergabe_id", "nummer", "titel", "lieferant", "bestellt_am", "liefertermin", "lieferadresse", "bemerkung", "nachlass", "skonto", "storniert", "positionen", "lieferungen", "rechnungen", "notiz"];
const PLAN_FELDER = ["id", "nummer", "titel", "art", "geschoss", "massstab", "verfasser", "notiz"];
const PLAN_BUCKET = "kalk-plaene";
const ANSATZ_FELDER = ["id", "knoten_id", "sort", "kostenart", "ressource_id", "bezeichnung", "einheit", "menge_je_me", "faktor", "preis", "formel", "kommentar"];

function nutzerFehler(error, standard = "Speichern fehlgeschlagen") {
  const roh = error?.message || "";
  let text = standard;
  if (/gesperrt|Freigabegrenze|Single-Sign-On|keine Firma hinterlegt|Protokoll kann nicht/i.test(roh)) text = roh;
  else if (/row-level security|Berechtigung|permission/i.test(roh)) {
    // Tabelle oder Funktion nennen, damit sich Rechte- und Datenbankfehler unterscheiden lassen
    const wo = roh.match(/(?:for|on) (?:table|relation|function|sequence) "?([\w.]+)"?/i)?.[1];
    text = `Dafür fehlt dir die Berechtigung.${wo ? ` (Datenbank: ${wo})` : ""}`;
  }
  else if (/function .+ does not exist|PGRST202/i.test(`${roh} ${error?.code || ""}`)) {
    const fn = roh.match(/function ([\w.]+)/i)?.[1];
    text = `Eine Datenbankfunktion fehlt oder ist nicht erreichbar${fn ? ` (${fn})` : ""}. Bitte die neuesten SQL-Abschnitte in Supabase ausführen.`;
  }
  else if (/schema cache|does not exist|PGRST205/i.test(`${roh} ${error?.code || ""}`)) {
    const wo = roh.match(/(?:relation|column|table) "?([\w.]+)"?/i)?.[1];
    text = `Die Kalkulationstabellen fehlen noch${wo ? ` (${wo})` : ""}. Bitte supabase-kalkulation-v2.sql in Supabase ausführen.`;
  }
  else if (/fetch|network|Failed/i.test(roh)) text = "Keine Verbindung zum Server.";
  const e = new Error(text);
  e.nutzerText = text;
  e.ursache = error;
  return e;
}

const pruefe = ({ data, error }, standard) => { if (error) throw nutzerFehler(error, standard); return data; };
const zeile = (k, standId, firmaId) => ({ ...Object.fromEntries(KNOTEN_FELDER.map(f => [f, k[f] ?? null])), extra: k.extra || {}, stand_id: standId, firma_id: firmaId });

async function inBloecken(liste, fn) {
  for (let i = 0; i < liste.length; i += BLOCK) await fn(liste.slice(i, i + BLOCK));
}

// Alle Zeilen einer Abfrage: erste Seite mit Gesamtzahl, die übrigen Seiten
// parallel (höchstens PARALLEL gleichzeitig). Ein GU-LV mit 10.000 Positionen
// und 30.000 Ansätzen braucht so wenige Rundläufe statt 40 nacheinander.
// baue(): frische, sortierte Abfrage (select(..., { count }) + Filter + order)
export const SEITE = 1000, PARALLEL = 4;
export async function alleSeiten(baue, standard) {
  const erste = await baue(true).range(0, SEITE - 1);
  const daten = pruefe(erste, standard);
  const gesamt = erste.count ?? daten.length;
  if (daten.length < SEITE || gesamt <= SEITE) return daten;
  const starts = [];
  for (let von = SEITE; von < gesamt; von += SEITE) starts.push(von);
  const teile = new Array(starts.length);
  let naechste = 0;
  const arbeiter = async () => {
    while (naechste < starts.length) {
      const i = naechste++;
      teile[i] = pruefe(await baue(false).range(starts[i], starts[i] + SEITE - 1), standard);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, starts.length) }, arbeiter));
  const alle = daten.concat(...teile);
  // Kamen während des Ladens Zeilen dazu, den Rest nachholen
  if (teile.at(-1)?.length === SEITE) {
    for (let von = gesamt; ; von += SEITE) {
      const t = pruefe(await baue(false).range(von, von + SEITE - 1), standard);
      alle.push(...t);
      if (t.length < SEITE) break;
    }
  }
  return alle;
}

// Ab dieser Zahl geänderter Zeilen läuft ein Speichern als ein Massenaufruf
// (eine Funktion in der Datenbank, ein Protokolleintrag) statt als Upsert je Zeile
export const MASSE = 300;
let massenFehlt = false; // Datenbank ohne die Funktionen aus „Große LVs (2.19)“: dann wie bisher je Zeile

async function massenAufruf(db, fn, args, standard) {
  if (massenFehlt) return false;
  const r = await db().rpc(fn, args);
  if (r.error && /PGRST202|Could not find the function|does not exist/i.test(`${r.error.code || ""} ${r.error.message || ""}`)) { massenFehlt = true; return false; }
  pruefe(r, standard);
  return true;
}

export function supabaseSpeicher({ session, firmaId }) {
  const db = () => sbClientMitToken(session);

  function tabelle(name, plural, wort, felderListe, { nummer = false } = {}) {
    return {
      async [`${plural}Laden`](projektId) {
        return pruefe(await db().from(name).select("*").eq("kalk_projekt_id", projektId).order("created_at"), "Daten nicht geladen");
      },
      async [`${wort}Speichern`](projektId, x) {
        const felder = Object.fromEntries(felderListe.filter(f => f in x).map(f => [f, x[f] ?? null]));
        if (nummer && !felder.nummer) {
          const v = pruefe(await db().from(name).select("nummer").eq("kalk_projekt_id", projektId).order("nummer", { ascending: false }).limit(1), "Daten nicht geladen");
          felder.nummer = (v[0]?.nummer || 0) + 1;
        }
        return pruefe(await db().from(name).upsert({ ...felder, firma_id: firmaId, kalk_projekt_id: projektId }).select().single(), "Nicht gespeichert");
      },
      async [`${wort}Loeschen`](id) {
        pruefe(await db().from(name).delete().eq("id", id), "Nicht gelöscht");
      },
    };
  }

  async function summenFuer(standIds) {
    if (!standIds.length) return new Map();
    const rows = pruefe(await db().from("kalk_stand_summen").select("stand_id, positionen, netto").in("stand_id", standIds), "Summen nicht geladen");
    return new Map(rows.map(r => [r.stand_id, r]));
  }

  return {
    art: "supabase",

    async gesellschaftenLaden() {
      return pruefe(await db().from("gesellschaften").select("*").order("name"), "Gesellschaften nicht geladen");
    },

    async projekteLaden() {
      const projekte = pruefe(await db().from("kalk_projekte").select("*").order("updated_at", { ascending: false }), "Projekte nicht geladen");
      const staende = projekte.length
        ? pruefe(await db().from("kalk_staende").select("id, kalk_projekt_id, nummer, gesperrt, summe_netto").in("kalk_projekt_id", projekte.map(p => p.id)), "Stände nicht geladen")
        : [];
      const aktuelle = projekte.map(p => staende.find(s => s.id === p.aktueller_stand) || staende.filter(s => s.kalk_projekt_id === p.id).sort((a, b) => b.nummer - a.nummer)[0]).filter(Boolean);
      const sm = await summenFuer(aktuelle.filter(s => !s.gesperrt).map(s => s.id));
      const posZahl = await summenFuer(aktuelle.filter(s => s.gesperrt).map(s => s.id));
      return projekte.map(p => {
        const akt = aktuelle.find(s => s.kalk_projekt_id === p.id);
        const z = akt ? (sm.get(akt.id) || posZahl.get(akt.id)) : null;
        return { ...p, staende_anzahl: staende.filter(s => s.kalk_projekt_id === p.id).length,
          summe: akt ? (akt.gesperrt ? Number(akt.summe_netto) : Number(z?.netto || 0)) : 0, positionen: Number(z?.positionen || 0) };
      });
    },

    async projektAnlegen(felder) {
      let gesellschaft = felder.gesellschaft_id;
      if (!gesellschaft) gesellschaft = (await this.gesellschaftenLaden()).find(g => !g.parent_id)?.id;
      const p = pruefe(await db().from("kalk_projekte").insert({ ...felder, firma_id: firmaId, gesellschaft_id: gesellschaft }).select().single(), "Projekt nicht angelegt");
      const s = pruefe(await db().from("kalk_staende").insert({ firma_id: firmaId, kalk_projekt_id: p.id, art: "angebot", nummer: 1, bezeichnung: "Angebot" }).select().single(), "Stand nicht angelegt");
      return pruefe(await db().from("kalk_projekte").update({ aktueller_stand: s.id }).eq("id", p.id).select().single(), "Projekt nicht gespeichert");
    },

    async projektAendern(id, felder) {
      return pruefe(await db().from("kalk_projekte").update(felder).eq("id", id).select().single(), "Projekt nicht gespeichert");
    },

    async projektLoeschen(id) {
      pruefe(await db().from("kalk_projekte").delete().eq("id", id), "Projekt nicht gelöscht");
    },

    async staendeLaden(projektId) {
      const st = pruefe(await db().from("kalk_staende").select("*").eq("kalk_projekt_id", projektId).order("nummer"), "Stände nicht geladen");
      const sm = await summenFuer(st.filter(s => !s.gesperrt).map(s => s.id));
      return st.map(s => ({ ...s, summe: s.gesperrt ? Number(s.summe_netto) : Number(sm.get(s.id)?.netto || 0) }));
    },

    async knotenLaden(standId) {
      // Seitenweise (parallel), damit auch LVs mit 20.000 Zeilen vollständig und schnell ankommen
      const alle = await alleSeiten(mitZahl => db().from("lv_knoten").select(KNOTEN_FELDER.join(","), mitZahl ? { count: "exact" } : undefined).eq("stand_id", standId).order("id"), "LV nicht geladen");
      return alle.map(k => ({ ...k, menge: Number(k.menge), ep: Number(k.ep), rabatt: Number(k.rabatt) }));
    },

    // aktuell: Knotenliste NACH der Änderung (für vollständige Zeilen beim Upsert)
    async knotenSpeichern(standId, { neu = [], aendern = [], loeschen = [] }, { aktuell = [], anlass = "Massenänderung" } = {}) {
      const nachId = new Map(aktuell.map(k => [k.id, k]));
      if (loeschen.length) await inBloecken(loeschen, async ids => pruefe(await db().from("lv_knoten").delete().in("id", ids).eq("stand_id", standId)));
      const geaendert = aendern.map(a => nachId.get(a.id) || null).filter(Boolean);
      const schreiben = [...neu.filter(k => !loeschen.includes(k.id)).map(k => nachId.get(k.id) || k), ...geaendert];
      // Eltern vor Kindern, damit der Fremdschlüssel bei neuen Unterbäumen passt
      const ids = new Set(schreiben.map(k => k.id));
      const tiefe = k => { let t = 0; for (let p = k.parent_id; p && ids.has(p) && t < 50; p = nachId.get(p)?.parent_id) t++; return t; };
      schreiben.sort((a, b) => tiefe(a) - tiefe(b));
      // Viele Änderungen auf einmal (EP neu nach Zuschlägen, OZ neu, Preisübernahme): ein Aufruf je 2000 Zeilen
      if (schreiben.length >= MASSE && !neu.length) {
        let ok = true;
        for (let i = 0; ok && i < schreiben.length; i += 2000)
          ok = await massenAufruf(db, "kalk_knoten_aendern", { p_stand: standId, p_knoten: schreiben.slice(i, i + 2000).map(k => Object.fromEntries(KNOTEN_FELDER.map(f => [f, k[f] ?? null]))), p_anlass: anlass }, "LV nicht gespeichert");
        if (ok) return;
      }
      await inBloecken(schreiben.map(k => zeile(k, standId, firmaId)), async rows => pruefe(await db().from("lv_knoten").upsert(rows)));
    },

    async knotenImportieren(standId, knoten, anlass = "Import") {
      const tiefe = new Map();
      const nachId = new Map(knoten.map(k => [k.id, k]));
      const t = k => { if (tiefe.has(k.id)) return tiefe.get(k.id); const v = k.parent_id && nachId.has(k.parent_id) ? t(nachId.get(k.parent_id)) + 1 : 0; tiefe.set(k.id, v); return v; };
      const sortiert = [...knoten].sort((a, b) => t(a) - t(b));
      let n = 0;
      // In Blöcken; die Eltern eines Blocks liegen dank Sortierung im selben oder einem früheren Block
      await inBloecken(sortiert, async teil => {
        n += pruefe(await db().rpc("kalk_knoten_einfuegen", {
          p_stand: standId, p_knoten: teil.map(k => Object.fromEntries(KNOTEN_FELDER.map(f => [f, k[f] ?? null]))), p_anlass: anlass,
        }), "Import fehlgeschlagen");
      });
      return n;
    },

    async ansaetzeLaden(standId) {
      const alle = await alleSeiten(mitZahl => db().from("kalk_ansaetze").select(ANSATZ_FELDER.join(","), mitZahl ? { count: "exact" } : undefined).eq("stand_id", standId).order("id"), "Ansätze nicht geladen");
      return alle.map(a => ({ ...a, menge_je_me: Number(a.menge_je_me), faktor: Number(a.faktor), preis: Number(a.preis) }));
    },

    async ansaetzeSpeichern(standId, { neu = [], aendern = [], loeschen = [] }, { aktuell = [], anlass = "Massenänderung" } = {}) {
      const nachId = new Map(aktuell.map(a => [a.id, a]));
      if (loeschen.length) await inBloecken(loeschen, async ids => pruefe(await db().from("kalk_ansaetze").delete().in("id", ids).eq("stand_id", standId)));
      const schreiben = [...neu.filter(a => !loeschen.includes(a.id)).map(a => nachId.get(a.id) || a), ...aendern.map(x => nachId.get(x.id)).filter(Boolean)];
      const zeilen = schreiben.map(a => ({ ...Object.fromEntries(ANSATZ_FELDER.map(f => [f, a[f] ?? null])), faktor: a.faktor ?? 1, stand_id: standId, firma_id: firmaId }));
      if (zeilen.length >= MASSE && !neu.length) {
        let ok = true;
        for (let i = 0; ok && i < zeilen.length; i += 2000)
          ok = await massenAufruf(db, "kalk_ansaetze_aendern", { p_stand: standId, p_ansaetze: zeilen.slice(i, i + 2000).map(a => Object.fromEntries(ANSATZ_FELDER.map(f => [f, a[f] ?? null]))), p_anlass: anlass }, "Ansätze nicht gespeichert");
        if (ok) return;
      }
      await inBloecken(zeilen, async rows => pruefe(await db().from("kalk_ansaetze").upsert(rows)));
    },

    async ansaetzeImportieren(standId, ansaetze, anlass = "Import") {
      let n = 0;
      await inBloecken(ansaetze, async teil => {
        n += pruefe(await db().rpc("kalk_ansaetze_einfuegen", { p_stand: standId, p_ansaetze: teil.map(a => Object.fromEntries(ANSATZ_FELDER.map(f => [f, a[f] ?? null]))), p_anlass: anlass }), "Ansätze nicht übernommen");
      });
      return n;
    },

    async standAendern(id, felder) {
      return pruefe(await db().from("kalk_staende").update(felder).eq("id", id).select().single(), "Stand nicht gespeichert");
    },

    async standSperren(id) {
      return pruefe(await db().from("kalk_staende").update({ gesperrt: true }).eq("id", id).select().single(), "Stand nicht gesperrt");
    },

    async standKopieren(basisId, art, bezeichnung = "") {
      const neuId = pruefe(await db().rpc("kalk_stand_kopieren", { p_basis: basisId, p_art: art, p_bezeichnung: bezeichnung }), "Stand nicht angelegt");
      return pruefe(await db().from("kalk_staende").select("*").eq("id", neuId).single());
    },

    async standAnlegen(projektId, { art = "nachtrag", bezeichnung = "" } = {}) {
      const st = pruefe(await db().from("kalk_staende").select("nummer, art, nachlass, mwst, zuschlaege").eq("kalk_projekt_id", projektId).order("nummer"), "Stände nicht geladen");
      const vorlage = st.find(s => s.art === "auftrag") || st.at(-1) || {};
      return pruefe(await db().from("kalk_staende").insert({ firma_id: firmaId, kalk_projekt_id: projektId, art, bezeichnung, nummer: Math.max(0, ...st.map(s => s.nummer)) + 1,
        nachlass: vorlage.nachlass || 0, mwst: vorlage.mwst ?? 19, zuschlaege: vorlage.zuschlaege || {} }).select().single(), "Stand nicht angelegt");
    },

    // ── Konzern und Export (Phase 7) ──
    async konzernDaten() {
      const meldungen = pruefe(await db().from("kalk_leistungsmeldungen").select("kalk_projekt_id, monat, status, werte").eq("status", "gemeldet").order("monat"), "Leistungsmeldungen nicht geladen");
      const st = pruefe(await db().from("kalk_staende").select("id, kalk_projekt_id, nummer, gesperrt, summe_netto").eq("art", "auftrag").order("nummer"), "Stände nicht geladen");
      const offen = st.filter(s => !s.gesperrt).map(s => s.id);
      const view = offen.length ? pruefe(await db().from("kalk_stand_summen").select("stand_id, netto").in("stand_id", offen), "Summen nicht geladen") : [];
      const netto = new Map(view.map(v => [v.stand_id, Number(v.netto) || 0]));
      const auftrag = new Map();
      for (const s of st) auftrag.set(s.kalk_projekt_id, s.gesperrt ? Number(s.summe_netto) || 0 : netto.get(s.id) || 0);
      return { meldungen, auftragssummen: [...auftrag].map(([kalk_projekt_id, summe]) => ({ kalk_projekt_id, summe })) };
    },
    async exportDaten() {
      const [rechnungen, nuRechnungen, vergaben, meldungen] = await Promise.all([
        db().from("kalk_rechnungen").select("*").neq("status", "entwurf"),
        db().from("kalk_nu_rechnungen").select("*").neq("status", "eingegangen"),
        db().from("kalk_vergaben").select("id, kalk_projekt_id, titel, vergeben_an, bieter").eq("status", "vergeben"),
        db().from("kalk_leistungsmeldungen").select("*").eq("status", "gemeldet")]);
      return { rechnungen: pruefe(rechnungen, "Rechnungen nicht geladen"), nuRechnungen: pruefe(nuRechnungen, "NU-Rechnungen nicht geladen"),
        vergaben: pruefe(vergaben, "Vergaben nicht geladen"), meldungen: pruefe(meldungen, "Leistungsmeldungen nicht geladen") };
    },

    // ── Abrechnung (Phase 5) ──
    async aufmassLaden(projektId) {
      return alleSeiten(mitZahl => db().from("kalk_aufmass").select("*", mitZahl ? { count: "exact" } : undefined).eq("kalk_projekt_id", projektId).order("id"), "Aufmaß nicht geladen");
    },
    async aufmassSpeichern(projektId, { neu = [], aendern = [], loeschen = [] }) {
      const zeile = a => ({ ...Object.fromEntries(AUFMASS_FELDER.map(f => [f, a[f] ?? null])), extra: a.extra || {}, firma_id: firmaId, kalk_projekt_id: projektId });
      if (loeschen.length) await inBloecken(loeschen, async ids => pruefe(await db().from("kalk_aufmass").delete().in("id", ids), "Aufmaß nicht gelöscht"));
      for (const { id, felder } of aendern) pruefe(await db().from("kalk_aufmass").update(felder).eq("id", id), "Aufmaß nicht gespeichert");
      if (neu.length) await inBloecken(neu, async b => pruefe(await db().from("kalk_aufmass").insert(b.map(zeile)), "Aufmaß nicht gespeichert"));
    },
    ...tabelle("kalk_nachtraege", "nachtraege", "nachtrag", NACHTRAG_FELDER, { nummer: true }),
    ...tabelle("kalk_rechnungen", "rechnungen", "rechnung", RECHNUNG_FELDER),
    ...tabelle("kalk_nu_rechnungen", "nuRechnungen", "nuRechnung", NU_RECHNUNG_FELDER),
    ...tabelle("kalk_leistungsmeldungen", "leistungsmeldungen", "leistungsmeldung", ["id", "monat", "status", "ist", "werte", "bemerkung"]),
    async istStundenLaden(baustelleId) {
      if (!baustelleId) return [];
      const alle = [];
      for (let von = 0; ; von += 1000) {
        const teil = pruefe(await db().from("zeitbuchungen").select("eingestempelt_at, netto_minuten, status").eq("projekt_id", baustelleId).order("eingestempelt_at").range(von, von + 999), "Zeitbuchungen nicht geladen");
        alle.push(...teil);
        if (teil.length < 1000) return alle;
      }
    },

    // ── Vergaben (Phase 4) ──
    async vergabenLaden(projektId) {
      return pruefe(await db().from("kalk_vergaben").select("*").eq("kalk_projekt_id", projektId).order("nummer"), "Vergaben nicht geladen");
    },

    async vergabeSpeichern(projektId, v) {
      const felder = Object.fromEntries(VERGABE_FELDER.filter(f => f in v).map(f => [f, v[f] ?? null]));
      if (!felder.nummer) {
        const vorhanden = pruefe(await db().from("kalk_vergaben").select("nummer").eq("kalk_projekt_id", projektId).order("nummer", { ascending: false }).limit(1), "Vergaben nicht geladen");
        felder.nummer = (vorhanden[0]?.nummer || 0) + 1;
      }
      return pruefe(await db().from("kalk_vergaben").upsert({ ...felder, firma_id: firmaId, kalk_projekt_id: projektId }).select().single(), "Vergabe nicht gespeichert");
    },

    async vergabeLoeschen(id) {
      pruefe(await db().from("kalk_vergaben").delete().eq("id", id), "Vergabe nicht gelöscht");
    },

    // Abgaben aus dem Bieterportal (Tabelle kalk_bieter_abgaben, nur lesen)
    async bieterAbgabenLaden(vergabeId) {
      return pruefe(await db().from("kalk_bieter_abgaben").select("bieter_id, abgabe, abgegeben_am").eq("vergabe_id", vergabeId), "Abgaben aus dem Bieterportal nicht geladen");
    },

    // ── Bestellungen (2.30): Tabelle kalk_bestellungen, Belege im Bucket kalk-belege ──
    async bestellungenLaden(projektId) {
      return pruefe(await db().from("kalk_bestellungen").select("*").eq("kalk_projekt_id", projektId).order("created_at"), "Bestellungen nicht geladen");
    },
    async bestellungSpeichern(projektId, b) {
      const felder = Object.fromEntries(BESTELLUNG_FELDER.filter(f => f in b).map(f => [f, b[f] ?? null]));
      return pruefe(await db().from("kalk_bestellungen").upsert({ ...felder, firma_id: firmaId, kalk_projekt_id: projektId }).select().single(), "Bestellung nicht gespeichert");
    },
    async bestellungLoeschen(id) {
      pruefe(await db().from("kalk_bestellungen").delete().eq("id", id), "Bestellung nicht gelöscht");
    },
    // ── Schriftverkehr (2.33): Tabelle kalk_schriftverkehr, Anlagen im Bucket kalk-belege ──
    async schriftverkehrLaden(projektId) {
      return pruefe(await db().from("kalk_schriftverkehr").select("*").eq("kalk_projekt_id", projektId).order("nummer"), "Schriftverkehr nicht geladen");
    },
    async schreibenSpeichern(projektId, s) {
      const felder = Object.fromEntries(SCHREIBEN_FELDER.filter(f => f in s).map(f => [f, s[f] ?? null]));
      return pruefe(await db().from("kalk_schriftverkehr").upsert({ ...felder, firma_id: firmaId, kalk_projekt_id: projektId }).select().single(), "Schreiben nicht gespeichert");
    },
    async schreibenLoeschen(id) {
      pruefe(await db().from("kalk_schriftverkehr").delete().eq("id", id), "Schreiben nicht gelöscht");
    },
    // Laufende Schreiben aller Projekte, die ich sehen darf (RLS), für die Fristenübersicht
    async schriftverkehrAlleLaden() {
      return pruefe(await db().from("kalk_schriftverkehr").select("id, kalk_projekt_id, nummer, richtung, art, status, datum, betreff, felder, versand, frist, frist_manuell, frist_wer, bezug_id")
        .neq("status", "storniert").limit(5000), "Fristen nicht geladen");
    },
    // Wareneingang auf der Baustelle (2.31): Funktionen ohne Preise, ohne Kalkulationsrecht
    async wareneingangOffen(baustelleId) {
      return pruefe(await db().rpc("wareneingang_offen", { p_baustelle: Number(baustelleId) }), "Bestellungen nicht geladen") || [];
    },
    async wareneingangMelden(baustelleId, bestellungId, eingabe) {
      const r = await db().rpc("wareneingang_melden", { p_baustelle: Number(baustelleId), p_bestellung: bestellungId, p_lieferung: eingabe });
      if (r.error && /Bitte|Menge|Position|Baustelle|offen|Berechtigung/.test(r.error.message || "")) { const e = new Error(r.error.message); e.nutzerText = r.error.message; throw e; }
      return pruefe(r, "Lieferung nicht gespeichert");
    },
    async wareneingangFoto(bestellungId, datei) {
      const sauber = String(datei.name || "foto.jpg").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "_").slice(-60);
      const pfad = `wareneingang/${firmaId}/${bestellungId}/${globalThis.crypto.randomUUID()}-${sauber}`;
      const { error } = await db().storage.from("kalk-belege").upload(pfad, datei, { contentType: datei.type || "image/jpeg" });
      if (error) throw nutzerFehler(error, "Foto nicht hochgeladen");
      return { pfad, name: datei.name || "Foto" };
    },

    async belegHochladen(projektId, bestellungId, datei) {
      const sauber = String(datei.name || "beleg").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "_").slice(-60);
      const pfad = `${firmaId}/${projektId}/${bestellungId}/${globalThis.crypto.randomUUID()}-${sauber}`;
      const { error } = await db().storage.from("kalk-belege").upload(pfad, datei, { contentType: datei.type || "application/octet-stream" });
      if (error) throw nutzerFehler(error, /bucket/i.test(error.message || "") ? "Der Belegspeicher fehlt. Bitte supabase-bestellungen.sql in Supabase ausführen." : "Beleg nicht hochgeladen");
      return { pfad, name: datei.name || "Beleg" };
    },
    async belegUrl(pfad) {
      const { data, error } = await db().storage.from("kalk-belege").createSignedUrl(pfad, 3600);
      if (error) throw nutzerFehler(error, "Beleg nicht gefunden");
      return data.signedUrl;
    },
    async eingangsrechnungAnlegen(e) {
      return pruefe(await db().from("eingangsrechnungen").insert({ ...e, firma_id: firmaId, status: "offen", zahlungen: [] }).select().single(), "Eingangsrechnung nicht an die Finanzen übergeben");
    },

    // ── Planmanagement (2.28): Tabellen kalk_plaene, kalk_planstaende, kalk_planversand, Bucket kalk-plaene ──
    async plaeneLaden(projektId) {
      const [plaene, staende, versand] = await Promise.all([
        db().from("kalk_plaene").select("*").eq("kalk_projekt_id", projektId).order("nummer"),
        db().from("kalk_planstaende").select("*").eq("kalk_projekt_id", projektId).order("created_at"),
        db().from("kalk_planversand").select("*").eq("kalk_projekt_id", projektId).order("versendet_am"),
      ]);
      return { plaene: pruefe(plaene, "Pläne nicht geladen"), staende: pruefe(staende, "Planstände nicht geladen"), versand: pruefe(versand, "Planversand nicht geladen") };
    },

    async planSpeichern(projektId, plan) {
      const felder = Object.fromEntries(PLAN_FELDER.filter(f => f in plan).map(f => [f, plan[f] ?? null]));
      felder.nummer = String(felder.nummer || "").trim();
      if (!felder.nummer) throw nutzerFehler({ message: "Bitte eine Plannummer angeben." }, "Bitte eine Plannummer angeben.");
      const r = await db().from("kalk_plaene").upsert({ ...felder, firma_id: firmaId, kalk_projekt_id: projektId }).select().single();
      if (r.error?.code === "23505") { const e = new Error(`Plan ${felder.nummer} gibt es in diesem Projekt schon.`); e.nutzerText = e.message; throw e; }
      return pruefe(r, "Plan nicht gespeichert");
    },

    async planLoeschen(id) {
      const st = pruefe(await db().from("kalk_planstaende").select("id, datei_pfad").eq("plan_id", id), "Planstände nicht geladen");
      if (st.length) {
        const vs = pruefe(await db().from("kalk_planversand").select("id").overlaps("staende", st.map(s => s.id)).limit(1), "Planversand nicht geladen");
        if (vs.length) { const e = new Error("Der Plan wurde schon verschickt und bleibt für den Nachweis erhalten."); e.nutzerText = e.message; throw e; }
      }
      pruefe(await db().from("kalk_plaene").delete().eq("id", id), "Plan nicht gelöscht");
      const pfade = st.map(s => s.datei_pfad).filter(Boolean);
      if (pfade.length) await db().storage.from(PLAN_BUCKET).remove(pfade);
    },

    async planstandAnlegen(projektId, planId, felder, datei) {
      const id = globalThis.crypto.randomUUID();
      let pfad = null;
      if (datei) {
        const { dateiPfad } = await import("./plaene.js");
        pfad = dateiPfad(firmaId, projektId, planId, id, datei.name);
        const { error } = await db().storage.from(PLAN_BUCKET).upload(pfad, datei, { contentType: datei.type || "application/octet-stream", upsert: false });
        if (error) throw nutzerFehler(error, /bucket/i.test(error.message || "") ? "Der Dateispeicher für Pläne fehlt. Bitte supabase-plaene.sql in Supabase ausführen." : "Plandatei nicht hochgeladen");
      }
      const r = await db().from("kalk_planstaende").insert({ id, firma_id: firmaId, kalk_projekt_id: projektId, plan_id: planId,
        plan_index: String(felder.plan_index || "").trim().toLowerCase(), datum: felder.datum || new Date().toLocaleDateString("sv-SE"), aenderung: felder.aenderung || "",
        status: felder.status || "vorabzug", datei_pfad: pfad, datei_name: datei?.name || "", datei_groesse: datei?.size || null, datei_typ: datei?.type || "" }).select().single();
      if (r.error) {
        if (pfad) await db().storage.from(PLAN_BUCKET).remove([pfad]);
        if (r.error.code === "23505") { const e = new Error(`Diesen Index gibt es für den Plan schon.`); e.nutzerText = e.message; throw e; }
      }
      return pruefe(r, "Planstand nicht gespeichert");
    },

    async planstaendeAendern(aenderungen) {
      const erg = [];
      for (const a of aenderungen) {
        const felder = Object.fromEntries(Object.entries(a).filter(([k]) => ["status", "aenderung", "datum", "plan_index"].includes(k)));
        erg.push(pruefe(await db().from("kalk_planstaende").update(felder).eq("id", a.id).select().single(), "Planstand nicht gespeichert"));
      }
      return erg;
    },

    async planstandLoeschen(id) {
      const vs = pruefe(await db().from("kalk_planversand").select("id").contains("staende", [id]).limit(1), "Planversand nicht geladen");
      if (vs.length) { const e = new Error("Der Planstand wurde schon verschickt und bleibt für den Nachweis erhalten."); e.nutzerText = e.message; throw e; }
      const st = pruefe(await db().from("kalk_planstaende").delete().eq("id", id).select("datei_pfad"), "Planstand nicht gelöscht");
      const pfade = st.map(s => s.datei_pfad).filter(Boolean);
      if (pfade.length) await db().storage.from(PLAN_BUCKET).remove(pfade);
    },

    async planDateiUrl(stand, { sekunden = 3600 } = {}) {
      if (!stand?.datei_pfad) return null;
      const { data, error } = await db().storage.from(PLAN_BUCKET).createSignedUrl(stand.datei_pfad, sekunden);
      if (error) throw nutzerFehler(error, "Plandatei nicht gefunden");
      return data.signedUrl;
    },

    // Befristete Download-Links je Stand, ein Token je Empfänger
    async planVersenden(projektId, { empfaenger, staende, nachricht = "", tage = 180 }) {
      if (!staende?.length) { const e = new Error("Keine Pläne ausgewählt."); e.nutzerText = e.message; throw e; }
      const st = pruefe(await db().from("kalk_planstaende").select("id, datei_pfad").in("id", staende), "Planstände nicht geladen");
      const pfade = st.filter(s => s.datei_pfad);
      const links = {};
      if (pfade.length) {
        const { data, error } = await db().storage.from(PLAN_BUCKET).createSignedUrls(pfade.map(s => s.datei_pfad), tage * 86400, { download: false });
        if (error) throw nutzerFehler(error, "Download-Links nicht erstellt");
        pfade.forEach((s, i) => { if (data[i]?.signedUrl) links[s.id] = data[i].signedUrl; });
      }
      const { neuesPlanToken } = await import("./plaene.js");
      return pruefe(await db().from("kalk_planversand").insert({ firma_id: firmaId, kalk_projekt_id: projektId, empfaenger, staende, links, nachricht,
        token: neuesPlanToken(), gueltig_bis: new Date(Date.now() + tage * 86400000).toISOString() }).select().single(), "Versand nicht gespeichert");
    },

    async protokollLaden(projektId, { grenze = 200 } = {}) {
      return pruefe(await db().from("kalk_protokoll").select("*").eq("kalk_projekt_id", projektId).order("zeit", { ascending: false }).limit(grenze), "Protokoll nicht geladen");
    },

    async bereitsMigriert() {
      const rows = pruefe(await db().from("kalk_staende").select("altes_angebot_id").not("altes_angebot_id", "is", null));
      return new Set(rows.map(r => String(r.altes_angebot_id)));
    },

    async planUebernehmen(plan, { onFortschritt } = {}) {
      const vorhanden = pruefe(await db().from("kalk_projekte").select("id, projekt_id"));
      const gesellschaft = (await this.gesellschaftenLaden()).find(g => !g.parent_id)?.id;
      let n = 0;
      for (const eintrag of plan) {
        let p = eintrag.projekt.projekt_id != null ? vorhanden.find(x => String(x.projekt_id) === String(eintrag.projekt.projekt_id)) : null;
        if (!p) p = pruefe(await db().from("kalk_projekte").insert({ ...eintrag.projekt, firma_id: firmaId, gesellschaft_id: gesellschaft }).select().single(), "Projekt nicht angelegt");
        const bisher = pruefe(await db().from("kalk_staende").select("nummer").eq("kalk_projekt_id", p.id));
        let nr = Math.max(0, ...bisher.map(s => s.nummer));
        let aktuell = null;
        for (const [i, st] of eintrag.staende.entries()) {
          const s = pruefe(await db().from("kalk_staende").insert({
            firma_id: firmaId, kalk_projekt_id: p.id, art: st.art, nummer: ++nr, bezeichnung: st.bezeichnung,
            nachlass: st.nachlass, mwst: st.mwst, altes_angebot_id: st.altes_angebot_id, zuschlaege: st.zuschlaege || {},
          }).select().single(), "Stand nicht angelegt");
          if (st.knoten.length) await this.knotenImportieren(s.id, st.knoten, `Übernahme aus Angebot ${st.altes_angebot_id}`);
          if (st.ansaetze?.length) await this.ansaetzeImportieren(s.id, st.ansaetze, `Übernahme aus Angebot ${st.altes_angebot_id}`);
          if (st.gesperrt) await this.standSperren(s.id);
          if (i === eintrag.aktuellerStandIndex) aktuell = s.id;
          onFortschritt?.(++n);
        }
        if (aktuell) pruefe(await db().from("kalk_projekte").update({ aktueller_stand: aktuell }).eq("id", p.id));
      }
      return n;
    },

    // Frühere eigene Kalkulationen als Vorlage für die KI: je Projekt der
    // jüngste Stand mit Ansätzen, ohne das aktuelle Projekt
    async vergleichsKalkulationen({ ausserProjekt = null, grenze = 12 } = {}) {
      let q = db().from("kalk_staende").select("id, kalk_projekt_id, nummer, art, created_at").order("created_at", { ascending: false }).limit(80);
      if (ausserProjekt) q = q.neq("kalk_projekt_id", ausserProjekt);
      const staende = pruefe(await q, "Vergleichskalkulationen nicht geladen");
      if (!staende.length) return [];
      const ansaetze = [];
      for (let von = 0; von < 6000; von += 1000) {
        const teil = pruefe(await db().from("kalk_ansaetze").select([...ANSATZ_FELDER, "stand_id"].join(",")).in("stand_id", staende.map(s => s.id)).range(von, von + 999));
        ansaetze.push(...teil);
        if (teil.length < 1000) break;
      }
      const mitAnsatz = new Set(ansaetze.map(a => a.stand_id));
      // Je Projekt ein Stand: Nachkalkulation (Ist-Werte) vor allem anderen, sonst der neueste
      staende.sort((a, b) => (a.art === "nachkalkulation" ? 0 : 1) - (b.art === "nachkalkulation" ? 0 : 1));
      const gewaehlt = [];
      const projekte = new Set();
      for (const s of staende) {
        if (!mitAnsatz.has(s.id) || projekte.has(s.kalk_projekt_id)) continue;
        projekte.add(s.kalk_projekt_id);
        gewaehlt.push(s);
        if (gewaehlt.length >= grenze) break;
      }
      const ids = new Set(gewaehlt.map(s => s.id));
      const relevant = ansaetze.filter(a => ids.has(a.stand_id)).map(a => ({ ...a, menge_je_me: Number(a.menge_je_me), faktor: Number(a.faktor), preis: Number(a.preis) }));
      const knotenIds = [...new Set(relevant.map(a => a.knoten_id))];
      const knoten = [];
      for (let i = 0; i < knotenIds.length; i += 300) {
        knoten.push(...pruefe(await db().from("lv_knoten").select([...KNOTEN_FELDER, "stand_id"].join(",")).in("id", knotenIds.slice(i, i + 300))));
      }
      const namen = new Map(pruefe(await db().from("kalk_projekte").select("id, name").in("id", [...projekte])).map(p => [p.id, p.name]));
      return gewaehlt.map(s => ({
        projektName: namen.get(s.kalk_projekt_id) || "", standNummer: s.nummer, istWerte: s.art === "nachkalkulation",
        knoten: knoten.filter(k => k.stand_id === s.id).map(k => ({ ...k, menge: Number(k.menge), ep: Number(k.ep) })),
        ansaetze: relevant.filter(a => a.stand_id === s.id),
      }));
    },

    // ── Gesellschaften und Rechte ──
    async gesellschaftSpeichern(g) {
      const zeile = { name: g.name, kuerzel: g.kuerzel || "", parent_id: g.parent_id || null, aktiv: g.aktiv !== false, ...(g.ki_aktiv !== undefined ? { ki_aktiv: g.ki_aktiv !== false } : {}) };
      return g.id
        ? pruefe(await db().from("gesellschaften").update(zeile).eq("id", g.id).select().single(), "Gesellschaft nicht gespeichert")
        : pruefe(await db().from("gesellschaften").insert({ ...zeile, firma_id: firmaId }).select().single(), "Gesellschaft nicht angelegt");
    },

    async nutzerLaden() {
      return pruefe(await db().from("profile").select("id, vorname, nachname, rolle").eq("firma_id", firmaId).order("nachname"), "Nutzer nicht geladen");
    },

    async rechteLaden() {
      return pruefe(await db().from("kalk_rechte").select("*"), "Rechte nicht geladen");
    },

    // stufe null = Eintrag entfernen (dann gilt wieder die Polaris-Rolle)
    async rechtSetzen(profilId, gesellschaftId, stufe) {
      let q = db().from("kalk_rechte").delete().eq("profil_id", profilId).is("kalk_projekt_id", null);
      q = gesellschaftId ? q.eq("gesellschaft_id", gesellschaftId) : q.is("gesellschaft_id", null);
      pruefe(await q, "Recht nicht gespeichert");
      if (stufe) pruefe(await db().from("kalk_rechte").insert({ firma_id: firmaId, profil_id: profilId, gesellschaft_id: gesellschaftId || null, stufe }), "Recht nicht gespeichert");
    },

    // ── Konzern (2.20): Projektteam, Freigabegrenzen, SSO-Domains, Firmenprotokoll ──
    async projektTeamLaden(projektId) {
      return pruefe(await db().from("kalk_rechte").select("*").eq("kalk_projekt_id", projektId), "Projektteam nicht geladen");
    },
    async projektRechtSetzen(projektId, profilId, stufe) {
      pruefe(await db().from("kalk_rechte").delete().eq("profil_id", profilId).eq("kalk_projekt_id", projektId), "Recht nicht gespeichert");
      if (stufe) pruefe(await db().from("kalk_rechte").insert({ firma_id: firmaId, profil_id: profilId, kalk_projekt_id: projektId, gesellschaft_id: null, stufe }), "Recht nicht gespeichert");
    },
    async freigabegrenzenLaden() {
      return pruefe(await db().from("kalk_freigabegrenzen").select("*"), "Freigabegrenzen nicht geladen");
    },
    async freigabegrenzeSetzen(profilId, bis) {
      if (bis == null) pruefe(await db().from("kalk_freigabegrenzen").delete().eq("profil_id", profilId), "Freigabegrenze nicht gespeichert");
      else pruefe(await db().from("kalk_freigabegrenzen").upsert({ profil_id: profilId, firma_id: firmaId, bis }), "Freigabegrenze nicht gespeichert");
    },
    async ssoDomainsLaden() {
      return pruefe(await db().from("firmen_sso").select("*").order("domain"), "SSO-Domains nicht geladen");
    },
    async ssoDomainSpeichern(e) {
      const zeile = { firma_id: firmaId, domain: String(e.domain).trim().toLowerCase(), standard_rolle: e.standard_rolle, aktiv: e.aktiv !== false };
      if (e.id) return pruefe(await db().from("firmen_sso").update(zeile).eq("id", e.id).select().single(), "SSO-Domain nicht gespeichert");
      return pruefe(await db().from("firmen_sso").insert(zeile).select().single(), "SSO-Domain nicht gespeichert (schon vergeben?)");
    },
    async ssoDomainLoeschen(id) {
      pruefe(await db().from("firmen_sso").delete().eq("id", id), "SSO-Domain nicht gelöscht");
    },
    // Firmenweit, neueste zuerst; vor = folge des ältesten geladenen Eintrags (weiterblättern)
    async protokollFirmaLaden({ grenze = 300, vor = null, tabelle = null, nutzer = null, projekt = null } = {}) {
      let q = db().from("kalk_protokoll").select("*").order("folge", { ascending: false }).limit(grenze);
      if (vor != null) q = q.lt("folge", vor);
      if (tabelle) q = q.eq("tabelle", tabelle);
      if (nutzer) q = q.eq("user_id", nutzer);
      if (projekt) q = q.eq("kalk_projekt_id", projekt);
      return pruefe(await q, "Protokoll nicht geladen");
    },
    async protokollPruefen() {
      return pruefe(await db().rpc("kalk_protokoll_pruefen"), "Protokoll nicht geprüft");
    },

    // ── Schnittstellen (2.21): API-Schlüssel und Webhooks ──
    async apiSchluesselLaden() {
      return pruefe(await db().from("kalk_api_schluessel").select("id, name, praefix, gesellschaft_id, erstellt_am, letzte_nutzung, widerrufen_am").order("erstellt_am", { ascending: false }), "API-Schlüssel nicht geladen");
    },
    async apiSchluesselAnlegen(name, gesellschaftId = null) {
      return pruefe(await db().rpc("kalk_api_schluessel_anlegen", { p_name: name, p_gesellschaft: gesellschaftId }), "API-Schlüssel nicht angelegt");
    },
    async apiSchluesselWiderrufen(id) {
      pruefe(await db().rpc("kalk_api_schluessel_widerrufen", { p_id: id }), "API-Schlüssel nicht widerrufen");
    },
    async webhooksLaden() {
      return pruefe(await db().from("kalk_webhooks").select("*").order("erstellt_am"), "Webhooks nicht geladen");
    },
    async webhookSpeichern(w) {
      const zeile = { firma_id: firmaId, url: String(w.url).trim(), ereignisse: w.ereignisse || [], aktiv: w.aktiv !== false };
      if (w.id) return pruefe(await db().from("kalk_webhooks").update(zeile).eq("id", w.id).select().single(), "Webhook nicht gespeichert");
      return pruefe(await db().from("kalk_webhooks").insert(zeile).select().single(), "Webhook nicht gespeichert (nur https, keine internen Adressen)");
    },
    async webhookLoeschen(id) {
      pruefe(await db().from("kalk_webhooks").delete().eq("id", id), "Webhook nicht gelöscht");
    },
    async webhookTesten(id) {
      pruefe(await db().rpc("kalk_webhook_testen", { p_id: id }), "Test nicht gesendet");
    },
    async webhookAusgangLaden({ grenze = 50 } = {}) {
      return pruefe(await db().from("kalk_webhook_ausgang").select("id, webhook_id, ereignis, erstellt_am, versuche, status, fehler, zugestellt_am, naechster_versuch").order("id", { ascending: false }).limit(grenze), "Zustellungen nicht geladen");
    },

    // ── Abschnittsmeldungen von der Baustelle ──
    // Polier und Vorarbeiter haben keine Kalkulationsrechte. Sie lesen nur die
    // Achsen und melden über zwei schmale Datenbankfunktionen.
    async abschnittAchsen(baustelleId) {
      return pruefe(await db().rpc("abschnitt_achsen", { p_baustelle: Number(baustelleId) }), "Planachsen nicht geladen");
    },
    async abschnittMelden(baustelleId, satz, notiz = "") {
      return pruefe(await db().rpc("abschnitt_melden", { p_baustelle: Number(baustelleId), p_satz: satz, p_notiz: notiz }), "Meldung nicht gespeichert");
    },
    async abschnittsmeldungenLaden(kalkProjektId) {
      return pruefe(await db().from("kalk_abschnittsmeldungen").select("*").eq("kalk_projekt_id", kalkProjektId).order("gemeldet_am", { ascending: false }), "Meldungen nicht geladen");
    },
    async abschnittsmeldungAendern(id, felder) {
      const erlaubt = Object.fromEntries(Object.entries(felder).filter(([k]) => ["status", "antwort"].includes(k)));
      return pruefe(await db().from("kalk_abschnittsmeldungen").update({ ...erlaubt, bearbeitet_von: session?.user?.id ?? null, bearbeitet_am: new Date().toISOString() })
        .eq("id", id).select().single(), "Meldung nicht gespeichert");
    },

    // Recht am Projekt: Gesellschaft, Projektteam, vertraulich (kalk_projekt_recht)
    async meinProjektRecht(projektId) {
      return Number(pruefe(await db().rpc("kalk_projekt_recht", { p_projekt: projektId }), "Recht nicht geprüft")) || 0;
    },
    async meinRecht(gesellschaftId) {
      return Number(pruefe(await db().rpc("kalk_recht", { p_gesellschaft: gesellschaftId }), "Recht nicht geprüft")) || 0;
    },

    // Alte Angebote der Firma für die Übernahme
    async alteAngeboteLaden() {
      return pruefe(await db().from("angebote").select("*"), "Angebote nicht geladen");
    },
  };
}
