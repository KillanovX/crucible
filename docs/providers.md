# Adicionar uma ferramenta (provider)

Cada CLI de agente que o ModelMark sabe rodar é uma entrada em `providers.json`. Para comparar uma ferramenta nova, você precisa de três coisas:
a entrada no `providers.json`, um parser que entenda a saída do CLI e, se quiser custo estimado, os preços em `pricing.json`.

## 1. A entrada no providers.json

```jsonc
"minha-ferramenta": {
  "label": "Minha ferramenta",          // nome na interface
  "command": "minha-cli",               // executável no PATH
  "shell": false,                       // true para .cmd/.ps1 no Windows (aí o prompt precisa ir por stdin ou arquivo)
  "promptVia": "stdin",                 // stdin | arg ({prompt} nos args) | file ({promptFile}: arquivo temporário fora do workspace)
  "experimental": true,                 // parser ainda não validado num benchmark real
  "args": ["run", "--json", "{continueArgs}", "{modelArgs}", "{effortArgs}", "{permissionArgs}", "{modeArgs}"],
  "modelArgs": ["--model", "{model}"],  // só entra se a instância tiver modelo
  "effortArgs": ["--effort", "{effort}"],
  "permissionArgs": { "edits": [], "full": ["--yes"] },
  "modeArgs": { "pure": ["--no-plugins"], "skills": [], "full": [] },
  "continue": { "extra": ["--session", "{sessionId}"], "needsSession": true },
  "isolation": { "pure": "partial", "skills": "partial" },
  "skillDir": ".agents/skills",
  "globalContext": [{ "path": "~/.minha-cli/config.json", "kind": "config", "blockedIn": [] }],
  "parser": "minha-cli-json",
  "note": "Uma frase sobre o que o usuário precisa saber.",
  "models": [{ "id": "modelo-x", "label": "Modelo X" }],
  "efforts": ["low", "medium", "high"]
}
```

| Campo | Para que serve |
|---|---|
| `args` | Lista de argumentos. Os marcadores `{modelArgs}`, `{effortArgs}`, `{permissionArgs}`, `{modeArgs}` e `{continueArgs}` são trocados pelas listas correspondentes. `{prompt}`, `{promptFile}`, `{model}`, `{effort}` e `{sessionId}` são trocados dentro de qualquer argumento. |
| `permissionArgs` | Uma lista por permissão: `edits` (só editar arquivos) e `full` (sem bloqueios). |
| `modeArgs` | Uma lista por modo: `pure` (só o modelo), `skills` (com as skills escolhidas) e `full` (ambiente normal do usuário). |
| `isolation` | `strict` só se o app conseguir **verificar** o que carregou (hoje, só o Claude Code). Na dúvida, `partial`. Nunca finja isolamento. |
| `continue` | Conversa em vários turnos. `extra` entra no lugar de `{continueArgs}` a partir do turno 2. `args` substitui a lista inteira (caso do `codex exec resume`). `permissionArgs` próprio, se o subcomando aceitar flags diferentes. `needsSession: true` exige que o parser informe o id da sessão no turno 1. Sem `continue`, a ferramenta só roda benchmarks de turno único. |
| `globalContext` | Arquivos globais que podem vazar contexto. O painel Neutralidade mostra os que existem e em quais modos vazam. |
| `billing` | `"subscription"` quando o uso consome cota de assinatura, e não cobrança por token. O custo mostrado vira o equivalente em API. |
| `effortInModel` | Quando `true` (caso do `agy`), o esforço escolhido é anexado como sufixo ao `{model}` (ex.: `gemini-4-neon` + `high` vira `gemini-4-neon-high`) em vez de passar `effortArgs`. Modelos individuais sem esforço (ex.: presets de Orquestrador) podem definir `"efforts": []` e `"effortInModel": false`. |

## 2. O parser

Os parsers ficam em `lib/parsers.js`. Cada um recebe o contexto do turno e devolve uma função que trata uma linha da saída do CLI:

```js
function minhaCliParser({ writeLog, tracker, report, setSession, tl, onText }) {
  return (line) => {
    let msg; try { msg = JSON.parse(line); } catch { return writeLog(line); }
    if (msg.session) setSession(msg.session);                       // para continuar a conversa no turno seguinte
    if (msg.type === 'tool_start') tl.start(msg.id, msg.tool, msg.path); // linha do tempo
    if (msg.type === 'tool_end') tl.end(msg.id, msg.error);
    if (msg.type === 'usage') tracker.set(msg.id, { input: msg.in, cacheRead: msg.cached, output: msg.out });
    if (msg.type === 'done') { report({ costUsd: msg.cost, turns: msg.steps }); writeLog(`fim: ${msg.status}`); }
    if (msg.type === 'text') { writeLog(`modelo: ${msg.text}`); onText(msg.text); }
  };
}
```

Depois registre o parser em `PARSERS`, no fim do arquivo. O contrato completo está no comentário do topo de `lib/parsers.js`:
`tracker.set` acumula o uso parcial por chamada; `tracker.totals` informa o total final do turno; `report` soma custo e turnos
entre os turnos da conversa; `tl.start`/`tl.end` (ou `tl.point`, quando só há o fim) alimentam a linha do tempo. A categoria
(leitura, escrita, shell, web...) sai do nome da ferramenta, pelas regras de `lib/timeline.js`.

Sem parser (`parser` ausente), cada linha vira log e não há tokens, custo nem linha do tempo.

## 3. Preços

Se o CLI não informa custo, o app estima pela tabela `pricing.json` (US$ por 1M tokens, com vigência por data em `changes`).
Ids com prefixo de provedor (`anthropic/claude-sonnet-5-5`) ou sufixo de esforço (`-high`) usam o preço do id base.

## 4. Testar sem gastar cota

1. Escreva linhas de exemplo da saída real do CLI e teste o parser como em `scripts/tests/ft04-parsers.js`.
2. Para o fluxo inteiro, use o provider falso dos testes (`addFakeProvider` em `scripts/tests/_helper.js`): ele imita a saída
   do Claude Code numa cópia do app, na porta 4399 ou acima.
3. `node scripts/tests/run-all.js` roda todos os testes.

## Ferramentas experimentais

OpenCode, Cursor CLI e Aider já vêm no `providers.json`, mas os parsers foram escritos a partir da documentação dos formatos
de saída e ainda não foram validados num benchmark real. Antes de confiar nos números delas, rode um benchmark curto e confira o log.

- **OpenCode** (`opencode run --format json`): tokens e custo por passo (`step_finish`). O modelo vem como `provedor/modelo`.
- **Cursor CLI** (`cursor-agent -p --output-format stream-json`): não informa tokens, então tokens e custo ficam em branco.
- **Aider** (`aider --message-file`): só texto; tokens e custo vêm da linha `Tokens: ... Cost: ...`. Não executa comandos sozinho.
