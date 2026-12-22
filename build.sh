#!/bin/bash
# Build standalone binaries for IsoBoard and the isoboardd daemon.

set -euo pipefail

if ! command -v bun &> /dev/null; then
    echo "Bun is not installed. Install it first: https://bun.sh"
    exit 1
fi

cd "$(dirname "$0")"

if [ ! -d node_modules ]; then
    echo "Installing dependencies..."
    bun install
fi

echo "Building isoboard..."
bun build --compile --outfile isoboard src/main.tsx

echo "Building isoboardd..."
# dbus-next has an optional X11 fallback (require('x11')) that is only used when
# DBUS_SESSION_BUS_ADDRESS is missing. Keep it external so the compile succeeds.
bun build --compile --outfile isoboardd --external x11 src/daemon.ts

echo "Built ./isoboard and ./isoboardd"
