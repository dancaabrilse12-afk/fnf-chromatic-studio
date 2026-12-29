#!/bin/sh
cd "$(dirname "$0")"
if command -v node >/dev/null; then exec node server.mjs 8080; else exec python3 -m http.server 8080 --bind 127.0.0.1; fi
