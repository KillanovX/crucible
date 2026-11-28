#!/bin/sh
# Gera o MP4 final. Uso: sh scripts/build.sh <pasta-temporaria>
set -e
here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="${1:?informe uma pasta temporária}"
rm -rf "$tmp/frames"; mkdir -p "$tmp"
node "$here/scripts/render.mjs" "$tmp/frames"
node "$here/scripts/audio.mjs" "$tmp/soundtrack.wav"
ffmpeg -v error -y -framerate 60 -i "$tmp/frames/f%04d.png" -i "$tmp/soundtrack.wav" \
  -af "loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000,volume=-0.7dB" \
  -map 0:v -map 1:a -t 15 \
  -vf "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p" \
  -c:v libx264 -preset slow -crf 15 -profile:v high -pix_fmt yuv420p \
  -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv \
  -c:a aac -b:a 256k -movflags +faststart \
  "$here/modelmark-15s-16x9.mp4"
echo "ok: $here/modelmark-15s-16x9.mp4"
