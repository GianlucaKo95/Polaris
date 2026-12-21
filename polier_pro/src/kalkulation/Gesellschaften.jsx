// Gesellschaften, Niederlassungen und Rechte im Kalkulationsbereich.
// Ohne eigenen Eintrag gilt die Polaris-Rolle (Admin/GF verwalten,
// Bauleitung gibt frei, Polier liest).
import { useEffect, useState } from "react";
import { Plus, Download, ShieldCheck, Trash2 } from "lucide-react";
import { Knopf, Feld, Dialog, Meldung, BetragFeld } from "./ui.jsx";
import { aenderungText, wasText, protokollCsv, TABELLE_LABEL } from "../lib/kalk/protokoll.js";

export const STUFEN = [[1, "Lesen"], [2, "Kalkulieren"], [3, "Freigeben"], [4, "Verwalten"]];
const STUFE_LABEL = Object.fromEntries(STUFEN);
const ROLLE_STUFE = { administrator: 4, geschaeftsfuehrer: 4, bauleiter: 3, polier: 1 };
const ROLLE_LABEL = { administrator: "Administrator", geschaeftsfuehrer: "Geschäftsführung", bauleiter: "Bauleitung", polier: "Polier", vorarbeiter: "Vorarbeiter", facharbeiter: "Facharbeiter" };

