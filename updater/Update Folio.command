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

# 1.12.3 -> 1012003, so versions compare as plain numbers.
version_number() {
  printf '%s\n' "$1" | awk -F. '{ printf "%d\n", ($1 * 1000000) + ($2 * 1000) + $3 }'
}

# A "name": "text" value from version.json.
info() {
  printf '%s\n' "$INFO" | LC_ALL=C grep -a -o "\"$1\"[[:space:]]*:[[:space:]]*\"[^\"]*\"" | head -n 1 | sed "s/^\"$1\"[[:space:]]*:[[:space:]]*\"//; s/\"\$//"
}

valid_version() { printf '%s\n' "$1" | LC_ALL=C grep -E -q '^[0-9]+\.[0-9]+\.[0-9]+$'; }
valid_sha() { printf '%s\n' "$1" | LC_ALL=C grep -E -q '^[0-9a-f]{64}$'; }
# Downloads must come from Folio's own folder on GitHub (or the test server).
ours() {
  case "$1" in
    *..*|*%2[eE]*) return 1 ;;
    "$BASE"*) return 0 ;;
    *) return 1 ;;
  esac
}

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

CURRENT="$(page_version Folio.html)"
if [ -z "$CURRENT" ]; then
  if head -c 16384 Folio.html | LC_ALL=C grep -a -q -E '<title>(Folio|PDF Toolkit)</title>'; then
    CURRENT="1.0.0" # the first release didn't write its version into the file
  else
    say "The Folio.html in this folder doesn't look like Folio, so it was left alone."
    finish 1
  fi
fi
say "Your Folio: version $CURRENT"
say "Checking GitHub for a newer version..."

INFO="$(curl -fsSL --connect-timeout 15 --max-time 60 "${BASE}main/version.json" 2>/dev/null)"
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
if ! valid_version "$LATEST" || ! valid_sha "$HTML_SHA" || ! ours "$HTML_URL"; then
  say ""
  say "The update information from GitHub didn't look right, so nothing was changed."
  say "Please try again later."
  finish 1
fi

if [ "$(version_number "$LATEST")" -le "$(version_number "$CURRENT")" ]; then
  say ""
  say "Folio is up to date. Version $CURRENT is the newest."
  finish 0
fi

say "Folio $LATEST is available. Downloading it..."
if ! TMP_HTML="$(mktemp ".Folio-update-XXXXXX")"; then
  say ""
  say "Can't save files in this folder. Move the Folio folder somewhere you can change,"
  say "like Documents, and try again."
  finish 1
fi
if ! curl -fsSL --connect-timeout 15 --max-time 900 -o "$TMP_HTML" "$HTML_URL"; then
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

# The scan helper, if it's here: same checks; a problem with it doesn't stop the update.
HELPER_OK=""
if [ -f "folio-scan-helper.py" ] && valid_sha "$HELPER_SHA" && ours "$HELPER_URL"; then
  if TMP_HELPER="$(mktemp ".Folio-helper-XXXXXX")" &&
    curl -fsSL --connect-timeout 15 --max-time 300 -o "$TMP_HELPER" "$HELPER_URL" &&
    [ "$(sha256_of "$TMP_HELPER")" = "$HELPER_SHA" ]; then
    HELPER_OK=1
  fi
fi

if ! { mkdir -p "Older versions" && cp -p "Folio.html" "Older versions/Folio $CURRENT.html"; }; then
  say ""
  say "Couldn't keep a backup of your current Folio, so nothing was changed."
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
  mv -f "$TMP_HELPER" "folio-scan-helper.py" && TMP_HELPER=""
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
