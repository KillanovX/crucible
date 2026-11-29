<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/logo-white.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/media/logo-dark.svg" />
    <img src="docs/media/logo-white.svg" alt="Crucible" width="371" />
  </picture>
  <p>
    <a href="https://github.com/KillanovX/crucible/releases/latest"><img src="https://img.shields.io/github/v/release/KillanovX/crucible?style=flat-square&label=Windows%20App&color=52525b&labelColor=27272a" alt="Windows App Release" /></a>
    <img src="https://img.shields.io/badge/armazenamento-SQLite%20local-52525b?style=flat-square&labelColor=27272a" alt="SQLite local" />
    <img src="https://img.shields.io/badge/node-22%2B-52525b?style=flat-square&labelColor=27272a" alt="Node 22+" />
    <img src="https://img.shields.io/badge/prompts-15-52525b?style=flat-square&labelColor=27272a" alt="15 prompts" />
  </p>
  <p><sub>
    <strong lang="pt-BR">Português</strong> · <a href="docs/readme/README.en.md" lang="en">English</a> · <a href="docs/readme/README.es.md" lang="es">Español</a>
  </sub></p>
  <h2>Mesmo prompt, vários modelos, lado a lado.</h2>
  <p>App desktop local (Windows) e servidor Web/CLI para comparar Claude Code, Antigravity (<code>agy</code>), Codex CLI, OpenCode e qualquer CLI de agente — com onboarding guiado, SQLite local, pastas, preview ao vivo, linha do tempo, tokens, custo e cota contínua.</p>
  <h3><a href="#começar"><ins>Baixar / Começar</ins></a> &nbsp;·&nbsp; <a href="#recursos"><ins>Recursos</ins></a> &nbsp;·&nbsp; <a href="#app-desktop-e-persistência"><ins>App Desktop</ins></a> &nbsp;·&nbsp; <a href="#agentes-suportados"><ins>Agentes</ins></a> &nbsp;·&nbsp; <a href="#compartilhar-resultados"><ins>Compartilhar →</ins></a></h3>
</div>

<p align="center">
  <img src="docs/media/overview.png" alt="Comparação lado a lado de três instâncias no Crucible com ícones de harness, pastas na sidebar, preview ao vivo, métricas, cota e dock flutuante" width="960" /><br />
  <sub>Três instâncias, o mesmo prompt · pastas na lateral, ícones de harness, anéis de cota e tema escuro padrão</sub>
</p>

## Recursos

<table>
<tr>
<td width="50%" valign="middle">

### Boas-vindas e onboarding guiado

Na primeira abertura, o Crucible recebe você no tema escuro com **ChromeArcs WebGL** e um assistente em 3 passos: detecta automaticamente os CLIs no `PATH`, mostra sua pasta SQLite (com importação legada) e monta o primeiro benchmark sem gastar cota.

