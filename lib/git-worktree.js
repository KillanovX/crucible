// Execução de benchmarks em repositórios Git reais via `git worktree` (somente execFile, nunca shell: true).
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const DIFF_MAX_BYTES = 300 * 1024;
const INTERNAL_TEMP_FILES = new Set(['.crucible-mcp.json', '.crucible-run.json']);

function gitExec(args, { cwd, timeoutMs = 30000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      args,
      { cwd, windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: timeoutMs },
      (err, stdout, stderr) => {
        if (err) {
          const msg = String(stderr || err.message || 'Falha no comando Git').trim();
          const e = new Error(msg);
          e.code = err.code;
          e.stderr = stderr;
          e.stdout = stdout;
          return reject(e);
        }
        resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
      }
    );
  });
}

function validateRef(ref) {
  const s = String(ref || '').trim();
  if (!s) throw Object.assign(new Error('Referência Git inválida.'), { status: 400 });
  if (s.startsWith('-')) throw Object.assign(new Error('Referência Git não pode começar com "-".'), { status: 400 });
  if (/[\x00-\x20~^:?*\[\\]|\.\./.test(s)) {
    throw Object.assign(new Error('Referência Git contém caracteres inválidos.'), { status: 400 });
  }
  return s;
}

function validateBranchName(branchName) {
  const s = String(branchName || '').trim();
  if (!s || s.length > 80 || !/^[A-Za-z0-9._/-]+$/.test(s)) {
    throw Object.assign(new Error('Nome de branch inválido. Use apenas letras, números, ".", "_", "-" e "/".'), { status: 400 });
  }
  if (s.startsWith('-') || s.startsWith('/') || s.endsWith('/') || s.endsWith('.') || s.endsWith('.lock') || s.includes('..') || s.includes('//')) {
    throw Object.assign(new Error('Nome de branch fora do padrão Git.'), { status: 400 });
  }
  return s;
}

async function inspectRepo(repoPath) {
  const target = path.resolve(String(repoPath || '').trim());
  if (!target || !fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
    throw Object.assign(new Error('Pasta do repositório não encontrada.'), { status: 400 });
  }
  let root;
  try {
    root = (await gitExec(['rev-parse', '--show-toplevel'], { cwd: target })).stdout.trim();
  } catch {
    throw Object.assign(new Error('Esta pasta não é um repositório Git válido.'), { status: 400 });
  }
  root = fs.realpathSync(root);

  let branch = '';
  try {
    branch = (await gitExec(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root })).stdout.trim();
  } catch {
    branch = 'HEAD';
  }

  let headSha = '';
  try {
    headSha = (await gitExec(['rev-parse', '--verify', 'HEAD^{commit}'], { cwd: root })).stdout.trim();
  } catch {
    throw Object.assign(new Error('O repositório ainda não tem nenhum commit para usar como base.'), { status: 400 });
  }

  const statusOut = (await gitExec(['status', '--porcelain'], { cwd: root })).stdout;
  const dirtyLines = statusOut.split(/\r?\n/).filter((l) => l.trim());
  let refsOut = '';
  try {
    refsOut = (await gitExec(['for-each-ref', '--format=%(refname:short)', 'refs/heads', 'refs/tags', '--count=50'], { cwd: root })).stdout;
  } catch {}
  const refs = refsOut.split(/\r?\n/).map((r) => r.trim()).filter(Boolean);

  return {
    ok: true,
    root,
    branch,
    headSha,
    shortSha: headSha.slice(0, 7),
    dirty: dirtyLines.length > 0,
    dirtyCount: dirtyLines.length,
    refs,
    hasRuleFiles: {
      claude: fs.existsSync(path.join(root, 'CLAUDE.md')),
      agents: fs.existsSync(path.join(root, 'AGENTS.md')),
      gemini: fs.existsSync(path.join(root, 'GEMINI.md')),
    },
  };
}

