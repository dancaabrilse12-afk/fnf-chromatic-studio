#!/bin/sh
# Recompila vendor/world.wasm (requiere clang y wasm-ld)
cd "$(dirname "$0")"
clang++ --target=wasm32 -O3 -mbulk-memory -nostdlib -nostdinc++ -ffreestanding -fno-exceptions -fno-rtti -fvisibility=hidden \
  -Istub -Iworld bridge.cpp world/*.cpp -Wl,--no-entry -Wl,--export-dynamic -Wl,--allow-undefined -o ../vendor/world.wasm
