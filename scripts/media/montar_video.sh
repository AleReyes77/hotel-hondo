#!/usr/bin/env bash
# Monta el video del ojo de buey a partir de tres clips libres de Mixkit (ver docs/CREDITOS.md).
# Uso: bash scripts/media/montar_video.sh <carpeta con 4291.mp4, 4406.mp4 y 4465.mp4>
set -euo pipefail
src="$1"; out="$(dirname "$0")/../../static/video"; mkdir -p "$out"
fin="scale=1600:900:flags=lanczos,setsar=1,fps=30,format=yuv420p"
# Cada clip viene de una cámara distinta: se llevan al mismo turquesa antes de unirlos.
filtro="
[0:v]trim=0.8:7.3,setpts=PTS-STARTPTS,eq=contrast=1.06:saturation=0.86:brightness=-0.05,colorbalance=rs=-.04:bs=.04:gm=-.02,$fin[a];
[1:v]trim=4:10.4,setpts=PTS-STARTPTS,hue=h=-24:s=0.74,eq=contrast=1.05:brightness=-0.03,colorbalance=gm=.05:bm=-.03,$fin[b];
[2:v]trim=0.2:6.7,setpts=PTS-STARTPTS,colorbalance=rm=-.16:rh=-.14:gm=.03:bm=.05:bh=.02,eq=contrast=1.12:saturation=0.95:brightness=-0.10,$fin[c];
[0:v]trim=0:0.8,setpts=PTS-STARTPTS,eq=contrast=1.06:saturation=0.86:brightness=-0.05,colorbalance=rs=-.04:bs=.04:gm=-.02,$fin[d];
[a][b]xfade=transition=fade:duration=0.8:offset=5.7[ab];
[ab][c]xfade=transition=fade:duration=0.8:offset=11.3[abc];
[abc][d]xfade=transition=fade:duration=0.75:offset=17.0,format=yuv420p[v]"
in=(-i "$src/4291.mp4" -i "$src/4406.mp4" -i "$src/4465.mp4")
ffmpeg -v error -y "${in[@]}" -filter_complex "$filtro" -map "[v]" -an -c:v libx264 -preset medium -crf 27 -movflags +faststart -tag:v avc1 "$out/arrecife.mp4" &
ffmpeg -v error -y "${in[@]}" -filter_complex "$filtro" -map "[v]" -an -c:v libsvtav1 -preset 8 -crf 40 "$out/arrecife.webm" &
wait
ffmpeg -v error -y -ss 0.4 -i "$out/arrecife.mp4" -frames:v 1 -c:v libwebp -quality 74 "$out/arrecife-poster.webp"
