// Navegador headless (Edge/Chrome/Brave) via CDP para os testes de UI. Node 22+ (WebSocket). MM_BROWSER aponta o executável.
const { spawn } = require('child_process');
const { fs, path } = require('./_helper');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function findBrowser() {
  const pf = process.env.ProgramFiles || 'C:/Program Files', pf86 = process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', local = process.env.LOCALAPPDATA || '';
  return [process.env.MM_BROWSER, `${pf86}/Microsoft/Edge/Application/msedge.exe`, `${pf}/Microsoft/Edge/Application/msedge.exe`, `${pf}/Google/Chrome/Application/chrome.exe`,
    `${local}/Google/Chrome/Application/chrome.exe`, `${pf}/BraveSoftware/Brave-Browser/Application/brave.exe`].find((p) => p && fs.existsSync(p));
}
async function openBrowser() {
  const exe = findBrowser();
  if (!exe) throw new Error('nenhum Edge/Chrome/Brave encontrado (defina MM_BROWSER)');
  const profile = fs.mkdtempSync(path.join(require('os').tmpdir(), 'mm-br-'));
  const child = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--disable-extensions', '--window-size=1280,800', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  let port; for (let i = 0; i < 100 && !port; i++) { try { port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch {} if (!port) await sleep(100); }
  const tg = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const ws = new WebSocket(tg.find((x) => x.type === 'page').webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  const errs = []; let id = 0; const pend = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.exceptionThrown') errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
  };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
  await send('Page.enable'); await send('Runtime.enable');
  return {
    errs, send, ev, sleep,
    async go(url) { errs.length = 0; await send('Page.navigate', { url }); await sleep(1500); },
    async theme(scheme) { await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] }); await ev(`localStorage.setItem('mm.theme','${scheme}')`); },
    async shot(file) { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(s.result.data, 'base64')); },
    async close() { try { ws.close(); } catch {} try { child.kill(); } catch {} await sleep(500); try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} },
  };
}
module.exports = { openBrowser, sleep };
