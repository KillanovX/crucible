// Processo principal do Crucible Desktop (Electron).
const fs = require('fs');
const path = require('path');
const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  Notification,
  dialog,
  ipcMain,
  shell,
  screen,
  nativeTheme,
  nativeImage,
  powerSaveBlocker,
} = require('electron');

const { enrichWindowsPath } = require('./path-env');
const { createSecretStore } = require('./secrets');
const { createServer } = require('../server');
const { integrityCheck } = require('../lib/db');

let createUpdater = null;
try { ({ createUpdater } = require('./updater')); } catch {}

app.setName('Crucible');
if (process.platform === 'win32') app.setAppUserModelId('com.killanovx.crucible');

const IS_SMOKE = !!process.env.CRUCIBLE_DESKTOP_SMOKE_OUT;
if (!IS_SMOKE && !app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

enrichWindowsPath();

const bootstrapDir = app.getPath('userData');
const bootstrapFile = path.join(bootstrapDir, 'bootstrap.json');
const customDataDirEnv = process.env.CRUCIBLE_DATA_DIR ? path.resolve(process.env.CRUCIBLE_DATA_DIR) : null;

function readBootstrap() {
  if (customDataDirEnv) return { dataDir: customDataDirEnv };
  try {
    const raw = JSON.parse(fs.readFileSync(bootstrapFile, 'utf8'));
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

function writeBootstrap(patch) {
  if (customDataDirEnv) return; // testes E2E isolados nunca gravam no bootstrap real do usuário
  const cur = readBootstrap();
  const next = { ...cur, ...patch };
  fs.mkdirSync(bootstrapDir, { recursive: true });
  const tmp = `${bootstrapFile}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2));
  fs.renameSync(tmp, bootstrapFile);
}

function loadBuildInfo(rootDir, resourcesDir) {
  const candidates = [
    path.join(resourcesDir, 'desktop', 'build-info.json'),
    path.join(rootDir, 'desktop', 'build-info.json'),
  ];
  for (const f of candidates) {
    try {
      if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
    } catch {}
  }
  return { version: app.getVersion(), commitSha: null, shortSha: app.isPackaged ? 'release' : 'dev', builtAt: null };
}

function validBounds(b) {
  if (!b || !Number.isFinite(b.width) || !Number.isFinite(b.height)) return null;
  const w = Math.max(1024, Math.round(b.width));
  const h = Math.max(680, Math.round(b.height));
  if (Number.isFinite(b.x) && Number.isFinite(b.y)) {
    const displays = screen.getAllDisplays();
    const visible = displays.some((d) => {
      const a = d.workArea;
      return b.x < a.x + a.width - 80 && b.x + w > a.x + 80 && b.y < a.y + a.height - 60 && b.y + h > a.y + 40;
    });
    if (visible) return { x: Math.round(b.x), y: Math.round(b.y), width: w, height: h, maximized: !!b.maximized };
  }
  return { width: w, height: h, maximized: !!b.maximized };
}

const TITLEBAR_THEMES = {
  light: { color: '#F3F3F5', symbolColor: '#111111' },
  dark: { color: '#09090B', symbolColor: '#EDEDED' },
};

let mainWindow = null;
let tray = null;
let srv = null;
let updater = null;
let isQuitting = false;
let activeCount = 0;
let remoteSnapshot = { enabled: false, keepAwake: 'always', relayState: 'disabled', connectedCount: 0 };
let powerBlockerId = null;
let notifiedBgHide = false;
let dataDir = customDataDirEnv || readBootstrap().dataDir || bootstrapDir;

const rootDir = app.getAppPath();
const resourcesDir = app.isPackaged ? process.resourcesPath : rootDir;
const buildInfo = loadBuildInfo(rootDir, resourcesDir);

function syncPowerSaveBlocker() {
  const mode = remoteSnapshot?.keepAwake || 'always';
  const remoteOn = !!remoteSnapshot?.enabled;
  const hasSched = !!srv?.hasScheduledPending?.();
  const keepAwakeSched = srv?.store?.getSetting('desktop.keepAwakeForSchedules', true) !== false;
  const busy = activeCount > 0 || !!srv?.hasActiveRuns();
  const shouldKeepAwake = (mode === 'always' && remoteOn) || (mode === 'when_active' && busy) || (hasSched && keepAwakeSched);

  if (shouldKeepAwake) {
    if (powerBlockerId === null || !powerSaveBlocker.isStarted(powerBlockerId)) {
      powerBlockerId = powerSaveBlocker.start('prevent-app-suspension');
    }
  } else if (powerBlockerId !== null) {
    try {
      if (powerSaveBlocker.isStarted(powerBlockerId)) powerSaveBlocker.stop(powerBlockerId);
    } catch {}
    powerBlockerId = null;
  }
}

function resolveAppIcon() {
  const candidates = [
    path.join(resourcesDir, 'desktop', 'assets', 'icon.ico'),
    path.join(rootDir, 'desktop', 'assets', 'icon.ico'),
    path.join(rootDir, 'public', 'apple-touch-icon.png'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      const img = nativeImage.createFromPath(c);
      if (!img.isEmpty()) return img;
    }
  }
  return undefined;
}

function resolveTrayIcon() {
  const candidates = [
    path.join(resourcesDir, 'desktop', 'assets', 'tray.ico'),
    path.join(rootDir, 'desktop', 'assets', 'tray.ico'),
    path.join(rootDir, 'public', 'apple-touch-icon.png'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      const img = nativeImage.createFromPath(c);
      if (!img.isEmpty()) return img.resize({ width: 16, height: 16 });
    }
  }
  return nativeImage.createEmpty();
}

function showWindow(hash = null) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  if (hash) {
    mainWindow.webContents.executeJavaScript(`location.hash = ${JSON.stringify(hash)};`).catch(() => {});
  }
}

function updateTrayMenu() {
  if (!tray) return;
  const hasSched = !!srv?.hasScheduledPending?.();
  const schedJobs = hasSched ? (srv?.store?.listScheduledJobs?.() || []).filter((j) => ['pending', 'waiting_quota', 'waiting_window', 'running'].includes(j.status)) : [];
  const waitingQuotaCount = schedJobs.filter((j) => j.status === 'waiting_quota').length;
  const statusLabel = activeCount > 0
    ? `${activeCount} execução${activeCount > 1 ? 'ões' : ''} ativa${activeCount > 1 ? 's' : ''}`
    : 'Ocioso';
  const schedLabel = schedJobs.length > 0
    ? (waitingQuotaCount > 0
      ? `Fila agendada: ${schedJobs.length} aguardando reset 5h`
      : `Fila agendada: ${schedJobs.length} aguardando`)
    : null;
  let remoteLabel = 'Acesso remoto: desligado';
  if (remoteSnapshot?.enabled) {
    const relayPart = remoteSnapshot.relayState === 'connected' ? ' + relay' : '';
    const conn = Number(remoteSnapshot.connectedCount) || 0;
    const devPart = conn > 0 ? ` · ${conn} conectado${conn > 1 ? 's' : ''}` : '';
    remoteLabel = `Acesso remoto: LAN${relayPart}${devPart}`;
  }
  const menu = Menu.buildFromTemplate([
    { label: 'Abrir Crucible', click: () => showWindow() },
    { label: statusLabel, enabled: false },
    ...(schedLabel ? [{ label: schedLabel, enabled: false }] : []),
    { label: remoteLabel, click: () => showWindow('#/settings') },
    { type: 'separator' },
    {
      label: 'Verificar atualizações',
      click: () => {
        showWindow('#/settings');
        updater?.checkNow?.();
      },
    },
    { type: 'separator' },
    {
      label: 'Sair',
      click: async () => {
        if (srv?.hasActiveRuns() || srv?.hasScheduledPending?.()) {
          showWindow();
          const res = await dialog.showMessageBox(mainWindow, {
            type: 'warning',
            buttons: ['Continuar rodando', 'Cancelar e sair'],
            defaultId: 0,
            cancelId: 0,
            title: 'Benchmarks ou agendamentos pendentes',
            message: 'Há benchmarks em execução ou agendamentos pendentes.',
            detail: 'Se você sair agora, os processos ativos serão interrompidos e a fila agendada ficará pausada.',
          });
          if (res.response !== 1) return;
        }
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
  const tipParts = ['Crucible'];
  if (activeCount > 0) tipParts.push(statusLabel);
  if (schedLabel) tipParts.push(schedLabel);
  if (remoteSnapshot?.enabled) tipParts.push('Remoto ativo');
  tray.setToolTip(tipParts.join(' — '));
}

function handleServerEvent(evt) {
  if (!evt || typeof evt !== 'object') return;
  if (evt.type === 'remote_status' && evt.remote) {
    remoteSnapshot = evt.remote;
    syncPowerSaveBlocker();
    updateTrayMenu();
    return;
  }
  if (evt.type === 'active_changed') {
    activeCount = Number(evt.count) || 0;
    syncPowerSaveBlocker();
    updateTrayMenu();
    if (activeCount === 0 && !srv?.hasActiveRuns() && !srv?.hasScheduledPending?.()) updater?.notifyRunsIdle?.();
    return;
  }
  if (evt.type === 'run_finished' && evt.run) {
    if (Notification.isSupported() && (!mainWindow || !mainWindow.isVisible() || !mainWindow.isFocused())) {
      const done = (evt.run.instances || []).filter((i) => i.status === 'done').length;
      const total = (evt.run.instances || []).length;
      const n = new Notification({
        title: 'Benchmark concluído',
        body: `${evt.run.name || evt.run.promptRef?.title || 'Execução'} (${done}/${total} concluídas)`,
        icon: resolveAppIcon(),
      });
      n.on('click', () => showWindow(`#/run/${encodeURIComponent(evt.run.id)}`));
      n.show();
    }
  }
  if (evt.type === 'suite_finished' && evt.suite) {
    if (Notification.isSupported() && (!mainWindow || !mainWindow.isVisible() || !mainWindow.isFocused())) {
      const n = new Notification({
        title: 'Suíte concluída',
        body: evt.suite.name || 'Todos os prompts da suíte terminaram.',
        icon: resolveAppIcon(),
      });
      n.on('click', () => showWindow(`#/suite/${encodeURIComponent(evt.suite.id)}`));
      n.show();
    }
  }
  if (evt.type === 'guardrail_alert' && evt.alert && evt.alert.severity === 'danger') {
    if (Notification.isSupported() && (!mainWindow || !mainWindow.isVisible() || !mainWindow.isFocused())) {
      const n = new Notification({
        title: 'Alerta Crucible',
        body: evt.alert.message || 'Um limite configurado foi atingido durante a execução.',
        icon: resolveAppIcon(),
      });
      if (evt.alert.runId) {
        n.on('click', () => showWindow(`#/run/${encodeURIComponent(evt.alert.runId)}`));
      }
      n.show();
    }
  }
  if (['schedule_started', 'schedule_waiting', 'schedule_paused', 'schedule_done', 'schedule_failed', 'schedule_resumed'].includes(evt.type)) {
    syncPowerSaveBlocker();
    updateTrayMenu();
    if (evt.type === 'schedule_done' && !srv?.hasActiveRuns() && !srv?.hasScheduledPending?.()) {
      updater?.notifyRunsIdle?.();
    }
    if (Notification.isSupported() && (!mainWindow || !mainWindow.isVisible() || !mainWindow.isFocused())) {
      const titles = {
        schedule_started: 'Agendamento iniciado',
        schedule_resumed: 'Agendamento retomado',
        schedule_waiting: 'Agendamento em espera',
        schedule_paused: 'Agendamento pausado',
        schedule_done: 'Agendamento concluído',
        schedule_failed: 'Falha no agendamento',
      };
      const n = new Notification({
        title: titles[evt.type] || 'Fila agendada',
        body: evt.message || evt.job?.title || 'Status atualizado.',
        icon: resolveAppIcon(),
      });
      n.on('click', () => {
        if (evt.job?.resultSuiteId) showWindow(`#/suite/${encodeURIComponent(evt.job.resultSuiteId)}`);
        else if (evt.job?.resultRunId) showWindow(`#/run/${encodeURIComponent(evt.job.resultRunId)}`);
        else showWindow();
      });
      n.show();
    }
  }
}

async function startBackend(targetDataDir) {
  dataDir = path.resolve(targetDataDir);
  const secretStore = createSecretStore(dataDir);
  const server = createServer({
    rootDir,
    resourcesDir,
    dataDir,
    port: 0,
    previewPort: 0,
    isDesktop: true,
    secretStore,
    buildInfo,
    onEvent: handleServerEvent,
  });
  await server.start();
  return server;
}

function applyTitleBarTheme(resolved) {
  if (!mainWindow || mainWindow.isDestroyed() || typeof mainWindow.setTitleBarOverlay !== 'function') return;
  const t = resolved === 'light' ? TITLEBAR_THEMES.light : TITLEBAR_THEMES.dark;
  try {
    mainWindow.setTitleBarOverlay({ ...t, height: 36 });
  } catch {}
}

function initialTheme() {
  const stored = srv?.store?.getSetting('ui.theme', 'dark');
  if (stored === 'light') return 'light';
  if (stored === 'system') return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  return 'dark';
}

function createMainWindow(appOrigin) {
  const savedBounds = validBounds(readBootstrap().windowBounds);
  const theme = initialTheme();
  const win = new BrowserWindow({
    width: savedBounds?.width || 1380,
    height: savedBounds?.height || 860,
    ...(savedBounds?.x !== undefined ? { x: savedBounds.x, y: savedBounds.y } : {}),
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: theme === 'light' ? '#F3F3F5' : '#09090B',
    icon: resolveAppIcon(),
    titleBarStyle: 'hidden',
    titleBarOverlay: { ...(theme === 'light' ? TITLEBAR_THEMES.light : TITLEBAR_THEMES.dark), height: 36 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
    },
  });

  if (savedBounds?.maximized) win.maximize();

  const ses = win.webContents.session;
  const isLocalAppOrigin = (urlStr) => {
    try { return new URL(String(urlStr || '')).origin === appOrigin; } catch { return false; }
  };
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
    if (permission === 'media' || permission === 'audioCapture') {
      return isLocalAppOrigin(requestingOrigin);
    }
    return false;
  });
  ses.setPermissionRequestHandler((wc, permission, callback, details) => {
    const reqOrigin = details?.requestingUrl || wc?.getURL?.() || '';
    if (permission === 'media' || permission === 'audioCapture') {
      const types = Array.isArray(details?.mediaTypes) ? details.mediaTypes : null;
      const audioOnly = !types || types.every((t) => t === 'audio');
      callback(isLocalAppOrigin(reqOrigin) && audioOnly);
      return;
    }
    callback(false);
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(appOrigin)) {
      e.preventDefault();
      if (url.startsWith('http://') || url.startsWith('https://')) shell.openExternal(url);
    }
  });

  let saveTimer = null;
  const saveBoundsSoon = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (win.isDestroyed()) return;
      const maximized = win.isMaximized();
      const b = maximized ? win.getNormalBounds() : win.getBounds();
      writeBootstrap({ windowBounds: { ...b, maximized } });
    }, 300);
  };
  win.on('resize', saveBoundsSoon);
  win.on('move', saveBoundsSoon);

  win.on('close', (e) => {
    if (isQuitting) return;
    const hasActive = !!srv?.hasActiveRuns();
    const hasSched = !!srv?.hasScheduledPending?.();
    const keepInTray = hasActive || hasSched || !!srv?.isRemoteEnabled();
    if (keepInTray) {
      e.preventDefault();
      win.hide();
      if (!notifiedBgHide && Notification.isSupported()) {
        notifiedBgHide = true;
        new Notification({
          title: 'Crucible continua rodando',
          body: hasActive
            ? 'Os benchmarks continuam em segundo plano na bandeja do sistema.'
            : hasSched
              ? 'A fila de agendamentos continua aguardando em segundo plano na bandeja do sistema.'
              : 'O acesso remoto continua ativo em segundo plano na bandeja do sistema.',
          icon: resolveAppIcon(),
        }).show();
      }
      return;
    }
    isQuitting = true;
    app.quit();
  });

  win.once('ready-to-show', () => {
    if (!IS_SMOKE) win.show();
  });

  win.loadURL(appOrigin);
  return win;
}

