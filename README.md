# ⚒ Polier Pro

Baustellenmanagement für Poliere im Hoch- und Tiefbau — als Home Assistant Add-on.

## Features

- 🏗️ Betonfeld-Planer mit Raster-Generator und Unterfeldern
- 📅 Gantt-Zeitplan mit Verzugs-Erkennung
- 🌤️ Wetter-Integration (Open-Meteo) mit Betonierbarkeits-Check
- 👷 Kolonnen-Verwaltung mit Mitarbeiter-Liste
- ⏱️ 123erfasst Zeiterfassung (read-only)
- 📋 Bautagebuch mit Foto-Upload und Diktierfunktion
- 📷 Betonkarten-Scanner (KI-gestützt via Claude Vision)
- 🏢 Subunternehmer-Verwaltung
- 🏠 Projekttypen: Hochbau, Tiefgarage, Tiefbau, Dach, PV-Anlage
- 📱 PWA – installierbar, offline-fähig

---

## Installation als Home Assistant Add-on

### 1. Repository zu HA hinzufügen

In Home Assistant:
**Einstellungen → Add-ons → Add-on Store → ⋮ → Repositories**

URL eintragen:
```
https://github.com/GianlucaKo95/polier-pro
```

### 2. Add-on installieren

Im Add-on Store erscheint **Polier Pro** → Installieren → Starten.

### 3. Nginx Proxy Manager einrichten

| Feld            | Wert                        |
|-----------------|-----------------------------|
| Forward Hostname | `homeassistant.local`       |
| Forward Port     | `3000`                      |
| Domain          | `polier.koeven.dnshome.it`  |
| SSL             | Let's Encrypt aktivieren    |
| Websockets      | aktivieren                  |

---

## Lokale Entwicklung

```bash
git clone https://github.com/GianlucaKo95/polier-pro
cd polier-pro
npm install
npm run dev
# → http://localhost:3000
```

## Build

```bash
npm run build
# Output in /dist
```

## Android-App (APK)

GitHub Actions baut die App bei jedem Push auf `main` (Workflow „Android-APK bauen“). Die APK liegt am Lauf unter *Artifacts › polaris-apk*; bei einem Tag `v*` hängt sie zusätzlich am GitHub-Release. Die Versionsnummer kommt aus `package.json`, der versionCode aus der Laufnummer.

Ohne Signierschlüssel entsteht eine Debug-APK. Für Geräte im Einsatz einmalig einen eigenen Schlüssel anlegen und **sicher aufbewahren**: Wer ihn verliert, kann die installierte App nie wieder aktualisieren.

```bash
keytool -genkeypair -keystore polaris.jks -alias polaris -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 polaris.jks   # Ausgabe als Secret POLARIS_KEYSTORE_BASE64
```

Secrets unter *Settings › Secrets and variables › Actions*: `POLARIS_KEYSTORE_BASE64`, `POLARIS_KEYSTORE_PASSWORD`, `POLARIS_KEY_ALIAS` (z. B. `polaris`), `POLARIS_KEY_PASSWORD`. Danach baut der Workflow signierte Release-APKs.

Lokal: `npm run cap:sync` und dann `cd android && ./gradlew assembleDebug` (Android SDK und JDK 21 nötig).

## Native Mitteilungen und Firmen-Login in der App

Vorbereitet, aber erst aktiv, wenn die folgenden Schritte erledigt sind. Fehlt etwas, läuft die App ohne die jeweilige Funktion weiter.

**Mitteilungen (iOS über APNs, Android über FCM)** – dieselben Erinnerungen wie Web-Push (Wetter morgens, Tagesbericht abends, Verzug, Kundenmängel):

1. `supabase-push-geraete.sql` im SQL-Editor ausführen (Tabelle `push_geraete`).
2. Secrets der Edge Functions im Polaris-Supabase-Projekt setzen, Werte wie bei Meeterz:
   - `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY` (Inhalt der .p8): ein APNs-Schlüssel gilt für alle Apps des Teams. **`APNS_BUNDLE_ID` nicht übernehmen** – Polaris nutzt fest `de.koeven.polaris` (änderbar über `POLARIS_APNS_BUNDLE_ID`).
   - `FCM_SERVICE_ACCOUNT`: im Meeterz-Firebase-Projekt eine Android-App `de.koeven.polaris` hinzufügen, dann gilt dasselbe Dienstkonto.
3. Edge Functions `send-push-reminders` und `kundenportal-mangel-push` neu deployen (nutzen `_shared/nativPush.ts`).
4. Android: die neue `google-services.json` aus Firebase als GitHub-Secret `GOOGLE_SERVICES_JSON` hinterlegen. Ohne sie baut der APK-Workflow ohne Mitteilungen (die App würde sonst beim Anmelden für Push abstürzen).
5. iOS: nichts weiter – der TestFlight-Workflow schaltet die Push-Fähigkeit an der App-ID selbst ein.

**Firmen-Login (SSO) in der App:** Die App öffnet den Login im In-App-Browser und kommt über `de.koeven.polaris://login` zurück. Dafür in Supabase unter *Authentication › URL Configuration › Redirect URLs* `de.koeven.polaris://login` eintragen.

## Supabase (optional)

Für Datenpersistenz und Foto-Upload:

```bash
# .env.local
VITE_SUPABASE_URL=https://dein-projekt.supabase.co
VITE_SUPABASE_ANON_KEY=dein-anon-key
```

SQL für Tabellen:
```sql
create table betonfelder (
  id serial primary key, name text, status text,
  m2 int, geplant date, betoniert date,
  dauer_tage int default 1, festigkeit int
);

create table tagesberichte (
  id serial primary key, datum date, arbeiter int,
  taetigkeit text, besonderheiten text,
  material text, maengel int default 0,
  bilder text
);
```

Storage Bucket: `bautagebuch` (public)

## 123erfasst Anbindung

```bash
supabase functions deploy erfasst-proxy
supabase secrets set ERFASST_API_KEY=<key>
supabase secrets set ERFASST_SERVER=<firma.123erfasst.de>
```

---

## Tech Stack

- React 18 + Vite
- Web Speech API (Diktat)
- Open-Meteo API (Wetter)
- Supabase (Auth, DB, Storage)
- Claude Vision API (Kartenscanner)
- 123erfasst GraphQL API (Zeiterfassung)
- Home Assistant Add-on / Docker
- nginx

## Lizenz

MIT © Luca Koeven
