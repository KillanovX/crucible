<div align="center">
  <img src="docs/media/logo-white.svg" alt="Crucible" width="371" />
  <p>
    <img src="https://img.shields.io/badge/node-18%2B-52525b?style=flat-square&labelColor=27272a" alt="Node 18+" />
    <img src="https://img.shields.io/badge/depend%C3%AAncias-0-52525b?style=flat-square&labelColor=27272a" alt="Sem dependências" />
    <img src="https://img.shields.io/badge/execu%C3%A7%C3%A3o-local-52525b?style=flat-square&labelColor=27272a" alt="Roda local" />
    <img src="https://img.shields.io/badge/prompts-15-52525b?style=flat-square&labelColor=27272a" alt="15 prompts" />
  </p>
  <p><sub>
    <strong lang="pt-BR">Português</strong> · <a href="docs/readme/README.en.md" lang="en">English</a> · <a href="docs/readme/README.es.md" lang="es">Español</a>
  </sub></p>
  <h2>Mesmo prompt, vários modelos, lado a lado.</h2>
  <p>Benchmark local e sem dependências para Claude Code, Antigravity (<code>agy</code>), Codex CLI, OpenCode e qualquer CLI de agente — com preview ao vivo, linha do tempo, tokens, custo e cota.</p>
  <h3><a href="#começar"><ins>Começar</ins></a> &nbsp;·&nbsp; <a href="#recursos"><ins>Recursos</ins></a> &nbsp;·&nbsp; <a href="#agentes-suportados"><ins>Agentes suportados</ins></a> &nbsp;·&nbsp; <a href="#compartilhar-resultados"><ins>Compartilhar →</ins></a></h3>
</div>

<p align="center">
  <img src="docs/media/overview.png" alt="Comparação lado a lado de três instâncias no Crucible com preview ao vivo, métricas, notas e cota" width="960" /><br />
  <sub>Três instâncias, o mesmo prompt · tema escuro</sub>
</p>

## Recursos

<table>
<tr>
<td width="50%" valign="middle">

### Comparar lado a lado

Escreva o prompt uma vez, escolha ferramenta, modelo, esforço e modo, e alterne entre cards com preview ao vivo, tabela ordenável e comparação lado a lado.

