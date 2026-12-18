#!/bin/bash
# Update Folio (Mac; also works on Linux)
#
# Double-click this file to update the Folio.html in this folder. It asks GitHub for the newest
# version number, downloads the new Folio.html, checks its SHA-256 fingerprint against the
# published one, keeps your old copy in "Older versions" and opens the new one. If the scan helper
# (folio-scan-helper.py) is in this folder too, it's updated the same way. Nothing else is touched,
# and nothing about you or your files is sent anywhere.
#
# Only bash, curl and shasum are used, which every Mac has. For testing:
#   FOLIO_UPDATE_BASE=http://127.0.0.1:8000/   fetch from another server instead of GitHub
#   FOLIO_UPDATE_NO_OPEN=1                     don't open Folio afterwards

BASE="${FOLIO_UPDATE_BASE:-https://raw.githubusercontent.com/bl4ck0uc4st/folio/}"
case "$BASE" in */) ;; *) BASE="$BASE/" ;; esac

case "$BASE" in
  https://raw.githubusercontent.com/bl4ck0uc4st/folio/|http://127.0.0.1:[0-9]*/) ;;
  *) echo "Unknown release source. Nothing was changed." >&2; exit 1 ;;
esac
TMP_HTML=""
TMP_HELPER=""
trap 'rm -f "$TMP_HTML" "$TMP_HELPER"' EXIT
trap 'exit 130' INT HUP TERM

say() { printf '%s\n' "$*"; }

finish() {
  echo
  if [ -t 0 ]; then
    printf 'Press Return to close this window. '
    read -r _
  fi
  exit "$1"
}

sha256_of() {
  if command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{ print $1 }'
  else
    sha256sum "$1" | awk '{ print $1 }'
  fi
}

# The version written inside a Folio file (empty if there's none).
page_version() {
  head -c 16384 "$1" | LC_ALL=C grep -a -o '<meta name="folio-version" content="[0-9][0-9.]*"' | head -n 1 | sed 's/.*content="//; s/"$//'
}

newer() {
  awk -v x="$1" -v y="$2" 'BEGIN {
    split(x, a, "[.]"); split(y, b, "[.]");
    for (i=1; i<=3; ++i) if (a[i]+0 != b[i]+0) exit !(a[i]+0 > b[i]+0);
    exit 1
  }'
}

# A "name": "text" value from version.json.
info() {
  printf '%s\n' "$INFO" | LC_ALL=C grep -a -o "\"$1\"[[:space:]]*:[[:space:]]*\"[^\"]*\"" | head -n 1 | sed "s/^\"$1\"[[:space:]]*:[[:space:]]*\"//; s/\"\$//"
}

valid_version() { printf '%s\n' "$1" | LC_ALL=C grep -E -q '^[0-9]+\.[0-9]+\.[0-9]+$'; }
valid_sha() { printf '%s\n' "$1" | LC_ALL=C grep -E -q '^[0-9a-f]{64}$'; }
cd "$(dirname "$0")" || { say "Couldn't open the folder this updater is in."; finish 1; }

say "Update Folio"
say "============"
say ""

if [ ! -f "Folio.html" ]; then
  say "There's no Folio.html in this folder:"
  say "  $(pwd)"
  say ""
  say "Keep this updater in the same folder as Folio.html, then open it again."
  finish 1
fi

if [ -L "Folio.html" ] || [ -L "folio-scan-helper.py" ] || [ -L "Older versions" ]; then
  say "Update a local copy of the Folio folder. Linked files were left alone."
  finish 1
fi
CURRENT="$(page_version Folio.html)"
if [ -z "$CURRENT" ]; then
  if head -c 16384 Folio.html | LC_ALL=C grep -a -q -E '<title>(Folio|Folio for Mac|PDF Toolkit)</title>'; then
    CURRENT="1.0.0" # the first release didn't write its version into the file
  else
    say "The Folio.html in this folder doesn't look like Folio, so it was left alone."
    finish 1
  fi
fi
say "Your Folio: version $CURRENT"
say "Checking GitHub for a newer version..."

INFO="$(curl -q -fsS --max-filesize 32768 --connect-timeout 15 --max-time 60 "${BASE}main/version.json" 2>/dev/null)"
status=$?
if [ "$status" -ne 0 ] || [ -z "$INFO" ]; then
  say ""
  if [ "$status" -eq 22 ]; then
    say "GitHub doesn't have the update information right now. Please try again later."
  else
    say "Couldn't reach GitHub. Check that you're connected to the internet, then try again."
    say "(Folio itself works offline. Only updating needs the internet.)"
  fi
  finish 1
fi