function registerIpc() {
  ipcMain.handle('desktop:get-info', () => ({
    version: buildInfo.version || app.getVersion(),
    buildInfo,
    dataDir,
    isPackaged: app.isPackaged,
    port: srv?.getPort(),
    previewPort: srv?.getPreviewPort(),
  }));

  ipcMain.handle('desktop:set-titlebar-theme', (_ev, resolved) => {
    applyTitleBarTheme(resolved);
    return true;
  });

  ipcMain.handle('desktop:open-data-dir', async () => {
    fs.mkdirSync(dataDir, { recursive: true });
    await shell.openPath(dataDir);
    return { ok: true, dataDir };
  });

  ipcMain.handle('desktop:pick-folder', async (_ev, title) => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: title || 'Selecionar pasta',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths?.[0]) return { cancelled: true };
    return { cancelled: false, folderPath: res.filePaths[0] };
  });

  ipcMain.handle('desktop:pick-backup-file', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Selecionar arquivo de backup do Crucible',
      properties: ['openFile'],
      filters: [
        { name: 'Backups do Crucible', extensions: ['db', 'zip'] },
        { name: 'Todos os arquivos', extensions: ['*'] },
      ],
    });
    if (res.canceled || !res.filePaths?.[0]) return { cancelled: true };
    return { cancelled: false, filePath: res.filePaths[0] };
  });

  ipcMain.handle('desktop:save-backup-file', async (_ev, opts) => {
    const inc = !!opts?.includeWorkspaces;
    const stamp = new Date().toISOString().slice(0, 10);
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Salvar backup do Crucible',
      defaultPath: path.join(app.getPath('documents') || dataDir, `crucible-backup-${stamp}.${inc ? 'zip' : 'db'}`),
      filters: inc
        ? [{ name: 'Pacote completo (.zip)', extensions: ['zip'] }]
        : [{ name: 'Banco SQLite (.db)', extensions: ['db'] }],
    });
    if (res.canceled || !res.filePath) return { cancelled: true };
    return { cancelled: false, filePath: res.filePath };
  });

  ipcMain.handle('desktop:change-data-dir', async () => {
    if (srv?.hasActiveRuns()) {
      return { error: 'Encerre os benchmarks em andamento antes de alterar a pasta de dados.' };
    }
    const pick = await dialog.showOpenDialog(mainWindow, {
      title: 'Escolher nova pasta de dados do Crucible',
      defaultPath: dataDir,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (pick.canceled || !pick.filePaths?.[0]) return { cancelled: true };
    const newDir = path.resolve(pick.filePaths[0]);
    if (newDir === path.resolve(dataDir)) return { cancelled: true };

    fs.mkdirSync(newDir, { recursive: true });
    const newDbPath = path.join(newDir, 'crucible.db');
    srv.db.backupTo(newDbPath);
    const chk = integrityCheck(newDbPath);
    if (!chk.ok) throw new Error(chk.error || 'Falha ao validar banco copiado.');

    const copyIfExists = (name) => {
      const src = path.join(dataDir, name);
      const dst = path.join(newDir, name);
      if (fs.existsSync(src)) fs.cpSync(src, dst, { recursive: true, force: true });
    };
    for (const sub of ['workspaces', 'logs', 'verify', 'shares', 'backups', 'skills', 'custom-prompts', 'whisper', 'secrets.enc', 'cloudflare.json', 'cloudflare-relay.json', 'remote-host.json']) {
      copyIfExists(sub);
    }

    writeBootstrap({ dataDir: newDir });
    await srv.close();
    srv = await startBackend(newDir);
    remoteSnapshot = srv.getRemoteStatus();
    syncPowerSaveBlocker();
    updateTrayMenu();
    const nextOrigin = `http://127.0.0.1:${srv.getPort()}`;
    await mainWindow.loadURL(nextOrigin);
    return { ok: true, dataDir: newDir };
  });

  ipcMain.handle('desktop:export-pdf', async (_ev, opts) => {
    const port = srv?.getPort?.();
    if (!port) return { error: 'Servidor local indisponível.' };
    const appOrigin = `http://127.0.0.1:${port}`;
    let parsedUrl;
    try {
      parsedUrl = new URL(String(opts?.reportUrl || ''), appOrigin);
    } catch {
      return { error: 'Endereço de relatório inválido.' };
    }
    if (parsedUrl.origin !== appOrigin || !/^\/api\/(runs|suites)\/[^/]+\/report$/.test(parsedUrl.pathname)) {
      return { error: 'URL de relatório não autorizada para exportação PDF.' };
    }
    const defaultName = String(opts?.defaultFilename || 'crucible-relatorio.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
    const pick = await dialog.showSaveDialog(mainWindow, {
      title: 'Exportar relatório em PDF',
      defaultPath: path.join(app.getPath('documents') || dataDir, defaultName.endsWith('.pdf') ? defaultName : `${defaultName}.pdf`),
      filters: [{ name: 'Documento PDF', extensions: ['pdf'] }],
    });
    if (pick.canceled || !pick.filePath) return { cancelled: true };

    const win = new BrowserWindow({
      show: false,
      width: 1120,
      height: 1580,
      webPreferences: {
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
      },
    });
    try {
      await win.loadURL(parsedUrl.toString());
      await win.webContents.executeJavaScript('document.fonts && document.fonts.ready ? document.fonts.ready.then(() => true) : true');
      const pdfBuf = await win.webContents.printToPDF({
        printBackground: true,
        pageSize: 'A4',
        preferCSSPageSize: true,
      });
      fs.writeFileSync(pick.filePath, pdfBuf);
      return { ok: true, filePath: pick.filePath, bytes: pdfBuf.length };
    } finally {
      try { if (!win.isDestroyed()) win.close(); } catch {}
    }
  });

  ipcMain.handle('desktop:updates-get-state', () => updater?.getState?.() || { status: 'dev' });
  ipcMain.handle('desktop:updates-check', () => updater?.checkNow?.() || { status: 'dev' });
  ipcMain.handle('desktop:updates-download', () => updater?.download?.() || { ok: false });
  ipcMain.handle('desktop:updates-install', () => updater?.installNow?.() || { ok: false });
  ipcMain.handle('desktop:updates-install-on-idle', (_ev, v) => updater?.setInstallOnIdle?.(v) || { ok: false });
  ipcMain.handle('desktop:updates-history', () => updater?.getReleaseHistory?.() || []);
}

app.on('second-instance', () => {
  showWindow();
});

app.whenReady().then(async () => {
  try {
    srv = await startBackend(dataDir);
    remoteSnapshot = srv.getRemoteStatus();
    syncPowerSaveBlocker();
    const appOrigin = `http://127.0.0.1:${srv.getPort()}`;
    registerIpc();
    mainWindow = createMainWindow(appOrigin);

    if (!IS_SMOKE) {
      tray = new Tray(resolveTrayIcon());
      tray.on('click', () => showWindow());
      updateTrayMenu();
    }

    if (typeof createUpdater === 'function') {
      updater = createUpdater({
        isPackaged: app.isPackaged,
        getSetting: (k, d) => srv?.store?.getSetting(k, d),
        hasActiveRuns: () => !!(srv?.hasActiveRuns() || srv?.hasScheduledPending?.()),
        onStateChange: (st) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('desktop:update-state', st);
          }
        },
        onBeforeInstall: async () => {
          isQuitting = true;
          cleanedUp = true;
          if (powerBlockerId !== null) {
            try { if (powerSaveBlocker.isStarted(powerBlockerId)) powerSaveBlocker.stop(powerBlockerId); } catch {}
            powerBlockerId = null;
          }
          try { await srv?.close(); } catch {}
          try { tray?.destroy(); } catch {}
        },
      });
      if (!IS_SMOKE) updater.start();
    }

    if (IS_SMOKE) {
      mainWindow.webContents.once('did-fail-load', (_e, code, desc) => {
        try { fs.writeFileSync(process.env.CRUCIBLE_DESKTOP_SMOKE_OUT, JSON.stringify({ error: `load failed (${code}): ${desc}` })); } catch {}
        isQuitting = true;
        app.quit();
      });
      mainWindow.webContents.once('did-finish-load', async () => {
        try {
          await new Promise((r) => setTimeout(r, 700));
          const check = await mainWindow.webContents.executeJavaScript(`(async () => {
            const r = await fetch('/api/config');
            const cfg = await r.json();
            return {
              status: r.status,
              isDesktop: !!cfg.isDesktop,
              hasDesktopClass: document.documentElement.classList.contains('is-desktop'),
              hasBridge: !!window.crucibleDesktop?.isDesktop,
              providers: Object.keys(cfg.providers || {}).length,
              title: document.title,
            };
          })()`);
          const report = {
            ...check,
            port: srv.getPort(),
            previewPort: srv.getPreviewPort(),
            dataDir,
            dbExists: fs.existsSync(path.join(dataDir, 'crucible.db')),
          };
          fs.writeFileSync(process.env.CRUCIBLE_DESKTOP_SMOKE_OUT, JSON.stringify(report, null, 2));
        } catch (err) {
          fs.writeFileSync(process.env.CRUCIBLE_DESKTOP_SMOKE_OUT, JSON.stringify({ error: err.message }));
        } finally {
          isQuitting = true;
          app.quit();
        }
      });
    }
  } catch (e) {
    console.error('Falha ao iniciar Crucible Desktop:', e);
    if (IS_SMOKE) {
      try { fs.writeFileSync(process.env.CRUCIBLE_DESKTOP_SMOKE_OUT, JSON.stringify({ error: e.message })); } catch {}
    } else {
      dialog.showErrorBox('Erro ao iniciar o Crucible', e.message || String(e));
    }
    isQuitting = true;
    app.quit();
  }
});

let cleanedUp = false;
app.on('before-quit', async (e) => {
  if (cleanedUp) return;
  e.preventDefault();
  isQuitting = true;
  cleanedUp = true;
  if (powerBlockerId !== null) {
    try { if (powerSaveBlocker.isStarted(powerBlockerId)) powerSaveBlocker.stop(powerBlockerId); } catch {}
    powerBlockerId = null;
  }
  try { await srv?.close(); } catch {}
  try { tray?.destroy(); } catch {}
  app.quit();
});

app.on('window-all-closed', () => {
  // Mantém o processo na bandeja se houver benchmark rodando ou acesso remoto ativo; caso contrário encerra.
  if (isQuitting || (!srv?.hasActiveRuns() && !srv?.isRemoteEnabled())) {
    isQuitting = true;
    app.quit();
  }
});
