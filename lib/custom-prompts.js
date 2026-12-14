// Prompts próprios do usuário: compilação de verificadores declarativos, import/export .md, fixtures e teste isolado.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const MAX_STEPS = 30;
const MAX_FIXTURE_FILES = 50;
const MAX_FIXTURE_TOTAL_BYTES = 10 * 1024 * 1024; // 10 MB
const TEST_VERIFY_TIMEOUT_MS = 90_000;

function sanitizeRelPath(raw) {
  const clean = String(raw || '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!clean || clean.includes('\0') || path.isAbsolute(clean)) {
    throw Object.assign(new Error('Caminho relativo inválido.'), { status: 400 });
  }
  const parts = clean.split('/').filter((s) => s !== '.');
  if (!parts.length || parts.some((s) => !s || s === '..')) {
    throw Object.assign(new Error('Caminho não permitido fora da pasta de destino.'), { status: 403 });
  }
  return parts.join('/');
}

function resolveInside(rootDir, relPath) {
  const rel = sanitizeRelPath(relPath);
  const abs = path.resolve(rootDir, rel);
  const rootAbs = path.resolve(rootDir);
  if (abs !== rootAbs && !abs.startsWith(rootAbs + path.sep)) {
    throw Object.assign(new Error('Caminho fora da pasta permitida.'), { status: 403 });
  }
  return { rel, abs };
}

function normalizeVerifierConfig(cfg) {
  const stepsIn = Array.isArray(cfg?.steps) ? cfg.steps : [];
  const steps = [];
  for (const raw of stepsIn.slice(0, MAX_STEPS)) {
    if (!raw || typeof raw !== 'object') continue;
    const name = String(raw.name || '').trim().slice(0, 120);
    if (!name) continue;
    const kind = raw.kind === 'file' ? 'file' : 'command';
    if (kind === 'file') {
      const p = String(raw.path || '').trim();
      if (!p) continue;
      steps.push({
        name,
        kind: 'file',
        path: sanitizeRelPath(p),
        minBytes: Math.max(0, Math.min(100 * 1024 * 1024, Math.round(Number(raw.minBytes) || 0))),
        mustBeValidJson: !!raw.mustBeValidJson,
      });
    } else {
      const command = String(raw.command || '').trim().slice(0, 2000);
      if (!command) continue;
      const expectedExitCode = Number.isFinite(Number(raw.expectedExitCode)) ? Math.round(Number(raw.expectedExitCode)) : 0;
      const timeoutSec = Math.max(1, Math.min(180, Math.round(Number(raw.timeoutSec) || 60)));
      const stdoutContains = String(raw.stdoutContains || '').slice(0, 400);
      const stdoutRegex = String(raw.stdoutRegex || '').slice(0, 300);
      steps.push({ name, kind: 'command', command, expectedExitCode, timeoutSec, stdoutContains, stdoutRegex });
    }
  }
  return { steps };
}

function compileDeclarativeVerifier(config, kitRequirePath = '../_lib/kit') {
  const norm = normalizeVerifierConfig(config);
  const stepsJson = JSON.stringify(norm.steps, null, 2);
  return `// Verificador gerado pelo Editor de Prompts do Crucible.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { createKit, assert } = require(${JSON.stringify(kitRequirePath)});

const STEPS = ${stepsJson};

(async () => {
  const kit = createKit();
  for (const step of STEPS) {
    await kit.check(step.name, async () => {
      if (step.kind === 'file') {
        const target = path.resolve(kit.ws, step.path);
        const wsRoot = path.resolve(kit.ws);
        assert(target === wsRoot || target.startsWith(wsRoot + path.sep), 'Caminho fora do workspace');
        assert(fs.existsSync(target), \`Arquivo ausente: \${step.path}\`);
        const st = fs.statSync(target);
        assert(st.isFile(), \`Não é um arquivo: \${step.path}\`);
        if (step.minBytes > 0) assert(st.size >= step.minBytes, \`Tamanho \${st.size}B abaixo do mínimo \${step.minBytes}B\`);
        if (step.mustBeValidJson) {
          try { JSON.parse(fs.readFileSync(target, 'utf8')); }
          catch (e) { throw new Error(\`JSON inválido em \${step.path}: \${e.message}\`); }
        }
        return \`\${step.path} (\${st.size}B)\`;
      }
      const res = spawnSync(step.command, {
        cwd: kit.ws,
        shell: true,
        windowsHide: true,
        encoding: 'utf8',
        timeout: (step.timeoutSec || 60) * 1000,
        maxBuffer: 4 * 1024 * 1024,
      });
      if (res.error) throw new Error(res.error.code === 'ETIMEDOUT' ? \`Tempo limite de \${step.timeoutSec}s excedido\` : res.error.message);
      const code = typeof res.status === 'number' ? res.status : -1;
      const out = String(res.stdout || '');
      const err = String(res.stderr || '');
      const tail = (err || out).trim().slice(-320);
      assert(code === step.expectedExitCode, \`Exit code \${code} != esperado \${step.expectedExitCode}\${tail ? ' — ' + tail : ''}\`);
      if (step.stdoutContains) assert(out.includes(step.stdoutContains), \`Saída não contém "\${step.stdoutContains}"\`);
      if (step.stdoutRegex) {
        const re = new RegExp(step.stdoutRegex);
        assert(re.test(out), \`Saída não corresponde à expressão regular /\${step.stdoutRegex}/\`);
      }
      return \`exit \${code}\`;
    });
  }
  await kit.done();
})();
`;
}

