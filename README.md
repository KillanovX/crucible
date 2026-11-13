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

## Medição de uso, custo e cota

Tokens e custo aparecem ao vivo em cada card. O Claude Code informa o custo exato e a cota (janelas de 5 horas e 7 dias);
o agy e o Codex só informam tokens, então o custo deles é estimado pela tabela `pricing.json` (com datas de vigência).
Em assinatura, o custo mostrado é o equivalente em preço de API, não uma cobrança.

## Compartilhar resultados

**Compartilhar** gera um pacote cego (letras em ordem aleatória, sem nomes nem métricas) ou identificado, em duas formas:

- **Link** (Cloudflare Pages): página só de visualização, com validade (1 a 90 dias ou sem validade) e revogação imediata.
- **Zip**: para abrir offline, sem validade nem revogação.

Para usar o link, uma vez:

1. Crie um token de API em dash.cloudflare.com/profile/api-tokens com as permissões **Account → Cloudflare Pages: Edit** e **Workers KV Storage: Edit**.
2. `node cloudflare-publish.js token <token>` e `node cloudflare-publish.js account <id da conta>`.
3. `node cloudflare-publish.js setup` (cria o KV, o projeto Pages e publica as funções).

Os segredos ficam em `data/cloudflare.json`, que não é versionado.

## Design

`design/DNA.md` descreve a linguagem visual (Monocromo) e `design/prompt-template.md` é o prompt para aplicá-la a novos produtos
(gere de novo com `node design/build-prompt-template.js` depois de editar o DNA).

## Adicionar ou ajustar ferramentas

Tudo fica em `providers.json`: comando, argumentos (`{modelArgs}`, `{effortArgs}`, `{permissionArgs}`,
`{modeArgs}`, `{prompt}`), como o prompt é enviado (`stdin` ou `arg`), modelos, esforços e onde ficam as skills.