async function resolveBaseCommit(repoRoot, { ref = 'HEAD', includeDirty = false } = {}) {
  const safeRef = validateRef(ref || 'HEAD');
  const sha = (await gitExec(['rev-parse', '--verify', `${safeRef}^{commit}`], { cwd: repoRoot })).stdout.trim();
  if (!includeDirty) return { sha, usedDirtySnapshot: false };

  let stashSha = '';
  try {
    stashSha = (await gitExec(['stash', 'create', 'crucible-base-snapshot'], { cwd: repoRoot })).stdout.trim();
  } catch {
    stashSha = '';
  }
  if (stashSha && /^[a-f0-9]{7,64}$/i.test(stashSha)) {
    return { sha: stashSha, usedDirtySnapshot: true };
  }
  return {
    sha,
    usedDirtySnapshot: false,
    warning: 'Sem alterações rastreadas pendentes no working tree; usando commit base.',
  };
}

async function createWorktree(repoRoot, destDir, sha) {
  if (!sha || !/^[a-f0-9]{7,64}$/i.test(String(sha).trim())) {
    throw Object.assign(new Error('Commit base inválido para criar worktree.'), { status: 400 });
  }
  const absDest = path.resolve(destDir);
  fs.mkdirSync(path.dirname(absDest), { recursive: true });
  if (fs.existsSync(absDest)) {
    fs.rmSync(absDest, { recursive: true, force: true });
  }
  await gitExec(['worktree', 'add', '--detach', absDest, String(sha).trim()], { cwd: repoRoot });
  return absDest;
}

