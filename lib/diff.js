const fs = require('fs');
const path = require('path');

const DIFF_MAX_BYTES = 300 * 1024;
const TEXT_EXT = /\.(html?|css|js|mjs|cjs|ts|tsx|jsx|json|md|txt|py|sql|csv|tsv|svg|xml|ya?ml|toml|sh|ps1|bat|cmd|go|rs|java|rb|php|c|h|cpp|cs|kt|swift|vue|svelte|ini|env|gitignore)$/i;
const BINARY_EXT = /\.(png|jpe?g|gif|webp|ico|bmp|avif|tiff?|mp4|webm|mov|mp3|wav|ogg|m4a|pdf|zip|gz|tgz|tar|7z|rar|exe|dll|so|dylib|woff2?|ttf|otf|eot|class|jar|apk|aab|sqlite|db|bin|wasm)$/i;
const DEFAULT_IGNORE_TOP = new Set(['CLAUDE.md', 'AGENTS.md', 'GEMINI.md', '.crucible-mcp.json', '.crucible', '_git']);
const SKIP_DIRS = new Set(['node_modules', '.git']);

const splitLines = (t) => String(t ?? '').replace(/\r\n/g, '\n').split('\n');

function forbiddenPath(msg = 'Caminho inválido.') {
  const err = new Error(msg);
  err.status = 403;
  return err;
}

function validateRelPath(relPath) {
  if (typeof relPath !== 'string' || !relPath.trim()) throw forbiddenPath('Informe o caminho do arquivo.');
  if (relPath.includes('\0') || relPath.includes('\\') || relPath.startsWith('/')) {
    throw forbiddenPath('Caminho de arquivo inválido.');
  }
  const segs = relPath.split('/');
  if (segs.some((s) => !s || s === '.' || s === '..')) {
    throw forbiddenPath('Acesso fora do workspace bloqueado.');
  }
  return segs.join('/');
}

function safeResolveInside(rootDir, relPath) {
  const cleanRel = validateRelPath(relPath);
  const absRoot = path.resolve(rootDir);
  const rootExists = fs.existsSync(absRoot);
  const rootReal = rootExists ? fs.realpathSync(absRoot) : absRoot;
  const candidate = path.resolve(rootReal, ...cleanRel.split('/'));
  if (candidate !== rootReal && !candidate.startsWith(rootReal + path.sep)) {
    throw forbiddenPath('Acesso fora do workspace bloqueado.');
  }
  if (rootExists) {
    try {
      const lst = fs.lstatSync(candidate);
      if (lst.isSymbolicLink() || lst.isFile()) {
        const real = fs.realpathSync(candidate);
        if (!real.startsWith(rootReal + path.sep)) {
          throw forbiddenPath('Link simbólico fora do workspace bloqueado.');
        }
      }
    } catch (e) {
      if (e.status === 403) throw e;
      if (e.code !== 'ENOENT') throw e;
    }
  }
  return { rel: cleanRel, fullPath: candidate };
}

function myersDiff(a, b) {
  const n0 = a.length;
  const m0 = b.length;
  let prefix = 0;
  while (prefix < n0 && prefix < m0 && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n0 - prefix && suffix < m0 - prefix && a[n0 - 1 - suffix] === b[m0 - 1 - suffix]) suffix++;

  const outPrefix = [];
  for (let i = 0; i < prefix; i++) outPrefix.push({ op: ' ', line: a[i] });
  const outSuffix = [];
  for (let i = n0 - suffix; i < n0; i++) outSuffix.push({ op: ' ', line: a[i] });

  const midA = a.slice(prefix, n0 - suffix);
  const midB = b.slice(prefix, m0 - suffix);
  const n = midA.length;
  const m = midB.length;
  if (n === 0 && m === 0) return outPrefix.concat(outSuffix);

  const fallback = () => [
    ...outPrefix,
    ...midA.map((line) => ({ op: '-', line })),
    ...midB.map((line) => ({ op: '+', line })),
    ...outSuffix,
  ];

  const max = n + m;
  if (max > 6000) return fallback();

  const off = max;
  const v = new Int32Array(2 * max + 2);
  const trace = [];
  const dCap = Math.min(max, 2500);
  for (let d = 0; d <= dCap; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && midA[x] === midB[y]) { x++; y++; }
      v[off + k] = x;
      if (x >= n && y >= m) {
        const midOut = [];
        for (let dd = d; dd > 0 || x > 0 || y > 0; dd--) {
          const vv = trace[dd];
          const kk = x - y;
          const prevK = kk === -dd || (kk !== dd && vv[off + kk - 1] < vv[off + kk + 1]) ? kk + 1 : kk - 1;
          const px = dd > 0 ? vv[off + prevK] : 0;
          const py = px - prevK;
          while (x > px && y > py) { midOut.push({ op: ' ', line: midA[x - 1] }); x--; y--; }
          if (dd > 0) {
            if (x === px) midOut.push({ op: '+', line: midB[y - 1] });
            else midOut.push({ op: '-', line: midA[x - 1] });
            x = px;
            y = py;
          }
          if (dd <= 0) break;
        }
        return outPrefix.concat(midOut.reverse(), outSuffix);
      }
    }
  }
  return fallback();
}

