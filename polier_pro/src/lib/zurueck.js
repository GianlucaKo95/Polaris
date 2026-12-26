// Zurück im Kopf einer Unterseite abfangen: Ansichten mit eigener Tiefe (etwa
// der Angebots-Editor in „Angebote“) melden sich hier an. Der Zurück-Pfeil der
// App schließt dann zuerst sie statt gleich die ganze Unterseite.
const stapel = [];
export function zurueckAbfangen(fn) {
  stapel.push(fn);
  return () => { const i = stapel.lastIndexOf(fn); if (i >= 0) stapel.splice(i, 1); };
}
export function zurueckAbgefangen() {
  const fn = stapel[stapel.length - 1];
  if (!fn) return false;
  fn();
  return true;
}
