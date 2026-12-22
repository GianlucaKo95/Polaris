// Wo läuft Polaris gerade: im Browser (Website/PWA) oder als installierte
// App (Capacitor auf iOS oder Android)? In der App ist die Seitenadresse
// eine interne (capacitor://localhost bzw. https://localhost) – Links, die
// Kunden, Subunternehmer oder neue Mitarbeiter öffnen sollen, müssen dann
// auf die öffentliche Adresse zeigen.
//
// Bewusst ohne Import von @capacitor/core: die native Hülle stellt
// window.Capacitor selbst bereit, und diese Datei wird auch für Edge
// Functions mitgebündelt (scripts/funktionen-bundeln.mjs), wo es kein
// window und kein node_modules gibt.
const cap = () => (typeof window !== "undefined" ? window.Capacitor : undefined);

export const istNativ = () => !!cap()?.isNativePlatform?.();
export const plattform = () => cap()?.getPlatform?.() || "web"; // "ios" | "android" | "web"
export const istIosApp = () => istNativ() && plattform() === "ios";

// Öffentliche Adresse der Web-App (ohne Schrägstrich am Ende)
export const OEFFENTLICHE_URL = (import.meta.env?.VITE_PUBLIC_URL || "https://polier.heimdns.de").replace(/\/+$/, "");

// Basis für Links nach außen: im Browser die aktuelle Adresse (Ursprung, auf
// Wunsch mit Pfad), in der App die öffentliche Adresse
export function linkBasis(mitPfad = false) {
  if (typeof location === "undefined") return "";
  if (istNativ()) return OEFFENTLICHE_URL + (mitPfad ? "/" : "");
  return location.origin + (mitPfad ? location.pathname : "");
}
