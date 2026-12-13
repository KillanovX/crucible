// Gerador de QR Code (ISO/IEC 18004, modo Byte, correção de erro L) sem dependências externas.
// Suporta versões 1 a 20 (até 858 bytes em ECC-L), suficiente para URIs crucible://pair?d=...
// Retorna matriz booleana e SVG monocromático pronto para exibição em claro/escuro.

const ALIGN_POS = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58],
  [6, 34, 62],
  [6, 26, 46, 66],
  [6, 26, 48, 70],
  [6, 26, 50, 74],
  [6, 30, 54, 78],
  [6, 30, 56, 82],
  [6, 30, 58, 86],
  [6, 34, 62, 90],
];

// [totalDataCodewords, ecCodewordsPerBlock, group1Blocks, group1Data, group2Blocks, group2Data] — nível L
const EC_L = [
  null,
  [19, 7, 1, 19, 0, 0],
  [34, 10, 1, 34, 0, 0],
  [55, 15, 1, 55, 0, 0],
  [80, 20, 1, 80, 0, 0],
  [108, 26, 1, 108, 0, 0],
  [136, 18, 2, 68, 0, 0],
  [156, 20, 2, 78, 0, 0],
  [194, 24, 2, 97, 0, 0],
  [232, 30, 2, 116, 0, 0],
  [274, 18, 2, 68, 2, 69],
  [324, 20, 4, 81, 0, 0],
  [370, 24, 2, 92, 2, 93],
  [428, 26, 4, 107, 0, 0],
  [461, 30, 3, 115, 1, 116],
  [523, 22, 5, 87, 1, 88],
  [589, 24, 5, 98, 1, 99],
  [647, 28, 1, 107, 5, 108],
  [721, 30, 5, 120, 1, 121],
  [795, 28, 3, 113, 4, 114],
  [861, 28, 3, 107, 5, 108],
];

// GF(256) com polinômio primitivo 0x11D
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
{
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
}

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(deg) {
  let poly = [1];
  for (let i = 0; i < deg; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecLen - 1; j++) rem[j] = rem[j + 1];
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) rem[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return rem;
}

function pickVersion(byteLen) {
  for (let v = 1; v < EC_L.length; v++) {
    const countBits = v <= 9 ? 8 : 16;
    const capBits = EC_L[v][0] * 8;
    const needed = 4 + countBits + byteLen * 8;
    if (needed <= capBits) return v;
  }
  throw new Error('Conteúdo grande demais para o QR Code.');
}

function buildCodewords(bytes, version) {
  const [totalData, ecPerBlock, g1Count, g1Len, g2Count, g2Len] = EC_L[version];
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  // Modo Byte (0100)
  pushBits(0b0100, 4);
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);
  const capBits = totalData * 8;
  // Terminator (até 4 zeros)
  const term = Math.min(4, capBits - bits.length);
  for (let i = 0; i < term; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = new Uint8Array(totalData);
  let idx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    data[idx++] = b;
  }
  const pad = [0xec, 0x11];
  for (let p = 0; idx < totalData; p++) data[idx++] = pad[p & 1];

  // Blocos e Reed-Solomon
  const blocks = [];
  let offset = 0;
  for (let i = 0; i < g1Count; i++) {
    const slice = data.subarray(offset, offset + g1Len);
    offset += g1Len;
    blocks.push({ data: slice, ec: rsRemainder(slice, ecPerBlock) });
  }
  for (let i = 0; i < g2Count; i++) {
    const slice = data.subarray(offset, offset + g2Len);
    offset += g2Len;
    blocks.push({ data: slice, ec: rsRemainder(slice, ecPerBlock) });
  }

  // Interleaving
  const out = [];
  const maxData = Math.max(g1Len, g2Len);
  for (let i = 0; i < maxData; i++) {
    for (const blk of blocks) {
      if (i < blk.data.length) out.push(blk.data[i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const blk of blocks) out.push(blk.ec[i]);
  }
  return out;
}

function makeMatrix(version) {
  const size = version * 4 + 17;
  // -1 = livre, 0 = branco reservado/dado, 1 = preto reservado/dado
  const m = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, val) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      m[r][c] = val ? 1 : 0;
      isFunc[r][c] = 1;
    }
  };

  const drawFinder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark = inOuter && (
          dr === 0 || dr === 6 || dc === 0 || dc === 6 ||
          (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
        );
        setFunc(r, c, dark);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, (i & 1) === 0);
    setFunc(i, 6, (i & 1) === 0);
  }

  // Alignment patterns (apenas pula os 3 cantos ocupados pelos finder patterns; centro em linha/coluna 6 sobrepõe timing)
  const pos = ALIGN_POS[version];
  const lastPos = pos[pos.length - 1];
  for (const r0 of pos) {
    for (const c0 of pos) {
      if ((r0 === 6 && c0 === 6) || (r0 === 6 && c0 === lastPos) || (r0 === lastPos && c0 === 6)) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFunc(r0 + dr, c0 + dc, dark);
        }
      }
    }
  }

  // Dark module
  setFunc(size - 8, 8, 1);

  // Reserve format info areas
  for (let i = 0; i < 9; i++) {
    if (!isFunc[8][i]) setFunc(8, i, 0);
    if (!isFunc[i][8]) setFunc(i, 8, 0);
  }
  for (let i = 0; i < 8; i++) {
    setFunc(8, size - 1 - i, 0);
    setFunc(size - 1 - i, 8, 0);
  }

  // Reserve version info areas (v >= 7)
  if (version >= 7) {
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 3; j++) {
        setFunc(i, size - 11 + j, 0);
        setFunc(size - 11 + j, i, 0);
      }
    }
  }

  return { size, m, isFunc };
}

