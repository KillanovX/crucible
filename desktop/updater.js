// Gerenciador de auto-update via electron-updater com trava contra reinício durante benchmarks ativos e suporte a release notes.
function normalizeReleaseNotes(raw) {
  if (!raw) return null;
  let text = '';
  if (Array.isArray(raw)) {
    text = raw
      .map((item) => {
        if (!item) return '';
        if (typeof item === 'string') return item.trim();
        const note = String(item.note || item.releaseNotes || '').trim();
        if (!note) return '';
        return item.version ? `### Versão ${item.version}\n${note}` : note;
      })
      .filter(Boolean)
      .join('\n\n');
  } else {
    text = String(raw);
  }
  if (/<\/?(h[1-6]|p|br|ul|ol|li|div|strong|b|code|a)\b/i.test(text)) {
    text = text
      .replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, '\n### $1\n')
      .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '\n- $1')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|ul|ol)>/gi, '\n')
      .replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, '**$2**')
      .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
      .replace(/<[^>]+>/g, '');
  }
  text = text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, '\'')
    .replace(/&nbsp;/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text || null;
}

async function defaultFetchReleaseByTag(tagName, repoSlug = 'KillanovX/crucible') {
  if (typeof fetch !== 'function' || !tagName) return null;
  try {
    const url = `https://api.github.com/repos/${repoSlug}/releases/tags/${encodeURIComponent(tagName)}`;
    const resp = await fetch(url, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Crucible-Desktop' },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(6000) : undefined,
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    return {
      name: data?.name || null,
      notes: normalizeReleaseNotes(data?.body),
      url: data?.html_url || null,
      publishedAt: data?.published_at || null,
    };
  } catch {
    return null;
  }
}

async function defaultFetchReleasesHistory(limit = 8, repoSlug = 'KillanovX/crucible') {
  if (typeof fetch !== 'function') return [];
  try {
    const url = `https://api.github.com/repos/${repoSlug}/releases?per_page=25`;
    const resp = await fetch(url, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Crucible-Desktop' },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(6000) : undefined,
    });
    if (!resp.ok) return [];
    const list = await resp.json();
    if (!Array.isArray(list)) return [];
    return list
      .filter((r) => !r.draft && !r.prerelease && typeof r.tag_name === 'string' && /^v\d+\.\d+\.\d+/.test(r.tag_name))
      .slice(0, Math.max(1, Math.min(20, Number(limit) || 8)))
      .map((r) => ({
        tagName: r.tag_name,
        version: r.tag_name.replace(/^v/, ''),
        name: r.name || `Crucible ${r.tag_name}`,
        notes: normalizeReleaseNotes(r.body),
        publishedAt: r.published_at || null,
        htmlUrl: r.html_url || null,
      }));
  } catch {
    return [];
  }
}

