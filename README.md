# ModelMark

Benchmark lado a lado de modelos e CLIs de agente (Claude Code, Antigravity `agy`, Codex).
Você escreve um prompt uma vez, escolhe as instâncias (ferramenta + modelo + esforço + modo) e
compara os resultados com preview, métricas e nota.

## Rodar

```
node server.js        # ou: start.cmd
```
Abra http://localhost:4317. Não precisa de `npm install`: só Node 18 ou mais novo.

## Como cada instância é isolada

```
runs/<data>-<prompt>/
  prompt.md, rules.md, run.json     ← registro do benchmark (prompt, configuração, métricas, notas)
  logs/<instância>.log / .raw.log   ← log legível e saída bruta do CLI
  <ferramenta>--<modelo>--<esforço>--<modo>/   ← workspace = cwd do processo
     CLAUDE.md = AGENTS.md = GEMINI.md        ← as MESMAS regras, uma por convenção de ferramenta
     .claude/skills/… ou .agents/skills/…     ← só no modo "Com skills"
     index.html …                              ← o que o modelo gerou
```

## Neutralidade

- O prompt é idêntico e vai sem alteração para todos.
- As regras são as mesmas em todo workspace (editáveis na tela).
- Permissões, tempo limite e forma de execução são os mesmos para todos. No modo sequencial, a ordem é sorteada.
- A versão de cada CLI e o comando exato ficam registrados em cada instância.
- Avaliação às cegas: os cards aparecem como "Modelo A/B/C", em ordem aleatória, até você desligar o modo.

## Modos

| Modo | Claude Code | agy / Codex |
|---|---|---|
| Só o modelo | `--setting-sources project --strict-mcp-config --disable-slash-commands` | parcial (não há flags para desligar contexto global) |
| Com skills | igual, mas a(s) skill(s) escolhida(s) são copiadas para `.claude/skills` | copiadas para `.agents/skills` |
| Livre | o seu ambiente normal | o seu ambiente normal |

No Claude, o app lê o evento de início da sessão e mostra no card **o que realmente carregou** fora
do modo: plugins gerenciados, skills embutidas e MCP. No agy e no Codex isso não é verificável pela saída.

Skills disponíveis: pastas com `SKILL.md` em `ModelMark/skills/`, `~/.agents/skills`, `~/.claude/skills` e `~/.gemini/skills`.

## Biblioteca de prompts

`prompts/*.md` aparecem no seletor "Biblioteca". Formato:

```
---
title: Componente · Nome
category: Componente
difficulty: fácil
---
<texto enviado ao modelo>
=== CHECKLIST ===
- critério verificável 1   ← nunca enviado ao modelo; usado para avaliar cada resultado
```

Regras para manter a comparação justa: especificar tudo (hex, px, textos exatos e breakpoints),
proibir recursos externos e elementos extras, usar marcas fictícias e não exigir framework ou ferramenta.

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
O verificador pode executar o código gerado (por exemplo, subir a API para testá-la), o mesmo código que o agente já rodou com as permissões do benchmark.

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

## Medição de uso, custo e cota

Tokens e custo aparecem ao vivo em cada card. O Claude Code informa o custo exato e a cota (janelas de 5 horas e 7 dias);
o agy e o Codex só informam tokens, então o custo deles é estimado pela tabela `pricing.json` (com datas de vigência).
Em assinatura, o custo mostrado é o equivalente em preço de API, não uma cobrança.

## Compartilhar resultados

**Compartilhar** gera um pacote cego (letras em ordem aleatória, sem nomes nem métricas) ou identificado, em duas formas:

- **Link** (Cloudflare Pages): página só de visualização, com validade (1 a 90 dias ou sem validade) e revogação imediata.
- **Zip**: para abrir offline, sem validade nem revogação.

Os links ficam na **sua própria conta da Cloudflare** (o plano gratuito basta). O app não aponta para nenhuma conta fixa:
cada instalação cria o próprio projeto Pages e o próprio KV.

Para usar o link, uma vez:

1. Crie um token de API em dash.cloudflare.com/profile/api-tokens com as permissões de conta
   **Cloudflare Pages: Edit** e **Workers KV Storage: Edit**.
2. No app, abra **Configurações** (ou, em Compartilhar > Link, clique em **Configurar Cloudflare**), cole o token e clique em **Conectar Cloudflare**. Se o token tiver acesso a
   mais de uma conta, o app pede para escolher. O nome do projeto (padrão `modelmark-shares`) vira o endereço `nome.pages.dev`;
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

## Design

`design/DNA.md` descreve a linguagem visual (Monocromo) e `design/prompt-template.md` é o prompt para aplicá-la a novos produtos
(gere de novo com `node design/build-prompt-template.js` depois de editar o DNA).

## Adicionar ou ajustar ferramentas

Tudo fica em `providers.json`: comando, argumentos (`{modelArgs}`, `{effortArgs}`, `{permissionArgs}`,
`{modeArgs}`, `{prompt}`), como o prompt é enviado (`stdin` ou `arg`), modelos, esforços e onde ficam as skills.
