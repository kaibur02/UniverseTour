#!/usr/bin/env bash
# Capture frames and tile them into one review sheet: tools/sheet.sh <name> spec...
set -e
root=$(cd "$(dirname "$0")/.." && pwd)
name=$1; shift
dir="$root/shots/work/$name"
rm -rf "$dir"; mkdir -p "$dir"
node "$root/tools/shoot.mjs" --out "$dir" --size "${SIZE:-1600x900}" "$@"
magick montage -label '%t' -fill white -background '#222' -geometry 960x540+4+4 -tile 2x "$dir"/*.png "$root/shots/work/$name.jpg"
echo "$root/shots/work/$name.jpg"
