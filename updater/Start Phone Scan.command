#!/bin/sh
# Optional scanner. Folio.html and local photo imports also work without Python.
set -eu
cd "$(dirname "$0")"
if [ ! -f Folio.html ] || [ ! -f folio-scan-helper.py ]; then
    printf '%s\n' 'Keep this launcher, Folio.html and folio-scan-helper.py together in the extracted Folio folder.' >&2
    exit 1
fi
if ! python3 -c 'import sys; sys.exit(sys.version_info < (3, 8))' 2>/dev/null; then
    printf '%s\n' 'Phone scanning needs Python 3.8 or later. You can still add photos in Folio.html without Python.' >&2
    exit 1
fi
exec python3 -I -B ./folio-scan-helper.py "$@"
