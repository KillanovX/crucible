// Motor de transcrição local via whisper.cpp (sem dependências externas).
// Gerencia o binário whisper-cli, download sob demanda de modelos GGML e transcrição de WAV 16 kHz mono.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const IS_WIN = process.platform === 'win32';
const IS_LINUX = process.platform === 'linux';
const IS_MAC = process.platform === 'darwin';

const FALLBACK_RELEASE_TAG = 'b5907';
const RELEASES_API = 'https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=12';
const HF_MODEL_BASE = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main';

const MAX_WAV_BYTES = 25 * 1024 * 1024; // 25 MB (~13 min de WAV 16kHz 16-bit mono)
const TRANSCRIBE_TIMEOUT_MS = 120 * 1000;

const MODELS = [
  {
    id: 'tiny',
    name: 'Tiny',
    file: 'ggml-tiny.bin',
    sizeBytes: 77_700_000,
    note: 'Mais rápido em CPU, menor precisão',
  },
  {
    id: 'base',
    name: 'Base',
    file: 'ggml-base.bin',
    sizeBytes: 147_960_000,
    note: 'Rápido e leve para frases curtas',
  },
  {
    id: 'small',
    name: 'Small',
    file: 'ggml-small.bin',
    sizeBytes: 487_600_000,
    note: 'Equilíbrio recomendado para português',
  },
  {
    id: 'large-v3-turbo-q5_0',
    name: 'Large v3 Turbo (Q5)',
    file: 'ggml-large-v3-turbo-q5_0.bin',
    sizeBytes: 574_040_000,
    note: 'Maior precisão em português e termos técnicos',
  },
];

const MODEL_MAP = new Map(MODELS.map((m) => [m.id, m]));
const LANGUAGES = [
  { id: 'pt', label: 'Português' },
  { id: 'auto', label: 'Detectar automaticamente' },
  { id: 'en', label: 'Inglês' },
  { id: 'es', label: 'Espanhol' },
];
const VALID_LANGS = new Set(LANGUAGES.map((l) => l.id));

function platformAssetCandidates() {
  if (IS_WIN) {
    if (process.arch === 'arm64') return ['whisper-bin-win-cpu-arm64.zip'];
    if (process.arch === 'ia32') return ['whisper-bin-Win32.zip', 'whisper-blas-bin-Win32.zip'];
    return ['whisper-bin-x64.zip', 'whisper-blas-bin-x64.zip'];
  }
  if (IS_LINUX) {
    if (process.arch === 'arm64') return ['whisper-bin-ubuntu-arm64.tar.gz'];
    if (process.arch === 'x64') return ['whisper-bin-ubuntu-x64.tar.gz'];
  }
  return [];
}

function isAutoRuntimeSupported() {
  return platformAssetCandidates().length > 0;
}

function dirSizeBytes(dir) {
  let total = 0;
  if (!dir || !fs.existsSync(dir)) return 0;
  try {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) total += dirSizeBytes(p);
      else if (ent.isFile()) {
        try { total += fs.statSync(p).size; } catch {}
      }
    }
  } catch {}
  return total;
}

function findExecutableInDir(baseDir, maxDepth = 3) {
  if (!baseDir || !fs.existsSync(baseDir)) return null;
  const names = IS_WIN
    ? ['whisper-cli.exe', 'main.exe']
    : ['whisper-cli', 'whisper-cpp', 'main'];
  const queue = [{ dir: baseDir, depth: 0 }];
  while (queue.length) {
    const { dir, depth } = queue.shift();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const name of names) {
      const hit = entries.find((e) => e.isFile() && (IS_WIN ? e.name.toLowerCase() === name : e.name === name));
      if (hit) return path.join(dir, hit.name);
    }
    if (depth < maxDepth) {
      for (const e of entries) {
        if (e.isDirectory()) queue.push({ dir: path.join(dir, e.name), depth: depth + 1 });
      }
    }
  }
  return null;
}

