#!/usr/bin/env bash
# Codifica para la web lo que prepara mar_real.py (ver docs/CREDITOS.md).
# Uso: bash scripts/media/montar_mar.sh <carpeta con mar.mkv y medusas.mkv>
set -euo pipefail
src="$1"; out="$(dirname "$0")/../../static/video"; mkdir -p "$out"
# VP9 y H.264: casi cualquier tarjeta gráfica los decodifica, y la escena 3D necesita libre el procesador.
montar() {
  ffmpeg -v error -y -i "$src/$1.mkv" -an -pix_fmt yuv420p -c:v libvpx-vp9 -b:v 0 -crf "$2" -g 48 -deadline good -cpu-used 3 -row-mt 1 -threads 4 "$out/$1.webm" &
  ffmpeg -v error -y -i "$src/$1.mkv" -an -pix_fmt yuv420p -c:v libx264 -preset medium -crf "$3" -g 48 -movflags +faststart -tag:v avc1 "$out/$1.mp4" &
  wait
  cp "$src/$1.webp" "$out/$1.webp"
}
montar mar 30 22
montar medusas 33 24
