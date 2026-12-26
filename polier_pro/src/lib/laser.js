// Lasermessgeräte per Bluetooth (2.58): Bosch GLM (C-Modelle) und Leica DISTO.
// Ist ein Gerät verbunden, landet jede Messung im gerade ausgewählten
// Zahlenfeld der App (Aufmaß, Menge, Fläche …), ohne dass jedes Feld einzeln
// umgebaut werden muss. Nur in der App (Handy, Tablet) über
// @capacitor-community/bluetooth-le; am Desktop bewusst nicht angeboten.
//
// Protokolle (öffentlich dokumentiert durch Nutzer, nicht vom Hersteller):
//   Bosch GLM 50 C / 100 C / 120 C: Service 02a6c0d0-…, Merkmal 02a6c0d1-…
//     (Indication + Schreiben). Mit C0 55 02 01 00 1A sendet das Gerät jede
//     Messung; Messrahmen beginnen mit C0 55 10, Entfernung als Float32 LE in
//     Metern ab Byte 7.
//   Leica DISTO (Bluetooth Smart): Service 3ab10100-…, Entfernung als Float32
//     LE in Metern in den ersten 4 Bytes; Merkmal je nach Modell 3ab10101
//     oder 3ab1010d. Wir abonnieren alle meldenden Merkmale des Dienstes.
import { BleClient } from "@capacitor-community/bluetooth-le";

export const BOSCH_SERVICE = "02a6c0d0-0451-4000-b000-fb3210111989";
const BOSCH_MERKMAL = "02a6c0d1-0451-4000-b000-fb3210111989";
export const LEICA_SERVICE = "3ab10100-f831-4395-b29d-570977d5bf94";
const LEICA_MESSUNG = ["3ab10101-f831-4395-b29d-570977d5bf94", "3ab1010d-f831-4395-b29d-570977d5bf94"];
const BOSCH_SENDEN = Uint8Array.from([0xC0, 0x55, 0x02, 0x01, 0x00, 0x1A]);
const SPEICHER = "polaris-laser";

// ── Rahmen auswerten (rein, getestet in laser.test.mjs) ─────────────────────
function float32(bytes, ab) {
  if (bytes.length < ab + 4) return null;
  const v = new DataView(Uint8Array.from(bytes.slice(ab, ab + 4)).buffer).getFloat32(0, true);
  return Number.isFinite(v) ? v : null;
}
const plausibel = m => m != null && m > 0.01 && m < 300;

export function boschMessung(bytes) {
  const b = Array.from(bytes || []);
  if (b[0] !== 0xC0 || b[1] !== 0x55 || b[2] !== 0x10) return null;
  const m = float32(b, 7);
  return plausibel(m) ? Math.round(m * 1000) / 1000 : null;
}
export function leicaMessung(bytes) {
  const m = float32(Array.from(bytes || []), 0);
  return plausibel(m) ? Math.round(m * 1000) / 1000 : null;
}

