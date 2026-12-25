#!/usr/bin/env bash
set -euo pipefail

source_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
toolchain="${PETCURSOR_LLVM_MINGW:?Set PETCURSOR_LLVM_MINGW to the LLVM-MinGW installation directory}"
sdk="${PETCURSOR_WEBVIEW2_SDK:?Set PETCURSOR_WEBVIEW2_SDK to the extracted Microsoft WebView2 SDK}"
toolchain="$(cd -- "$toolchain" && pwd)"
sdk="$(cd -- "$sdk" && pwd)"
output="${PETCURSOR_WINDOWS_OUTPUT:-$source_dir/../dist/windows}"
mkdir -p -- "$output"
output="$(cd -- "$output" && pwd)"
objects="$(mktemp -d "${TMPDIR:-/tmp}/petcursor-win-build.XXXXXXXX")"
trap 'rm -rf -- "$objects"' EXIT
cd -- "$source_dir"

build() {
    local target="$1" arch="$2"
    local prefix="$toolchain/bin/$target-w64-mingw32"
    local native="$sdk/build/native"
    "$prefix-windres" --codepage=65001 -I "$native/$arch" petcursor.rc -o "$objects/petcursor-$arch.o"
    "$prefix-clang++" -std=c++17 -O2 -Wall -Wextra -Wno-unknown-pragmas -static -municode -mwindows \
        -DNOMINMAX -DUNICODE -D_UNICODE -DWIN32_LEAN_AND_MEAN -D_WIN32_WINNT=0x0A00 -DWINVER=0x0A00 \
        -isystem "$native/include" main.cpp system_arrow.cpp live.cpp settings.cpp updates.cpp \
        "$objects/petcursor-$arch.o" -o "$objects/PetCursor-$arch.exe" \
        -luser32 -lgdi32 -lshell32 -lole32 -lwindowscodecs -lwinmm -ladvapi32 \
        -ldcomp -lshlwapi -luuid -lcomctl32 -lcomdlg32 -lwinhttp
}

build x86_64 x64
build aarch64 arm64
for arch in x64 arm64; do
    if [[ -n "${PETCURSOR_WINDOWS_SIGNER:-}" ]]; then
        "$PETCURSOR_WINDOWS_SIGNER" "$objects/PetCursor-$arch.exe"
    fi
    cp -- "$objects/PetCursor-$arch.exe" "$output/PetCursor-$arch.exe"
    printf '%s\n' "$output/PetCursor-$arch.exe"
done
cp -- "$sdk/LICENSE.txt" "$output/WebView2-LICENSE.txt"
