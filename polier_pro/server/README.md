# DWG-Dienst

`dwg-dienst.mjs` läuft im Add-on-Container als eigener Prozess (s6-Dienst
`/etc/services.d/dwg`) auf `127.0.0.1:8098`. nginx leitet `POST /api/dwg` dorthin weiter.

Der Dienst nimmt eine DWG-Datei an, liest sie mit
[`@mlightcad/libredwg-web`](https://github.com/mlightcad/libredwg-web) und gibt die
Planobjekte zurück. Diese Objekte sind Linien, Texte, Kreise, Umrisse und Blöcke in Metern, siehe
`src/lib/dwg.js`. Plan-Assistent, „LV aus Plan“ und Abschnitte verarbeiten sie
genauso wie PDF- und DXF-Pläne.

## Absicherung

- Nur mit gültiger Anmeldung: Bearer-Token wird bei Supabase (`/auth/v1/user`) geprüft
- Höchstens 60 MB je Datei, eine Umwandlung gleichzeitig, 90 s Zeitlimit
- Höchstens 60 Umwandlungen je Nutzer und Stunde
- Lokal testen ohne Anmeldung: `DWG_OHNE_ANMELDUNG=1 node server/dwg-dienst.mjs`

## Lizenz der DWG-Bibliothek

`libredwg-web` beruht auf GNU LibreDWG und steht unter der **GPL-3.0**. Sie wird nur
auf dem Server ausgeführt und nicht an Browser ausgeliefert. Polaris spricht mit dem
Dienst nur über HTTP. Wird das Container-Image an Dritte weitergegeben, gelten für diese
Bibliothek die Pflichten der GPL-3.0. Der Quelltext ist unter den oben verlinkten
Adressen öffentlich verfügbar.