async function removeWorktree(repoRoot, destDir) {
  const absDest = path.resolve(destDir);
  if (repoRoot && fs.existsSync(repoRoot)) {
    try {
      await gitExec(['worktree', 'remove', '--force', absDest], { cwd: repoRoot });
    } catch {}
  }
  try {
    fs.rmSync(absDest, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  } catch {}
  if (repoRoot && fs.existsSync(repoRoot)) {
    try {
      await gitExec(['worktree', 'prune'], { cwd: repoRoot });
    } catch {}
  }
}

function isProbablyBinary(buf) {
  const len = Math.min(buf.length, 8192);
  for (let i = 0; i < len; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function makeUntrackedPatch(relPath, buf) {
  const norm = relPath.replace(/\\/g, '/');
  if (buf.length > DIFF_MAX_BYTES) {
    return {
      patch: `diff --git a/${norm} b/${norm}\nnew file mode 100644\n--- /dev/null\n+++ b/${norm}\n@@ -0,0 +1,1 @@\n+[arquivo maior que ${Math.round(DIFF_MAX_BYTES / 1024)} KB omitido]\n`,
      insertions: 0,
      binary: false,
      tooLarge: true,
    };
  }
  if (isProbablyBinary(buf)) {
    return {
      patch: `diff --git a/${norm} b/${norm}\nnew file mode 100644\nBinary files /dev/null and b/${norm} differ\n`,
      insertions: 0,
      binary: true,
      tooLarge: false,
    };
  }
  const text = buf.toString('utf8');
  const lines = text.length ? text.replace(/\r\n/g, '\n').split('\n') : [];
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  const body = lines.map((l) => `+${l}`).join('\n');
  const header = `diff --git a/${norm} b/${norm}\nnew file mode 100644\n--- /dev/null\n+++ b/${norm}\n@@ -0,0 +1,${lines.length} @@\n`;
  return {
    patch: lines.length ? `${header}${body}\n` : header,
    insertions: lines.length,
    binary: false,
    tooLarge: false,
  };
}

async function captureWorktreeDiff(instDir, baseSha, patchDestPath = null, { ignoreFiles = [] } = {}) {
  const ignored = new Set([...INTERNAL_TEMP_FILES, ...(ignoreFiles || [])]);
  const skipPath = (rel) => {
    const norm = String(rel || '').replace(/\\/g, '/');
    const parts = norm.split('/');
    return ignored.has(norm) || parts.includes('node_modules') || parts.includes('.git');
  };

  let numstatOut = '';
  try {
    numstatOut = (await gitExec(['diff', '--numstat', baseSha], { cwd: instDir })).stdout;
  } catch {}

  const changedFiles = [];
  const trackedPaths = [];
  let insertions = 0;
  let deletions = 0;

  for (const line of numstatOut.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = line.match(/^(\d+|-)\t(\d+|-)\t(.+)$/);
    if (!m) continue;
    const filePath = m[3];
    if (skipPath(filePath)) continue;
    const binary = m[1] === '-' || m[2] === '-';
    const ins = binary ? 0 : Number(m[1]) || 0;
    const del = binary ? 0 : Number(m[2]) || 0;
    insertions += ins;
    deletions += del;
    trackedPaths.push(filePath);
    changedFiles.push({ path: filePath, insertions: ins, deletions: del, status: 'modified', binary });
  }

  let statusNameOut = '';
  try {
    statusNameOut = (await gitExec(['diff', '--name-status', baseSha], { cwd: instDir })).stdout;
  } catch {}
  const statusMap = new Map();
  for (const line of statusNameOut.split(/\r?\n/)) {
    const parts = line.split('\t');
    if (parts.length >= 2) {
      const code = parts[0][0];
      const p = parts[parts.length - 1];
      statusMap.set(p, code === 'A' ? 'added' : code === 'D' ? 'deleted' : 'modified');
    }
  }
  for (const cf of changedFiles) {
    cf.status = statusMap.get(cf.path) || cf.status;
  }

  let patchText = '';
  if (trackedPaths.length) {
    const smallTracked = [];
    for (const tp of trackedPaths) {
      const abs = path.join(instDir, tp);
      try {
        if (fs.existsSync(abs) && fs.statSync(abs).size > DIFF_MAX_BYTES) continue;
      } catch {}
      smallTracked.push(tp);
    }
    if (smallTracked.length) {
      try {
        patchText += (await gitExec(['diff', baseSha, '--', ...smallTracked], { cwd: instDir })).stdout;
      } catch {}
    }
  }

  let untrackedOut = '';
  try {
    untrackedOut = (await gitExec(['ls-files', '--others', '--exclude-standard'], { cwd: instDir })).stdout;
  } catch {}

  for (const uPath of untrackedOut.split(/\r?\n/)) {
    if (!uPath.trim() || skipPath(uPath)) continue;
    const abs = path.join(instDir, uPath);
    let buf;
    try {
      const st = fs.statSync(abs);
      if (!st.isFile()) continue;
      buf = st.size > DIFF_MAX_BYTES ? Buffer.alloc(DIFF_MAX_BYTES + 1) : fs.readFileSync(abs);
    } catch {
      continue;
    }
    const u = makeUntrackedPatch(uPath, buf);
    insertions += u.insertions;
    changedFiles.push({
      path: uPath,
      insertions: u.insertions,
      deletions: 0,
      status: 'added',
      binary: u.binary,
      ...(u.tooLarge ? { tooLarge: true } : {}),
    });
    if (patchText && !patchText.endsWith('\n')) patchText += '\n';
    patchText += u.patch;
  }

  const patchBytes = Buffer.byteLength(patchText, 'utf8');
  if (patchDestPath) {
    fs.mkdirSync(path.dirname(patchDestPath), { recursive: true });
    fs.writeFileSync(patchDestPath, patchText, 'utf8');
  }

  return {
    filesChanged: changedFiles.length,
    insertions,
    deletions,
    changedFiles,
    patchBytes,
  };
}

async function applyWorktreeAsBranch(repoRoot, instDir, baseSha, branchName, { ignoreFiles = [], commitMessage = '' } = {}) {
  const safeBranch = validateBranchName(branchName);
  let exists = false;
  try {
    await gitExec(['show-ref', '--verify', '--quiet', `refs/heads/${safeBranch}`], { cwd: repoRoot });
    exists = true;
  } catch {}
  if (exists) {
    throw Object.assign(new Error(`A branch "${safeBranch}" já existe no repositório.`), { status: 409 });
  }

  await gitExec(['checkout', '-b', safeBranch], { cwd: instDir });
  await gitExec(['add', '-A'], { cwd: instDir });

  const toExclude = [...new Set([...INTERNAL_TEMP_FILES, ...(ignoreFiles || [])])];
  for (const rel of toExclude) {
    try {
      await gitExec(['reset', 'HEAD', '--', rel], { cwd: instDir });
    } catch {}
  }

  let hasStaged = true;
  try {
    await gitExec(['diff', '--cached', '--quiet'], { cwd: instDir });
    hasStaged = false;
  } catch {
    hasStaged = true;
  }
  const curHead = (await gitExec(['rev-parse', 'HEAD'], { cwd: instDir })).stdout.trim();
  const hasNewCommits = !!baseSha && curHead !== String(baseSha).trim();

  if (!hasStaged && !hasNewCommits) {
    try { await gitExec(['checkout', '--detach', 'HEAD'], { cwd: instDir }); } catch {}
    try { await gitExec(['branch', '-D', safeBranch], { cwd: repoRoot }); } catch {}
    throw Object.assign(new Error('Nenhuma alteração versionável para criar a branch.'), { status: 400 });
  }

  if (hasStaged) {
    let hasUser = false;
    try {
      const nm = (await gitExec(['config', 'user.name'], { cwd: instDir })).stdout.trim();
      const em = (await gitExec(['config', 'user.email'], { cwd: instDir })).stdout.trim();
      hasUser = !!(nm && em);
    } catch {}
    const msg = String(commitMessage || `Crucible: aplicar resultado em ${safeBranch}`).slice(0, 200);
    const commitArgs = hasUser
      ? ['commit', '-m', msg]
      : ['-c', 'user.name=Crucible', '-c', 'user.email=crucible@local', 'commit', '-m', msg];
    await gitExec(commitArgs, { cwd: instDir });
  }
  const headSha = (await gitExec(['rev-parse', 'HEAD'], { cwd: instDir })).stdout.trim();
  // Solta o worktree da branch criada para o usuário poder fazer checkout/merge livremente no repo principal.
  try { await gitExec(['checkout', '--detach', 'HEAD'], { cwd: instDir }); } catch {}
  return { branch: safeBranch, sha: headSha, shortSha: headSha.slice(0, 7) };
}

async function pruneOrphanWorktrees(repoRoot, { activeDirs = [] } = {}) {
  if (!repoRoot || !fs.existsSync(repoRoot)) return { pruned: 0 };
  const activeSet = new Set((activeDirs || []).map((d) => path.resolve(d)));
  let before = 0;
  try {
    const out = (await gitExec(['worktree', 'list', '--porcelain'], { cwd: repoRoot })).stdout;
    before = (out.match(/^worktree /gm) || []).length;
  } catch {}
  try {
    await gitExec(['worktree', 'prune'], { cwd: repoRoot });
  } catch {}
  let after = before;
  try {
    const out = (await gitExec(['worktree', 'list', '--porcelain'], { cwd: repoRoot })).stdout;
    after = (out.match(/^worktree /gm) || []).length;
    const lines = out.split(/\r?\n/);
    for (let k = 0; k < lines.length; k++) {
      if (!lines[k].startsWith('worktree ')) continue;
      const wtPath = lines[k].slice('worktree '.length).trim();
      if (path.resolve(wtPath) === path.resolve(repoRoot)) continue;
      if (!fs.existsSync(wtPath) && !activeSet.has(path.resolve(wtPath))) {
        try { await gitExec(['worktree', 'remove', '--force', wtPath], { cwd: repoRoot }); } catch {}
      }
    }
    await gitExec(['worktree', 'prune'], { cwd: repoRoot });
    const out2 = (await gitExec(['worktree', 'list', '--porcelain'], { cwd: repoRoot })).stdout;
    after = (out2.match(/^worktree /gm) || []).length;
  } catch {}
  return { pruned: Math.max(0, before - after), remaining: after };
}

module.exports = {
  DIFF_MAX_BYTES,
  INTERNAL_TEMP_FILES,
  gitExec,
  validateRef,
  validateBranchName,
  inspectRepo,
  resolveBaseCommit,
  createWorktree,
  removeWorktree,
  captureWorktreeDiff,
  applyWorktreeAsBranch,
  pruneOrphanWorktrees,
};
