---
title: Imagem · Fractal renderizado em PNG
category: Imagem
type: image
difficulty: média
---
Write a program that renders the Mandelbrot set into a PNG image, following this specification exactly. The image will be compared pixel by pixel with a reference rendering.

DELIVERABLE
- mandelbrot.png in the current directory: 960×640 pixels, 8 bits per channel, RGB or RGBA, not interlaced.
- The program that generates it, kept in this directory (any language available on this machine, standard library only: no image libraries, no package installation). Run it so mandelbrot.png exists when you finish.

GEOMETRY
- The pixel at column px (0 to 959, left to right) and row py (0 to 639, top to bottom) samples the complex point c = x + y·i at the pixel center:
  x = −2.25 + (px + 0.5) × 3 / 960
  y = 1.0 − (py + 0.5) × 2 / 640

ITERATION
- z starts at 0; repeat z = z² + c. n is the number of the iteration in which |z| first becomes greater than 2 (the first iteration is n = 1).
- Maximum of 200 iterations. If |z| never exceeds 2 within 200 iterations, the point is inside the set.

COLOR
- Inside the set: #000000.
- Escaped points: with t = n / 200,
  R = round(255 × 9 × (1 − t) × t³)
  G = round(255 × 15 × (1 − t)² × t²)
  B = round(255 × 8.5 × (1 − t)³ × t)
  where round means rounding to the nearest integer, clamped to 0–255.
- Alpha, if present, is 255 everywhere.
=== CHECKLIST ===
- Programa gerador mantido no diretório, sem bibliotecas de imagem
- Escrita do PNG feita à mão (cabeçalho, CRC, compressão) ou com a biblioteca padrão
- Imagem abre corretamente em um visualizador comum