function findInSystemPath() {
  const candidates = IS_WIN ? ['whisper-cli.exe', 'whisper-cpp.exe'] : ['whisper-cli', 'whisper-cpp'];
  const dirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
  if (IS_MAC) {
    for (const extra of ['/opt/homebrew/bin', '/usr/local/bin']) {
      if (!dirs.includes(extra)) dirs.push(extra);
    }
  }
  for (const dir of dirs) {
    for (const name of candidates) {
      const full = path.join(dir, name);
      try {
        const st = fs.statSync(full);
        if (st.isFile()) return full;
      } catch {}
    }
  }
  return null;
}

function validateWavBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 44) return 'Áudio vazio ou muito curto.';
  if (buf.length > MAX_WAV_BYTES) return 'Áudio excede o limite máximo de 25 MB.';
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    return 'Formato de áudio inválido (esperado WAV PCM).';
  }
  return null;
}

function cleanTranscriptText(raw) {
  if (!raw) return '';
  return String(raw)
    .replace(/^\uFEFF/, '')
    .replace(/\[(?:BLANK_AUDIO|SILENCE|MUSIC|APPLAUSE|LAUGHTER|INAUDIBLE)\]/gi, ' ')
    .replace(/\((?:música|silêncio|ruído|music|silence|applause|laughter)\)/gi, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function extractArchive(archivePath, destDir) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(destDir, { recursive: true });
    let cmd, args;
    if (IS_WIN) {
      const winTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
      cmd = winTar;
      args = ['-xf', archivePath, '-C', destDir];
    } else if (archivePath.endsWith('.tar.gz') || archivePath.endsWith('.tgz')) {
      cmd = 'tar';
      args = ['-xzf', archivePath, '-C', destDir];
    } else {
      cmd = 'unzip';
      args = ['-oq', archivePath, '-d', destDir];
    }
    const child = spawn(cmd, args, { windowsHide: true });
    let errOut = '';
    child.stderr?.on('data', (c) => { errOut += c; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(errOut.trim() || `Falha ao extrair arquivo (código ${code}).`));
    });
  });
}

async function resolveRuntimeDownloadAsset(signal) {
  const wanted = platformAssetCandidates();
  if (!wanted.length) {
    throw new Error(IS_MAC
      ? 'Instalação automática indisponível no macOS. Instale com "brew install whisper-cpp" ou informe o caminho do whisper-cli.'
      : `Plataforma ${process.platform}/${process.arch} sem binário pré-compilado automático. Informe o caminho do whisper-cli.`);
  }
  try {
    const res = await fetch(RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Crucible' },
      signal,
    });
    if (res.ok) {
      const releases = await res.json();
      if (Array.isArray(releases)) {
        for (const rel of releases) {
          const assets = Array.isArray(rel?.assets) ? rel.assets : [];
          for (const name of wanted) {
            const hit = assets.find((a) => a && a.name === name && a.browser_download_url);
            if (hit) {
              return {
                tag: rel.tag_name || FALLBACK_RELEASE_TAG,
                name: hit.name,
                url: hit.browser_download_url,
                size: Number(hit.size) || 0,
              };
            }
          }
        }
      }
    }
  } catch (e) {
    if (signal?.aborted) throw e;
  }
  const fallbackName = wanted[0];
  return {
    tag: FALLBACK_RELEASE_TAG,
    name: fallbackName,
    url: `https://github.com/ggml-org/whisper.cpp/releases/download/${FALLBACK_RELEASE_TAG}/${fallbackName}`,
    size: 0,
  };
}

