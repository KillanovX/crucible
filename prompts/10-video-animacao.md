---
title: Vídeo · Animação em MP4
category: Vídeo
type: video
difficulty: média
requires: ffmpeg
---
Produce a short MP4 animation following this specification exactly. Frames will be extracted and checked pixel by pixel.

DELIVERABLE
- video.mp4 in the current directory, plus the script or program that generates it (any language available on this machine). ffmpeg may be available on PATH; you may use it. Do not install packages.
- Video: H.264, pixel format yuv420p, 1280×720, constant 30 fps, exactly 180 frames (6.0 seconds). No audio track.

CONTENT OF FRAME f (f = 0 to 179)
- Background: solid #0B1020 everywhere that is not covered by the shapes below.
- Ball: a filled circle, color #FFFFFF, radius 40 px. Center y = 360. Center x = 100 + 1080 × f / 179, so it moves at constant speed from x = 100 in the first frame to x = 1180 in the last.
- Progress bar: a filled rectangle, color #22C55E, from y = 680 to y = 700 (20 px tall), starting at x = 0, with width round(1280 × f / 179). In frame 0 it has width 0; in the last frame it spans the full width.
- Nothing else is drawn: no text, no borders, no fades, no motion blur.
=== CHECKLIST ===
- Script gerador mantido no diretório e roda de novo
- Movimento suave, sem saltos nem frames repetidos
- Bordas da bola sem serrilhado exagerado