function exportPromptMarkdown(prompt) {
  const lines = [
    '---',
    `title: ${String(prompt.title || '').replace(/\r?\n/g, ' ').trim()}`,
    `category: ${String(prompt.category || 'Personalizado').replace(/\r?\n/g, ' ').trim()}`,
    `type: ${String(prompt.type || 'web').trim()}`,
    `difficulty: ${String(prompt.difficulty || 'média').trim()}`,
  ];
  const reqs = Array.isArray(prompt.requires) ? prompt.requires.filter(Boolean) : [];
  if (reqs.length) lines.push(`requires: ${reqs.join(', ')}`);
  lines.push('---', '', String(prompt.body ?? prompt.prompt ?? '').trim());
  const ck = Array.isArray(prompt.checklist) ? prompt.checklist.map((c) => String(c || '').trim()).filter(Boolean) : [];
  if (ck.length) {
    lines.push('', '=== CHECKLIST ===', ...ck.map((c) => `- ${c}`));
  }
  return lines.join('\n') + '\n';
}

function parsePromptMarkdown(mdText) {
  const txt = String(mdText || '').replace(/\r\n/g, '\n');
  const meta = {};
  let body = txt;
  const fm = txt.match(/^---\n([\s\S]*?)\n---\n/);
  if (fm) {
    for (const line of fm[1].split('\n')) {
      const m = line.match(/^(\w+):\s*(.*)$/);
      if (m) meta[m[1]] = m[2].trim();
    }
    body = txt.slice(fm[0].length);
  }
  const [promptPart, checkPart = ''] = body.split(/^=== CHECKLIST ===$/m);
  const title = meta.title || promptPart.trim().split(/\r?\n/)[0]?.slice(0, 60) || 'Prompt importado';
  const checklist = checkPart.split('\n').filter((l) => /^\s*-\s+/.test(l)).map((l) => l.replace(/^\s*-\s+/, '').trim()).filter(Boolean);
  const requires = (meta.requires || '').split(/[,\s]+/).filter(Boolean);
  return {
    title,
    category: meta.category || 'Personalizado',
    type: meta.type || 'web',
    difficulty: meta.difficulty || 'média',
    requires,
    body: promptPart.trim(),
    checklist,
  };
}

function listPromptFixtures(fixturesDir) {
  const out = [];
  if (!fixturesDir || !fs.existsSync(fixturesDir)) return out;
  const walk = (d, rel) => {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const nextAbs = path.join(d, e.name);
      const nextRel = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(nextAbs, nextRel);
      else if (e.isFile()) {
        const st = fs.statSync(nextAbs);
        out.push({ path: nextRel, size: st.size });
      }
    }
  };
  walk(fixturesDir, '');
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

function savePromptFixture(fixturesDir, relPath, contentBuf) {
  const { rel, abs } = resolveInside(fixturesDir, relPath);
  const existing = listPromptFixtures(fixturesDir);
  const replacing = existing.some((f) => f.path === rel);
  if (!replacing && existing.length >= MAX_FIXTURE_FILES) {
    throw Object.assign(new Error(`Limite de ${MAX_FIXTURE_FILES} arquivos de entrada por prompt atingido.`), { status: 400 });
  }
  const curBytes = existing.filter((f) => f.path !== rel).reduce((a, f) => a + f.size, 0);
  const buf = Buffer.isBuffer(contentBuf) ? contentBuf : Buffer.from(String(contentBuf || ''), 'utf8');
  if (curBytes + buf.length > MAX_FIXTURE_TOTAL_BYTES) {
    throw Object.assign(new Error('Arquivos de entrada excedem o limite total de 10 MB por prompt.'), { status: 400 });
  }
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, buf);
  return listPromptFixtures(fixturesDir);
}

