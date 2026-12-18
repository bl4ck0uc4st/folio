#!/bin/bash
# Optional launcher. Double-click Folio.html directly for a fully offline start.
set -eu
export LC_ALL=C
cd "$(dirname "$0")"
if [ ! -f Folio.html ]; then
  printf '%s\n' 'Keep Start Folio.command in the same folder as Folio.html.' >&2
  exit 1
fi

# Encode the UTF-8 bytes of paths and the computer name, including #, ?, % and spaces.
encode() {
  local value="$1" c i
  for ((i=0; i<${#value}; i++)); do
    c="${value:i:1}"
    case "$c" in
      [a-zA-Z0-9._~-]|/) printf '%s' "$c" ;;
      *) printf '%%%02X' "'$c" ;;
    esac
  done
}
name="$(scutil --get ComputerName 2>/dev/null || hostname -s 2>/dev/null || true)"
folder="file://$(encode "$(pwd -P)")"
mac="$(encode "$name")"
version="$(head -c 4096 Folio.html | sed -n 's/^<meta name="folio-version" content="\([0-9.]*\)">$/\1/p' | head -n 1)"
# Separate browser tabs can have separate storage for local files. Keep a
# single timestamp in the Mac user's cache so opening more tabs stays offline.
check_due() {
  [ -n "${HOME:-}" ] || return 0
  local cache="$HOME/Library/Caches/com.bl4ck0uc4st.Folio" now last temp
  mkdir -p "$cache" 2>/dev/null || return 0
  now="$(date +%s)" || return 0
  last="$(head -c 16 "$cache/last-check" 2>/dev/null || true)"
  case "$last" in
    ''|*[!0-9]*) ;;
    *) if (( now >= 10#$last && now - 10#$last < 86400 )); then return 1; fi ;;
  esac
  temp="$(mktemp "$cache/last-check.XXXXXX")" || return 0
  printf '%s\n' "$now" > "$temp" && mv -f "$temp" "$cache/last-check" || rm -f "$temp"
  return 0
}
if [ -f 'Update Folio.html' ] && [ ! -e Folio-Offline.txt ] && check_due; then
  target="$folder/Update%20Folio.html#startup=1&version=$version&mac=$mac"
else
  target="$folder/Folio.html#/?mac=$mac"
fi
open "$target" || open Folio.html
