#!/usr/bin/env bash
# Render every shot and lay each beside its NASA reference: tools/review.sh round1
set -e
root=$(cd "$(dirname "$0")/.." && pwd)
dir="$root/shots/$1"; rm -rf "$dir"; mkdir -p "$dir/frames" "$dir/rows"
specs=()
for s in dawn ice storm frozen sunrise suns furnace nursery maw insignificance between pale; do
  specs+=("$s:0.15" "$s:0.5" "$s:0.85")
done
node "$root/tools/shoot.mjs" --out "$dir/frames" --size 1920x1080 "${specs[@]}"
declare -A ref=( [dawn]=02_saturn_backlit_cassini [ice]=03_saturn_rings_detail_cassini [storm]=05_jupiter_storms_juno
  [frozen]=13_enceladus_cassini [sunrise]=14_orbital_sunrise_iss [suns]=07_carina_cliffs_webb [furnace]=12_sun_prominence_sdo
  [nursery]=08_pillars_creation_hubble [maw]=15_black_hole_visualization_nasa [insignificance]=09_whirlpool_galaxy_hubble
  [between]=10_deep_field_hubble [pale]=01_saturn_portrait_cassini )
cell() { magick "$1" -resize 640x360 -background black -gravity center -extent 640x360 miff:-; }
for s in dawn ice storm frozen sunrise suns furnace nursery maw insignificance between pale; do
  { cell "$root/refs/${ref[$s]}.jpg"; cell "$dir/frames/${s}_015.png"; cell "$dir/frames/${s}_05.png"; cell "$dir/frames/${s}_085.png"; } |
    magick miff:- -bordercolor '#555' -border 3 +append \
      \( -size 2584x34 xc:'#222' -fill white -pointsize 24 -gravity west -annotate +12+0 "$s   |   left: real reference (${ref[$s]})   |   then our render at 15%, 50%, 85% of the shot" \) \
      +swap -append "$dir/rows/$s.png"
done
cd "$dir/rows"
magick dawn.png ice.png storm.png frozen.png -append -quality 90 ../sheet_1.jpg
magick sunrise.png suns.png furnace.png nursery.png -append -quality 90 ../sheet_2.jpg
magick maw.png insignificance.png between.png pale.png -append -quality 90 ../sheet_3.jpg
echo "$dir"