async function downloadFileWithProgress(url, destPath, { signal, onProgress, expectedSize = 0 } = {}) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const partPath = `${destPath}.part`;
  try { fs.rmSync(partPath, { force: true }); } catch {}

  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': 'Crucible' },
    signal,
  });
  if (!res.ok || !res.body) {
    throw new Error(`Falha ao baixar (${res.status} ${res.statusText || ''}).`.trim());
  }
  const headerTotal = Number(res.headers.get('content-length')) || 0;
  const total = headerTotal || expectedSize || 0;
  let downloaded = 0;
  let lastEmit = 0;

  const out = fs.createWriteStream(partPath);
  const reader = res.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (signal?.aborted) throw new Error('Download cancelado.');
      const chunk = Buffer.from(value);
      downloaded += chunk.length;
      if (!out.write(chunk)) {
        await new Promise((r) => out.once('drain', r));
      }
      const now = Date.now();
      if (onProgress && (now - lastEmit >= 120 || (total > 0 && downloaded >= total))) {
        lastEmit = now;
        onProgress({ downloaded, total });
      }
    }
    await new Promise((resolve, reject) => {
      out.once('error', reject);
      out.end(resolve);
    });
    if (fs.existsSync(destPath)) {
      try { fs.rmSync(destPath, { force: true }); } catch {}
    }
    fs.renameSync(partPath, destPath);
    if (onProgress) onProgress({ downloaded, total: total || downloaded });
  } catch (err) {
    try { reader.cancel().catch(() => {}); } catch {}
    try { out.destroy(); } catch {}
    try { fs.rmSync(partPath, { force: true }); } catch {}
    throw err;
  }
}

