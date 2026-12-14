// Schnittstellen (2.21): API-Schlüssel für die REST-API (server/api.mjs) und
// Webhooks für Ereignisse. Nur Administration und Geschäftsführung.
import { useEffect, useState } from "react";
import { Plus, Copy, Trash2, Send, RefreshCw, ExternalLink } from "lucide-react";
import { Knopf, Feld, Dialog, Meldung } from "./ui.jsx";

export const EREIGNISSE = [
  ["projekt.angelegt", "Projekt angelegt"], ["projekt.status", "Projektstatus geändert"], ["angebot.freigegeben", "Angebot freigegeben"],
  ["vergabe.vergeben", "NU-Auftrag vergeben"], ["rechnung.gestellt", "Rechnung gestellt"], ["nu_rechnung.eingegangen", "NU-Rechnung eingegangen"],
  ["nu_rechnung.freigegeben", "NU-Rechnung freigegeben"], ["bieterportal.abgabe", "Angebot im Bieterportal"], ["leistungsmeldung.gemeldet", "Leistungsmeldung gemeldet"],
];
const EREIGNIS_LABEL = Object.fromEntries([...EREIGNISSE, ["test.ping", "Test"]]);
const zeit = s => (s ? new Date(s).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }) : "–");
const kopieren = async t => { try { await navigator.clipboard.writeText(t); return true; } catch { window.prompt("Kopieren", t); return false; } };

export function Schnittstellen({ speicher, gesellschaften }) {
  const [fehler, setFehler] = useState(null);
  const [info, setInfo] = useState(null);
  const fehlerText = e => setFehler(e.nutzerText || e.message);
  const apiBasis = typeof location !== "undefined" ? `${location.origin}/api/v1` : "/api/v1";

  return (
    <div style={{ padding: "24px 32px", overflowY: "auto", height: "100%", boxSizing: "border-box" }}>
      <h1 style={{ margin: 0, fontSize: 28, lineHeight: "36px", fontWeight: 500 }}>Schnittstellen</h1>
      <div style={{ color: "var(--text2)", marginTop: 4, marginBottom: 24, maxWidth: 760, lineHeight: 1.5 }}>
        ERP, BI-Werkzeuge oder die Dokumentenablage lesen Projekte, LVs, Vergaben, Rechnungen und Controlling über die REST-API.
        Webhooks melden Ereignisse sofort an eure Systeme. DATEV- und SAP-Export liegen unter Konzern.
      </div>
      {fehler && <div style={{ marginBottom: 16, maxWidth: 760 }}><Meldung art="fehler" onSchliessen={() => setFehler(null)}>{fehler}</Meldung></div>}
      {info && <div style={{ marginBottom: 16, maxWidth: 760 }}><Meldung art="ok" onSchliessen={() => setInfo(null)}>{info}</Meldung></div>}
      <ApiSchluessel speicher={speicher} gesellschaften={gesellschaften} apiBasis={apiBasis} onFehler={fehlerText} onInfo={setInfo} />
      <Webhooks speicher={speicher} onFehler={fehlerText} onInfo={setInfo} />
    </div>
  );
}