LATEST="$(info version)"
HTML_URL="$(info html_url)"
HTML_SHA="$(info html_sha256 | tr 'A-F' 'a-f')"
HELPER_URL="$(info helper_url)"
HELPER_SHA="$(info helper_sha256 | tr 'A-F' 'a-f')"
if printf '%s' "$INFO" | grep -Eq '"paused"[[:space:]]*:[[:space:]]*true'; then
  say "Updates are paused. No changes were made."
  finish 0
fi
if [ "$(info app)" != "Folio" ] || ! valid_version "$LATEST" || ! valid_sha "$HTML_SHA" || [ "$HTML_URL" != "${BASE}v$LATEST/dist/Folio.html" ]; then
  say ""
  say "The update information from GitHub didn't look right, so nothing was changed."
  say "Please try again later."
  finish 1
fi

if ! newer "$LATEST" "$CURRENT"; then
  say ""
  say "Folio is up to date. No newer release was found."
  finish 0
fi

say "Folio $LATEST is available. Downloading it..."
if ! TMP_HTML="$(mktemp ".Folio-update-XXXXXX")"; then
  say ""
  say "Can't save files in this folder. Move the Folio folder somewhere you can change,"
  say "like Documents, and try again."
  finish 1
fi
if ! curl -q -fsS --max-filesize 33554432 --connect-timeout 15 --max-time 900 -o "$TMP_HTML" "$HTML_URL"; then
  say ""
  say "The download didn't finish. Check your internet connection and try again."
  say "Nothing was changed."
  finish 1
fi
if [ "$(sha256_of "$TMP_HTML")" != "$HTML_SHA" ] || [ "$(page_version "$TMP_HTML")" != "$LATEST" ]; then
  say ""
  say "The download didn't pass the safety check: it doesn't match the published"
  say "fingerprint of Folio $LATEST, so it wasn't used. Nothing was changed."
  say "Please try again later."
  finish 1
fi

# Check the scanner before replacing either file.
HELPER_OK=""
if [ -f "folio-scan-helper.py" ] && [ -n "$HELPER_URL" ]; then
  if ! valid_sha "$HELPER_SHA" || [ "$HELPER_URL" != "${BASE}v$LATEST/dist/folio-scan-helper.py" ]; then
    say "The scanner release information did not match. Nothing was changed."
    finish 1
  fi
  if TMP_HELPER="$(mktemp ".Folio-helper-XXXXXX")" &&
    curl -q -fsS --max-filesize 1048576 --connect-timeout 15 --max-time 300 -o "$TMP_HELPER" "$HELPER_URL" &&
    [ "$(sha256_of "$TMP_HELPER")" = "$HELPER_SHA" ]; then
    HELPER_OK=1
  else
    say "The scanner did not pass verification. Nothing was changed."
    finish 1
  fi
fi

BACKUP="Older versions/Folio $CURRENT.html"
SCAN_BACKUP="Older versions/Folio $CURRENT scanner.py"
if [ -e "$BACKUP" ] || [ -L "$BACKUP" ] || [ -e "$SCAN_BACKUP" ] || [ -L "$SCAN_BACKUP" ]; then
  BACKUP="Older versions/Folio $CURRENT-$$.html"
  SCAN_BACKUP="Older versions/Folio $CURRENT-$$ scanner.py"
fi
if ! { mkdir -p "Older versions" && cp -p "Folio.html" "$BACKUP" && [ "$(sha256_of "$BACKUP")" = "$(sha256_of Folio.html)" ]; }; then
  say ""
  say "Couldn't keep a backup of your current Folio, so nothing was changed."
  finish 1
fi
if [ -n "$HELPER_OK" ] && ! cp -p "folio-scan-helper.py" "$SCAN_BACKUP"; then
  say "Could not back up the scanner. Nothing was replaced."
  finish 1
fi
chmod 644 "$TMP_HTML"
if ! mv -f "$TMP_HTML" "Folio.html"; then
  say ""
  say "Couldn't replace Folio.html. Your current copy is unchanged."
  finish 1
fi
TMP_HTML=""
if [ -n "$HELPER_OK" ]; then
  chmod 644 "$TMP_HELPER"
  if ! mv -f "$TMP_HELPER" "folio-scan-helper.py"; then
    say "The app was updated but the scanner could not be replaced. The previous versions are in Older versions."
    finish 1
  fi
  TMP_HELPER=""
fi

say ""
say "Done! Folio is now version $LATEST."
say "Your old copy is in the \"Older versions\" folder, in case you need it."
if [ -z "${FOLIO_UPDATE_NO_OPEN:-}" ]; then
  case "$(uname -s)" in
    Darwin) say "Opening the new Folio..."; open "Folio.html" ;;
    Linux) if command -v xdg-open >/dev/null 2>&1; then say "Opening the new Folio..."; (xdg-open "Folio.html" >/dev/null 2>&1 &); fi ;;
  esac
fi
finish 0