function drawFormatBits(m, size, maskPattern) {
  // ECC-L = 01
  const data = (0b01 << 3) | maskPattern;
  let rem = data << 10;
  for (let i = 4; i >= 0; i--) {
    if ((rem >>> (i + 10)) & 1) rem ^= 0x537 << i;
  }
  const bits = ((data << 10) | rem) ^ 0x5412;

  for (let i = 0; i <= 5; i++) m[8][i] = (bits >>> (14 - i)) & 1;
  m[8][7] = (bits >>> 8) & 1;
  m[8][8] = (bits >>> 7) & 1;
  m[7][8] = (bits >>> 6) & 1;
  for (let i = 0; i <= 5; i++) m[5 - i][8] = (bits >>> (5 - i)) & 1;

  for (let i = 0; i < 8; i++) m[8][size - 1 - i] = (bits >>> i) & 1;
  for (let i = 0; i < 7; i++) m[size - 1 - i][8] = (bits >>> (14 - i)) & 1;
  m[size - 8][8] = 1;
}

function drawVersionBits(m, size, version) {
  if (version < 7) return;
  let rem = version << 12;
  for (let i = 5; i >= 0; i--) {
    if ((rem >>> (i + 12)) & 1) rem ^= 0x1f25 << i;
  }
  const bits = (version << 12) | rem;
  for (let i = 0; i < 18; i++) {
    const bit = (bits >>> i) & 1;
    const a = size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    m[b][a] = bit;
    m[a][b] = bit;
  }
}

function maskFn(pattern, r, c) {
  switch (pattern) {
    case 0: return ((r + c) & 1) === 0;
    case 1: return (r & 1) === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (((r >>> 1) + Math.floor(c / 3)) & 1) === 0;
    case 5: return ((r * c) & 1) + ((r * c) % 3) === 0;
    case 6: return ((((r * c) & 1) + ((r * c) % 3)) & 1) === 0;
    case 7: return ((((r + c) & 1) + ((r * c) % 3)) & 1) === 0;
    default: return false;
  }
}

function penaltyScore(m, size) {
  let score = 0;
  // Regra 1: corridas >= 5
  for (let r = 0; r < size; r++) {
    let run = 1;
    for (let c = 1; c < size; c++) {
      if (m[r][c] === m[r][c - 1]) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else run = 1;
    }
  }
  for (let c = 0; c < size; c++) {
    let run = 1;
    for (let r = 1; r < size; r++) {
      if (m[r][c] === m[r - 1][c]) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else run = 1;
    }
  }
  // Regra 2: blocos 2x2
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = m[r][c];
      if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) score += 3;
    }
  }
  // Regra 3: padrão 1011101 + 4 brancos
  const checkLine = (get) => {
    for (let i = 0; i <= size - 11; i++) {
      const a = get(i) === 1 && get(i + 1) === 0 && get(i + 2) === 1 && get(i + 3) === 1 && get(i + 4) === 1 && get(i + 5) === 0 && get(i + 6) === 1 &&
        get(i + 7) === 0 && get(i + 8) === 0 && get(i + 9) === 0 && get(i + 10) === 0;
      const b = get(i) === 0 && get(i + 1) === 0 && get(i + 2) === 0 && get(i + 3) === 0 &&
        get(i + 4) === 1 && get(i + 5) === 0 && get(i + 6) === 1 && get(i + 7) === 1 && get(i + 8) === 1 && get(i + 9) === 0 && get(i + 10) === 1;
      if (a || b) score += 40;
    }
  };
  for (let r = 0; r < size; r++) checkLine((i) => m[r][i]);
  for (let c = 0; c < size; c++) checkLine((i) => m[i][c]);
  // Regra 4: proporção escuros/claros
  let dark = 0;
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (m[r][c]) dark++;
  const pct = (dark * 100) / (size * size);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

function encodeQr(text) {
  const bytes = Buffer.from(String(text || ''), 'utf8');
  const version = pickVersion(bytes.length);
  const codewords = buildCodewords(bytes, version);
  const base = makeMatrix(version);
  const { size, isFunc } = base;

  // Coloca os bits em ziguezague da direita para esquerda
  const dataBits = [];
  for (const cw of codewords) {
    for (let b = 7; b >= 0; b--) dataBits.push((cw >>> b) & 1);
  }
  let bitIdx = 0;
  let upward = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col--; // pula coluna do timing
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = col - dx;
        if (!isFunc[r][c]) {
          base.m[r][c] = bitIdx < dataBits.length ? dataBits[bitIdx++] : 0;
        }
      }
    }
    upward = !upward;
  }

  // Escolhe a máscara com menor penalidade
  let best = null;
  let bestScore = Infinity;
  for (let p = 0; p < 8; p++) {
    const copy = base.m.map((row) => Int8Array.from(row));
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r][c] && maskFn(p, r, c)) copy[r][c] ^= 1;
      }
    }
    drawFormatBits(copy, size, p);
    drawVersionBits(copy, size, version);
    const sc = penaltyScore(copy, size);
    if (sc < bestScore) {
      bestScore = sc;
      best = copy;
    }
  }

  return { version, size, modules: best };
}

function qrToSvg(text, { margin = 4, dark = '#111111', light = '#FFFFFF' } = {}) {
  const { size, modules } = encodeQr(text);
  const dim = size + margin * 2;
  const parts = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) {
        parts.push(`M${c + margin},${r + margin}h1v1h-1z`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges" role="img" aria-label="QR code de pareamento"><rect width="${dim}" height="${dim}" fill="${light}"/><path d="${parts.join('')}" fill="${dark}"/></svg>`;
}

module.exports = { encodeQr, qrToSvg };
