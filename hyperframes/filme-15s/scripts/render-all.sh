#!/usr/bin/env bash
# Renderiza o master e as variantes em out/, com pôster e contact sheet de cada um.
# Uso, dentro de hyperframes/filme-15s: bash scripts/render-all.sh
set -e
HF="npx --yes hyperframes@0.9.72"
OUT="$PWD/out"
mkdir -p "$OUT"

node scripts/build-audio.mjs </dev/null
node scripts/make-variant.mjs claro-16x9 </dev/null
node scripts/make-variant.mjs escuro-9x16 </dev/null

$HF render . --fps 60 --quality high --output "$OUT/modelmark-filme-15s-16x9.mp4" </dev/null
$HF render .variants/claro-16x9 --fps 60 --quality high --output "$OUT/modelmark-filme-15s-16x9-claro.mp4" </dev/null
$HF render .variants/escuro-9x16 --fps 60 --quality high --output "$OUT/modelmark-filme-15s-9x16.mp4" </dev/null

for name in 16x9 16x9-claro 9x16; do
  mp4="$OUT/modelmark-filme-15s-$name.mp4"
  ffmpeg -y -loglevel error -ss 14.9 -i "$mp4" -frames:v 1 "$OUT/poster-$name.png" </dev/null
  tmp="$(mktemp -d)"
  i=0
  for s in 0.0 1.0 2.5 4.5 6.5 8.5 10.5 12.5 14.0 14.8; do
    ffmpeg -y -loglevel error -ss "$s" -i "$mp4" -frames:v 1 "$tmp/f$(printf %02d $i).png" </dev/null
    i=$((i + 1))
  done
  case "$name" in
    9x16) vf="scale=270:-1,tile=5x2:padding=8:color=0x222222" ;;
    *) vf="scale=640:-1,tile=4x3:padding=8:color=0x222222" ;;
  esac
  ffmpeg -y -loglevel error -i "$tmp/f%02d.png" -vf "$vf" -frames:v 1 "$OUT/contact-sheet-$name.png" </dev/null
  rm -rf "$tmp"
done
echo concluido
