#!/bin/zsh
# Rebuilds every world's assets in public/worlds/ with Blender, headless.
#   blender/build.sh            (BLENDER=/path/to/blender to use another install)
set -euo pipefail
cd "$(dirname "$0")"
B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
run() { "$B" -b --factory-startup --python-exit-code 1 --python "$@" 2>&1 | grep -E "WROTE|TRIS|EXPORTED|RENDERED|Error|Traceback" || true; }

./fetch.sh
run textures.py
for w in $(python3 -c "import sys; sys.path.insert(0, '.'); from worlds import WORLDS; print(' '.join(WORLDS))"); do
  WORLD=$w run rock.py
done
run ice.py
for w in ares pyra selene khepri; do
  WORLD=$w TRIS=90 TEX=128 OUT="$PWD/../public/worlds/$w/pebble.glb" run rock.py
done
WORLD=selene TRIS=300 TEX=256 OUT="$PWD/../public/space/asteroid.glb" run rock.py
python3 -I space.py
run branch.py
run tree.py
WHICH=console run hardsurface.py
WHICH=beacon run hardsurface.py
