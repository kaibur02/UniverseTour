#!/usr/bin/env bash
# Render every shot, build one board per shot and have outside critics score
# them against review/RUBRIC.md:  tools/panel.sh <name> [codex] [gemini]
set -e
root=$(cd "$(dirname "$0")/.." && pwd)
name=$1; shift
critics=${*:-codex gemini}
dir="$root/shots/panel/$name"
mkdir -p "$dir/frames" "$dir/boards"
shots="dawn ice storm frozen sunrise suns furnace nursery maw insignificance between pale"
if [[ ! -f $dir/frames/pale_085.png ]]; then
  specs=()
  for s in $shots; do specs+=("$s:0.15" "$s:0.5" "$s:0.85"); done
  node "$root/tools/shoot.mjs" --out "$dir/frames" --size 1920x1080 "${specs[@]}"
fi
declare -A ref=( [dawn]=02_saturn_backlit_cassini [ice]=03_saturn_rings_detail_cassini [storm]=05_jupiter_storms_juno
  [frozen]=13_enceladus_cassini [sunrise]=14_orbital_sunrise_iss [suns]=14_orbital_sunrise_iss [furnace]=12_sun_prominence_sdo
  [nursery]=07_carina_cliffs_webb [maw]=15_black_hole_visualization_nasa [insignificance]=09_whirlpool_galaxy_hubble
  [between]=10_deep_field_hubble [pale]=01_saturn_portrait_cassini )
tile() { magick "$1" -resize 960x540 -background black -gravity center -extent 960x540 -gravity northwest -fill '#ff0' -pointsize 22 -annotate +10+6 "$2" miff:-; }
for s in $shots; do
  { tile "$root/refs/${ref[$s]}.jpg" "$s: real reference"; tile "$dir/frames/${s}_015.png" "$s 15%"
    tile "$dir/frames/${s}_05.png" "$s 50%"; tile "$dir/frames/${s}_085.png" "$s 85%"; } |
    magick montage miff:- -tile 2x2 -geometry +3+3 -background '#444' -quality 92 "$dir/boards/$s.jpg"
done
prompt="$(cat "$root/review/RUBRIC.md")

You are one critic on a panel. Look only at the attached images. Do not run commands, read files or use any tool."
for c in $critics; do
  work="$dir/$c"; mkdir -p "$work"; cp "$dir"/boards/*.jpg "$work/"
  args=()
  case $c in
    codex)
      for s in $shots; do args+=(-i "$s.jpg"); done
      (cd "$work" && printf '%s' "$prompt" | timeout 900 codex exec --skip-git-repo-check --sandbox read-only -C "$work" "${args[@]}" -o review.md - >log.txt 2>&1) || echo "codex failed, see $work/log.txt" ;;
    gemini)
      # through the Antigravity command line, which reads the boards from the folder itself
      ask="$prompt

The boards are the image files in the current directory, one per shot, named after it. Open and look at every one with your file viewing tool. Do not run commands, do not write or edit files, and do not read anything else."
      (cd "$work" && timeout 900 agy --model "${GEMINI_MODEL:-gemini-4-carbon-high}" --sandbox --print-timeout 14m -p "$ask" >review.md 2>log.txt) || echo "gemini failed, see $work/log.txt" ;;
  esac &
done
wait
echo "$dir"