function ApiSchluessel({ speicher, gesellschaften, apiBasis, onFehler, onInfo }) {
  const [liste, setListe] = useState(null);
  const [neu, setNeu] = useState(null);       // { name, gesellschaft }
  const [frisch, setFrisch] = useState(null); // Klartext, nur einmal sichtbar
  const laden = () => speicher.apiSchluesselLaden().then(setListe).catch(onFehler);
  useEffect(() => { laden(); }, [speicher]); // eslint-disable-line react-hooks/exhaustive-deps
  const gesName = id => (id ? gesellschaften.find(g => g.id === id)?.name || "Gesellschaft" : "alle Gesellschaften");
  const anlegen = async () => {
    try { setFrisch({ name: neu.name.trim(), schluessel: await speicher.apiSchluesselAnlegen(neu.name.trim(), neu.gesellschaft || null) }); setNeu(null); laden(); }
    catch (e) { onFehler(e); }
  };
  return (
    <section style={{ maxWidth: 900, marginBottom: 40 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
        <h2 style={{ fontSize: 16, fontWeight: 500, margin: 0, flex: 1 }}>REST-API</h2>
        <a href={`${apiBasis}/docs`} target="_blank" rel="noreferrer" style={{ fontSize: 13, color: "var(--text2)", display: "inline-flex", gap: 4, alignItems: "center" }}>Dokumentation <ExternalLink size={13} /></a>
        <Knopf klein Icon={Plus} onClick={() => setNeu({ name: "", gesellschaft: "" })}>Schlüssel</Knopf>
      </div>
      <div style={{ color: "var(--text2)", fontSize: 13, marginBottom: 12, lineHeight: 1.5 }}>
        Adresse <code className="kb-zahl">{apiBasis}</code>, nur lesen. Jeder Schlüssel sieht die Projekte seiner Gesellschaft oder aller Gesellschaften, nie vertrauliche Projekte. Polaris speichert nur einen Prüfwert, den Schlüssel selbst zeigt es einmal beim Anlegen.
      </div>
      {liste && liste.length > 0 && <table className="kb-tabelle" style={{ background: "var(--surface)" }}>
        <thead><tr><th>Name</th><th>Schlüssel</th><th>Zugriff auf</th><th>Angelegt</th><th>Zuletzt genutzt</th><th /></tr></thead>
        <tbody>{liste.map(k => (
          <tr key={k.id} style={{ cursor: "default", opacity: k.widerrufen_am ? 0.55 : 1 }}>
            <td>{k.name}</td><td className="kb-zahl">{k.praefix}…</td><td style={{ color: "var(--text2)" }}>{gesName(k.gesellschaft_id)}</td>
            <td className="kb-zahl">{zeit(k.erstellt_am)}</td><td className="kb-zahl">{k.widerrufen_am ? `widerrufen ${zeit(k.widerrufen_am)}` : zeit(k.letzte_nutzung)}</td>
            <td style={{ width: 100 }}>{!k.widerrufen_am && <Knopf klein leise onClick={async () => {
              if (!window.confirm(`Schlüssel „${k.name}“ widerrufen? Systeme, die ihn nutzen, bekommen sofort keinen Zugriff mehr.`)) return;
              try { await speicher.apiSchluesselWiderrufen(k.id); laden(); } catch (e) { onFehler(e); } }}>Widerrufen</Knopf>}</td>
          </tr>))}</tbody>
      </table>}
      {liste && !liste.length && <div style={{ color: "var(--muted)", fontSize: 14 }}>Noch keine Schlüssel.</div>}
      {neu && <Dialog titel="Neuer API-Schlüssel" onSchliessen={() => setNeu(null)}
        fuss={<><Knopf onClick={() => setNeu(null)}>Abbrechen</Knopf><Knopf haupt disabled={!neu.name.trim()} onClick={anlegen}>Anlegen</Knopf></>}>
        <Feld label="Name" hinweis="Wofür, z. B. „SAP Finanzen“ oder „Power BI“"><input className="kb-eingabe" value={neu.name} autoFocus onChange={e => setNeu({ ...neu, name: e.target.value })} /></Feld>
        <Feld label="Zugriff auf">
          <select className="kb-eingabe" value={neu.gesellschaft} onChange={e => setNeu({ ...neu, gesellschaft: e.target.value })}>
            <option value="">Alle Gesellschaften</option>{gesellschaften.filter(g => !g.parent_id).map(g => <option key={g.id} value={g.id}>{g.name} mit Niederlassungen</option>)}
          </select></Feld>
      </Dialog>}
      {frisch && <Dialog titel={`Schlüssel „${frisch.name}“`} onSchliessen={() => setFrisch(null)}
        fuss={<Knopf haupt onClick={() => setFrisch(null)}>Gespeichert, schließen</Knopf>}>
        <div style={{ fontSize: 14, lineHeight: 1.5 }}>Jetzt kopieren und im Zielsystem hinterlegen. Polaris zeigt den Schlüssel nicht noch einmal.</div>
        <div style={{ display: "flex", gap: 8 }}>
          <input className="kb-eingabe kb-zahl" readOnly value={frisch.schluessel} onFocus={e => e.target.select()} aria-label="Neuer API-Schlüssel" />
          <Knopf Icon={Copy} onClick={async () => { if (await kopieren(frisch.schluessel)) onInfo("Schlüssel kopiert."); }}>Kopieren</Knopf>
        </div>
        <div style={{ fontSize: 13, color: "var(--text2)" }}>Aufruf: <code className="kb-zahl">Authorization: Bearer {frisch.schluessel.slice(0, 12)}…</code></div>
      </Dialog>}
    </section>
  );
}

function Webhooks({ speicher, onFehler, onInfo }) {
  const [liste, setListe] = useState(null);
  const [ausgang, setAusgang] = useState([]);
  const [bearbeiten, setBearbeiten] = useState(null);
  const [geheim, setGeheim] = useState(null);
  const laden = async () => {
    try { setListe(await speicher.webhooksLaden()); setAusgang(await speicher.webhookAusgangLaden({ grenze: 30 })); } catch (e) { onFehler(e); }
  };
  useEffect(() => { laden(); }, [speicher]); // eslint-disable-line react-hooks/exhaustive-deps
  const speichern = async w => { try { await speicher.webhookSpeichern(w); setBearbeiten(null); laden(); } catch (e) { onFehler(e); } };
  const urlVon = id => liste?.find(w => w.id === id)?.url || "";
  return (
    <section style={{ maxWidth: 900 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
        <h2 style={{ fontSize: 16, fontWeight: 500, margin: 0, flex: 1 }}>Webhooks</h2>
        <Knopf klein leise Icon={RefreshCw} onClick={laden} aria-label="Aktualisieren" />
        <Knopf klein Icon={Plus} onClick={() => setBearbeiten({ url: "https://", ereignisse: ["vergabe.vergeben", "rechnung.gestellt"], aktiv: true })}>Webhook</Knopf>
      </div>
      <div style={{ color: "var(--text2)", fontSize: 13, marginBottom: 12, lineHeight: 1.5 }}>
        Polaris schickt bei jedem gewählten Ereignis einen POST an die Adresse, signiert mit dem Geheimnis (Header X-Polaris-Signatur, HMAC-SHA256).
        Antwortet das Ziel nicht mit 2xx, versucht Polaris es bis zu sechsmal. Nur https und keine internen Adressen.
      </div>
      {liste && liste.length > 0 && <table className="kb-tabelle" style={{ background: "var(--surface)", marginBottom: 20 }}>
        <thead><tr><th>Adresse</th><th>Ereignisse</th><th>Aktiv</th><th /></tr></thead>
        <tbody>{liste.map(w => (
          <tr key={w.id} onClick={() => setBearbeiten(w)}>
            <td className="kb-zahl" style={{ maxWidth: 320, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{w.url}</td>
            <td style={{ color: "var(--text2)" }}>{w.ereignisse.map(e => EREIGNIS_LABEL[e] || e).join(", ") || "keine"}</td>
            <td>{w.aktiv ? "ja" : "nein"}</td>
            <td style={{ whiteSpace: "nowrap" }} onClick={e => e.stopPropagation()}>
              <Knopf klein leise Icon={Send} onClick={async () => { try { await speicher.webhookTesten(w.id); onInfo("Testnachricht unterwegs. Das Ergebnis steht gleich unten bei den Zustellungen."); setTimeout(laden, 2500); } catch (e) { onFehler(e); } }}>Testen</Knopf>
              <Knopf klein leise onClick={() => setGeheim(w)}>Geheimnis</Knopf>
            </td>
          </tr>))}</tbody>
      </table>}
      {liste && !liste.length && <div style={{ color: "var(--muted)", fontSize: 14, marginBottom: 20 }}>Noch keine Webhooks.</div>}
      {ausgang.length > 0 && <>
        <h3 style={{ fontSize: 14, fontWeight: 500, margin: "0 0 8px" }}>Letzte Zustellungen</h3>
        <table className="kb-tabelle" style={{ background: "var(--surface)" }}>
          <thead><tr><th>Zeit</th><th>Ereignis</th><th>Adresse</th><th>Ergebnis</th></tr></thead>
          <tbody>{ausgang.map(a => (
            <tr key={a.id} style={{ cursor: "default" }}>
              <td className="kb-zahl">{zeit(a.erstellt_am)}</td><td>{EREIGNIS_LABEL[a.ereignis] || a.ereignis}</td>
              <td className="kb-zahl" style={{ color: "var(--text2)", maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{urlVon(a.webhook_id)}</td>
              <td style={{ color: a.zugestellt_am ? "var(--green)" : a.fehler ? "var(--red)" : "var(--text2)" }}>
                {a.zugestellt_am ? `zugestellt (${a.status})` : a.fehler ? `${a.fehler}${a.versuche < 6 ? `, neuer Versuch ${zeit(a.naechster_versuch)}` : ", aufgegeben"}` : a.versuche ? "gesendet, Antwort steht aus" : "wartet"}
              </td>
            </tr>))}</tbody>
        </table></>}
      {bearbeiten && <WebhookDialog w={bearbeiten} onSchliessen={() => setBearbeiten(null)} onSpeichern={speichern}
        onLoeschen={bearbeiten.id ? async () => { if (!window.confirm("Webhook löschen?")) return; try { await speicher.webhookLoeschen(bearbeiten.id); setBearbeiten(null); laden(); } catch (e) { onFehler(e); } } : null} />}
      {geheim && <Dialog titel="Geheimnis zum Prüfen der Signatur" onSchliessen={() => setGeheim(null)} fuss={<Knopf haupt onClick={() => setGeheim(null)}>Schließen</Knopf>}>
        <div style={{ fontSize: 14, lineHeight: 1.5 }}>Im Zielsystem hinterlegen. Es prüft damit, dass die Nachricht von Polaris kommt: HMAC-SHA256 über den unveränderten Körper.</div>
        <div style={{ display: "flex", gap: 8 }}>
          <input className="kb-eingabe kb-zahl" readOnly value={geheim.geheimnis} onFocus={e => e.target.select()} aria-label="Webhook-Geheimnis" />
          <Knopf Icon={Copy} onClick={async () => { if (await kopieren(geheim.geheimnis)) onInfo("Geheimnis kopiert."); }}>Kopieren</Knopf>
        </div>
      </Dialog>}
    </section>
  );
}

function WebhookDialog({ w, onSchliessen, onSpeichern, onLoeschen }) {
  const [f, setF] = useState({ ...w, ereignisse: [...(w.ereignisse || [])] });
  const gueltig = /^https:\/\/[^/\s]+\.[^/\s]+/.test(f.url.trim());
  const umschalten = e => setF(x => ({ ...x, ereignisse: x.ereignisse.includes(e) ? x.ereignisse.filter(y => y !== e) : [...x.ereignisse, e] }));
  return (
    <Dialog titel={w.id ? "Webhook bearbeiten" : "Neuer Webhook"} onSchliessen={onSchliessen}
      fuss={<>{onLoeschen && <Knopf leise Icon={Trash2} onClick={onLoeschen} style={{ marginRight: "auto" }}>Löschen</Knopf>}
        <Knopf onClick={onSchliessen}>Abbrechen</Knopf><Knopf haupt disabled={!gueltig || !f.ereignisse.length} onClick={() => onSpeichern(f)}>Speichern</Knopf></>}>
      <Feld label="Adresse (https)"><input className="kb-eingabe kb-zahl" value={f.url} onChange={e => setF({ ...f, url: e.target.value })} autoFocus /></Feld>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
        {EREIGNISSE.map(([k, l]) => <label key={k} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
          <input type="checkbox" checked={f.ereignisse.includes(k)} onChange={() => umschalten(k)} />{l}</label>)}
      </div>
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}><input type="checkbox" checked={f.aktiv !== false} onChange={e => setF({ ...f, aktiv: e.target.checked })} />Aktiv</label>
    </Dialog>
  );
}
