// Native Schicht für die installierte App (Capacitor auf iOS und Android).
// Im Browser tut diese Datei nichts. In der App ersetzt sie drei Dinge, die
// es in der WebView nicht (zuverlässig) gibt, an zentraler Stelle, damit die
// über 20 Export-Knöpfe und die Diktierfelder unverändert bleiben können:
//
//  1. Downloads (Blob-Links mit download-Attribut, window.open auf Blob/PDF):
//     Datei in den App-Cache schreiben und das Teilen-Menü öffnen
//     (Mail, WhatsApp, „In Dateien sichern“, Drucken).
//  2. Diktat: SpeechRecognition des Browsers fehlt in der Android-WebView
//     und ist in WKWebView unzuverlässig → gleiche Schnittstelle auf Basis
//     der nativen Spracherkennung (Plugin speech-recognition).
//  3. Android-Zurück-Taste: erst Blätter/Unterseiten schließen (über den
//     Verlauf, wie im Browser), auf der Startseite die App in den
//     Hintergrund legen statt sie zu beenden.
import { registerPlugin } from "@capacitor/core";
import { App } from "@capacitor/app";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { SpeechRecognition as NativeSprache } from "@capacitor-community/speech-recognition";
import { istNativ, plattform } from "./plattform.js";

// ── 1. Teilen statt herunterladen ────────────────────────────────────────
const sauber = n => String(n || "Polaris-Export").replace(/[\\/:*?"<>|]+/g, "-").slice(0, 120);

function alsBase64(blob) {
  return new Promise((ok, fehler) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1] || "");
    r.onerror = () => fehler(r.error);
    r.readAsDataURL(blob);
  });
}

const ENDUNG = { "application/pdf": "pdf", "text/csv": "csv", "application/json": "json", "text/plain": "txt",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx", "application/xml": "xml", "text/xml": "xml" };

export async function dateiTeilen(url, name) {
  try {
    const blob = await (await fetch(url)).blob();
    let datei = sauber(name);
    if (!/\.[a-z0-9]{2,5}$/i.test(datei) && ENDUNG[blob.type]) datei += "." + ENDUNG[blob.type];
    const { uri } = await Filesystem.writeFile({ path: datei, data: await alsBase64(blob), directory: Directory.Cache });
    await Share.share({ title: datei, files: [uri] });
  } catch (e) {
    // Abbruch im Teilen-Menü ist kein Fehler
    if (!/cancel/i.test(String(e?.message || e))) console.warn("Teilen fehlgeschlagen", e);
  }
}

const istDatei = href => /^(blob:|data:)/i.test(href || "");

function downloadsAbfangen() {
  const original = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.hasAttribute("download") || istDatei(this.href)) {
      dateiTeilen(this.href, this.getAttribute("download") || this.textContent);
      return;
    }
    return original.call(this);
  };
  // Vom Nutzer angetippte Download-Links (im Dokument)
  document.addEventListener("click", e => {
    const a = e.target?.closest?.("a[href]");
    if (!a || !(a.hasAttribute("download") || istDatei(a.getAttribute("href")))) return;
    e.preventDefault();
    dateiTeilen(a.href, a.getAttribute("download") || a.textContent);
  }, true);
  const oeffnen = window.open;
  window.open = function (url, ...rest) {
    if (typeof url === "string" && istDatei(url)) { dateiTeilen(url, "Polaris-Dokument"); return null; }
    return oeffnen.call(window, url, ...rest);
  };
}

