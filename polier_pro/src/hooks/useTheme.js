import { useState, useEffect } from "react";
import { registerPlugin } from "@capacitor/core";
import { istNativ } from "../lib/plattform.js";

// Native Erweiterung (ios/App/App/SceneDelegate.swift): Hintergrund der WebView
// und Schriftfarbe der Statusleiste an das Theme der App angleichen
const Darstellung = registerPlugin("PolarisDarstellung");

function darstellungMelden(dark) {
  // Gleiche Werte wie --bg in theme.css
  const farbe = dark ? "#121315" : "#F5F5F2";
  document.documentElement.style.backgroundColor = farbe;
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", farbe);
  if (istNativ()) Darstellung.setzen({ farbe, dunkel: dark }).catch(() => { /* ältere App-Version ohne Erweiterung */ });
}

export function useTheme() {
  const [dark, setDark] = useState(() =>
    localStorage.getItem("polaris-theme") === "dark" ||
    (!localStorage.getItem("polaris-theme") && window.matchMedia("(prefers-color-scheme: dark)").matches)
  );

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "";
    localStorage.setItem("polaris-theme", dark ? "dark" : "light");
    darstellungMelden(dark);
  }, [dark]);

  // Zurück aus dem Hintergrund: iOS setzt die Statusleiste mitunter zurück
  useEffect(() => {
    const sichtbar = () => { if (document.visibilityState === "visible") darstellungMelden(dark); };
    document.addEventListener("visibilitychange", sichtbar);
    return () => document.removeEventListener("visibilitychange", sichtbar);
  }, [dark]);

  return { dark, toggle: () => setDark(d => !d) };
}