function buildHunks(ops, contextLines = 3) {
  const ctx = Math.max(0, Number(contextLines) || 0);
  const tagged = [];
  let lnA = 1;
  let lnB = 1;
  for (const op of ops) {
    if (op.op === ' ') {
      tagged.push({ type: 'ctx', lnA, lnB, text: op.line });
      lnA++;
      lnB++;
    } else if (op.op === '-') {
      tagged.push({ type: 'del', lnA, lnB: null, text: op.line });
      lnA++;
    } else {
      tagged.push({ type: 'add', lnA: null, lnB, text: op.line });
      lnB++;
    }
  }

  const changedIndices = [];
  for (let i = 0; i < tagged.length; i++) {
    if (tagged[i].type !== 'ctx') changedIndices.push(i);
  }
  if (!changedIndices.length) return [];

  const ranges = [];
  for (const idx of changedIndices) {
    const start = Math.max(0, idx - ctx);
    const end = Math.min(tagged.length - 1, idx + ctx);
    if (!ranges.length || start > ranges[ranges.length - 1].end + 1) {
      ranges.push({ start, end });
    } else {
      ranges[ranges.length - 1].end = Math.max(ranges[ranges.length - 1].end, end);
    }
  }

  return ranges.map(({ start, end }) => {
    const lines = tagged.slice(start, end + 1);
    const firstA = lines.find((l) => l.lnA != null)?.lnA;
    const firstB = lines.find((l) => l.lnB != null)?.lnB;
    const prevA = tagged.slice(0, start).reverse().find((l) => l.lnA != null)?.lnA ?? 0;
    const prevB = tagged.slice(0, start).reverse().find((l) => l.lnB != null)?.lnB ?? 0;
    const countA = lines.filter((l) => l.type !== 'add').length;
    const countB = lines.filter((l) => l.type !== 'del').length;
    return {
      startA: firstA ?? (countA === 0 ? prevA : prevA + 1),
      startB: firstB ?? (countB === 0 ? prevB : prevB + 1),
      countA,
      countB,
      lines,
    };
  });
}

function walkWorkspaceFiles(rootDir, { fixturesSet = new Set(), ignoreTop = DEFAULT_IGNORE_TOP } = {}) {
  const out = new Map();
  if (!rootDir || !fs.existsSync(rootDir)) return out;
  const rootReal = fs.realpathSync(rootDir);
  const walk = (d, rel) => {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (SKIP_DIRS.has(e.name)) continue;
      if (rel === '' && ignoreTop.has(e.name)) continue;
      const full = path.join(d, e.name);
      const r = rel + e.name;
      if (e.isSymbolicLink()) {
        try {
          const target = fs.realpathSync(full);
          if (!target.startsWith(rootReal + path.sep)) continue;
        } catch { continue; }
      }
      if (e.isDirectory()) {
        walk(full, r + '/');
        continue;
      }
      if (!e.isFile() && !e.isSymbolicLink()) continue;
      if (fixturesSet.has(r)) continue;
      try {
        const st = fs.statSync(full);
        if (st.isFile()) out.set(r, { fullPath: full, size: st.size });
      } catch {}
    }
  };
  walk(rootReal, '');
  return out;
}

