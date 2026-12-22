#!/bin/bash
# Baut die Polaris-App (Capacitor, ios/App) als Release, signiert mit einem je Lauf erzeugten
# Distributionszertifikat und lädt sie zu TestFlight hoch. Vorgehen wie bei Hausgeist und Meeterz.
# Benötigt: ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8, GITHUB_RUN_NUMBER
#           VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY (Web-App); die Team-ID kommt aus dem Zertifikat.
set -o pipefail
BUNDLE_ID="de.koeven.polaris"
export CI_PREFIX="Polaris CI"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

for v in ASC_KEY_ID ASC_ISSUER_ID ASC_KEY_P8 VITE_SUPABASE_URL VITE_SUPABASE_ANON_KEY; do
  [ -n "${!v}" ] || { echo "::error::Secret $v fehlt"; exit 20; }
done
xcodebuild -version

KEYDIR="$HOME/.appstoreconnect/private_keys"
mkdir -p "$KEYDIR"
printf "%s\n" "$ASC_KEY_P8" > "$KEYDIR/AuthKey_${ASC_KEY_ID}.p8"
export ASC_KEY_PATH="$KEYDIR/AuthKey_${ASC_KEY_ID}.p8"

echo "== App-ID und App in App Store Connect prüfen"
python3 ci/asc.py vorbereiten "$BUNDLE_ID" "Polaris" || exit $?
# Native Mitteilungen: Fähigkeit an der App-ID einschalten (vor dem Profil, sonst fehlt sie darin).
# Klappt das nicht, ohne Push bauen statt mit unpassendem Profil zu scheitern.
if python3 ci/asc.py capability "$BUNDLE_ID" PUSH_NOTIFICATIONS; then
  echo "Mitteilungen: an der App-ID aktiv"
else
  echo "::warning::Push an der App-ID nicht einschaltbar – Build ohne Mitteilungen"
  sed -i '' '/CODE_SIGN_ENTITLEMENTS = App\/App.entitlements;/d' ios/App/App.xcodeproj/project.pbxproj
fi

echo "== Web-App bauen und nach iOS übernehmen"
npm ci --no-audit --no-fund || exit 21
# package-lock.json enthält Rollup und esbuild nur für Linux (Docker-Build, APK). Auf dem Mac die
# passenden Programmteile in genau derselben Version nachziehen, ohne die Paketdatei zu ändern.
ARCH=$(uname -m | sed 's/x86_64/x64/')
ROLLUP_V=$(node -p "require('./node_modules/rollup/package.json').version")
ESBUILD_V=$(node -p "require('./node_modules/esbuild/package.json').version")
npm install --no-save --no-audit --no-fund "@rollup/rollup-darwin-${ARCH}@${ROLLUP_V}" "@esbuild/darwin-${ARCH}@${ESBUILD_V}" || exit 24
npx vite build || exit 22
npx cap sync ios || exit 23

VERSION=$(node -p "require('./package.json').version")
BUILD="${GITHUB_RUN_NUMBER:-1}"
cd ios/App
mkdir -p build
WORK="$PWD/build/signing"
PROFILE_NAME="$CI_PREFIX ${BUILD}-$(date +%s)"
KC="$PWD/build/ci.keychain-db"
trap 'security delete-keychain "$KC" >/dev/null 2>&1' EXIT

echo "== Alte CI-Zertifikate aufräumen"
python3 ../../ci/asc.py purge
echo "== Zertifikat und Profil erzeugen"
python3 ../../ci/asc.py create "$WORK" "$BUNDLE_ID" "$PROFILE_NAME"
[ -f "$WORK/ids.json" ] || { echo "::error::Zertifikat/Profil konnten nicht erzeugt werden"; exit 33; }
PROFILE_UUID=$(python3 -c "import json;print(json.load(open('$WORK/ids.json'))['uuid'])")

openssl x509 -inform DER -in "$WORK/cert.der" -out "$WORK/cert.pem"
# Team-ID steht im Zertifikat (Feld OU) – kein eigenes Secret nötig
TEAM_ID=$(openssl x509 -in "$WORK/cert.pem" -noout -subject -nameopt multiline | awk -F' = ' '/organizationalUnitName/ {print $2; exit}')
[ -n "$TEAM_ID" ] || { echo "::error::Team-ID nicht im Zertifikat gefunden"; exit 34; }
echo "Team: $TEAM_ID · Version $VERSION ($BUILD)"

openssl pkcs12 -export -inkey "$WORK/key.pem" -in "$WORK/cert.pem" -out "$WORK/sign.p12" -passout pass:ci -legacy >/dev/null 2>&1 \
  || openssl pkcs12 -export -inkey "$WORK/key.pem" -in "$WORK/cert.pem" -out "$WORK/sign.p12" -passout pass:ci
