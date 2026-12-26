import React from "react";
import ReactDOM from "react-dom/client";
import "./theme.css";
import App, { ErrorBoundary } from "./App.jsx";
import { VerlassenDialog } from "./components/VerlassenDialog.jsx";
import { HilfeHost } from "./components/Hilfe.jsx";
import { LaserHinweis } from "./components/LaserGeraet.jsx";
import { nativEinrichten } from "./lib/nativ.js";

// In der installierten App erst die native Schicht (Diktat, Teilen, Zurück)
// einrichten, damit Diktierfelder beim ersten Zeichnen die Erkennung finden
nativEinrichten().catch(() => {}).finally(() => ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
      <VerlassenDialog />
      <HilfeHost />
      <LaserHinweis />
    </ErrorBoundary>
  </React.StrictMode>
));