// Wert in ein Eingabefeld schreiben, so dass React es mitbekommt
export function inFeldSchreiben(feld, meter) {
  if (!feld || feld.disabled || feld.readOnly) return false;
  const typ = (feld.getAttribute("type") || "text").toLowerCase();
  const anhaengen = feld.dataset?.laser === "anhaengen"; // Rechenansatz: 12,5 × 8,2
  const zahl = anhaengen || typ === "number" || feld.inputMode === "decimal" || feld.inputMode === "numeric" || feld.dataset?.laser === "ja";
  if (!zahl || !["INPUT", "TEXTAREA"].includes(feld.tagName)) return false;
  const wert = typ === "number" ? String(meter) : String(meter).replace(".", ",");
  const alt = String(feld.value || "").trimEnd();
  const text = !anhaengen || !alt ? wert : /[×x*+\-/(]$/.test(alt) ? `${alt} ${wert}` : `${alt} × ${wert}`;
  const setter = Object.getOwnPropertyDescriptor(feld.tagName === "INPUT" ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype, "value")?.set;
  setter ? setter.call(feld, text) : (feld.value = text);
  feld.dispatchEvent(new Event("input", { bubbles: true }));
  feld.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

// ── Verbindung ───────────────────────────────────────────────────────────────
let zustand = { geraet: null, name: "", art: "", verbunden: false };
let bereit = false;
const hoerer = new Set();
const melden = () => hoerer.forEach(f => { try { f({ ...zustand }); } catch { /* egal */ } });
export function laserZustand() { return { ...zustand }; }
export function aufLaser(f) { hoerer.add(f); f({ ...zustand }); return () => hoerer.delete(f); }

// Letztes Zahlenfeld merken: tippt man am Gerät, ist der Fokus oft schon weg
let letztesFeld = null;
if (typeof document !== "undefined") {
  document.addEventListener("focusin", e => { if (e.target?.tagName === "INPUT" || e.target?.tagName === "TEXTAREA") letztesFeld = e.target; });
}

function messungAngekommen(meter) {
  const feld = document.activeElement && ["INPUT", "TEXTAREA"].includes(document.activeElement.tagName) ? document.activeElement
    : (letztesFeld?.isConnected ? letztesFeld : null);
  const ok = inFeldSchreiben(feld, meter);
  window.dispatchEvent(new CustomEvent("polaris-laser-messung", { detail: { meter, uebernommen: ok } }));
}

async function bereitMachen() {
  if (bereit) return;
  await BleClient.initialize({ androidNeverForLocation: true });
  bereit = true;
}

const dv = v => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);

export async function laserVerbinden() {
  await bereitMachen();
  const geraet = await BleClient.requestDevice({ optionalServices: [BOSCH_SERVICE, LEICA_SERVICE], services: [] })
    .catch(async e => {
      // Manche Plattformen verlangen einen Filter: dann nach Diensten filtern
      if (/filter|services/i.test(e?.message || "")) return BleClient.requestDevice({ services: [BOSCH_SERVICE] }).catch(() => BleClient.requestDevice({ services: [LEICA_SERVICE] }));
      throw e;
    });
  await verbindeMit(geraet.deviceId, geraet.name || "Lasermessgerät");
  return laserZustand();
}

async function verbindeMit(deviceId, name) {
  await BleClient.connect(deviceId, () => { zustand = { ...zustand, verbunden: false }; melden(); });
  const dienste = await BleClient.getServices(deviceId);
  const ids = dienste.map(d => d.uuid.toLowerCase());
  if (ids.includes(BOSCH_SERVICE)) {
    await BleClient.startNotifications(deviceId, BOSCH_SERVICE, BOSCH_MERKMAL, v => { const m = boschMessung(dv(v)); if (m != null) messungAngekommen(m); });
    await BleClient.write(deviceId, BOSCH_SERVICE, BOSCH_MERKMAL, new DataView(BOSCH_SENDEN.buffer));
    zustand = { geraet: deviceId, name, art: "bosch", verbunden: true };
  } else if (ids.includes(LEICA_SERVICE)) {
    const dienst = dienste.find(d => d.uuid.toLowerCase() === LEICA_SERVICE);
    const merkmale = (dienst?.characteristics || []).filter(c => c.properties?.notify || c.properties?.indicate).map(c => c.uuid.toLowerCase());
    const abo = merkmale.length ? merkmale : LEICA_MESSUNG;
    for (const c of abo) {
      await BleClient.startNotifications(deviceId, LEICA_SERVICE, c, v => {
        // Bekannte Messmerkmale bevorzugen; Einheiten, Neigung usw. überspringen
        if (merkmale.some(x => LEICA_MESSUNG.includes(x)) && !LEICA_MESSUNG.includes(c)) return;
        const m = leicaMessung(dv(v)); if (m != null) messungAngekommen(m);
      }).catch(() => { /* nicht jedes Merkmal lässt sich abonnieren */ });
    }
    zustand = { geraet: deviceId, name, art: "leica", verbunden: true };
  } else {
    await BleClient.disconnect(deviceId).catch(() => {});
    throw new Error("Dieses Gerät wird nicht unterstützt. Polaris kennt Bosch GLM (C-Modelle) und Leica DISTO mit Bluetooth.");
  }
  try { localStorage.setItem(SPEICHER, JSON.stringify({ id: deviceId, name })); } catch { /* privat */ }
  melden();
}

// Beim nächsten Start das zuletzt genutzte Gerät wieder verbinden (still)
export async function laserWiederverbinden() {
  let alt = null;
  try { alt = JSON.parse(localStorage.getItem(SPEICHER) || "null"); } catch { /* egal */ }
  if (!alt?.id || zustand.verbunden) return false;
  try { await bereitMachen(); await verbindeMit(alt.id, alt.name); return true; } catch { return false; }
}

export async function laserTrennen() {
  const id = zustand.geraet;
  zustand = { geraet: null, name: "", art: "", verbunden: false };
  try { localStorage.removeItem(SPEICHER); } catch { /* privat */ }
  melden();
  if (id) await BleClient.disconnect(id).catch(() => {});
}
