ARG BUILD_FROM=ghcr.io/home-assistant/base:latest
FROM ${BUILD_FROM}

RUN apk add --no-cache nodejs npm nginx

WORKDIR /app
COPY package.json ./
RUN npm install

COPY . .

# Supabase-Zugangsdaten werden als Build-Argumente übergeben (aus GitHub
# Actions Secrets, siehe .github/workflows/build.yml) und hier zur
# Build-Zeit in eine .env geschrieben. Die .env selbst landet NIE im Git-
# Repo und NICHT im finalen Image-Layer über COPY . . hinaus — sie wird
# nur für den einen "npm run build"-Schritt gebraucht, Vite bündelt die
# Werte danach fest in die statischen JS-Dateien.
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_ANON_KEY
# Optional — ohne diesen Key bleibt die App voll funktionsfähig, es gibt
# dann nur lokale statt echter Server-Push-Erinnerungen (siehe
# src/lib/push.js). Deshalb kein harter Build-Abbruch wie bei den beiden
# Supabase-Pflichtwerten oben.
ARG VITE_PUSH_VAPID_PUBLIC=""

# Absicherung: bricht den Build sichtbar ab statt eine App mit leeren/
# Platzhalter-Credentials zu erzeugen, die erst beim Login mit
# ERR_NAME_NOT_RESOLVED auffällt. So schlägt eine falsche Secret-
# Konfiguration schon beim Build fehl, nicht erst beim Nutzer.
RUN if [ -z "$VITE_SUPABASE_URL" ] || [ -z "$VITE_SUPABASE_ANON_KEY" ]; then \
      echo "❌ BUILD ABGEBROCHEN: VITE_SUPABASE_URL oder VITE_SUPABASE_ANON_KEY ist leer."; \
      echo "   Prüfe GitHub Repo Secrets unter Settings → Secrets and variables → Actions."; \
      exit 1; \
    fi

RUN echo "VITE_SUPABASE_URL=${VITE_SUPABASE_URL}" > .env && \
    echo "VITE_SUPABASE_ANON_KEY=${VITE_SUPABASE_ANON_KEY}" >> .env && \
    echo "VITE_PUSH_VAPID_PUBLIC=${VITE_PUSH_VAPID_PUBLIC}" >> .env

RUN npm run build

RUN mkdir -p /var/www/html && cp -r dist/* /var/www/html/

# DWG-Dienst: wandelt DWG-Pläne auf dem Server in Planobjekte um (/api/dwg).
# Die Bibliothek libredwg-web steht unter GPL-3.0 und läuft nur hier als
# eigener Prozess; an Browser wird sie nicht ausgeliefert (siehe server/README.md).
# Supabase-URL und Anon-Key (öffentlich, stehen ohnehin im JS-Bundle) dienen
# nur zur Prüfung der Anmeldung.
RUN mkdir -p /opt/dwg-dienst/server /opt/dwg-dienst/src/lib \
 && cp server/dwg-dienst.mjs server/api.mjs server/README.md /opt/dwg-dienst/server/ \
 && cp src/lib/dwg.js src/lib/dxf.js /opt/dwg-dienst/src/lib/ \
 && cd /opt/dwg-dienst \
 && printf '{"name":"dwg-dienst","private":true,"type":"module","dependencies":{"@mlightcad/libredwg-web":"0.9.11"}}\n' > package.json \
 && npm install --omit=dev --no-audit --no-fund \
 && printf 'SUPABASE_URL=%s\nSUPABASE_ANON_KEY=%s\n' "$VITE_SUPABASE_URL" "$VITE_SUPABASE_ANON_KEY" > /opt/dwg-dienst/env

RUN rm -rf node_modules dist .env

RUN mkdir -p /etc/services.d/nginx /etc/services.d/dwg
COPY rootfs/ /
RUN chmod a+x /etc/services.d/nginx/run /etc/services.d/nginx/finish /etc/services.d/dwg/run /etc/services.d/dwg/finish