export function Gesellschaften({ speicher, gesellschaften, onGeaendert }) {
  const [nutzer, setNutzer] = useState([]);
  const [rechte, setRechte] = useState([]);
  const [grenzen, setGrenzen] = useState([]);
  const [fehler, setFehler] = useState(null);
  const [bearbeiten, setBearbeiten] = useState(null);

  const laden = async () => {
    try {
      setNutzer(await speicher.nutzerLaden()); setRechte(await speicher.rechteLaden());
      if (speicher.freigabegrenzenLaden) setGrenzen(await speicher.freigabegrenzenLaden());
    }
    catch (e) { setFehler(e.nutzerText || e.message); }
  };
  useEffect(() => { laden(); }, [speicher]); // eslint-disable-line react-hooks/exhaustive-deps

  const haupt = gesellschaften.filter(g => !g.parent_id);
  const spalten = [{ id: null, name: "Alle Gesellschaften" }, ...gesellschaften];

  const setzen = async (profilId, gesId, wert) => {
    try { await speicher.rechtSetzen(profilId, gesId, wert ? Number(wert) : null); setRechte(await speicher.rechteLaden()); }
    catch (e) { setFehler(e.nutzerText || e.message); }
  };
  const recht = (profilId, gesId) => rechte.find(r => r.profil_id === profilId && !r.kalk_projekt_id && (r.gesellschaft_id || null) === gesId)?.stufe || "";
  const grenze = profilId => grenzen.find(g => g.profil_id === profilId)?.bis ?? null;
  const grenzeSetzen = async (profilId, bis) => {
    if ((bis ?? null) === grenze(profilId)) return;
    try { await speicher.freigabegrenzeSetzen(profilId, bis ?? null); setGrenzen(await speicher.freigabegrenzenLaden()); }
    catch (e) { setFehler(e.nutzerText || e.message); }
  };
  const projektTeams = rechte.filter(r => r.kalk_projekt_id).length;

  return (
    <div style={{ padding: "24px 32px", overflowY: "auto", height: "100%", boxSizing: "border-box" }}>
      <h1 style={{ margin: 0, fontSize: 28, lineHeight: "36px", fontWeight: 500 }}>Gesellschaften & Rechte</h1>
      <div style={{ color: "var(--text2)", marginTop: 4, marginBottom: 24, maxWidth: 720 }}>
        Für Unternehmen mit mehreren Gesellschaften oder Niederlassungen. Jedes Projekt gehört zu einer Gesellschaft; Rechte lassen sich je Gesellschaft vergeben.
      </div>
      {fehler && <div style={{ marginBottom: 16 }}><Meldung art="fehler" onSchliessen={() => setFehler(null)}>{fehler}</Meldung></div>}

      <section style={{ marginBottom: 32, maxWidth: 720 }}>
        <div style={{ display: "flex", alignItems: "center", marginBottom: 8 }}>
          <h2 style={{ fontSize: 16, fontWeight: 500, margin: 0, flex: 1 }}>Gesellschaften</h2>
          <Knopf klein Icon={Plus} onClick={() => setBearbeiten({ name: "", kuerzel: "", parent_id: null })}>Gesellschaft</Knopf>
        </div>
        <table className="kb-tabelle" style={{ background: "var(--surface)", maxWidth: 720 }}>
          <thead><tr><th>Name</th><th>Kürzel</th><th>Art</th><th>KI</th></tr></thead>
          <tbody>
            {haupt.flatMap(g => [g, ...gesellschaften.filter(n => n.parent_id === g.id)]).map(g => (
              <tr key={g.id} onClick={() => setBearbeiten(g)}>
                <td style={{ paddingLeft: g.parent_id ? 32 : 12 }}>{g.name}</td>
                <td className="kb-zahl">{g.kuerzel}</td>
                <td style={{ color: "var(--text2)" }}>{g.parent_id ? "Niederlassung" : "Gesellschaft"}</td>
                <td style={{ color: "var(--text2)" }}>{g.ki_aktiv === false ? "aus" : "an"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h2 style={{ fontSize: 16, fontWeight: 500, margin: "0 0 4px" }}>Rechte</h2>
        <div style={{ color: "var(--text2)", fontSize: 13, marginBottom: 12 }}>
          Leer heißt: es gilt die Polaris-Rolle. Stufen: Lesen · Kalkulieren · Freigeben · Verwalten.
          Freigabe bis: höchster Nettobetrag, den jemand als Angebot freigeben, an einen NU vergeben oder als NU-Rechnung freigeben darf; leer heißt ohne Grenze.
          {projektTeams > 0 && ` Dazu kommen ${projektTeams} Rechte in Projektteams (im Projekt unter Übersicht).`}
        </div>
        <div style={{ overflowX: "auto" }}>
          <table className="kb-tabelle" style={{ background: "var(--surface)" }}>
            <thead><tr><th>Nutzer</th><th>Rolle</th>{spalten.map(g => <th key={g.id || "alle"}>{g.name}</th>)}{speicher.freigabegrenzenLaden && <th>Freigabe bis</th>}</tr></thead>
            <tbody>
              {nutzer.map(n => (
                <tr key={n.id} style={{ cursor: "default" }}>
                  <td>{[n.vorname, n.nachname].filter(Boolean).join(" ")}</td>
                  <td style={{ color: "var(--text2)" }}>{ROLLE_LABEL[n.rolle] || n.rolle} · {STUFE_LABEL[ROLLE_STUFE[n.rolle]] || "kein Zugriff"}</td>
                  {spalten.map(g => (
                    <td key={g.id || "alle"}>
                      <select className="kb-eingabe" style={{ height: 30 }} value={recht(n.id, g.id)} onChange={e => setzen(n.id, g.id, e.target.value)} aria-label={`Recht ${n.nachname} ${g.name}`}>
                        <option value="">Rolle</option>
                        {STUFEN.map(([w, l]) => <option key={w} value={w}>{l}</option>)}
                      </select>
                    </td>
                  ))}
                  {speicher.freigabegrenzenLaden && <td style={{ minWidth: 140 }}>
                    <BetragFeld wert={grenze(n.id)} onSetzen={w => grenzeSetzen(n.id, w)} platzhalter="ohne Grenze" aria-label={`Freigabegrenze ${n.nachname}`} />
                  </td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {speicher.ssoDomainsLaden && <SsoDomains speicher={speicher} onFehler={setFehler} />}
      {speicher.protokollFirmaLaden && <FirmenProtokoll speicher={speicher} nutzer={nutzer} onFehler={setFehler} />}

      {bearbeiten && <GesellschaftDialog g={bearbeiten} haupt={haupt} onSchliessen={() => setBearbeiten(null)}
        onSpeichern={async g => { try { await speicher.gesellschaftSpeichern(g); setBearbeiten(null); onGeaendert(); } catch (e) { setFehler(e.nutzerText || e.message); } }} />}
    </div>
  );
}

function GesellschaftDialog({ g, haupt, onSchliessen, onSpeichern }) {
  const [f, setF] = useState(g);
  return (
    <Dialog titel={g.id ? "Gesellschaft bearbeiten" : "Neue Gesellschaft"} onSchliessen={onSchliessen}
      fuss={<><Knopf onClick={onSchliessen}>Abbrechen</Knopf><Knopf haupt disabled={!f.name?.trim()} onClick={() => onSpeichern({ ...f, name: f.name.trim() })}>Speichern</Knopf></>}>
      <Feld label="Name"><input className="kb-eingabe" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></Feld>
      <Feld label="Kürzel"><input className="kb-eingabe" value={f.kuerzel || ""} onChange={e => setF({ ...f, kuerzel: e.target.value })} /></Feld>
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
        <input type="checkbox" checked={f.ki_aktiv !== false} onChange={e => setF({ ...f, ki_aktiv: e.target.checked })} />
        KI-Funktionen in dieser Gesellschaft nutzen
      </label>
      <Feld label="Gehört zu" hinweis="Leer lassen für eine eigene Gesellschaft; sonst ist es eine Niederlassung.">
        <select className="kb-eingabe" value={f.parent_id || ""} onChange={e => setF({ ...f, parent_id: e.target.value || null })}>
          <option value="">Eigene Gesellschaft</option>
          {haupt.filter(h => h.id !== g.id).map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
        </select>
      </Feld>
    </Dialog>
  );
}

// ── Single Sign-On: Mitarbeiter einer Domain treten ohne Einladung bei ──────
const SSO_ROLLEN = [["facharbeiter", "Facharbeiter"], ["vorarbeiter", "Vorarbeiter"], ["polier", "Polier"], ["bauleiter", "Bauleitung"]];
function SsoDomains({ speicher, onFehler }) {
  const [liste, setListe] = useState([]);
  const [neu, setNeu] = useState({ domain: "", standard_rolle: "facharbeiter" });
  const laden = () => speicher.ssoDomainsLaden().then(setListe).catch(e => onFehler(e.nutzerText || e.message));
  useEffect(() => { laden(); }, [speicher]); // eslint-disable-line react-hooks/exhaustive-deps
  const speichern = async e => { try { await speicher.ssoDomainSpeichern(e); await laden(); setNeu({ domain: "", standard_rolle: "facharbeiter" }); } catch (x) { onFehler(x.nutzerText || x.message); } };
  return (
    <section style={{ marginTop: 32, maxWidth: 720 }}>
      <h2 style={{ fontSize: 16, fontWeight: 500, margin: "0 0 4px" }}>Single Sign-On</h2>
      <div style={{ color: "var(--text2)", fontSize: 13, marginBottom: 12, lineHeight: 1.5 }}>
        Wer sich über den Identity Provider eurer Firma anmeldet (z. B. Microsoft Entra ID), bekommt beim ersten Mal automatisch ein Konto mit der hier gewählten Rolle.
        Gilt nur für Anmeldungen über Single Sign-On, nicht für Passwort-Konten mit derselben Domain. Den SAML-Anbieter richtet der Polaris-Betreiber in Supabase ein.
      </div>
      {liste.length > 0 && <table className="kb-tabelle" style={{ background: "var(--surface)", marginBottom: 12 }}>
        <thead><tr><th>Domain</th><th>Rolle beim Beitritt</th><th>Aktiv</th><th /></tr></thead>
        <tbody>{liste.map(e => (
          <tr key={e.id} style={{ cursor: "default" }}>
            <td className="kb-zahl">{e.domain}</td>
            <td><select className="kb-eingabe" style={{ height: 30 }} value={e.standard_rolle} aria-label={`Rolle für ${e.domain}`} onChange={x => speichern({ ...e, standard_rolle: x.target.value })}>
              {SSO_ROLLEN.map(([w, l]) => <option key={w} value={w}>{l}</option>)}</select></td>
            <td><input type="checkbox" checked={e.aktiv !== false} aria-label={`${e.domain} aktiv`} onChange={x => speichern({ ...e, aktiv: x.target.checked })} /></td>
            <td style={{ width: 40 }}><Knopf klein leise Icon={Trash2} aria-label={`${e.domain} entfernen`} onClick={async () => {
              if (!window.confirm(`${e.domain} entfernen? Bestehende Konten bleiben, neue können nicht mehr beitreten.`)) return;
              try { await speicher.ssoDomainLoeschen(e.id); await laden(); } catch (x) { onFehler(x.nutzerText || x.message); } }} /></td>
          </tr>))}</tbody>
      </table>}
      <div style={{ display: "flex", gap: 8 }}>
        <input className="kb-eingabe" placeholder="musterbau.de" value={neu.domain} onChange={e => setNeu({ ...neu, domain: e.target.value })} aria-label="Neue SSO-Domain" />
        <select className="kb-eingabe" style={{ width: 180 }} value={neu.standard_rolle} onChange={e => setNeu({ ...neu, standard_rolle: e.target.value })} aria-label="Rolle beim Beitritt">
          {SSO_ROLLEN.map(([w, l]) => <option key={w} value={w}>{l}</option>)}</select>
        <Knopf disabled={!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(neu.domain.trim())} onClick={() => speichern(neu)}>Hinzufügen</Knopf>
      </div>
    </section>
  );
}

// ── Firmenprotokoll: alle Änderungen, prüfbar verkettet, als CSV ───────────
function FirmenProtokoll({ speicher, nutzer, onFehler }) {
  const [eintraege, setEintraege] = useState(null);
  const [tabelle, setTabelle] = useState("");
  const [person, setPerson] = useState("");
  const [pruefung, setPruefung] = useState(null);
  const [mehr, setMehr] = useState(false);
  const namen = Object.fromEntries(nutzer.map(n => [n.id, [n.vorname, n.nachname].filter(Boolean).join(" ")]));
  const laden = async (anhaengen = false) => {
    try {
      const vor = anhaengen && eintraege?.length ? Math.min(...eintraege.map(e => e.folge ?? e.id)) : null;
      const neu = await speicher.protokollFirmaLaden({ grenze: 300, vor, tabelle: tabelle || null, nutzer: person || null });
      setEintraege(anhaengen ? [...eintraege, ...neu] : neu); setMehr(neu.length === 300);
    } catch (e) { onFehler(e.nutzerText || e.message); }
  };
  useEffect(() => { laden(false); }, [tabelle, person]); // eslint-disable-line react-hooks/exhaustive-deps
  const pruefen = async () => { setPruefung("laeuft"); laden(false); try { setPruefung(await speicher.protokollPruefen()); } catch (e) { setPruefung(null); onFehler(e.nutzerText || e.message); } };
  const csv = () => {
    const url = URL.createObjectURL(new Blob([protokollCsv(eintraege || [], { namen })], { type: "text/csv;charset=utf-8" }));
    Object.assign(document.createElement("a"), { href: url, download: `Polaris-Protokoll-${new Date().toLocaleDateString("sv-SE")}.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <section style={{ marginTop: 32 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
        <h2 style={{ fontSize: 16, fontWeight: 500, margin: 0, flex: 1 }}>Protokoll</h2>
        <select className="kb-eingabe" style={{ height: 32, width: "auto" }} value={tabelle} onChange={e => setTabelle(e.target.value)} aria-label="Bereich">
          <option value="">Alle Bereiche</option>{Object.entries(TABELLE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select className="kb-eingabe" style={{ height: 32, width: "auto" }} value={person} onChange={e => setPerson(e.target.value)} aria-label="Nutzer">
          <option value="">Alle Nutzer</option>{nutzer.map(n => <option key={n.id} value={n.id}>{namen[n.id]}</option>)}</select>
        <Knopf klein leise Icon={ShieldCheck} onClick={pruefen} disabled={pruefung === "laeuft"}>Kette prüfen</Knopf>
        <Knopf klein leise Icon={Download} onClick={csv} disabled={!eintraege?.length}>CSV</Knopf>
      </div>
      <div style={{ color: "var(--text2)", fontSize: 13, marginBottom: 12, lineHeight: 1.5 }}>
        Jede Änderung mit Person und Zeit, auch Rechte, Freigabegrenzen und Massenänderungen. Einträge lassen sich nicht ändern oder löschen; jeder trägt den Prüfwert (SHA-256) des vorherigen, so fällt jede nachträgliche Änderung auf.
      </div>
      {pruefung && pruefung !== "laeuft" && <div style={{ marginBottom: 12 }}>
        <Meldung art={pruefung.ok ? "ok" : "fehler"} onSchliessen={() => setPruefung(null)}>
          {pruefung.ok ? `Kette vollständig und unverändert: ${pruefung.eintraege.toLocaleString("de-DE")} Einträge.${pruefung.letzter_hash ? ` Prüfwert des letzten Eintrags: ${pruefung.letzter_hash.slice(0, 16)}…` : ""}${pruefung.demo ? " (Demo: ohne Prüfwerte)" : ""}`
            : `Kette gebrochen bei Eintrag ${pruefung.folge}: ${pruefung.grund}.`}
        </Meldung></div>}
      {!eintraege ? <div style={{ color: "var(--text2)" }}>Lädt …</div> : (
        <div style={{ overflowX: "auto" }}>
          <table className="kb-tabelle" style={{ background: "var(--surface)" }}>
            <thead><tr><th>Nr.</th><th>Zeit</th><th>Wer</th><th>Was</th><th>Änderung</th></tr></thead>
            <tbody>{eintraege.map(e => (
              <tr key={e.id} style={{ cursor: "default" }}>
                <td className="kb-zahl" style={{ color: "var(--text2)" }}>{e.folge ?? ""}</td>
                <td className="kb-zahl" style={{ whiteSpace: "nowrap" }}>{new Date(e.zeit).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}</td>
                <td>{namen[e.user_id] || (e.user_id ? "Nutzer" : "System")}</td>
                <td style={{ whiteSpace: "nowrap" }}>{wasText(e)}</td>
                <td style={{ color: "var(--text2)" }}>{aenderungText(e, { namen })}</td>
              </tr>))}</tbody>
          </table>
          {!eintraege.length && <div style={{ color: "var(--muted)", padding: 12 }}>Keine Einträge.</div>}
          {mehr && <div style={{ marginTop: 8 }}><Knopf klein leise onClick={() => laden(true)}>Ältere laden</Knopf></div>}
        </div>)}
    </section>
  );
}
