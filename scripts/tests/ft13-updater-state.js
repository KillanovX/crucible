// FT-13: máquina de estados de auto-update (desktop/updater.js) e trava de execução durante benchmark ativo.
const { EventEmitter } = require('events');
const { createUpdater } = require('../../desktop/updater');
const { checker, sleep } = require('./_helper');

class MockAutoUpdater extends EventEmitter {
  constructor() {
    super();
    this.checkCalls = 0;
    this.installCalls = 0;
    this.lastInstallArgs = null;
    this.autoDownload = false;
    this.autoInstallOnAppQuit = false;
  }
  async checkForUpdates() {
    this.checkCalls++;
    this.emit('checking-for-update');
  }
  async downloadUpdate() {}
  quitAndInstall(isSilent, isForceRunAfter) {
    this.installCalls++;
    this.lastInstallArgs = { isSilent, isForceRunAfter };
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
  t.ok('bindEvents ativa autoDownload e autoInstallOnAppQuit', mock.autoDownload === true && mock.autoInstallOnAppQuit === true);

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
  t.ok(
    'quitAndInstall é chamado em modo silencioso com reabertura automática (true, true)',
    mock.lastInstallArgs?.isSilent === true && mock.lastInstallArgs?.isForceRunAfter === true,
    mock.lastInstallArgs,
  );

  // 5. Tratamento de erro não quebra estado e sanitiza dump 404/headers
  mock.emit('error', new Error('sem rede'));
  t.ok('evento de erro transita para status error preservando mensagem', up.getState().status === 'error' && up.getState().message === 'sem rede');
  mock.emit('error', new Error('404 "method: GET url: https://github.com/KillanovX/crucible/releases.atom" Headers: { "set-cookie": ["secret"] }'));
  t.ok('erro 404 de releases é sanitizado sem expor headers/cookies', up.getState().status === 'error' && !/set-cookie|Headers:/i.test(up.getState().message), up.getState().message);

  // 6. Normalização de release notes (texto simples, HTML e array por versão)
  const {
    createUpdater: createUpdaterLocal,
    normalizeReleaseNotes,
  } = require('../../desktop/updater');
  const { buildReleaseNotes } = require('../generate-release-notes');

  const htmlNorm = normalizeReleaseNotes('<h3>Novidades</h3><ul><li>Item <strong>A</strong> &amp; <code>b</code></li></ul><p>Fim</p>');
  t.ok(
    'normalizeReleaseNotes converte HTML em Markdown legível',
    htmlNorm.includes('### Novidades') && htmlNorm.includes('- Item **A** & `b`') && htmlNorm.includes('Fim'),
    htmlNorm,
  );
  const arrNorm = normalizeReleaseNotes([
    { version: '0.2.3', note: '<p>Nota 3</p>' },
    { version: '0.2.2', releaseNotes: 'Nota 2' },
  ]);
  t.ok(
    'normalizeReleaseNotes formata array de notas por versão',
    arrNorm.includes('0.2.3') && arrNorm.includes('Nota 3') && arrNorm.includes('Nota 2'),
    arrNorm,
  );

  // 7. Preserva releaseNotes em update-available/downloaded e faz fallback assíncrono via fetchReleaseNotesFn
  const { EventEmitter: EE } = require('events');
  const stubAuto = new EE();
  stubAuto.checkForUpdates = async () => ({ updateInfo: { version: '0.2.99' } });
  stubAuto.downloadUpdate = async () => {};
  stubAuto.quitAndInstall = () => {};

  let fetchedTag = null;
  const upNotes = createUpdaterLocal({
    isPackaged: true,
    autoUpdater: stubAuto,
    getSetting: () => false,
    logger: { info() {}, warn() {}, error() {} },
    fetchReleaseNotesFn: async (tag) => {
      fetchedTag = tag;
      return {
        name: `Crucible ${tag}`,
        notes: '### Novidades\n- Filtro global (`abc1234`)',
        url: `https://github.com/KillanovX/crucible/releases/tag/${tag}`,
      };
    },
    fetchReleasesHistoryFn: async (limit) => ([
      {
        version: '0.2.99',
        tagName: 'v0.2.99',
        name: 'Crucible v0.2.99',
        notes: '### Novidades\n- Item 1',
        htmlUrl: 'https://github.com/KillanovX/crucible/releases/tag/v0.2.99',
      },
      {
        version: '0.2.21',
        tagName: 'v0.2.21',
        name: 'Crucible v0.2.21',
        notes: '### Correções\n- Ajuste prévio',
        htmlUrl: 'https://github.com/KillanovX/crucible/releases/tag/v0.2.21',
      },
    ].slice(0, limit)),
  });
  upNotes.start();

  stubAuto.emit('update-available', {
    version: '0.2.99',
    releaseName: '',
    releaseNotes: '',
  });
  await new Promise((r) => setTimeout(r, 30));
  const afterAvail = upNotes.getState();
  t.ok(
    'update-available sem notas aciona fetchReleaseNotesFn e popula releaseNotes',
    fetchedTag === 'v0.2.99'
      && afterAvail.status === 'available'
      && typeof afterAvail.releaseNotes === 'string'
      && afterAvail.releaseNotes.includes('Filtro global')
      && String(afterAvail.releaseUrl || '').endsWith('/v0.2.99'),
    afterAvail,
  );

  stubAuto.emit('update-downloaded', {
    version: '0.2.99',
    releaseName: 'Crucible v0.2.99',
    releaseNotes: '<p>Pronto para instalar</p>',
  });
  await new Promise((r) => setTimeout(r, 10));
  const afterDown = upNotes.getState();
  t.ok(
    'update-downloaded preserva e normaliza releaseNotes no estado downloaded',
    afterDown.status === 'downloaded' && typeof afterDown.releaseNotes === 'string' && afterDown.releaseNotes.includes('Pronto para instalar'),
    afterDown,
  );

  const hist = typeof upNotes.getReleaseHistory === 'function' ? await upNotes.getReleaseHistory(5) : null;
  t.ok(
    'getReleaseHistory retorna histórico de versões',
    Array.isArray(hist) && hist.length === 2 && hist[0].tagName === 'v0.2.99',
    hist,
  );

  // 8. Gerador automático de release notes categorizadas em PT-BR
  const genMd = buildReleaseNotes({
    target: 'desktop',
    version: '0.2.22',
    sha: '1234567890abcdef',
    prevTag: 'v0.2.21',
    commits: [
      { shortSha: 'aaa1111', subject: 'feat(bench): adiciona filtro por tags', body: '- Suporta tag múltipla' },
      { shortSha: 'bbb2222', subject: 'fix(updater): corrige sanitização de erro', body: '' },
      { shortSha: 'ccc3333', subject: 'chore: organiza scripts', body: '' },
    ],
  });
  t.ok(
    'buildReleaseNotes categoriza commits e inclui comparação completa com tag anterior',
    genMd.includes('### Novidades')
      && genMd.includes('### Correções')
      && genMd.includes('### Melhorias e ajustes')
      && genMd.includes('Suporta tag múltipla')
      && genMd.includes('https://github.com/KillanovX/crucible/compare/v0.2.21...v0.2.22'),
    genMd,
  );

  upNotes.stop();
  up.stop();
  t.end();
})();
