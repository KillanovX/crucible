// FT-13: máquina de estados de auto-update (desktop/updater.js) e trava de execução durante benchmark ativo.
const { EventEmitter } = require('events');
const { createUpdater } = require('../../desktop/updater');
const { checker, sleep } = require('./_helper');

class MockAutoUpdater extends EventEmitter {
  constructor() {
    super();
    this.checkCalls = 0;
    this.installCalls = 0;
    this.autoDownload = false;
    this.autoInstallOnAppQuit = false;
  }
  async checkForUpdates() {
    this.checkCalls++;
    this.emit('checking-for-update');
  }
  async downloadUpdate() {}
  quitAndInstall() {
    this.installCalls++;
  }
}

(async () => {
  const t = checker('FT-13: estados do auto-update e trava de benchmark ativo');

  // 1. Modo dev não chama autoUpdater
  const devUp = createUpdater({ isPackaged: false });
  t.ok('modo dev inicia com status dev', devUp.getState().status === 'dev');
  const devChk = await devUp.checkNow();
  t.ok('checkNow em modo dev mantém status dev sem erro', devChk.status === 'dev');

  // 2. Transições completas em modo empacotado + mock
  const mock = new MockAutoUpdater();
  let active = false;
  let beforeInstallCalled = 0;
  const seen = [];
  const up = createUpdater({
    autoUpdater: mock,
    isPackaged: true,
    getSetting: () => true,
    hasActiveRuns: () => active,
    onStateChange: (s) => seen.push(s.status),
    onBeforeInstall: async () => { beforeInstallCalled++; },
    idleDelayMs: 30,
  });

  await up.checkNow();
  t.ok('checkNow dispara checking-for-update no mock', mock.checkCalls === 1 && up.getState().status === 'checking');

  mock.emit('update-available', { version: '0.2.42', releaseDate: '2026-11-29T00:00:00.000Z' });
  t.ok('update-available muda status para available com versão', up.getState().status === 'available' && up.getState().version === '0.2.42');

  mock.emit('download-progress', { percent: 63.6 });
  t.ok('download-progress atualiza status e progresso inteiro', up.getState().status === 'downloading' && up.getState().progress === 64);

  mock.emit('update-downloaded', { version: '0.2.42' });
  t.ok('update-downloaded deixa pronto com progress=100', up.getState().status === 'downloaded' && up.getState().progress === 100);

  // 3. Trava de execução ativa
  active = true;
  const deferred = await up.installNow();
  t.ok('installNow é bloqueado quando hasActiveRuns() === true', deferred.ok === false && deferred.deferred === true && deferred.reason === 'active-runs' && mock.installCalls === 0);
  t.ok('installOnIdle fica ativado após bloqueio', up.getState().installOnIdle === true);

  // 4. Ao terminar runs e chamar notifyRunsIdle, instala após delay
  active = false;
  up.notifyRunsIdle();
  await sleep(80);
  t.ok('notifyRunsIdle dispara onBeforeInstall e quitAndInstall quando fica ocioso', beforeInstallCalled === 1 && mock.installCalls === 1, `before=${beforeInstallCalled} install=${mock.installCalls}`);

  // 5. Tratamento de erro não quebra estado e sanitiza dump 404/headers
  mock.emit('error', new Error('sem rede'));
  t.ok('evento de erro transita para status error preservando mensagem', up.getState().status === 'error' && up.getState().message === 'sem rede');
  mock.emit('error', new Error('404 "method: GET url: https://github.com/KillanovX/crucible/releases.atom" Headers: { "set-cookie": ["secret"] }'));
  t.ok('erro 404 de releases é sanitizado sem expor headers/cookies', up.getState().status === 'error' && !/set-cookie|Headers:/i.test(up.getState().message), up.getState().message);

  up.stop();
  t.end();
})();
