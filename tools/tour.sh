#!/usr/bin/env bash
# Open the tour full screen with sound from the first second.
# Usage: tools/tour.sh        (this display)
#        tools/tour.sh 4k     (render a true 3840x2160 canvas, for recording)
# Starts the local server if it is not already running and stops it on exit.
set -e
root=$(cd "$(dirname "$(readlink -f "$0")")/.." && pwd)
port=${TOUR_PORT:-8102}
url="http://127.0.0.1:$port/"

if ! curl -fs -o /dev/null "$url"; then
  python3 -I "$root/tools/serve.py" --port "$port" &
  server=$!
  trap 'kill "$server" 2>/dev/null || true' EXIT
  for _ in {1..50}; do
    curl -fs -o /dev/null "$url" && break
    sleep 0.1
  done
fi

[[ $1 == 4k ]] && url="$url?res=3840x2160"
data="${XDG_DATA_HOME:-$HOME/.local/share}/universe-tour"
mkdir -p "$data/chrome"
browser=${TOUR_BROWSER:-$(command -v google-chrome-stable google-chrome chromium chromium-browser | head -n 1)}
if [[ -z $browser ]]; then
  echo "No Chrome or Chromium found. Open $url in any WebGL2 browser instead."
  [[ -n $server ]] && wait "$server"
  exit 1
fi
"$browser" --user-data-dir="$data/chrome" --no-first-run --no-default-browser-check \
  --autoplay-policy=no-user-gesture-required --ozone-platform-hint=auto \
  --start-fullscreen --app="$url" 2>"$data/chrome.log"