function isBinaryBuffer(rel, buf) {
  if (!buf || buf.length === 0) return false;
  if (BINARY_EXT.test(rel)) return true;
  if (TEXT_EXT.test(rel)) return false;
  const sampleLen = Math.min(buf.length, 4096);
  for (let i = 0; i < sampleLen; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function readSafeFileInfo(dir, rel) {
  const { fullPath } = safeResolveInside(dir, rel);
  try {
    const st = fs.statSync(fullPath);
    if (!st.isFile()) return null;
    return { fullPath, size: st.size };
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

function diffRunInstances(dirA, dirB, opts = {}) {
  const fixturesSet = opts.fixturesSet instanceof Set ? opts.fixturesSet : new Set(opts.fixturesSet || []);
  const ignoreTop = opts.ignoreTop instanceof Set ? opts.ignoreTop : DEFAULT_IGNORE_TOP;
  const contextLines = opts.contextLines ?? 3;
  const onlyChanged = !!opts.onlyChanged;

  if (opts.file) {
    const rel = validateRelPath(opts.file);
    const infoA = readSafeFileInfo(dirA, rel);
    const infoB = readSafeFileInfo(dirB, rel);
    if (!infoA && !infoB) {
      return { path: rel, status: 'missing', added: 0, removed: 0, binary: false, tooLarge: false, hunks: [] };
    }
    const sizeA = infoA?.size ?? 0;
    const sizeB = infoB?.size ?? 0;
    const status = infoA && infoB ? 'changed' : (infoA ? 'only_a' : 'only_b');
    if (sizeA > DIFF_MAX_BYTES || sizeB > DIFF_MAX_BYTES) {
      return { path: rel, status, added: 0, removed: 0, binary: false, tooLarge: true, hunks: [] };
    }
    const bufA = infoA ? fs.readFileSync(infoA.fullPath) : null;
    const bufB = infoB ? fs.readFileSync(infoB.fullPath) : null;
    if ((bufA && isBinaryBuffer(rel, bufA)) || (bufB && isBinaryBuffer(rel, bufB))) {
      return { path: rel, status, added: 0, removed: 0, binary: true, tooLarge: false, hunks: [] };
    }
    if (bufA && bufB && bufA.equals(bufB)) {
      return { path: rel, status: 'same', added: 0, removed: 0, binary: false, tooLarge: false, hunks: [] };
    }
    const linesA = bufA ? (bufA.length === 0 ? [] : splitLines(bufA.toString('utf8'))) : [];
    const linesB = bufB ? (bufB.length === 0 ? [] : splitLines(bufB.toString('utf8'))) : [];
    const ops = myersDiff(linesA, linesB);
    let added = 0;
    let removed = 0;
    for (const op of ops) {
      if (op.op === '+') added++;
      else if (op.op === '-') removed++;
    }
    const hunks = buildHunks(ops, contextLines);
    return {
      path: rel,
      status: infoA && infoB ? (added === 0 && removed === 0 ? 'same' : 'changed') : status,
      added,
      removed,
      binary: false,
      tooLarge: false,
      hunks,
    };
  }

  const mapA = walkWorkspaceFiles(dirA, { fixturesSet, ignoreTop });
  const mapB = walkWorkspaceFiles(dirB, { fixturesSet, ignoreTop });
  const allPaths = [...new Set([...mapA.keys(), ...mapB.keys()])].sort((a, b) => a.localeCompare(b));

  const files = [];
  const summary = { changed: 0, onlyA: 0, onlyB: 0, same: 0, totalAdded: 0, totalRemoved: 0 };

  for (const rel of allPaths) {
    const infoA = mapA.get(rel) || null;
    const infoB = mapB.get(rel) || null;
    const sizeA = infoA?.size ?? 0;
    const sizeB = infoB?.size ?? 0;
    const tooLarge = sizeA > DIFF_MAX_BYTES || sizeB > DIFF_MAX_BYTES;

    let status = infoA && infoB ? 'changed' : (infoA ? 'only_a' : 'only_b');
    let added = 0;
    let removed = 0;
    let binary = false;

    if (tooLarge) {
      if (BINARY_EXT.test(rel)) binary = true;
    } else {
      const bufA = infoA ? fs.readFileSync(infoA.fullPath) : null;
      const bufB = infoB ? fs.readFileSync(infoB.fullPath) : null;
      binary = (bufA ? isBinaryBuffer(rel, bufA) : false) || (bufB ? isBinaryBuffer(rel, bufB) : false);
      if (bufA && bufB && bufA.equals(bufB)) {
        status = 'same';
      } else if (!binary) {
        const linesA = bufA ? (bufA.length === 0 ? [] : splitLines(bufA.toString('utf8'))) : [];
        const linesB = bufB ? (bufB.length === 0 ? [] : splitLines(bufB.toString('utf8'))) : [];
        if (infoA && !infoB) {
          removed = linesA.length;
        } else if (!infoA && infoB) {
          added = linesB.length;
        } else {
          const ops = myersDiff(linesA, linesB);
          for (const op of ops) {
            if (op.op === '+') added++;
            else if (op.op === '-') removed++;
          }
          if (added === 0 && removed === 0) status = 'same';
        }
      }
    }

    if (status === 'same') summary.same++;
    else if (status === 'only_a') summary.onlyA++;
    else if (status === 'only_b') summary.onlyB++;
    else summary.changed++;
    summary.totalAdded += added;
    summary.totalRemoved += removed;

    if (!onlyChanged || status !== 'same') {
      files.push({ path: rel, status, added, removed, sizeA, sizeB, binary, tooLarge });
    }
  }

  return { files, summary };
}

module.exports = {
  DIFF_MAX_BYTES,
  TEXT_EXT,
  splitLines,
  myersDiff,
  buildHunks,
  diffRunInstances,
  validateRelPath,
  safeResolveInside,
};
