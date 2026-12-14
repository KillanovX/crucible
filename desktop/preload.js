// Bridge isolada (contextIsolation: true, sandbox: true) exposta apenas na origem principal do app (nunca nos iframes CR-01).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('crucibleDesktop', {
  isDesktop: true,
  platform: process.platform,
  getInfo: () => ipcRenderer.invoke('desktop:get-info'),
  setTitleBarTheme: (resolvedTheme) => ipcRenderer.invoke('desktop:set-titlebar-theme', resolvedTheme),
  openDataDir: () => ipcRenderer.invoke('desktop:open-data-dir'),
  changeDataDir: () => ipcRenderer.invoke('desktop:change-data-dir'),
  pickFolder: (title) => ipcRenderer.invoke('desktop:pick-folder', title),
  pickBackupFile: () => ipcRenderer.invoke('desktop:pick-backup-file'),
  saveBackupFile: (includeWorkspaces) => ipcRenderer.invoke('desktop:save-backup-file', { includeWorkspaces }),
  exportPdf: (reportUrl, defaultFilename) => ipcRenderer.invoke('desktop:export-pdf', { reportUrl, defaultFilename }),
  updates: {
    getState: () => ipcRenderer.invoke('desktop:updates-get-state'),
    checkNow: () => ipcRenderer.invoke('desktop:updates-check'),
    download: () => ipcRenderer.invoke('desktop:updates-download'),
    installNow: () => ipcRenderer.invoke('desktop:updates-install'),
    setInstallOnIdle: (enabled) => ipcRenderer.invoke('desktop:updates-install-on-idle', !!enabled),
    getHistory: () => ipcRenderer.invoke('desktop:updates-history'),
    onState: (cb) => {
      if (typeof cb !== 'function') return () => {};
      const handler = (_ev, state) => cb(state);
      ipcRenderer.on('desktop:update-state', handler);
      return () => ipcRenderer.removeListener('desktop:update-state', handler);
    },
  },
});