function createUpdater({
  autoUpdater: customUpdater = null,
  isPackaged = false,
  getSetting = () => true,
  hasActiveRuns = () => false,
  onStateChange = () => {},
  onBeforeInstall = async () => {},
  repoSlug = 'KillanovX/crucible',
  fetchReleaseNotesFn = null,
  fetchReleasesHistoryFn = null,
  startupDelayMs = 5000,
  pollIntervalMs = 6 * 60 * 60 * 1000,
  idleDelayMs = 1500,
} = {}) {
  const notesFetcher = typeof fetchReleaseNotesFn === 'function'
    ? fetchReleaseNotesFn
    : (tag) => defaultFetchReleaseByTag(tag, repoSlug);
  const historyFetcher = typeof fetchReleasesHistoryFn === 'function'
    ? fetchReleasesHistoryFn
    : (limit) => defaultFetchReleasesHistory(limit, repoSlug);

  let state = {
    status: isPackaged ? 'idle' : 'dev',
    version: null,
    releaseName: null,
    releaseNotes: null,
    releaseUrl: null,
    progress: null,
    message: isPackaged ? null : 'Atualizações automáticas disponíveis apenas na versão instalada.',
    checkedAt: null,
    releaseDate: null,
    installOnIdle: false,
  };

  let updater = customUpdater;
  let bound = false;
  let startupTimer = null;
  let pollTimer = null;
  let idleTimer = null;
  let installing = false;

  const emit = (patch = {}) => {
    state = { ...state, ...patch };
    try { onStateChange({ ...state }); } catch {}
    return { ...state };
  };

  function enrichNotesAsync(ver) {
    if (!ver) return;
    Promise.resolve(notesFetcher(`v${ver}`, repoSlug))
      .then((res) => {
        if (!res || state.version !== ver) return;
        const nextNotes = res.notes || state.releaseNotes;
        const nextName = res.name || state.releaseName;
        const nextUrl = res.url || state.releaseUrl;
        if (nextNotes !== state.releaseNotes || nextName !== state.releaseName || nextUrl !== state.releaseUrl) {
          emit({ releaseNotes: nextNotes, releaseName: nextName, releaseUrl: nextUrl });
        }
      })
      .catch(() => {});
  }

  function cleanErrorMessage(err) {
    const raw = String(err?.message || err || '').trim();
    if (!raw) return 'Erro ao verificar atualizações.';
    if (/\b404\b/.test(raw) && /releases/i.test(raw)) {
      return 'Nenhuma release publicada encontrada ainda (verifique se o repositório está público e com uma release ativa).';
    }
    const noHeaders = raw.split(/\s+Headers:\s*\{/i)[0].trim();
    const firstLine = noHeaders.split(/\r?\n/)[0].trim();
    return firstLine.slice(0, 220) || 'Erro ao verificar atualizações.';
  }

  function ensureUpdater() {
    if (updater) return updater;
    if (!isPackaged) return null;
    ({ autoUpdater: updater } = require('electron-updater'));
    return updater;
  }

  function bindEvents() {
    const u = ensureUpdater();
    if (!u || bound) return u;
    bound = true;
    u.autoDownload = true;
    u.autoInstallOnAppQuit = true;

    u.on('checking-for-update', () => {
      emit({ status: 'checking', message: 'Verificando atualizações…', progress: null });
    });
    u.on('update-available', (info) => {
      const ver = info?.version || null;
      const notes = normalizeReleaseNotes(info?.releaseNotes);
      const releaseUrl = ver ? `https://github.com/${repoSlug}/releases/tag/v${ver}` : null;
      const releaseName = info?.releaseName || (ver ? `Crucible v${ver}` : null);
      emit({
        status: 'available',
        version: ver,
        releaseName,
        releaseNotes: notes || (state.version === ver ? state.releaseNotes : null),
        releaseUrl,
        releaseDate: info?.releaseDate || null,
        progress: 0,
        message: `Nova versão ${ver || ''} disponível; baixando…`.trim(),
      });
      if (!notes && ver) enrichNotesAsync(ver);
    });
    u.on('update-not-available', (info) => {
      emit({
        status: 'up-to-date',
        version: info?.version || state.version,
        releaseName: null,
        releaseNotes: null,
        releaseUrl: null,
        checkedAt: new Date().toISOString(),
        progress: null,
        message: 'Você já está na versão mais recente.',
      });
    });
    u.on('download-progress', (p) => {
      emit({
        status: 'downloading',
        progress: Math.max(0, Math.min(100, Math.round(Number(p?.percent) || 0))),
        message: `Baixando atualização (${Math.round(Number(p?.percent) || 0)}%)…`,
      });
    });
    u.on('update-downloaded', (info) => {
      const ver = info?.version || state.version;
      const directNotes = normalizeReleaseNotes(info?.releaseNotes);
      const notes = directNotes || (state.version === ver ? state.releaseNotes : null);
      const releaseUrl = ver ? `https://github.com/${repoSlug}/releases/tag/v${ver}` : state.releaseUrl;
      const releaseName = info?.releaseName || (ver ? `Crucible v${ver}` : state.releaseName);
      emit({
        status: 'downloaded',
        version: ver,
        releaseName,
        releaseNotes: notes,
        releaseUrl,
        releaseDate: info?.releaseDate || state.releaseDate,
        checkedAt: new Date().toISOString(),
        progress: 100,
        message: `Versão ${ver || ''} pronta para instalar.`.trim(),
      });
      if (!notes && ver) enrichNotesAsync(ver);
    });
    u.on('error', (err) => {
      emit({
        status: 'error',
        progress: null,
        message: cleanErrorMessage(err),
      });
    });
    return u;
  }

  async function checkNow() {
    if (!isPackaged && !customUpdater) {
      return emit({
        status: 'dev',
        checkedAt: new Date().toISOString(),
        message: 'Modo desenvolvimento: verificações reais acontecem apenas no app instalado.',
      });
    }
    const u = bindEvents();
    if (!u) return { ...state };
    try {
      await u.checkForUpdates();
    } catch (e) {
      emit({ status: 'error', message: cleanErrorMessage(e) });
    }
    return { ...state };
  }

  async function getReleaseHistory(limit = 8) {
    try {
      const items = await historyFetcher(limit, repoSlug);
      return Array.isArray(items) ? items : [];
    } catch {
      return [];
    }
  }

  async function download() {
    const u = bindEvents();
    if (!u || typeof u.downloadUpdate !== 'function') return { ok: false, state: { ...state } };
    try {
      await u.downloadUpdate();
      return { ok: true, state: { ...state } };
    } catch (e) {
      emit({ status: 'error', message: e?.message || 'Falha ao baixar atualização.' });
      return { ok: false, error: e?.message };
    }
  }

  function setInstallOnIdle(enabled) {
    return emit({ installOnIdle: !!enabled });
  }

  async function installNow() {
    if (installing) return { ok: false, reason: 'already-installing' };
    if (state.status !== 'downloaded') return { ok: false, reason: 'not-downloaded' };
    if (hasActiveRuns()) {
      emit({ installOnIdle: true });
      return { ok: false, deferred: true, reason: 'active-runs' };
    }
    const u = bindEvents();
    if (!u) return { ok: false, reason: 'unavailable' };
    installing = true;
    clearTimeout(idleTimer);
    try {
      await onBeforeInstall();
      // isSilent = true (NSIS /S sem wizard, reutilizando a pasta instalada), isForceRunAfter = true (reabre o app após atualizar)
      u.quitAndInstall(true, true);
      return { ok: true };
    } catch (e) {
      installing = false;
      emit({ status: 'error', message: e?.message || 'Falha ao instalar atualização.' });
      return { ok: false, error: e?.message };
    }
  }

  function notifyRunsIdle() {
    if (installing || state.status !== 'downloaded' || !state.installOnIdle) return;
    if (hasActiveRuns()) return;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (state.status === 'downloaded' && state.installOnIdle && !hasActiveRuns()) {
        installNow();
      }
    }, idleDelayMs);
    if (idleTimer.unref) idleTimer.unref();
  }

  function start() {
    if (!isPackaged && !customUpdater) {
      emit({ status: 'dev' });
      return;
    }
    bindEvents();
    const autoCheck = getSetting('desktop.updates.autoCheck', true) !== false;
    if (!autoCheck) return;
    clearTimeout(startupTimer);
    startupTimer = setTimeout(() => {
      if (getSetting('desktop.updates.autoCheck', true) !== false) checkNow();
    }, startupDelayMs);
    if (startupTimer.unref) startupTimer.unref();

    clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (getSetting('desktop.updates.autoCheck', true) !== false) checkNow();
    }, pollIntervalMs);
    if (pollTimer.unref) pollTimer.unref();
  }

  function stop() {
    clearTimeout(startupTimer);
    clearInterval(pollTimer);
    clearTimeout(idleTimer);
    startupTimer = null;
    pollTimer = null;
    idleTimer = null;
  }

  return {
    getState: () => ({ ...state }),
    getReleaseHistory,
    start,
    stop,
    checkNow,
    download,
    installNow,
    setInstallOnIdle,
    notifyRunsIdle,
  };
}

module.exports = { createUpdater, normalizeReleaseNotes };
