// FT-31: Ditado por voz local (Whisper / whisper.cpp) — status, config, transcrição WAV, limpeza, CSRF e remoção de modelos.
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { makeCopy, startServer, stopServer, cleanup, request, origin, checker } = require('./_helper');

function makeSilentWav16k(seconds = 0.5) {
  const sampleRate = 16000;
  const numSamples = Math.floor(sampleRate * seconds);
  const dataBytes = numSamples * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);
  return buf;
}

function makeFakeWhisperCli(dir) {
  const jsFile = path.join(dir, 'fake-whisper.js');
  const script = `
const fs = require('fs');
const args = process.argv.slice(2);
const getArg = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : null; };
const model = getArg('-m');
const wav = getArg('-f');
const lang = getArg('-l');
const outPrefix = getArg('-of');
if (!model || !fs.existsSync(model)) { console.error('model missing'); process.exit(2); }
if (!wav || !fs.existsSync(wav)) { console.error('wav missing'); process.exit(3); }
const txt = ' [BLANK_AUDIO] Crie uma API REST em Node para tarefas (' + lang + ').\\n';
if (outPrefix) fs.writeFileSync(outPrefix + '.txt', '\\uFEFF' + txt, 'utf8');
else process.stdout.write(txt);
`;
  fs.writeFileSync(jsFile, script, 'utf8');
  if (process.platform === 'win32') {
    const cmd = path.join(dir, 'whisper-cli.cmd');
    fs.writeFileSync(cmd, `@echo off\r\n"${process.execPath}" "${jsFile}" %*\r\n`, 'utf8');
    return cmd;
  }
  const sh = path.join(dir, 'whisper-cli');
  fs.writeFileSync(sh, `#!/bin/sh\nexec "${process.execPath}" "${jsFile}" "$@"\n`, 'utf8');
  fs.chmodSync(sh, 0o755);
  return sh;
}

