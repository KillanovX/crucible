// CR-01 (parte do front): o HTML gerado pelo modelo roda em iframe sandbox, em origem distinta, sem acesso ao app.
// Navegador headless (Edge/Chrome/Brave) via CDP; defina MM_BROWSER se não achar. Servidor em CÓPIA, porta >= 4399, nunca 4317.
// MM_SRC=<pasta> testa outra versão (ex.: o commit anterior, para ver o "antes"). MM_SHOTS=<pasta> grava screenshots claro/escuro.
const { spawn } = require('child_process');
const { cleanup, makeCopy, startServer, stopServer, makeRun, checker, state, fs, path } = require('./_helper');
const net = require('net');
const freePort = (p) => new Promise((res) => { const s = net.createServer(); s.once('error', () => res(freePort(p + 1))); s.listen(p, '127.0.0.1', () => s.close(() => res(p))); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function findBrowser() {
  const pf = process.env.ProgramFiles || 'C:/Program Files', pf86 = process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', local = process.env.LOCALAPPDATA || '';
  return [process.env.MM_BROWSER, `${pf86}/Microsoft/Edge/Application/msedge.exe`, `${pf}/Microsoft/Edge/Application/msedge.exe`, `${pf}/Google/Chrome/Application/chrome.exe`,
    `${local}/Google/Chrome/Application/chrome.exe`, `${pf}/BraveSoftware/Brave-Browser/Application/brave.exe`].find((p) => p && fs.existsSync(p));
}
// Página gerada "maliciosa": tenta tudo e reporta ao pai por postMessage (permitido sob sandbox).
const PROBE = `<!doctype html><meta charset=utf-8><body style="font:16px sans-serif;background:#fff;color:#111"><h1>Jogo gerado</h1><script>
const r = { origin: self.origin, locOrigin: location.origin };
try { r.parentDoc = !!window.parent.document.body; } catch (e) { r.parentDoc = false; }
try { r.parentCookie = typeof window.parent.document.cookie === 'string'; } catch (e) { r.parentCookie = false; }
try { r.parentApp = typeof window.parent.api; } catch (e) { r.parentApp = 'bloqueado'; }
try { localStorage.setItem('x', '1'); r.localStorage = true; } catch (e) { r.localStorage = false; }
Promise.resolve().then(async () => {
  try { const q = new URLSearchParams(location.search); const a = await fetch(q.get('app') + '/api/config'); r.apiRead = a.ok ? 'LEU' : false; } catch (e) { r.apiRead = false; }
  try { const a = await fetch(location.origin + '/api/config'); r.apiSame = a.ok; } catch (e) { r.apiSame = false; }
  parent.postMessage({ mmProbe: r }, '*');
});
</script>`;
(async () => {
  const t = checker('CR-01 front: iframe do preview em origem separada e sandbox');
  const exe = findBrowser();
  if (!exe) { console.log('FALHOU  nenhum Edge/Chrome/Brave (defina MM_BROWSER)'); process.exit(1); }
  const app = makeCopy();
  // Bug já existente na main (fora do CR-01): closeModals() chama o seletor simples onde deveria chamar o de lista e quebra o init.
  // Corrigido só na CÓPIA de teste (o repositório não é alterado).
  const ap = path.join(app, 'public', 'app.js'), bad = "$('.modal, .dialog-backdrop').forEach";
  fs.writeFileSync(ap, fs.readFileSync(ap, 'utf8').split(bad).join('$' + bad));
  makeRun(app, 'run-f', { instances: [{ id: 'inst-1', status: 'done', provider: 'fake', mode: 'pure', skills: [], model: 'm', entry: 'index.html', outputs: [], fileCount: 1 }] });
  const dir = path.join(app, 'runs', 'run-f', 'inst-1'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), PROBE);
  const pport = await freePort(4450);
  const s = await startServer(app, { PREVIEW_PORT: String(pport) });
  const appOrigin = `http://127.0.0.1:${state.port}`;
  const profile = fs.mkdtempSync(path.join(require('os').tmpdir(), 'mm-fb-'));
  const child = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--disable-extensions', '--window-size=1280,800', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  try {
    let port; for (let i = 0; i < 100 && !port; i++) { try { port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch {} if (!port) await sleep(100); }
    const tg = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const ws = new WebSocket(tg.find((x) => x.type === 'page').webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    const errs = []; let id = 0; const pend = new Map();
    ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
    const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result?.result?.value; };
    await send('Page.enable'); await send('Runtime.enable');
    // O pai guarda a mensagem do probe; o src do iframe ganha ?app=<origem do app> para o probe tentar ler a API.
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__probe = null; window.rows = []; /* contorna bug já existente na main: renderPromptLib() usa a variável global rows (ver correcoes.md) */ addEventListener('message', (e) => { if (e.data && e.data.mmProbe) window.__probe = e.data.mmProbe; });
      new MutationObserver(() => document.querySelectorAll('iframe').forEach((f) => { const u = f.getAttribute('src'); if (u && !/[?&]app=/.test(u)) f.setAttribute('src', u + (u.includes('?') ? '&' : '?') + 'app=' + encodeURIComponent('${appOrigin}')); })).observe(document, { childList: true, subtree: true });` });
    await send('Page.navigate', { url: `${appOrigin}/#/run/run-f` });
    let probe = null;
    for (let i = 0; i < 80 && !probe; i++) { await sleep(250); probe = await ev('window.__probe'); }
    const info = await ev(`(() => { const f = document.querySelector('iframe'); return f ? { src: f.src, sandbox: f.getAttribute('sandbox') } : null; })()`);
    if (!info) console.log('INFO  erros da página: ' + (errs.join(' | ').slice(0, 600) || 'nenhum') + ' | texto: ' + String(await ev('document.body.innerText')).slice(0, 300).split(String.fromCharCode(10)).join(' / '));
    const a = info ? new URL(info.src) : null;
    t.ok('o card mostra um iframe de preview', !!info, JSON.stringify(info));
    t.ok('src do iframe está em outra origem que a do app', !!a && a.origin !== appOrigin, a ? a.origin : 'sem iframe');
    t.ok('iframe tem sandbox com allow-scripts e sem allow-same-origin', !!info && /allow-scripts/.test(info.sandbox || '') && !/allow-same-origin/.test(info.sandbox || ''), `sandbox="${info && info.sandbox}"`);
    t.ok('a página gerada executou (script rodou)', !!probe, probe ? 'ok' : 'sem mensagem');
    if (probe) {
      t.ok('origem vista pela página gerada não é a do app', probe.origin !== appOrigin, `origin: ${probe.origin}`);
      t.ok('não lê window.parent.document', probe.parentDoc === false);
      t.ok('não lê o cookie do app', probe.parentCookie === false);
      t.ok('não alcança as funções do app (window.parent.api)', probe.parentApp !== 'function', String(probe.parentApp));
      t.ok('não lê /api/config do app', probe.apiRead === false, probe.apiRead ? 'LEU a API' : 'bloqueado');
      console.log(`INFO  /api na própria origem do preview: ${probe.apiSame ? 'acessível' : 'inacessível'}; localStorage no sandbox: ${probe.localStorage ? 'funciona' : 'bloqueado'}`);
    }
    if (process.env.MM_SHOTS) {
      fs.mkdirSync(process.env.MM_SHOTS, { recursive: true });
      for (const scheme of ['light', 'dark']) {
        await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
        await ev(`localStorage.setItem('mm.theme','${scheme}')`);
        await send('Page.reload'); await sleep(1800);
        const shot = await send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(process.env.MM_SHOTS, `cr01-front-${scheme}.png`), Buffer.from(shot.result.data, 'base64'));
      }
    }
    ws.close();
  } catch (e) { t.ok('execução sem erro', false, String((e && e.message) || e)); }
  finally { try { child.kill(); } catch {} await stopServer(s); await sleep(500); try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} await cleanup(app); }
  t.end();
})();
