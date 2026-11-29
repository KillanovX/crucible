// Gerenciador de auto-update via electron-updater com trava contra reinício durante benchmarks ativos.
function createUpdater({
  autoUpdater: customUpdater = null,
  isPackaged = false,
  getSetting = () => true,
  hasActiveRuns = () => false,
  onStateChange = () => {},
  onBeforeInstall = async () => {},
  startupDelayMs = 5000,
  pollIntervalMs = 6 * 60 * 60 * 1000,
  idleDelayMs = 1500,
} = {}) {
  let state = {
    status: isPackaged ? 'idle' : 'dev',
    version: null,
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
      emit({
        status: 'available',
        version: info?.version || null,
        releaseDate: info?.releaseDate || null,
        progress: 0,
        message: `Nova versão ${info?.version || ''} disponível; baixando…`.trim(),
      });
    });
    u.on('update-not-available', (info) => {
      emit({
        status: 'up-to-date',
        version: info?.version || state.version,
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
      emit({
        status: 'downloaded',
        version: info?.version || state.version,
        releaseDate: info?.releaseDate || state.releaseDate,
        checkedAt: new Date().toISOString(),
        progress: 100,
        message: `Versão ${info?.version || ''} pronta para instalar.`.trim(),
      });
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
      u.quitAndInstall(false, true);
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
    start,
    stop,
    checkNow,
    download,
    installNow,
    setInstallOnIdle,
    notifyRunsIdle,
  };
}

module.exports = { createUpdater };