function createWhisperService({ dataDir, store, onStatusChange }) {
  const whisperDir = path.join(path.resolve(dataDir), 'whisper');
  const binDir = path.join(whisperDir, 'bin');
  const modelsDir = path.join(whisperDir, 'models');

  let activeJob = null; // { abort, phase, target, downloaded, total, pct, error }
  let transcribing = false;
  let activeChild = null;

  function getConfig() {
    const model = String(store?.getSetting?.('voice.model', 'small') || 'small');
    const language = String(store?.getSetting?.('voice.language', 'pt') || 'pt');
    const binaryPath = String(store?.getSetting?.('voice.binaryPath', '') || '').trim();
    return {
      model: MODEL_MAP.has(model) ? model : 'small',
      language: VALID_LANGS.has(language) ? language : 'pt',
      binaryPath,
    };
  }

  function resolveBinary() {
    const envBin = String(process.env.CRUCIBLE_WHISPER_BIN || '').trim();
    if (envBin && fs.existsSync(envBin)) {
      return { installed: true, path: envBin, source: 'env' };
    }
    const cfg = getConfig();
    if (cfg.binaryPath && fs.existsSync(cfg.binaryPath)) {
      return { installed: true, path: cfg.binaryPath, source: 'custom' };
    }
    const managed = findExecutableInDir(binDir);
    if (managed) {
      let version = null;
      try {
        const meta = JSON.parse(fs.readFileSync(path.join(binDir, 'runtime.json'), 'utf8'));
        version = meta?.tag || null;
      } catch {}
      return { installed: true, path: managed, source: 'managed', version };
    }
    const sys = findInSystemPath();
    if (sys) {
      return { installed: true, path: sys, source: 'system' };
    }
    return { installed: false, path: null, source: null, version: null };
  }

  function modelPathFor(id) {
    const spec = MODEL_MAP.get(id);
    if (!spec) return null;
    return path.join(modelsDir, spec.file);
  }

  function listModels() {
    return MODELS.map((m) => {
      const p = path.join(modelsDir, m.file);
      let installed = false;
      let actualBytes = 0;
      try {
        const st = fs.statSync(p);
        if (st.isFile() && st.size > 0) {
          installed = true;
          actualBytes = st.size;
        }
      } catch {}
      return {
        id: m.id,
        name: m.name,
        file: m.file,
        sizeBytes: actualBytes || m.sizeBytes,
        expectedBytes: m.sizeBytes,
        note: m.note,
        installed,
      };
    });
  }

  function getStatus() {
    const cfg = getConfig();
    const binary = resolveBinary();
    const models = listModels();
    const activeModelInfo = models.find((m) => m.id === cfg.model) || models[0];
    const ready = !!(binary.installed && activeModelInfo?.installed);
    return {
      ready,
      transcribing,
      supportedAutoInstall: isAutoRuntimeSupported(),
      platform: process.platform,
      arch: process.arch,
      binary: {
        installed: binary.installed,
        path: binary.path,
        source: binary.source,
        version: binary.version || null,
        customPath: cfg.binaryPath,
      },
      activeModel: cfg.model,
      language: cfg.language,
      languages: LANGUAGES,
      models,
      diskBytes: dirSizeBytes(whisperDir),
      job: activeJob
        ? {
            phase: activeJob.phase,
            target: activeJob.target,
            downloaded: activeJob.downloaded,
            total: activeJob.total,
            pct: activeJob.pct,
            error: activeJob.error || null,
          }
        : null,
    };
  }

  function emitStatus() {
    if (typeof onStatusChange === 'function') {
      try { onStatusChange(getStatus()); } catch {}
    }
  }

  function updateConfig(patch = {}) {
    const next = {};
    if (patch.model !== undefined) {
      const m = String(patch.model || '').trim();
      if (!MODEL_MAP.has(m)) throw new Error('Modelo Whisper inválido.');
      next['voice.model'] = m;
    }
    if (patch.language !== undefined) {
      const l = String(patch.language || '').trim();
      if (!VALID_LANGS.has(l)) throw new Error('Idioma inválido.');
      next['voice.language'] = l;
    }
    if (patch.binaryPath !== undefined) {
      const bp = String(patch.binaryPath || '').trim();
      if (bp && !fs.existsSync(bp)) throw new Error('Arquivo whisper-cli não encontrado no caminho informado.');
      next['voice.binaryPath'] = bp;
    }
    if (Object.keys(next).length) store?.patchSettings?.(next);
    const st = getStatus();
    emitStatus();
    return st;
  }

  function deleteModel(modelId) {
    if (activeJob && activeJob.target === modelId) {
      throw new Error('Cancele o download em andamento antes de remover este modelo.');
    }
    const spec = MODEL_MAP.get(String(modelId || ''));
    if (!spec) throw new Error('Modelo Whisper desconhecido.');
    const target = path.join(modelsDir, spec.file);
    try { fs.rmSync(target, { force: true }); } catch {}
    try { fs.rmSync(`${target}.part`, { force: true }); } catch {}
    const st = getStatus();
    emitStatus();
    return st;
  }

  function cancelSetup() {
    if (!activeJob) return { ok: true, cancelled: false, status: getStatus() };
    try { activeJob.abort.abort(); } catch {}
    return { ok: true, cancelled: true, status: getStatus() };
  }

  async function installRuntime(abort) {
    const asset = await resolveRuntimeDownloadAsset(abort.signal);
    activeJob.phase = 'downloading_bin';
    activeJob.target = asset.name;
    activeJob.downloaded = 0;
    activeJob.total = asset.size || 0;
    activeJob.pct = 0;
    emitStatus();

    const tmpArchive = path.join(whisperDir, asset.name);
    try {
      await downloadFileWithProgress(asset.url, tmpArchive, {
        signal: abort.signal,
        expectedSize: asset.size,
        onProgress: ({ downloaded, total }) => {
          if (!activeJob) return;
          activeJob.downloaded = downloaded;
          activeJob.total = total;
          activeJob.pct = total > 0 ? Math.min(100, Math.round((downloaded / total) * 100)) : 0;
          emitStatus();
        },
      });

      activeJob.phase = 'extracting_bin';
      activeJob.pct = 100;
      emitStatus();

      const staging = path.join(whisperDir, `bin-stage-${Date.now()}`);
      try {
        await extractArchive(tmpArchive, staging);
        const found = findExecutableInDir(staging);
        if (!found) throw new Error('Binário whisper-cli não encontrado dentro do pacote baixado.');
        if (!IS_WIN) {
          try { fs.chmodSync(found, 0o755); } catch {}
        }
        fs.writeFileSync(path.join(staging, 'runtime.json'), JSON.stringify({
          tag: asset.tag,
          asset: asset.name,
          installedAt: new Date().toISOString(),
        }, null, 2));
        fs.rmSync(binDir, { recursive: true, force: true });
        fs.renameSync(staging, binDir);
      } catch (err) {
        try { fs.rmSync(staging, { recursive: true, force: true }); } catch {}
        throw err;
      }
    } finally {
      try { fs.rmSync(tmpArchive, { force: true }); } catch {}
      try { fs.rmSync(`${tmpArchive}.part`, { force: true }); } catch {}
    }
  }

  async function downloadModel(modelId, abort) {
    const spec = MODEL_MAP.get(modelId);
    if (!spec) throw new Error('Modelo Whisper inválido.');
    const dest = path.join(modelsDir, spec.file);
    activeJob.phase = 'downloading_model';
    activeJob.target = spec.id;
    activeJob.downloaded = 0;
    activeJob.total = spec.sizeBytes;
    activeJob.pct = 0;
    emitStatus();

    await downloadFileWithProgress(`${HF_MODEL_BASE}/${spec.file}`, dest, {
      signal: abort.signal,
      expectedSize: spec.sizeBytes,
      onProgress: ({ downloaded, total }) => {
        if (!activeJob) return;
        activeJob.downloaded = downloaded;
        activeJob.total = total;
        activeJob.pct = total > 0 ? Math.min(100, Math.round((downloaded / total) * 100)) : 0;
        emitStatus();
      },
    });
  }

  function startSetup({ modelId, includeRuntime = true } = {}) {
    if (activeJob) {
      return { ok: true, alreadyRunning: true, status: getStatus() };
    }
    const cfg = getConfig();
    const targetModel = modelId ? String(modelId) : cfg.model;
    if (!MODEL_MAP.has(targetModel)) throw new Error('Modelo Whisper inválido.');

    const abort = new AbortController();
    activeJob = {
      abort,
      phase: 'starting',
      target: targetModel,
      downloaded: 0,
      total: 0,
      pct: 0,
      error: null,
    };
    emitStatus();

    (async () => {
      try {
        fs.mkdirSync(whisperDir, { recursive: true });
        const bin = resolveBinary();
        if (includeRuntime && !bin.installed) {
          await installRuntime(abort);
        }
        const mPath = modelPathFor(targetModel);
        const hasModel = mPath && fs.existsSync(mPath) && fs.statSync(mPath).size > 0;
        if (!hasModel) {
          await downloadModel(targetModel, abort);
        }
        store?.patchSettings?.({ 'voice.model': targetModel });
        activeJob = null;
        emitStatus();
      } catch (err) {
        const cancelled = abort.signal.aborted;
        activeJob = cancelled
          ? null
          : {
              abort,
              phase: 'error',
              target: targetModel,
              downloaded: activeJob?.downloaded || 0,
              total: activeJob?.total || 0,
              pct: activeJob?.pct || 0,
              error: err?.message || String(err),
            };
        emitStatus();
        if (!cancelled) {
          // Limpa o estado de erro após 15 s para não travar novas tentativas, mantendo o status limpo.
          setTimeout(() => {
            if (activeJob?.phase === 'error') {
              activeJob = null;
              emitStatus();
            }
          }, 15000).unref?.();
        }
      }
    })();

    return { ok: true, started: true, status: getStatus() };
  }

  async function transcribe({ wavBuffer, modelId, language }) {
    if (transcribing) {
      throw Object.assign(new Error('Já existe uma transcrição em andamento. Aguarde concluir.'), { statusCode: 409 });
    }
    const wavErr = validateWavBuffer(wavBuffer);
    if (wavErr) throw Object.assign(new Error(wavErr), { statusCode: 400 });

    const cfg = getConfig();
    const chosenModel = modelId && MODEL_MAP.has(String(modelId)) ? String(modelId) : cfg.model;
    const chosenLang = language && VALID_LANGS.has(String(language)) ? String(language) : cfg.language;

    const bin = resolveBinary();
    if (!bin.installed || !bin.path) {
      throw Object.assign(new Error('Whisper local não instalado. Instale em Configurações > Ditado por voz.'), { statusCode: 412 });
    }
    const mPath = modelPathFor(chosenModel);
    if (!mPath || !fs.existsSync(mPath)) {
      throw Object.assign(new Error(`Modelo "${chosenModel}" não baixado. Baixe em Configurações > Ditado por voz.`), { statusCode: 412 });
    }

    transcribing = true;
    emitStatus();

    const tmpPrefix = path.join(os.tmpdir(), `crucible-voice-${crypto.randomBytes(6).toString('hex')}`);
    const wavPath = `${tmpPrefix}.wav`;
    const outPrefix = `${tmpPrefix}-out`;
    const txtPath = `${outPrefix}.txt`;
    const t0 = Date.now();

    try {
      fs.writeFileSync(wavPath, wavBuffer);
      const threads = Math.max(1, Math.min(8, (os.cpus()?.length || 4) - 1));
      const args = [
        '-m', mPath,
        '-f', wavPath,
        '-l', chosenLang,
        '-t', String(threads),
        '-nt',
        '-np',
        '-otxt',
        '-of', outPrefix,
      ];

      const binFolder = path.dirname(bin.path);
      const env = { ...process.env };
      if (IS_WIN) {
        env.PATH = `${binFolder};${env.PATH || ''}`;
      } else if (IS_LINUX) {
        const libCandidates = [binFolder, path.join(binFolder, '..', 'lib'), path.join(binFolder, 'lib')].filter((d) => fs.existsSync(d));
        env.LD_LIBRARY_PATH = [...libCandidates, env.LD_LIBRARY_PATH || ''].filter(Boolean).join(':');
      }

      const isWinBatch = IS_WIN && /\.(cmd|bat)$/i.test(bin.path);
      const { stdout, stderr, code } = await new Promise((resolve, reject) => {
        const child = isWinBatch
          ? spawn(
              process.env.ComSpec || 'cmd.exe',
              ['/d', '/s', '/c', `"${[bin.path, ...args].map((a) => `"${String(a).replace(/"/g, '""')}"`).join(' ')}"`],
              { cwd: binFolder, env, windowsHide: true, windowsVerbatimArguments: true },
            )
          : spawn(bin.path, args, {
              cwd: binFolder,
              env,
              windowsHide: true,
            });
        activeChild = child;
        let out = '';
        let err = '';
        let timedOut = false;
        const timer = setTimeout(() => {
          timedOut = true;
          try { child.kill(); } catch {}
        }, TRANSCRIBE_TIMEOUT_MS);

        child.stdout?.on('data', (c) => { out += c.toString('utf8'); });
        child.stderr?.on('data', (c) => { err += c.toString('utf8'); });
        child.on('error', (e) => {
          clearTimeout(timer);
          activeChild = null;
          reject(new Error(`Falha ao executar whisper-cli: ${e.message}`));
        });
        child.on('close', (exitCode) => {
          clearTimeout(timer);
          activeChild = null;
          if (timedOut) reject(new Error('Transcrição excedeu o tempo limite de 2 minutos.'));
          else resolve({ stdout: out, stderr: err, code: exitCode });
        });
      });

      if (code !== 0) {
        const detail = String(stderr || stdout || '').trim().split('\n').slice(-3).join(' ').slice(0, 220);
        throw new Error(detail ? `whisper-cli falhou: ${detail}` : `whisper-cli encerrou com código ${code}.`);
      }

      let rawText = '';
      if (fs.existsSync(txtPath)) {
        rawText = fs.readFileSync(txtPath, 'utf8');
      } else {
        rawText = stdout;
      }

      const text = cleanTranscriptText(rawText);
      return {
        ok: true,
        text,
        model: chosenModel,
        language: chosenLang,
        durationMs: Date.now() - t0,
      };
    } finally {
      transcribing = false;
      try { fs.rmSync(wavPath, { force: true }); } catch {}
      try { fs.rmSync(txtPath, { force: true }); } catch {}
      emitStatus();
    }
  }

  function close() {
    try { activeJob?.abort?.abort(); } catch {}
    try { activeChild?.kill(); } catch {}
  }

  return {
    whisperDir,
    getStatus,
    updateConfig,
    startSetup,
    cancelSetup,
    deleteModel,
    transcribe,
    close,
  };
}

module.exports = {
  MODELS,
  LANGUAGES,
  MAX_WAV_BYTES,
  validateWavBuffer,
  cleanTranscriptText,
  createWhisperService,
};