// ── 2. Diktat über die native Spracherkennung ────────────────────────────
// Bildet die Teile der Web-Speech-API nach, die Polaris nutzt: lang,
// continuous, interimResults, start(), stop(), abort(), onresult, onerror,
// onend. Teilergebnisse kommen als „interim“, beim Ende der Erkennung wird
// der letzte Stand als endgültiges Ergebnis gemeldet.
class NativeErkennung {
  constructor() {
    this.lang = "de-DE"; this.continuous = false; this.interimResults = false;
    this.onresult = null; this.onerror = null; this.onend = null; this.onstart = null;
    this._text = ""; this._laeuft = false; this._hoerer = [];
  }
  _melden(text, final) {
    const ergebnis = Object.assign([{ transcript: text, confidence: 1 }], { isFinal: final });
    this.onresult?.({ resultIndex: 0, results: [ergebnis] });
  }
  async _aufraeumen() { await Promise.all(this._hoerer.map(h => h.remove?.())); this._hoerer = []; }
  async _beenden() {
    if (!this._laeuft) return;
    this._laeuft = false;
    const text = this._text.trim(); this._text = "";
    await this._aufraeumen();
    if (text) this._melden(text, true);
    this.onend?.();
  }
  async start() {
    if (this._laeuft) return;
    this._laeuft = true; this._text = "";
    try {
      const recht = await NativeSprache.checkPermissions();
      if (recht.speechRecognition !== "granted") {
        const neu = await NativeSprache.requestPermissions();
        if (neu.speechRecognition !== "granted") throw Object.assign(new Error("not-allowed"), { code: "not-allowed" });
      }
      this._hoerer.push(await NativeSprache.addListener("partialResults", d => {
        const t = d?.matches?.[0] || "";
        if (!t) return;
        this._text = t;
        if (this.interimResults) this._melden(t, false);
      }));
      this._hoerer.push(await NativeSprache.addListener("listeningState", d => {
        if (d?.status === "stopped") this._beenden();
      }));
      this.onstart?.();
      await NativeSprache.start({ language: this.lang || "de-DE", partialResults: true, popup: false, maxResults: 1 });
    } catch (e) {
      this._laeuft = false;
      await this._aufraeumen();
      this.onerror?.({ error: e?.code || "not-allowed", message: e?.message });
      this.onend?.();
    }
  }
  async stop() {
    try { await NativeSprache.stop(); } catch { /* lief schon nicht mehr */ }
    // iOS meldet „stopped“ nicht immer: sicherheitshalber selbst beenden
    setTimeout(() => this._beenden(), 300);
  }
  abort() { this._text = ""; this.stop(); }
}

async function diktatEinrichten() {
  try {
    const { available } = await NativeSprache.available();
    if (!available) return;
    window.SpeechRecognition = NativeErkennung;
    window.webkitSpeechRecognition = NativeErkennung;
  } catch { /* Plugin fehlt: Browser-Variante (falls vorhanden) bleibt */ }
}

// ── 3. Zurück-Taste (Android) ────────────────────────────────────────────
function zurueckTaste() {
  App.addListener("backButton", ({ canGoBack }) => {
    if (canGoBack) window.history.back();
    else App.minimizeApp();
  });
}

export async function nativEinrichten() {
  if (!istNativ()) return;
  document.documentElement.dataset.nativ = plattform();
  downloadsAbfangen();
  if (plattform() === "android") zurueckTaste();
  await diktatEinrichten();
}

// ── Abschrift fertiger Sprachnachrichten (2.58) ──────────────────────────
// iOS: native Erweiterung PolarisSprache (ios/App/App/SceneDelegate.swift),
// Spracherkennung des Geräts auf der Audiodatei. Nach höchstens 20 Sekunden
// oder bei einem Fehler kommt "" zurück; die Nachricht geht dann ohne Abschrift.
const Sprache = registerPlugin("PolarisSprache");
export async function abschriftAusAudio(blob, typ = "") {
  if (!istNativ() || !blob?.size || blob.size > 15 * 1024 * 1024) return "";
  const daten = await new Promise((ok, nein) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1] || "");
    r.onerror = nein;
    r.readAsDataURL(blob);
  }).catch(() => "");
  if (!daten) return "";
  const zeit = new Promise(ok => setTimeout(() => ok({ text: "" }), 20000));
  try {
    const r = await Promise.race([Sprache.abschrift({ daten, typ: typ || blob.type || "" }), zeit]);
    return String(r?.text || "").trim();
  } catch { return ""; }
}