function deletePromptFixture(fixturesDir, relPath) {
  const { abs } = resolveInside(fixturesDir, relPath);
  if (fs.existsSync(abs)) fs.rmSync(abs, { force: true });
  return listPromptFixtures(fixturesDir);
}

async function testVerifier({
  verifierKind,
  verifierConfig,
  verifierScript,
  fixturesDir,
  mode = 'empty',
  withFixtures = true,
  targetDir,
  promptsDir,
  verifyEnvFn,
  killTreeFn,
}) {
  if (verifierKind !== 'command' && verifierKind !== 'script') {
    throw Object.assign(new Error('Configure um verificador antes de testar.'), { status: 400 });
  }
  const source = verifierKind === 'command'
    ? compileDeclarativeVerifier(verifierConfig, '../_lib/kit')
    : String(verifierScript || '');
  if (!source.trim()) {
    throw Object.assign(new Error('O script do verificador está vazio.'), { status: 400 });
  }

  let wsDir;
  let cleanupWs = false;
  if (mode === 'dir') {
    const raw = String(targetDir || '').trim();
    if (!raw) throw Object.assign(new Error('Informe o caminho da pasta para testar.'), { status: 400 });
    const resolved = path.resolve(raw);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      throw Object.assign(new Error('Pasta informada não existe.'), { status: 404 });
    }
    wsDir = fs.realpathSync(resolved);
  } else {
    wsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-testws-'));
    cleanupWs = true;
    if (withFixtures && fixturesDir && fs.existsSync(fixturesDir)) {
      fs.cpSync(fixturesDir, wsDir, { recursive: true });
    }
  }

  const snapRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-testv-'));
  const libSrc = path.join(promptsDir, '_lib');
  if (fs.existsSync(libSrc)) fs.cpSync(libSrc, path.join(snapRoot, '_lib'), { recursive: true });
  const scriptDir = path.join(snapRoot, 'prompt');
  fs.mkdirSync(scriptDir, { recursive: true });
  const scriptPath = path.join(scriptDir, 'verify.js');
  fs.writeFileSync(scriptPath, source, 'utf8');

  const execCwd = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-vcwd-'));
  const t0 = Date.now();

  try {
    return await new Promise((resolve) => {
      const env = verifyEnvFn ? verifyEnvFn() : { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' };
      const child = spawn(process.execPath, [scriptPath, wsDir], {
        cwd: execCwd,
        windowsHide: true,
        detached: process.platform !== 'win32',
        env,
      });
      let out = '';
      let err = '';
      let timedOut = false;
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', (c) => { out = (out + c).slice(-1e6); });
      child.stderr.on('data', (c) => { err = (err + c).slice(-8000); });
      const timer = setTimeout(() => {
        timedOut = true;
        err += `\ntempo limite de ${TEST_VERIFY_TIMEOUT_MS / 1000}s excedido`;
        if (killTreeFn) killTreeFn(child);
        else { try { child.kill(); } catch {} }
      }, TEST_VERIFY_TIMEOUT_MS);

      child.on('close', () => {
        clearTimeout(timer);
        const durationMs = Date.now() - t0;
        let parsed = null;
        for (const line of out.split(/\r?\n/).reverse()) {
          if (line.startsWith('{')) {
            try { parsed = JSON.parse(line); break; } catch {}
          }
        }
        if (parsed && Array.isArray(parsed.checks) && !timedOut) {
          const checks = parsed.checks.map((c) => ({
            name: String(c.name || '').slice(0, 200),
            ok: !!c.ok,
            detail: String(c.detail || '').slice(0, 500),
          }));
          const passed = checks.filter((c) => c.ok).length;
          resolve({
            ok: true,
            passed,
            total: checks.length,
            checks,
            durationMs,
            stderr: err.trim().slice(-600),
          });
        } else {
          resolve({
            ok: false,
            passed: 0,
            total: 0,
            checks: [],
            durationMs,
            error: (err.trim().split('\n').slice(-3).join(' ') || 'Verificador não retornou JSON válido.').slice(0, 400),
            stderr: err.trim().slice(-600),
          });
        }
      });
    });
  } finally {
    if (cleanupWs) fs.rmSync(wsDir, { recursive: true, force: true });
    fs.rmSync(snapRoot, { recursive: true, force: true });
    fs.rmSync(execCwd, { recursive: true, force: true });
  }
}

module.exports = {
  normalizeVerifierConfig,
  compileDeclarativeVerifier,
  exportPromptMarkdown,
  parsePromptMarkdown,
  listPromptFixtures,
  savePromptFixture,
  deletePromptFixture,
  testVerifier,
  sanitizeRelPath,
};