(async () => {
  const t = checker('FT-31 Ditado por voz local (Whisper)');
  const app = makeCopy();
  const shimDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-whisper-shim-'));
  const fakeBin = makeFakeWhisperCli(shimDir);
  let srv = null;

  try {
    // 1. Unit tests do encoder WAV e inserção de texto em public/voice.js
    const voiceSrc = fs.readFileSync(path.join(app, 'public', 'voice.js'), 'utf8');
    const sandbox = {
      window: {},
      document: { addEventListener() {} },
      btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
      Event: class Event { constructor(type) { this.type = type; } },
      Float32Array,
      Uint8Array,
      ArrayBuffer,
      DataView,
      Math,
    };
    vm.runInNewContext(voiceSrc, sandbox);
    const cv = sandbox.window.CrucibleVoice;
    const wavBytes = cv.encodeWav16k([new Float32Array(4800)], 48000);
    const wavNodeBuf = Buffer.from(wavBytes);
    t.ok('voice.js gera cabeçalho RIFF/WAVE 16kHz mono', wavNodeBuf.toString('ascii', 0, 4) === 'RIFF' && wavNodeBuf.toString('ascii', 8, 12) === 'WAVE' && wavNodeBuf.readUInt32LE(24) === 16000 && wavNodeBuf.readUInt16LE(22) === 1);
    const fakeTa = { value: 'Olá mundo', selectionStart: 3, selectionEnd: 3, focus() {}, setSelectionRange() {}, dispatchEvent() {} };
    cv.insertTextAtCursor(fakeTa, 'Crucible');
    t.ok('insertTextAtCursor insere com espaçamento correto', fakeTa.value === 'Olá Crucible mundo', fakeTa.value);

    // 2. Sobe servidor com CRUCIBLE_WHISPER_BIN apontando para o fake whisper-cli
    srv = await startServer(app, { CRUCIBLE_WHISPER_BIN: fakeBin });
    const hdr = () => ({ Origin: origin(), 'Content-Type': 'application/json' });

    const cfgRes = await request('GET', '/api/config');
    const cfg = JSON.parse(cfgRes.body);
    t.ok('/api/config expõe bloco voice', cfgRes.status === 200 && cfg.voice && cfg.voice.activeModel === 'small');

    const st0 = JSON.parse((await request('GET', '/api/voice/status')).body);
    t.ok('status inicial detecta binário mas ready=false sem modelo', st0.binary.installed === true && st0.ready === false);

    // 3. Configuração válida e inválida
    const badModel = await request('PATCH', '/api/voice/config', { headers: hdr(), body: JSON.stringify({ model: 'inexistente' }) });
    t.ok('rejeita modelo inválido com 400', badModel.status === 400);

    const badBin = await request('PATCH', '/api/voice/config', { headers: hdr(), body: JSON.stringify({ binaryPath: path.join(shimDir, 'nao-existe.exe') }) });
    t.ok('rejeita binaryPath inexistente com 400', badBin.status === 400);

    const okCfg = await request('PATCH', '/api/voice/config', { headers: hdr(), body: JSON.stringify({ model: 'base', language: 'en' }) });
    const okCfgJson = JSON.parse(okCfg.body);
    t.ok('atualiza model e language em /api/voice/config', okCfg.status === 200 && okCfgJson.status.activeModel === 'base' && okCfgJson.status.language === 'en');

    await request('PATCH', '/api/voice/config', { headers: hdr(), body: JSON.stringify({ model: 'small', language: 'pt' }) });

    // 4. CSRF e validações em /api/voice/transcribe
    const noOrigin = await request('POST', '/api/voice/transcribe', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ audioBase64: 'AA==' }) });
    t.ok('bloqueia /api/voice/transcribe sem Origin (403)', noOrigin.status === 403);

    const badCt = await request('POST', '/api/voice/transcribe', { headers: { Origin: origin(), 'Content-Type': 'audio/wav' }, body: 'RIFF' });
    t.ok('exige Content-Type application/json em /api/voice/transcribe (415)', badCt.status === 415);

    const badWav = await request('POST', '/api/voice/transcribe', { headers: hdr(), body: JSON.stringify({ audioBase64: Buffer.from('not-a-wav-file-at-all-123456789012345678901234567890').toString('base64') }) });
    t.ok('rejeita áudio que não é WAV válido (400)', badWav.status === 400);

    const wavB64 = makeSilentWav16k(0.4).toString('base64');
    const noModel = await request('POST', '/api/voice/transcribe', { headers: hdr(), body: JSON.stringify({ audioBase64: wavB64 }) });
    t.ok('retorna 412 quando modelo ainda não foi baixado', noModel.status === 412);

    // 5. Instala modelo fake em <dataDir>/whisper/models/ggml-small.bin e testa transcrição real
    const modelsDir = path.join(app, 'data', 'whisper', 'models');
    fs.mkdirSync(modelsDir, { recursive: true });
    fs.writeFileSync(path.join(modelsDir, 'ggml-small.bin'), Buffer.alloc(2048, 7));

    const stReady = JSON.parse((await request('GET', '/api/voice/status')).body);
    t.ok('status fica ready=true quando binário e modelo existem', stReady.ready === true && stReady.diskBytes >= 2048);

    const trRes = await request('POST', '/api/voice/transcribe', { headers: hdr(), body: JSON.stringify({ audioBase64: wavB64 }) });
    const trJson = JSON.parse(trRes.body);
    t.ok('transcreve WAV com whisper-cli e limpa marcadores [BLANK_AUDIO]', trRes.status === 200 && trJson.ok === true && trJson.text === 'Crie uma API REST em Node para tarefas (pt).', trRes.body);

    const stStorage = JSON.parse((await request('GET', '/api/storage')).body);
    t.ok('/api/storage contabiliza sizes.whisper', stStorage.sizes && stStorage.sizes.whisper >= 2048, JSON.stringify(stStorage.sizes));

    // 6. Remoção de modelo e proteção contra traversal
    const badDel = await request('DELETE', '/api/voice/models/..%2Fcrucible.db', { headers: hdr() });
    t.ok('rejeita path traversal ao remover modelo (400)', badDel.status === 400 && !!JSON.parse(badDel.body || '{}').error, badDel.body);

    const okDel = await request('DELETE', '/api/voice/models/small', { headers: hdr() });
    const okDelJson = JSON.parse(okDel.body);
    t.ok('remove modelo baixado e atualiza ready=false', okDel.status === 200 && okDelJson.status.ready === false && !fs.existsSync(path.join(modelsDir, 'ggml-small.bin')));
  } finally {
    if (srv) await stopServer(srv);
    await cleanup(app);
    try { fs.rmSync(shimDir, { recursive: true, force: true }); } catch {}
    t.end();
  }
})();
