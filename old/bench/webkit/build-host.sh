#!/bin/sh
# Builds the real-WebKit runner's host (bench/webkit/host/main.swift) into
# node_modules/.cache/webkit-host/ when the source is newer. macOS only.
set -e
cd "$(dirname "$0")/../.."
out=node_modules/.cache/webkit-host
bin=$out/textus-webkit-host
src=bench/webkit/host/main.swift
mkdir -p "$out"
if [ ! -x "$bin" ] || [ "$src" -nt "$bin" ]; then
  xcrun swiftc -O -framework AppKit -framework WebKit "$src" -o "$bin"
fi
echo "$bin"
