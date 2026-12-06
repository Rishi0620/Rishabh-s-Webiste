#!/bin/zsh
# Downloads the Poly Haven (CC0) sources the Blender scripts start from into blender/cache/:
# every ground scan and boulder scan named in worlds.py, plus the fir's bark.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p cache
UA="halcyon-asset-build/1.0"

# map <asset> <map...>: 1K JPGs of a texture's maps, saved as cache/<asset>_<map>.jpg
map() {
  local a=$1; shift
  local json url
  json=$(curl -sf -A "$UA" "https://api.polyhaven.com/files/$a")
  for m in "$@"; do
    [[ -f "cache/${a}_${m:l}.jpg" ]] && continue
    url=$(print -r -- "$json" | python3 -c "import json,sys; d=json.load(sys.stdin); k=next(k for k in d if k.lower()=='${m:l}'); print(d[k]['1k']['jpg']['url'])")
    curl -sf -A "$UA" "$url" -o "cache/${a}_${m:l}.jpg" && echo "  $a $m"
  done
}

# model <asset>: the 1K glTF of a model with its textures, in cache/<asset>/
model() {
  local a=$1
  [[ -f "cache/$a/${a}_1k.gltf" ]] && return
  mkdir -p "cache/$a"
  curl -sf -A "$UA" "https://api.polyhaven.com/files/$a" | python3 -c "
import json, sys
g = json.load(sys.stdin)['gltf']['1k']['gltf']
print('$a' + '_1k.gltf', g['url'])
for path, f in g['include'].items():
    print(path, f['url'])" | while read -r rel url; do
    mkdir -p "cache/$a/$(dirname "$rel")"
    curl -sf -A "$UA" "$url" -o "cache/$a/$rel"
  done
  echo "  $a (model)"
}

echo "Fetching from polyhaven.com:"
python3 -c "
import sys; sys.path.insert(0, '.')
from worlds import WORLDS
for w in WORLDS.values():
    for asset, *_ in w['ground'].values(): print('map', asset)
    print('model', w['rock'][0])" | sort -u | while read -r kind asset; do
  if [[ $kind == map ]]; then map "$asset" Diffuse nor_gl; else model "$asset"; fi
done
map pine_sapling_small bark_diff

# NASA / USGS maps of real worlds for the view from space (space.py), into cache/space/
echo "Fetching planet maps and the star map:"
mkdir -p cache/space
python3 -I space.py list | while read -r name file url; do
  [[ -f "cache/space/$file" ]] && continue
  curl -sfL -A "space-asset-build/1.0 (portfolio build script)" "$url" -o "cache/space/$file.part" \
    && mv "cache/space/$file.part" "cache/space/$file" && echo "  $name"
done
