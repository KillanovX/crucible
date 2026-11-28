// Tabela única de marcações (segundos, 120 BPM: uma batida = 0,5 s).
// A animação e a trilha (scripts/build-audio.mjs) leem os mesmos valores.
(typeof window !== 'undefined' ? window : globalThis).MARKS = {
  duration: 15,
  caret: 0,
  fieldDraw: 0.35,
  typeStart: 0.75,
  typeEnd: 1.6,
  button: 1.5,
  click: 2.0,
  split: 2.0,
  buildStart: 2.75,
  done: [3.75, 4.25, 4.5],
  namesOut: 5.0,
  shuffle: 5.5,
  lettersIn: 6.5,
  valuesIn: 6.75,
  collapse: 8.5,
  ink: 12.0,
  fold: 12.5,
  foldEnd: 13.5,
  word: 13.375,
  tag: 13.75,
  captions: [
    { text: 'Mesmo prompt.', in: 2.5, out: 4.75 },
    { text: 'Sem saber quem é quem.', in: 5.25, out: 8.25 },
    { text: 'Medido, não achado.', in: 9.25, out: 11.75 },
  ],
};
