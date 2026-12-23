import { useEffect, useState } from "react";
import { offline, offlineAktiv, offlineAbgleichen } from "../lib/offline.js";

const LEER = { online: true, wartend: 0, laeuft: false, fehler: [], wartendeIds: new Set() };

// Stand der Offline-Schicht für die Oberfläche: online, wartende Einträge,
// Abgleich läuft, Einträge, die der Server abgelehnt hat.
export function useOfflineSync() {
  const [stand, setStand] = useState(() => (offlineAktiv() ? offline().status() : LEER));
  useEffect(() => (offlineAktiv() ? offline().abonnieren(setStand) : undefined), []);
  return {
    ...stand,
    abgleichen: offlineAbgleichen,
    fehlerVerwerfen: nr => (offlineAktiv() ? offline().fehlerVerwerfen(nr) : Promise.resolve()),
  };
}