[App Desktop e persistência →](#app-desktop-e-persistência)

</td>
<td width="50%">
  <img src="docs/media/feature-onboarding.gif" alt="Onboarding do Crucible com fundo ChromeArcs WebGL e assistente em 3 passos para detectar CLIs, conferir SQLite e escolher o primeiro benchmark" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Novo benchmark em abas e botão metálico

Formulário redesenhado em três abas (**Prompt e instâncias**, **Padronização** e **Neutralidade**), ícones de cada harness, biblioteca com 15 prompts verificáveis, até 5 turnos seguintes, criação de suítes e botão metálico WebGL2 **Rodar benchmark**.

[Biblioteca de prompts →](#biblioteca-de-prompts)

</td>
<td width="50%">
  <img src="docs/media/feature-builder.gif" alt="Tela Novo benchmark com abas Prompt e instâncias, Padronização e Neutralidade, ícones de harness, turnos seguintes e criação de suíte" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Execução ao vivo, pastas e cota contínua

Enquanto os modelos trabalham, os cards em execução exibem a animação WebGL **GlyphBackground**, as pastas organizam benchmarks e suítes na lateral (arrastar e soltar ou recolher com status `Rodando`), e os anéis de cota atualizam em segundo plano com detalhes no hover.

[Uso, custo e cota →](#uso-custo-e-cota)

</td>
<td width="50%">
  <img src="docs/media/feature-live-run.gif" alt="Benchmark em execução ao vivo com animação WebGL GlyphBackground nos cards rodando, pastas na sidebar e popover de cota contínua" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Comparar lado a lado

Alterne instantaneamente entre cards com preview ao vivo, tabela ordenável por custo, tempo ou testes, e visão lado a lado com prompt e configuração — além do dock flutuante para limpar workspaces preservando métricas.

[Como funciona →](#como-funciona)

</td>
<td width="50%">
  <img src="docs/media/feature-compare.gif" alt="Alternando entre cards com ícones de harness, tabela ordenável por custo e comparação lado a lado no Crucible" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Avaliar às cegas

Um clique no dock transforma as instâncias em **Modelo A / B / C** em ordem aleatória e oculta ícones de harness, nomes de ferramenta/modelo e métricas nos cards, na tabela, no comparativo e no diff até você revelar.

[Neutralidade →](#neutralidade)

</td>
<td width="50%">
  <img src="docs/media/feature-blind.gif" alt="Ativando a avaliação às cegas para embaralhar os cards como Modelo A, B e C escondendo ícones e nomes" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Preview responsivo e checklist

Inspecione o resultado em **Desktop**, **Tablet** e **Mobile** dentro do app, alterne entre saídas (página, relatório de testes, tabela, JSON, imagem, vídeo) e pontue cada item do checklist oculto lado a lado com o preview.

[Verificação e checklist →](#tipos-de-benchmark-e-verificação-automática)

</td>
<td width="50%">
  <img src="docs/media/feature-preview.gif" alt="Preview responsivo em Desktop, Tablet e Mobile e modal de avaliação por checklist lado a lado" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Linha do tempo e diff de código

Acompanhe cada chamada de ferramenta por categoria e duração, tempo pensando vs. executando, tempo até o primeiro arquivo escrito e diff arquivo por arquivo entre duas instâncias.

[Estrutura da execução →](#como-funciona)

</td>
<td width="50%">
  <img src="docs/media/feature-timeline-diff.gif" alt="Modal de linha do tempo de ferramentas e diff arquivo por arquivo entre instâncias com ícones de harness" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Placar consolidado de suítes

Execute vários prompts da biblioteca com as mesmas configurações e acompanhe o placar unificado por taxa de testes, checklist, nota, custo e tempo total, junto da matriz de resultados por prompt.

[Fila, repetições e retomada →](#fila-repetições-e-retomada)

</td>
<td width="50%">
  <img src="docs/media/feature-suite.png" alt="Página da suíte exibindo placar consolidado por configuração e matriz de resultado por prompt" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Histórico, ranking e fronteira de Pareto

Compare todas as execuções ao longo do tempo com filtros por ferramenta, prompt, tipo e período, ranking agregado e gráfico de custo × qualidade destacando os modelos na fronteira de Pareto.

[Uso, custo e cota →](#uso-custo-e-cota)

</td>
<td width="50%">
  <img src="docs/media/feature-history.png" alt="Histórico com filtros, KPIs, gráfico custo por qualidade destacando a fronteira de Pareto e ranking" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### App Desktop, SQLite, backup e auto-update

Configure aparência (Escuro, Claro ou Sistema), controles de desempenho dos previews, sincronização automática de preços, gestão de disco em **SQLite** (troca de pasta, backup `.db`/`.zip`, restauração e importação legada) e **atualizações automáticas** com trava contra benchmarks ativos.

[App Desktop e persistência →](#app-desktop-e-persistência)

</td>
<td width="50%">
  <img src="docs/media/feature-desktop-settings.gif" alt="Configurações do Crucible Desktop exibindo tema escuro/claro, controles de desempenho, Armazenamento SQLite, Atualizações e banner na sidebar" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Compartilhar por link ou ZIP

Publique um pacote cego ou identificado na sua própria conta do Cloudflare Pages (com token protegido via DPAPI no Windows), validade, revogação imediata e votação — ou exporte um ZIP para abrir offline.

[Configurar link →](#compartilhar-resultados)

</td>
<td width="50%">
  <img src="docs/media/feature-share.png" alt="Diálogo de compartilhamento com pacote cego, link na Cloudflare, validade, votação e pacotes gerados" width="100%" />
</td>
</tr>
</table>

**Também incluído:**

- **Estimativa antes de rodar**: prevê custo pelo histórico e quanto da janela de 5 horas do Claude o benchmark deve consumir.
- **Limpar arquivos sem perder histórico**: apague workspaces e logs pesados de um benchmark pelo dock preservando 100% das métricas, custos, notas e presença no Pareto.
- **Repetições e retomada**: "Rodar de novo" cria uma repetição preservando a anterior; instâncias interrompidas podem ser retomadas em um clique.
- **Neutralidade verificável**: mesmas regras (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`), permissões, tempo limite e detecção de vazamentos de contexto no Claude.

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

Pré-requisito: os CLIs de agente que você quer comparar já instalados e autenticados na máquina (`claude`, `agy`, `codex`, `opencode`). Nenhuma API key precisa ser colada no Crucible.

### Opção 1 · App Desktop para Windows (recomendado)

Baixe o instalador mais recente (`Crucible-Setup-*.exe`) em **[GitHub Releases](https://github.com/KillanovX/crucible/releases/latest)**.

- Instala e atualiza automaticamente a partir dos releases da branch `main`.
- Encontra seus CLIs no `PATH` do Windows mesmo abrindo pelo Menu Iniciar.
- Mantém o histórico em banco **SQLite** fora da pasta de instalação (`%LOCALAPPDATA%\Crucible`), sobrevivendo às atualizações.
- Fecha para a bandeja do sistema (System Tray) quando há benchmark rodando e envia notificação nativa ao concluir.

### Opção 2 · Rodar do código-fonte (Desktop dev ou Web/CLI)

Requer **[Node 22+](https://nodejs.org)** (usa `node:sqlite` nativo).

```sh
git clone https://github.com/KillanovX/crucible.git
cd crucible
```

- **Modo Desktop (Electron em desenvolvimento):**
  ```sh
  npm install
  npm run dev
  ```
- **Modo Web / CLI (sem dependências externas de runtime):**
  ```sh
  node server.js
  ```
  No Windows, também dá para dar dois cliques em `start.cmd` (ou rodar `npm run web`). Abra `http://localhost:4317`, complete o guia inicial ou vá direto para **Novo benchmark**.

> [!WARNING]
> Benchmarks do Claude Code gastam a mesma cota de 5 horas da sua assinatura. Não encerre o servidor com um benchmark em andamento: as instâncias ativas são interrompidas e marcadas como **Interrompido** no SQLite para retomada posterior.

---

## App Desktop e persistência

- **SQLite local (`crucible.db`, WAL mode)**: benchmarks, instâncias, métricas, custos, notas, suítes, pastas, compartilhamentos, histórico de cotas, cache de preços e preferências de interface ficam em `%LOCALAPPDATA%\Crucible` (no modo Web sem `CRUCIBLE_DATA_DIR`, usa `<repo>/data`).
- **Controle de disco**: clique em **Limpar arquivos** no dock de qualquer benchmark concluído para apagar `workspaces/` e `logs/` pesados mantendo todas as métricas no Histórico e no gráfico Pareto.
- **Backup, restauração e migração legada**: em **Configurações → Armazenamento e dados**, abra ou troque a pasta de dados, exporte backup consistente (`.db` via `VACUUM INTO` ou `.zip` com workspaces), restaure com snapshot automático pré-restauração (`backups/pre-restore-*.db`) ou importe dados de instalações antigas (`runs/`, `suites/`, `data/`) em modo somente leitura e idempotente.
- **System Tray e notificações nativas**: fechar a janela durante um benchmark mantém a execução em segundo plano na bandeja; ao terminar, uma notificação nativa do Windows leva você direto ao resultado.
- **Segredos protegidos**: no Desktop Windows, o token da Cloudflare é cifrado via DPAPI (`safeStorage` em `secrets.enc`).
- **Auto-update seguro**: o app verifica novas builds do GitHub Releases ao abrir e periodicamente em segundo plano, exibe o banner na sidebar e nunca reinicia durante um benchmark ativo (oferecendo **Instalar assim que terminar**).
- **Empacotamento local**: `npm run dist:win` gera o instalador NSIS em `dist/`.

---

## Como funciona

Cada instância roda em um workspace isolado próprio, com as mesmas regras escritas no formato que cada ferramenta lê.

```text
<dataDir>/                          # %LOCALAPPDATA%\Crucible (Desktop) ou ./data (Web)
  crucible.db                       # SQLite (runs, instâncias, suítes, pastas, cotas, prefs)
  workspaces/<benchmark>/
    <ferramenta>--<modelo>--<esforço>--<modo>/
      CLAUDE.md = AGENTS.md = GEMINI.md
      index.html …                  # arquivos gerados pelo modelo
  logs/<benchmark>/
    <instância>.log / .raw.log      # log legível e saída bruta do CLI
    <instância>.timeline.jsonl      # linha do tempo (ferramentas, mensagens, turnos)
  verify/<benchmark>/               # cópia congelada do verificador automático
  shares/                           # pacotes ZIP/HTML gerados
  backups/                          # snapshots automáticos pré-restauração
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
- Previews de código gerado por LLMs rodam em uma segunda porta isolada com CSP sandbox (**CR-01**), sem acesso à API local nem à bridge desktop.

### Fila, repetições e retomada

- **Simultâneas no máximo**: na execução paralela, limita quantas instâncias rodam ao mesmo tempo (`0` = sem limite). As demais esperam na fila, em ordem sorteada.
- **Rodar de novo** cria uma repetição nova da mesma configuração, numa pasta nova. A execução anterior fica guardada e entra na média e no desvio.
- Se o app ou servidor encerrar no meio de um benchmark, as instâncias em andamento ficam como **Interrompido**. O botão **Retomar** roda cada uma do zero, na mesma pasta; o aviso no topo retoma todas de uma vez.
- **Suíte**: marque "Rodar vários prompts da biblioteca (suíte)" no formulário. Cada prompt vira um benchmark, um depois do outro; a página da suíte mostra o placar consolidado por configuração e a matriz por prompt.

### Uso, custo e cota

O Claude Code informa custo exato e cota (janelas de 5 horas e 7 dias). O Antigravity (`agy`) lê cota via `agy -p "/quota"` e o Codex via `codex app-server` (`account/rateLimits/read`, sem gastar tokens). Os anéis na lateral atualizam automaticamente em segundo plano.

Quando um CLI informa apenas tokens, o custo é estimado pelo `pricing.json` local (com datas de vigência) com fallback automático para o catálogo público sincronizado a cada 24 horas em **Configurações → Preços de modelos**. Em assinatura, o valor mostrado é o equivalente em preço de API, não cobrança.

Antes de rodar, o formulário estima o custo pela média das execuções anteriores da mesma configuração e quanto da janela de 5 horas do Claude o benchmark deve gastar. Se a estimativa passar do limite da janela, o app pede confirmação.

---

## Compartilhar resultados

O botão **Compartilhar** (ativado com shader metálico WebGL2 quando todas as instâncias terminam) gera um pacote **cego** (letras aleatórias, sem nomes, ícones de harness nem métricas) ou **identificado**:

- **Link** (Cloudflare Pages): página só de visualização, validade de 1 a 90 dias ou sem validade, revogação imediata.
- **Zip**: abre offline, sem validade nem revogação.

No link, **Permitir votação** mostra "Votar neste" em cada resultado: um voto por navegador (dá para trocar), e a contagem só aparece depois que a pessoa vota. Na lista de pacotes, **Ver votos** mostra o resultado com os nomes reais dos modelos, mesmo no pacote cego. Os votos ficam no KV da sua conta da Cloudflare.

<details>
<summary><strong>Configurar o link na Cloudflare (uma vez)</strong></summary>

Os links ficam na **sua própria conta da Cloudflare** (o plano gratuito basta). O app não aponta para nenhuma conta fixa: cada instalação cria o próprio projeto Pages e o próprio KV.

1. Crie um token de API em `dash.cloudflare.com/profile/api-tokens` com as permissões de conta **Cloudflare Pages: Edit** e **Workers KV Storage: Edit**.
2. No app, abra **Configurações → Links públicos na Cloudflare** (ou clique em **Configurar Cloudflare** no modal de compartilhar), cole o token e clique em **Conectar Cloudflare**. Se o token enxergar mais de uma conta, o app pede para escolher. O nome do projeto (padrão `crucible-shares`) vira `nome.pages.dev`.

Pela linha de comando, o equivalente é:

```sh
node cloudflare-publish.js token <token>
node cloudflare-publish.js account <id da conta>   # só se o token enxergar mais de uma conta
node cloudflare-publish.js project <nome>          # opcional
node cloudflare-publish.js setup                   # cria KV, projeto Pages e segredo, e publica
```

No Desktop Windows o segredo fica cifrado via DPAPI (`secrets.enc`); no modo Web fica em `data/cloudflare.json` (nunca versionado). Para trocar de conta ou desconectar, use **Configurações** (ou `node cloudflare-publish.js reset`).

</details>

---

## Biblioteca de prompts

Arquivos `prompts/*.md` aparecem no seletor "Biblioteca".

```markdown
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

```yaml
type: backend          # web (padrão), backend, data, calc, image, video, repo, sql
requires: ffmpeg       # comandos que precisam estar no PATH; "browser" = Edge ou Chrome
```

Cada prompt pode ter uma pasta com o mesmo nome (`prompts/<id>/fixtures/`, `verify.js`, `expected.json`). O `verify.js` recebe o workspace como argumento e imprime na última linha `{ "checks": [{ "name", "ok", "detail" }] }`. `prompts/_lib/kit.js` inclui helpers para CSV, PNG, frames via ffmpeg, servidor HTTP em porta livre e interação com Edge/Chrome headless (`openBrowser`).

No início de cada benchmark o verificador é copiado para `<dataDir>/verify/<benchmark>/`, garantindo reprodutibilidade mesmo se o prompt for editado depois. O verificador roda com ambiente mínimo de variáveis (sem tokens nem segredos do app), mas sem isolamento de arquivos: execute benchmarks apenas com prompts e modelos em que você confia.

| Tipo | Miniatura | Prompt incluído |
|---|---|---|
| `web` | página (iframe) | 01 a 05 · 15 · jogo Coleta (jogado com teclas reais num navegador headless) |
| `backend` | relatório dos testes | 06 · API de tarefas (16 testes HTTP) |
| `data` | gráfico, depois tabela | 07 · limpeza de CSV · 13 · extração de 10 mensagens para JSON |
| `calc` | relatório dos testes | 08 · oito problemas numéricos |
| `image` | imagem | 09 · fractal em PNG (comparação pixel a pixel) |
| `video` | vídeo | 10 · animação em MP4 (ffprobe + pixels de 3 frames) |
| `repo` | relatório dos testes | 11 · corrigir bugs de uma biblioteca · 14 · segurança (5 falhas + ataques reais) |
| `sql` | relatório dos testes | 12 · oito consultas no SQLite (`node:sqlite`, Node 22.5+) |

No preview, o seletor ao lado do título troca entre os testes automáticos e cada saída (página, imagem, vídeo, tabela, JSON, texto). Para regerar fixtures: `node prompts/07-limpeza-csv/make-fixture.js` e `node prompts/12-consultas-sql/make-fixture.js`.

---

## Adicionar ou ajustar ferramentas

Tudo fica em [`providers.json`](providers.json): comando, argumentos (`{modelArgs}`, `{effortArgs}`, `{permissionArgs}`, `{modeArgs}`, `{continueArgs}`, `{prompt}`), forma de enviar o prompt (`stdin`, `arg` ou `file`), continuação de sessão, modelos, esforços e pasta das skills. Preços locais ficam em [`pricing.json`](pricing.json). O passo a passo completo está em [docs/providers.md](docs/providers.md).

Além de Claude Code, Antigravity (`agy`), Codex CLI e OpenCode, o `providers.json` inclui Cursor CLI e Aider como **experimentais** (parsers escritos pela documentação, ainda não validados em benchmark real).

---

## Testes

```sh
npm test                                     # todos os testes (core + UI headless)
npm run test:core                            # pula os que abrem Edge/Chrome headless
node scripts/tests/run-all.js ft             # filtra por nome (ex.: ft11, ft14)
```

Nenhum teste gasta cota nem toca seus dados reais: cada teste sobe uma cópia isolada do app em porta efêmera (`>= 4399`) com `CRUCIBLE_DATA_DIR` temporário e um CLI falso que imita a saída do Claude Code.

---

## Documentação

| Assunto | Onde |
|---|---|
| Especificação do App Desktop & SQLite | [docs/superpowers/specs/2026-11-28-crucible-desktop-design.md](docs/superpowers/specs/2026-11-28-crucible-desktop-design.md) |
| Adicionar ou ajustar ferramentas | [docs/providers.md](docs/providers.md) |
| Linguagem visual (Monocromo) | [design/DNA.md](design/DNA.md) |
| Prompt para aplicar o DNA | [design/prompt-template.md](design/prompt-template.md) (`node design/build-prompt-template.js`) |
| Regras enviadas a cada instância | [rules.default.md](rules.default.md) |
| Notas para quem contribui | [CLAUDE.md](CLAUDE.md) |

---

## Problemas comuns

- **CLI instalado mas aparece como "Não encontrado" no onboarding**: verifique se ele responde no terminal; no Windows, reinicie o app após instalar um CLI novo ou clique em **Verificar novamente** no Passo 1 (ou em **Configurações → Rever guia inicial**).
- **Link do Cloudflare perde a sessão no meio do deploy**: apague a pasta `~/.wrangler` vazia e use o token de API pela tela **Configurações**.
- **Porta 4317 ocupada (modo Web)**: feche a outra instância ou use o App Desktop, que aloca porta local automaticamente.
- **Instâncias parecidas demais**: costuma ser viés do modelo ou do prompt, não contexto compartilhado. Cada instância do `agy` usa uma conversa separada.

---

## Contribuir

Issues e PRs são bem-vindos. Leia o [CLAUDE.md](CLAUDE.md) e o [design/DNA.md](design/DNA.md) antes de alterar a interface. Para traduzir este README, use [docs/readme/README.en.md](docs/readme/README.en.md) como referência e abra um PR.
