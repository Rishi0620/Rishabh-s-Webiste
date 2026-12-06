#!/bin/zsh
# Rebuilds HALCYON's assets in public/worlds/halcyon/ with Blender, headless.
#   blender/build.sh            (BLENDER=/path/to/blender to use another install)
set -euo pipefail
cd "$(dirname "$0")"
B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
run() { "$B" -b --factory-startup --python-exit-code 1 --python "$@" 2>&1 | grep -E "WROTE|TRIS|EXPORTED|RENDERED|Error|Traceback" || true; }

[[ -f cache/rock_moss_set_02/rock_moss_set_02_1k.gltf ]] || ./fetch.sh
run textures.py
run branch.py
run tree.py
run rock.py
WHICH=console run hardsurface.py
WHICH=beacon run hardsurface.py
