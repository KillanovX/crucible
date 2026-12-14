#!/usr/bin/env node
// Gerador automático de release notes categorizadas em PT-BR a partir dos commits desde a última tag.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const SECTION_ORDER = ['Novidades', 'Correções', 'Melhorias e ajustes'];
const TRAILER_RE = /^(Co-Authored-By|Signed-off-by|Reviewed-by|Acked-by|Change-Id|Closes|Fixes):/i;

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', shell: false }).trim();
}

function normalizeSentence(raw) {
  const s = String(raw || '').replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').replace(/→/g, '>').trim();
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function findPreviousTag(prefix, currentTag) {
  const isSemverTag = (tag) => {
    if (!tag || tag === currentTag || !tag.startsWith(prefix)) return false;
    return /^\d+\.\d+\.\d+$/.test(tag.slice(prefix.length));
  };

  let raw = '';
  try {
    raw = git(['tag', '--list', `${prefix}*`, '--merged', 'HEAD', '--sort=-v:refname']);
  } catch {
    raw = '';
  }
  let tags = raw.split(/\r?\n/).map((t) => t.trim()).filter(isSemverTag);
  if (!tags.length) {
    try {
      raw = git(['tag', '--list', `${prefix}*`, '--sort=-v:refname']);
      tags = raw.split(/\r?\n/).map((t) => t.trim()).filter(isSemverTag);
    } catch {
      tags = [];
    }
  }
  return tags[0] || null;
}

function collectCommitsSinceTag(prevTag) {
  const format = '%H%x1f%h%x1f%s%x1f%b%x1e';
  const parseLog = (out) => String(out || '')
    .split('\x1e')
    .map((rec) => rec.trim())
    .filter(Boolean)
    .map((rec) => {
      const [sha = '', shortSha = '', subject = '', body = ''] = rec.split('\x1f');
      return {
        sha: sha.trim(),
        shortSha: shortSha.trim() || sha.trim().slice(0, 7),
        subject: subject.trim(),
        body: body.trim(),
      };
    })
    .filter((c) => c.subject || c.sha);

  let commits = [];
  if (prevTag) {
    try {
      commits = parseLog(git(['log', `${prevTag}..HEAD`, '--no-merges', `--format=${format}`]));
    } catch {
      commits = [];
    }
  }
  if (!commits.length) {
    try {
      commits = parseLog(git(['log', '-n', '1', '--no-merges', `--format=${format}`]));
    } catch {
      commits = [];
    }
  }
  if (!commits.length) {
    try {
      commits = parseLog(git(['log', '-n', '1', `--format=${format}`]));
    } catch {
      commits = [];
    }
  }
  return commits;
}

function parseCommitMessage(subject, body = '') {
  const subj = String(subject || '').trim();
  const match = subj.match(/^([a-zA-Z]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/);
  const type = (match?.[1] || 'other').toLowerCase();
  const scope = (match?.[2] || '').trim();
  const desc = normalizeSentence(match?.[4] || subj);

  let section = 'Melhorias e ajustes';
  if (type === 'feat') section = 'Novidades';
  else if (type === 'fix') section = 'Correções';

  const bullets = [];
  for (const line of String(body || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || TRAILER_RE.test(trimmed)) continue;
    const bm = trimmed.match(/^[-*]\s+(.+)$/);
    if (!bm) continue;
    const cleaned = bm[1].replace(/→/g, '>').trim();
    if (cleaned) bullets.push(cleaned);
    if (bullets.length >= 15) break;
  }

  return { type, scope, desc, section, bullets };
}

function buildReleaseNotes({
  target = 'desktop',
  version = '0.2.0',
  sha = '',
  commits = [],
  prevTag = null,
  repoSlug = 'KillanovX/crucible',
} = {}) {
  const prefix = target === 'android' ? 'android-v' : 'v';
  const currentTag = `${prefix}${version}`;
  const shortSha = String(sha || commits[0]?.shortSha || 'HEAD').trim().slice(0, 7);

  const grouped = {
    Novidades: [],
    'Correções': [],
    'Melhorias e ajustes': [],
  };

  for (const c of commits) {
    const parsed = parseCommitMessage(c.subject, c.body);
    if (!parsed.desc) continue;
    const scopePrefix = parsed.scope ? `**${parsed.scope}:** ` : '';
    const codeTag = c.shortSha ? ` (\`${c.shortSha}\`)` : '';
    const lines = [`- ${scopePrefix}${parsed.desc}${codeTag}`];
    for (const b of parsed.bullets) {
      lines.push(`  - ${b}`);
    }
    grouped[parsed.section].push(lines.join('\n'));
  }

  const sections = [];
  for (const heading of SECTION_ORDER) {
    const entries = grouped[heading];
    if (!entries.length) continue;
    sections.push(`### ${heading}\n${entries.join('\n')}`);
  }

  if (!sections.length) {
    sections.push(`### Novidades\n- Atualização da versão ${version} (\`${shortSha}\`)`);
  }

  const footer = [`Build da branch \`main\` (\`${shortSha}\`).`];
  if (prevTag) {
    footer.push(`Comparação completa: https://github.com/${repoSlug}/compare/${prevTag}...${currentTag}`);
  }

  return `${sections.join('\n\n')}\n\n${footer.join('\n')}\n`;
}

function parseCliArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (!k.startsWith('--')) continue;
    const key = k.slice(2);
    const val = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
    args[key] = val;
  }
  return args;
}

if (require.main === module) {
  const args = parseCliArgs(process.argv.slice(2));
  const target = args.target === 'android' ? 'android' : 'desktop';
  const version = String(args.version || '').trim();
  if (!version) {
    console.error('Uso: generate-release-notes.js --target <desktop|android> --version <semver> [--sha <sha>] [--repo <owner/repo>] [--out <arquivo>]');
    process.exit(1);
  }
  const sha = args.sha || (() => { try { return git(['rev-parse', 'HEAD']); } catch { return ''; } })();
  const repoSlug = args.repo || 'KillanovX/crucible';
  const prefix = target === 'android' ? 'android-v' : 'v';
  const currentTag = `${prefix}${version}`;
  const prevTag = findPreviousTag(prefix, currentTag);
  const commits = collectCommitsSinceTag(prevTag);
  const notes = buildReleaseNotes({ target, version, sha, commits, prevTag, repoSlug });

  if (args.out) {
    const outPath = path.resolve(args.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, notes, 'utf8');
  } else {
    process.stdout.write(notes);
  }
}

module.exports = {
  parseCommitMessage,
  buildReleaseNotes,
  collectCommitsSinceTag,
  findPreviousTag,
};
