// Processo "hospedeiro" do teste CR-06 (não rode direto; use cr06-orfaos.js).
// Carrega o server.js da cópia, inicia uma instância com provider FALSO (nenhum CLI real) e depois
// simula o encerramento do servidor emitindo SIGINT (no Windows não dá para enviar sinal de fora).
// Se o servidor não tratar o sinal (versão antiga), sai com process.exit(0) sem limpar nada, como uma queda.
const path = require('path');
const http = require('http');
const fs = require('fs');
const [app, port, pidFile] = process.argv.slice(2);
process.env.PORT = port;
process.env.CRUCIBLE_STARTUP_QUOTA = '0'; // nenhuma leitura de cota no início (chamaria os CLIs reais)
process.chdir(app);
const mod = require(path.join(app, 'server.js'));
if (typeof mod?.createServer === 'function') mod.createServer({ handleSignals: true }).start();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function post(p, body) {
  return new Promise((resolve) => {
    const r = http.request({ host: '127.0.0.1', port: Number(port), method: 'POST', path: p, headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${port}` } }, (res) => {
      let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve({ status: res.statusCode, body: b }));
    });
    r.on('error', (e) => resolve({ error: e.code }));
    r.end(JSON.stringify(body));
  });
}
(async () => {
  await sleep(800);
  const r = await post('/api/runs', { prompt: 'teste orfaos', instances: [{ provider: 'fake', mode: 'pure' }], settings: { measureQuota: false } });
  console.log('HOST run criado:', r.status ?? r.error);
  for (let i = 0; i < 80 && !fs.existsSync(pidFile); i++) await sleep(100);
  await sleep(500);
  console.log('HOST emitindo SIGINT');
  process.emit('SIGINT');
  await sleep(1500);
  console.log('HOST ainda vivo depois do SIGINT: encerrando sem limpeza');
  process.exit(0);
})();
