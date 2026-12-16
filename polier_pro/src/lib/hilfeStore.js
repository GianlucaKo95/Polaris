// Gemeinsamer Zustand des Hilfe-Fensters: App.jsx meldet Rolle und Sprungziele,
// jeder Knopf in der App kann die Hilfe öffnen, HilfeHost (main.jsx) zeigt sie.
import { useSyncExternalStore } from "react";

let zustand = { offen: false, ziel: null, rolle: null, zielOeffnen: null, ersteSchritteZeigen: null };
const hoerer = new Set();
const melden = () => hoerer.forEach(h => h());

function setzen(teil) { zustand = { ...zustand, ...teil }; melden(); }

// ziel: Überschrift im Handbuch („Stempeln“) oder "schnellstart"
export const oeffneHilfe = (ziel = null) => setzen({ offen: true, ziel });
export const schliesseHilfe = () => setzen({ offen: false, ziel: null });

// rolle: aktive Rolle; zielOeffnen(ziel): springt in der App zu einer Seite;
// ersteSchritteZeigen(): blendet die Checkliste wieder ein
export function hilfeKontextSetzen(teil) {
  const neu = Object.entries(teil).some(([k, v]) => zustand[k] !== v);
  if (neu) setzen(teil);
}

export const hilfeZustand = () => zustand;
export function useHilfe() {
  return useSyncExternalStore(h => { hoerer.add(h); return () => hoerer.delete(h); }, hilfeZustand, hilfeZustand);
}
