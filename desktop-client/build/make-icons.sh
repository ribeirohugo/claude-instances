#!/usr/bin/env sh
# Regenerates the app icons from icon.svg. Needs ImageMagick 7 (`magick`) with
# SVG support. electron-builder picks them up from this folder:
#   icon.ico  Windows (exe, installer, shortcuts), sizes 16 to 256
#   icon.png  macOS (converted to .icns) and Linux, 1024x1024
set -e
cd "$(dirname "$0")"

magick -background none icon.svg -resize 1024x1024 -depth 8 icon.png
magick -background none icon.svg \
  -define icon:auto-resize=256,128,64,48,40,32,24,20,16 icon.ico
