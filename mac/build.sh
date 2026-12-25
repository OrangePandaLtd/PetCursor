#!/bin/bash
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
project_dir="$(dirname -- "$script_dir")"
output="${PETCURSOR_MAC_OUTPUT:-$project_dir/dist/mac}"
app_path="$output/PetCursor.app"
staging_dir="$(mktemp -d "${TMPDIR:-/tmp}/petcursor-mac.XXXXXX")"
trap 'rm -rf -- "$staging_dir"' EXIT

case "${1:-}" in
    '') architectures=("$(uname -m)");;
    --universal) architectures=(arm64 x86_64);;
    *) echo "Usage: ./mac/build.sh [--universal]" >&2; exit 2;;
esac

resources=(assets/cat.png assets/black.png assets/noir.png assets/AppIcon.icns
           pets.json live.html engine.js live.js)
required_sounds=(assets/tap.wav assets/tap-right.wav assets/tap-both.wav assets/fall.wav assets/roll.wav)
for voice in '' dog- pug- dachshund- hamster- rabbit- redpanda- fennec- raccoon- otter-; do
    required_sounds+=("assets/${voice}meow.wav" "assets/${voice}meow-2.wav" "assets/${voice}meow-3.wav"
                      "assets/${voice}purr.wav" "assets/${voice}sleep.wav")
done
for asset in "${resources[@]}" "${required_sounds[@]}"; do
    if [[ ! -f "$project_dir/$asset" ]]; then
        echo "Missing $asset" >&2
        exit 1
    fi
done
for asset in "$project_dir"/assets/*.wav; do
    resources+=("${asset#"$project_dir/"}")
done

contents="$staging_dir/PetCursor.app/Contents"
mkdir -p "$contents/MacOS" "$contents/Resources"
cp "$script_dir/Info.plist" "$contents/Info.plist"
for asset in "${resources[@]}"; do
    cp "$project_dir/$asset" "$contents/Resources/"
done
executables=()
for architecture in "${architectures[@]}"; do
    executable="$staging_dir/PetCursor-$architecture"
    xcrun swiftc -O -swift-version 5 -target "$architecture-apple-macos11.0" \
        "$script_dir/"*.swift -o "$executable"
    executables+=("$executable")
done
if [[ "${#executables[@]}" == 1 ]]; then
    cp "${executables[0]}" "$contents/MacOS/PetCursor"
else
    xcrun lipo -create "${executables[@]}" -output "$contents/MacOS/PetCursor"
fi

if [[ -n "${DEVELOPER_ID:-}" ]]; then
    codesign --force --options runtime --timestamp --sign "$DEVELOPER_ID" "$staging_dir/PetCursor.app"
else
    codesign --force --sign - "$staging_dir/PetCursor.app"
fi
mkdir -p "$(dirname -- "$app_path")"
previous="$staging_dir/Previous.app"
if [[ -e "$app_path" ]]; then mv "$app_path" "$previous"; fi
if ! mv "$staging_dir/PetCursor.app" "$app_path"; then
    if [[ -e "$previous" ]]; then mv "$previous" "$app_path"; fi
    exit 1
fi
printf '%s\n' "$app_path"