security create-keychain -p ci "$KC"
security set-keychain-settings -lut 21600 "$KC"
security unlock-keychain -p ci "$KC"
for url in https://www.apple.com/certificateauthority/AppleWWDRCAG3.cer https://www.apple.com/certificateauthority/AppleWWDRCAG6.cer; do
  curl -sfL "$url" -o "$WORK/ca.cer" && security import "$WORK/ca.cer" -k "$KC" -T /usr/bin/codesign >/dev/null 2>&1
done
security import "$WORK/sign.p12" -k "$KC" -P ci -T /usr/bin/codesign -T /usr/bin/security
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k ci "$KC" >/dev/null 2>&1
security list-keychains -d user -s "$KC" $(security list-keychains -d user | tr -d '"')
security find-identity -v -p codesigning "$KC"

for d in "$HOME/Library/MobileDevice/Provisioning Profiles" "$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"; do
  mkdir -p "$d" && cp "$WORK/profile.mobileprovision" "$d/$PROFILE_UUID.mobileprovision"
done

# Nur die Release-Konfiguration des App-Ziels auf manuelle Signierung stellen (nicht global per
# Kommandozeile, sonst verlangen auch die Swift-Pakete ein Profil). Version aus package.json,
# Build-Nummer aus der Laufnummer, damit TestFlight jeden Build als Update annimmt.
python3 - "$PROFILE_NAME" "$TEAM_ID" "$VERSION" "$BUILD" <<'PY'
import re, sys
name, team, version, build = sys.argv[1:5]
p = "App.xcodeproj/project.pbxproj"
s = open(p).read()
m = re.search(r'(504EC3181FED79650016851F /\* Release \*/ = \{.*?buildSettings = \{)(.*?)(\n\t\t\t\};)', s, re.S)
assert m, "Release-Konfiguration des App-Ziels nicht gefunden"
b = m.group(2)
b = b.replace("CODE_SIGN_STYLE = Automatic;", "CODE_SIGN_STYLE = Manual;")
b = re.sub(r"CURRENT_PROJECT_VERSION = [^;]+;", f"CURRENT_PROJECT_VERSION = {build};", b)
b = re.sub(r"MARKETING_VERSION = [^;]+;", f"MARKETING_VERSION = {version};", b)
b += f'\n\t\t\t\tCODE_SIGN_IDENTITY = "Apple Distribution";\n\t\t\t\tDEVELOPMENT_TEAM = {team};\n\t\t\t\tPROVISIONING_PROFILE_SPECIFIER = "{name}";'
s = s[:m.start(2)] + b + s[m.end(2):]
open(p, "w").write(s)
print("Signierung gesetzt:", name)
PY

echo "== Archivieren"
xcodebuild archive -project App.xcodeproj -scheme App -configuration Release \
  -destination 'generic/platform=iOS' -archivePath build/Polaris.xcarchive > archive.log 2>&1
RES=$?
grep -E "error:|ARCHIVE (SUCCEEDED|FAILED)" archive.log | sort -u | head -30
[ $RES -eq 0 ] || { tail -40 archive.log; echo "::error::Archivieren fehlgeschlagen"; exit 30; }

cat > build/ExportOptions.plist <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>export</string>
  <key>teamID</key><string>${TEAM_ID}</string>
  <key>signingStyle</key><string>manual</string>
  <key>signingCertificate</key><string>Apple Distribution</string>
  <key>provisioningProfiles</key><dict>
    <key>${BUNDLE_ID}</key><string>${PROFILE_NAME}</string>
  </dict>
  <key>uploadSymbols</key><false/>
  <key>manageAppVersionAndBuildNumber</key><false/>
</dict></plist>
PL

echo "== Exportieren"
xcodebuild -exportArchive -archivePath build/Polaris.xcarchive \
  -exportOptionsPlist build/ExportOptions.plist -exportPath build/export > export.log 2>&1
RES=$?
grep -iE "error|EXPORT" export.log | sort -u | head -20
[ $RES -eq 0 ] || { echo "::error::Export fehlgeschlagen"; exit 31; }
IPA=$(ls build/export/*.ipa | head -1)

echo "== Hochladen"
xcrun altool --upload-app -f "$IPA" -t ios --apiKey "$ASC_KEY_ID" --apiIssuer "$ASC_ISSUER_ID" > upload.log 2>&1
RES=$?
tail -20 upload.log
[ $RES -eq 0 ] || { echo "::error::Upload fehlgeschlagen"; exit 32; }
echo "### Polaris $VERSION ($BUILD) ist zu TestFlight hochgeladen" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
echo "Nach der Verarbeitung (meist 5–15 Minuten) erscheint der Build in App Store Connect unter TestFlight." >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
