import { useEffect, useState } from "react";

// Ab 1024 px Breite bekommt Polaris im Browser das Desktop-Layout
// (Seitenleiste, Werkplan-Farben) — aber nur für Rollen mit Websicht
// (WEB_ROLLEN: Admin, GF, Bauleiter, Polier). Alle anderen sehen auch am großen
// Bildschirm die App, mittig in Handybreite (data-layout="app-breit").
// Das Attribut data-layout auf <html> schaltet die Farben in theme.css.
const ABFRAGE = "(min-width: 1024px)";

let nurApp = false;                       // gesetzt von App.jsx nach der Rolle
const hoerer = new Set();
const breitJetzt = () => typeof window !== "undefined" && window.matchMedia(ABFRAGE).matches;

function layoutSetzen() {
  if (typeof document === "undefined") return;
  const el = document.documentElement;
  if (!breitJetzt()) delete el.dataset.layout;
  else el.dataset.layout = nurApp ? "app-breit" : "desktop";
}

// App.jsx: Rolle ohne Websicht → true
export function setzeNurApp(wert) {
  if (wert === nurApp) return;
  nurApp = wert;
  layoutSetzen();
  for (const f of hoerer) f();
}

// { breite: true } liefert die reine Bildschirmbreite (nur für App.jsx)
export function useIstDesktop({ breite = false } = {}) {
  const [breit, setBreit] = useState(() => { const ja = breitJetzt(); if (ja) layoutSetzen(); return ja; });
  const [, neuZeichnen] = useState(0);
  useEffect(() => {
    const mq = window.matchMedia(ABFRAGE);
    const neu = () => { setBreit(mq.matches); layoutSetzen(); };
    mq.addEventListener("change", neu);
    const f = () => neuZeichnen(x => x + 1);
    hoerer.add(f);
    return () => { mq.removeEventListener("change", neu); hoerer.delete(f); };
  }, []);
  return breit && (breite || !nurApp);
}