[Como funciona →](#como-funciona)

</td>
<td width="50%">
  <img src="docs/media/feature-compare.gif" alt="Alternando entre visão em cards, tabela ordenável por custo e comparação lado a lado no Crucible" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Avaliar às cegas

Os cards viram "Modelo A / B / C" em ordem aleatória e escondem nomes de ferramenta, modelo e métricas até você desligar o modo cego.

[Neutralidade →](#neutralidade)

</td>
<td width="50%">
  <img src="docs/media/feature-blind.gif" alt="Ativando a avaliação às cegas para embaralhar os cards como Modelo A, B e C" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Preview responsivo e checklist

Inspecione o resultado em Desktop, Tablet e Mobile dentro do app, troque entre saídas (página, relatório de testes, tabela, imagem, vídeo) e pontue cada item do checklist oculto.

[Verificação e checklist →](#tipos-de-benchmark-e-verificação-automática)

</td>
<td width="50%">
  <img src="docs/media/feature-preview.gif" alt="Preview responsivo em Desktop, Tablet e Mobile e tela de avaliação por checklist" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Linha do tempo e diff de código

Acompanhe cada chamada de ferramenta por categoria e duração, tempo pensando vs. executando, primeiro arquivo escrito e diff arquivo por arquivo entre duas instâncias.

[Estrutura da execução →](#como-funciona)

</td>
<td width="50%">
  <img src="docs/media/feature-timeline-diff.gif" alt="Modal de linha do tempo de ferramentas e diff arquivo por arquivo entre instâncias" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Biblioteca de prompts, turnos e suítes

Escolha entre 15 prompts com verificação automática, adicione até 5 turnos seguintes na mesma sessão ou monte uma suíte inteira para rodar um prompt atrás do outro.

[Biblioteca de prompts →](#biblioteca-de-prompts)

</td>
<td width="50%">
  <img src="docs/media/feature-builder.gif" alt="Seleção de prompt na biblioteca, adição de turno seguinte e criação de suíte" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Placar consolidado de suítes

Execute vários prompts da biblioteca com as mesmas configurações e acompanhe o ranking consolidado por taxa de testes, checklist, nota, custo e tempo total.

[Fila, repetições e retomada →](#fila-repetições-e-retomada)

</td>
<td width="50%">
  <img src="docs/media/feature-suite.png" alt="Página da suíte exibindo placar por configuração e matriz de resultado por prompt" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Histórico, ranking e fronteira de Pareto

Compare todas as execuções ao longo do tempo com filtros por ferramenta, prompt e período, ranking agregado e gráfico de custo × qualidade destacando a fronteira de Pareto.

[Uso, custo e cota →](#uso-custo-e-cota)

</td>
<td width="50%">
  <img src="docs/media/feature-history.png" alt="Histórico com gráfico custo por qualidade destacando a fronteira de Pareto" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Compartilhar por link ou ZIP

Publique um pacote cego ou identificado na sua própria conta do Cloudflare Pages com validade, revogação imediata e votação — ou exporte um ZIP para abrir offline.

[Configurar link →](#compartilhar-resultados)

</td>
<td width="50%">
  <img src="docs/media/feature-share.png" alt="Diálogo de compartilhamento com opção de pacote cego, link na Cloudflare e votação" width="100%" />
</td>
</tr>
</table>

**Também incluído:**

- **Estimativa antes de rodar**: prevê custo pelo histórico e quanto da janela de 5 horas do Claude o benchmark deve consumir.
- **Repetições e retomada**: "Rodar de novo" cria uma repetição preservando a anterior; instâncias interrompidas podem ser retomadas em um clique.
- **Neutralidade verificável**: mesmas regras (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`), permissões, tempo limite e detecção de vazamentos de contexto no Claude.
- **Local e sem dependências**: apenas Node.js 18+ puro — sem `npm install`, sem banco externo e sem conta obrigatória.

---

## Agentes suportados

Funciona com **qualquer CLI de agente** — basta configurar o comando, argumentos e parser em [`providers.json`](providers.json).

<p>
  <a href="#como-funciona"><kbd><img src="docs/media/icons/claude.svg" alt="Claude Code" width="16" valign="middle" /> Claude Code</kbd></a> &nbsp;
  <a href="#como-funciona"><kbd><img src="docs/media/icons/antigravity.svg" alt="Antigravity (agy)" width="16" valign="middle" /> Antigravity (agy)</kbd></a> &nbsp;
  <a href="#como-funciona"><kbd><img src="docs/media/icons/codex.svg" alt="Codex CLI" width="16" valign="middle" /> Codex CLI</kbd></a> &nbsp;
  <a href="#adicionar-ou-ajustar-ferramentas"><kbd><img src="docs/media/icons/opencode.svg" alt="OpenCode" width="16" valign="middle" /> OpenCode</kbd></a> &nbsp;
  <a href="docs/providers.md"><kbd>+ qualquer CLI via providers.json</kbd></a>
</p>

> <sub>Veja [docs/providers.md](docs/providers.md) para adicionar ou ajustar ferramentas.</sub>

---

## Começar

Requisito: [Node 18+](https://nodejs.org) e os CLIs que você quer comparar já instalados e logados (`claude`, `agy`, `codex`, `opencode`).

```sh
git clone https://github.com/KillanovX/crucible.git
cd crucible
node server.js
```

No Windows, também dá para dar dois cliques em `start.cmd`. Abra http://localhost:4317, escolha um prompt da biblioteca, marque as instâncias e rode.

> [!WARNING]
> Benchmarks do Claude Code gastam a mesma cota de 5 horas da sua assinatura. Não reinicie o servidor com um benchmark em andamento: as instâncias são interrompidas.

## Como funciona

Cada instância roda em uma pasta própria, com as mesmas regras escritas no formato que cada ferramenta lê.

```
runs/<data>-<prompt>/
  prompt.md, rules.md, run.json     registro do benchmark
  logs/<instância>.log / .raw.log   log legível e saída bruta do CLI
  logs/<instância>.timeline.jsonl   linha do tempo (ferramentas, mensagens, turnos)
  turno-2.md, turno-3.md …          turnos seguintes da conversa, se houver
  <ferramenta>--<modelo>--<esforço>--<modo>/
     CLAUDE.md = AGENTS.md = GEMINI.md
     index.html …                   o que o modelo gerou
```

### Modos

| Modo | Claude Code | agy / Codex |
|---|---|---|
| Só o modelo | `--setting-sources project --strict-mcp-config --disable-slash-commands` | parcial (não há flags para desligar contexto global) |
| Com skills | igual, mas as skills escolhidas vão para `.claude/skills` | copiadas para `.agents/skills` |
| Livre | o seu ambiente normal | o seu ambiente normal |

Só no Claude o app consegue **verificar** o que carregou (plugins, skills, MCP). No agy e no Codex isso não é visível na saída.

### Neutralidade

- O prompt é idêntico e vai sem alteração para todos.
- Permissões, tempo limite e forma de execução são os mesmos. No modo sequencial a ordem é sorteada; no paralelo com limite de simultâneas também.
- Os turnos seguintes da conversa são os mesmos para todas as instâncias e vão na mesma sessão do CLI, depois que o turno anterior termina. O tempo limite vale por turno.
- A versão de cada CLI e o comando exato ficam registrados por instância.

### Fila, repetições e retomada

- **Simultâneas no máximo**: na execução paralela, limita quantas instâncias rodam ao mesmo tempo (0 = sem limite). As demais esperam na fila, em ordem sorteada.
- **Rodar de novo** cria uma repetição nova da mesma configuração, numa pasta nova. A execução anterior fica guardada e entra na média e no desvio.
- Se o servidor reinicia no meio de um benchmark, as instâncias em andamento ficam como **Interrompido**. O botão **Retomar** roda cada uma do zero, na mesma pasta; o aviso no topo retoma todas de uma vez.
- **Suíte**: marque "Rodar vários prompts da biblioteca" no formulário. Cada prompt vira um benchmark, um depois do outro; a página da suíte mostra o placar por configuração e o resultado de cada prompt. Os arquivos da suíte ficam em `suites/`.

### Uso, custo e cota

O Claude Code informa custo exato e cota (janelas de 5 horas e 7 dias). O agy e o Codex só informam tokens, então o custo vem da tabela `pricing.json`, com datas de vigência. Em assinatura, o valor mostrado é o equivalente em preço de API, não cobrança.

Antes de rodar, o formulário estima o custo pela média das execuções anteriores da mesma configuração (no mesmo prompt, ou em qualquer prompt se ainda não houver) e quanto da janela de 5 horas do Claude o benchmark deve gastar, pela relação entre pontos percentuais e dólares medida nos benchmarks anteriores. Se a estimativa passar do limite da janela, o app pede confirmação. É uma estimativa grosseira e não conta os turnos seguintes.

## Compartilhar resultados

**Compartilhar** gera um pacote cego (letras aleatórias, sem nomes nem métricas) ou identificado:

- **Link** (Cloudflare Pages): página só de visualização, validade de 1 a 90 dias ou sem validade, revogação imediata.
- **Zip**: abre offline, sem validade nem revogação.

No link, **Permitir votação** mostra "Votar neste" em cada resultado: um voto por navegador (dá para trocar), e a contagem só aparece depois que a pessoa vota. Na lista de pacotes, **Ver votos** mostra o resultado com os nomes reais dos modelos, mesmo no pacote cego. Os votos ficam no KV da sua conta da Cloudflare. Links publicados antes desta versão não têm votação; gere um novo.

<details>
<summary><strong>Configurar o link (uma vez)</strong></summary>

Os links ficam na **sua própria conta da Cloudflare** (o plano gratuito basta). O app não aponta para nenhuma conta fixa:
cada instalação cria o próprio projeto Pages e o próprio KV.

Para usar o link, uma vez:

1. Crie um token de API em dash.cloudflare.com/profile/api-tokens com as permissões de conta
   **Cloudflare Pages: Edit** e **Workers KV Storage: Edit**.
2. No app, abra **Configurações** (ou, em Compartilhar > Link, clique em **Configurar Cloudflare**), cole o token e clique em **Conectar Cloudflare**. Se o token tiver acesso a
   mais de uma conta, o app pede para escolher. O nome do projeto (padrão `crucible-shares`) vira o endereço `nome.pages.dev`;
   se o nome já existir em outra conta, a Cloudflare acrescenta um sufixo e o app usa o endereço real.

Pela linha de comando, o equivalente é:

```
node cloudflare-publish.js token <token>
node cloudflare-publish.js account <id da conta>   # só se o token enxergar mais de uma conta
node cloudflare-publish.js project <nome>          # opcional
node cloudflare-publish.js setup                   # cria KV, projeto Pages e segredo, e publica
```

Token, conta e projeto ficam em `data/cloudflare.json`, que não é versionado. Para trocar de conta ou desconectar, use **Configurações**
(ou `node cloudflare-publish.js reset`). Links já publicados continuam na instância antiga e ainda podem ser revogados;
reconectar a mesma conta e projeto reaproveita o armazenamento, então os links antigos não quebram.

</details>

## Biblioteca de prompts

Arquivos `prompts/*.md` aparecem no seletor "Biblioteca".

```
---
title: Componente · Nome
category: Componente
difficulty: fácil
---
<texto enviado ao modelo>
=== CHECKLIST ===
- critério verificável      (nunca enviado ao modelo)
```

Para manter a comparação justa: especifique tudo (hex, px, textos exatos, breakpoints), proíba recursos externos e elementos extras, use marcas fictícias e não exija framework.

### Tipos de benchmark e verificação automática

O frontmatter aceita `type` e `requires`:

```
type: backend          ← web (padrão), backend, data, calc, image, video, repo, sql
requires: ffmpeg       ← comandos que precisam estar no PATH (o app avisa se faltar); "browser" = Edge ou Chrome
```

Cada prompt pode ter uma pasta com o mesmo nome:

```
prompts/07-limpeza-csv.md
prompts/07-limpeza-csv/
  fixtures/      ← arquivos de entrada, copiados para cada workspace antes de rodar
  verify.js      ← verificação automática, rodada ao fim de cada instância (nunca vai ao workspace)
  expected.json  ← gabarito, lido só pelo verify.js
```

O `verify.js` recebe o workspace como argumento e imprime na última linha um JSON
`{ "checks": [{ "name", "ok", "detail" }] }`. `prompts/_lib/kit.js` traz o que costuma ser preciso:
leitura de CSV, decodificação de PNG, frames de vídeo via ffmpeg, subir `node server.js` numa porta livre e fazer requisições,
e abrir um Edge/Chrome headless para interagir com a página com teclas reais (`openBrowser`; precisa de Node 22+, e `MM_BROWSER` aponta outro executável).
No início de cada benchmark o prompt inteiro é copiado para `data/verify/<benchmark>/`: editar o prompt depois não muda resultados antigos.
O verificador pode executar o código gerado (por exemplo, subir a API para testá-la) com as permissões do seu usuário, mesmo no modo "Só editar" (onde o agente não executa código). Por isso ele roda com um ambiente mínimo de variáveis (sem tokens nem chaves do servidor), mas **sem isolamento de arquivos**: rode benchmarks só com prompts e modelos em que você confia.

O tipo decide o que aparece na miniatura e no preview:

| Tipo | Miniatura | Prompt incluído |
|---|---|---|
| web | página (iframe) | 01 a 05 · 15 · jogo Coleta (jogado com teclas reais num navegador headless) |
| backend | relatório dos testes | 06 · API de tarefas (16 testes HTTP) |
| data | gráfico, depois tabela; JSON em lista vira tabela | 07 · limpeza de CSV (gabarito por pedido) · 13 · extração de 10 mensagens para JSON (campo a campo) |
| calc | relatório dos testes | 08 · oito problemas numéricos (gabarito calculado no verificador) |
| image | imagem | 09 · fractal em PNG (comparação pixel a pixel) |
| video | vídeo | 10 · animação em MP4 (ffprobe + pixels de 3 frames) |
| repo | relatório dos testes | 11 · corrigir bugs de uma biblioteca (suíte visível + oculta) · 14 · segurança: 5 falhas, testes de funcionalidade + ataques reais |
| sql | relatório dos testes | 12 · oito consultas no SQLite (`node:sqlite`, Node 22.5+) |

No preview, o seletor ao lado do título troca entre os testes automáticos e cada saída (página, imagem, vídeo, tabela, JSON, texto).
Os testes aparecem no card, no comparativo (coluna ordenável), no histórico e nos pacotes compartilhados, inclusive no cego.
Para gerar de novo o CSV e o gabarito do 07: `node prompts/07-limpeza-csv/make-fixture.js`; o banco do 12: `node prompts/12-consultas-sql/make-fixture.js`.
No 14 (segurança), os arquivos-isca dos ataques têm nome e conteúdo aleatórios a cada verificação e são apagados no fim.

## Adicionar ou ajustar ferramentas

Tudo fica em `providers.json`: comando, argumentos (`{modelArgs}`, `{effortArgs}`, `{permissionArgs}`, `{modeArgs}`, `{continueArgs}`, `{prompt}`), forma de enviar o prompt (`stdin`, `arg` ou `file`), como continuar a conversa, modelos, esforços e pasta das skills. Preços ficam em `pricing.json`. O passo a passo, com o contrato do parser, está em [docs/providers.md](docs/providers.md).

Além de Claude Code, agy e Codex, o `providers.json` traz OpenCode, Cursor CLI e Aider como **experimentais**: os parsers seguem a documentação dos formatos de saída, mas ainda não foram validados num benchmark real.

## Testes

```sh
node scripts/tests/run-all.js                 # todos
node scripts/tests/run-all.js ft              # só os que têm "ft" no nome
node scripts/tests/run-all.js --sem-navegador # pula os que abrem Edge/Chrome headless
```

Nenhum teste gasta cota: cada um sobe uma cópia do app na porta 4399 ou acima, com um CLI falso que imita a saída do Claude Code.

## Documentação

| Assunto | Onde |
|---|---|
| Linguagem visual (Monocromo) | [design/DNA.md](design/DNA.md) |
| Prompt para aplicar o DNA | [design/prompt-template.md](design/prompt-template.md), gerado por `node design/build-prompt-template.js` |
| Regras enviadas a cada instância | [rules.default.md](rules.default.md) |
| Notas para quem contribui | [CLAUDE.md](CLAUDE.md) |

## Problemas comuns

- **Link do Cloudflare perde a sessão no meio do deploy**: apague a pasta `~/.wrangler` vazia e use o token de API.
- **Porta 4317 ocupada**: feche a outra instância do Crucible.
- **Instâncias parecidas demais**: costuma ser viés do modelo ou do prompt (por exemplo, "inspirado na Binance"), não contexto compartilhado. Cada instância do agy usa uma conversa separada.

## Contribuir

Issues e PRs são bem-vindos. Leia o [CLAUDE.md](CLAUDE.md) e o [design/DNA.md](design/DNA.md) antes de mexer na interface. Para traduzir este README, copie `docs/readme/README.en.md` e abra um PR.
