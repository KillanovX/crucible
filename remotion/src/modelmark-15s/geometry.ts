import {Easing, interpolate} from 'remotion';
import cues from './cues.json';

export type Poly = [number, number][];

export const OUT = Easing.bezier(0.16, 1, 0.3, 1);
export const IN_OUT = Easing.bezier(0.76, 0, 0.24, 1);

export const ramp = (frame: number, start: number, dur: number, easing = OUT) =>
  interpolate(frame, [start, start + dur], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing});

// Vértices exatos de public/logo.svg. As barras 1 e 3 ganham um vértice colinear para todas terem 5 pontos.
export const LOGO: Poly[] = [
  [[4, 5], [7, 8], [10, 11], [10, 27], [4, 27]],
  [[13, 14], [16, 17], [19, 14], [19, 27], [13, 27]],
  [[22, 11], [25, 8], [28, 5], [28, 27], [22, 27]],
];

export const COLUMN_W = 592;
export const ROW_Y = [232, 472, 712];
export const TABLE_Y = [300, 488, 676];
export const TABLE_H = 164;
export const SWAP = [1, 2, 0];

const rect = (x0: number, y0: number, x1: number, y1: number): Poly => [
  [x0, y0], [(x0 + x1) / 2, y0], [x1, y0], [x1, y1], [x0, y1],
];

const lineRow = (i: number) => rect(120, ROW_Y[i] + 116, 1800, ROW_Y[i] + 120);

const column = (slot: number): Poly => {
  const x = 48 + slot * (COLUMN_W + 24);
  const y = (v: number) => 40 + (v - 5) * 18.4;
  return LOGO[slot].map(([lx, ly], v) => {
    const px = v === 0 || v === 4 ? x : v === 1 ? x + COLUMN_W / 2 : x + COLUMN_W;
    return [px, v >= 3 ? 1040 : y(ly)] as [number, number];
  });
};

const tableRow = (slot: number) => rect(96, TABLE_Y[slot], 1824, TABLE_Y[slot] + TABLE_H);

export const FINAL_LOGO = {x: 244, y: 348, scale: 12};
const finalLogo = (slot: number): Poly =>
  LOGO[slot].map(([x, y]) => [FINAL_LOGO.x + x * FINAL_LOGO.scale, FINAL_LOGO.y + y * FINAL_LOGO.scale]);

const mix = (a: Poly, b: Poly, t: number[]): Poly =>
  a.map(([x, y], v) => [x + (b[v][0] - x) * t[v], y + (b[v][1] - y) * t[v]]);

// Uma única forma atravessa o filme: cada transição parte de onde a anterior parou.
export const barShape = (frame: number, i: number): Poly => {
  const typed = ramp(frame, cues.typeStart, cues.typeEnd - cues.typeStart + 6, Easing.bezier(0.3, 0, 0.3, 1));
  let shape = rect(120, ROW_Y[1] + 116, 120 + 1680 * typed, ROW_Y[1] + 120);
  const steps: [number, number, Poly, typeof OUT][] = [
    [cues.split, 42, lineRow(i), OUT],
    [cues.open, 52, column(i), IN_OUT],
    // Às cegas: as três viram a mesma peça cinza, fundem-se em uma só e reabrem em outra ordem.
    // Depois da fusão não há como seguir com o olho qual ferramenta virou qual modelo.
    [cues.swap + 8, 26, column(1), IN_OUT],
    [cues.swap + 42, 34, column(SWAP[i]), OUT],
    [cues.rows, 46, tableRow(SWAP[i]), IN_OUT],
    [cues.close, 50, finalLogo(SWAP[i]), IN_OUT],
  ];
  for (const [at, dur, to, easing] of steps) {
    const delay = at === cues.swap + 8 ? 0 : SWAP[i] * 3;
    const t = to.map(() => ramp(frame, at + delay, dur, easing));
    shape = mix(shape, to, t);
  }
  return shape;
};

export const toClip = (p: Poly) => `polygon(${p.map(([x, y]) => `${x.toFixed(2)}px ${y.toFixed(2)}px`).join(',')})`;
