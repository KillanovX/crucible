<div align="center">
  <h1><sub><img src="public/logo.svg" alt="" width="36" height="36" /></sub> ModelMark</h1>
  <h3>Mesmo prompt, vários modelos, lado a lado.</h3>
  <p>Benchmark local para Claude Code, Antigravity (<code>agy</code>) e Codex, com preview, tokens, custo e cota.</p>
  <p>
    <a href="#começar">Começar</a> ·
    <a href="#o-que-você-pode-fazer">Recursos</a> ·
    <a href="#documentação">Documentação</a> ·
    <a href="#compartilhar-resultados">Compartilhar</a>
  </p>
  <p><sub>
    <strong lang="pt-BR">Português</strong> · <a href="docs/readme/README.en.md" lang="en">English</a> · <a href="docs/readme/README.es.md" lang="es">Español</a>
  </sub></p>
  <p>
    <img src="https://img.shields.io/badge/node-18%2B-52525b?style=flat-square&labelColor=27272a" alt="Node 18+" />
    <img src="https://img.shields.io/badge/depend%C3%AAncias-0-52525b?style=flat-square&labelColor=27272a" alt="Sem dependências" />
    <img src="https://img.shields.io/badge/execu%C3%A7%C3%A3o-local-52525b?style=flat-square&labelColor=27272a" alt="Roda local" />
  </p>
</div>

<p align="center">
  <img src="docs/media/overview.png" alt="Comparação lado a lado de três instâncias com preview, métricas e nota" width="100%" /><br />
  <sub>Três instâncias, o mesmo prompt · tema escuro</sub>
</p>

## O que você pode fazer

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/media/compare.png" alt="Cards com preview lado a lado" width="100%" /><br />
      <strong>Comparar lado a lado</strong><br />
      Escreva o prompt uma vez, escolha ferramenta, modelo, esforço e modo, e veja os previews ao vivo.
    </td>
    <td width="50%" valign="top">
      <img src="docs/media/metrics.png" alt="Tabela de tokens, custo e cota" width="100%" /><br />
      <strong>Medir tokens, custo e cota</strong><br />
      Uso em tempo real por instância. Custo exato no Claude, estimado no agy e no Codex.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/media/blind.png" alt="Avaliação às cegas com Modelo A, B e C" width="100%" /><br />
      <strong>Avaliar às cegas</strong><br />
      Os cards viram "Modelo A/B/C" em ordem aleatória até você desligar o modo.
    </td>
    <td width="50%" valign="top">
      <img src="docs/media/share.png" alt="Diálogo de compartilhamento por link ou zip" width="100%" /><br />
      <strong>Compartilhar</strong><br />
      Link com validade e revogação, ou zip para abrir offline.
    </td>
  </tr>
</table>

- **Biblioteca de prompts**: cinco prompts pixel-perfect com checklist de avaliação que nunca vai ao modelo.
- **Neutralidade**: mesmas regras, permissões e tempo limite para todas as instâncias.
- **Local e sem dependências**: só Node, sem `npm install`, sem conta.

## Começar

Requisito: [Node 18+](https://nodejs.org) e os CLIs que você quer comparar já instalados e logados (`claude`, `agy`, `codex`).

```sh
git clone https://github.com/KillanovX/modelmark.git
cd modelmark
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
- Permissões, tempo limite e forma de execução são os mesmos. No modo sequencial a ordem é sorteada.
- A versão de cada CLI e o comando exato ficam registrados por instância.

### Uso, custo e cota

O Claude Code informa custo exato e cota (janelas de 5 horas e 7 dias). O agy e o Codex só informam tokens, então o custo vem da tabela `pricing.json`, com datas de vigência. Em assinatura, o valor mostrado é o equivalente em preço de API, não cobrança.

## Compartilhar resultados

**Compartilhar** gera um pacote cego (letras aleatórias, sem nomes nem métricas) ou identificado:

- **Link** (Cloudflare Pages): página só de visualização, validade de 1 a 90 dias ou sem validade, revogação imediata.
- **Zip**: abre offline, sem validade nem revogação.

<details>
<summary><strong>Configurar o link (uma vez)</strong></summary>

1. Crie um token em dash.cloudflare.com/profile/api-tokens com **Account → Cloudflare Pages: Edit** e **Workers KV Storage: Edit**.
2. Registre o token e a conta:

```sh
node cloudflare-publish.js token <token>
node cloudflare-publish.js account <id da conta>
```

3. Crie o KV, o projeto Pages e publique as funções:

```sh
node cloudflare-publish.js setup
```

Os segredos ficam em `data/cloudflare.json`, que não é versionado.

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

## Adicionar ou ajustar ferramentas

Tudo fica em `providers.json`: comando, argumentos (`{modelArgs}`, `{effortArgs}`, `{permissionArgs}`, `{modeArgs}`, `{prompt}`), forma de enviar o prompt (`stdin` ou `arg`), modelos, esforços e pasta das skills. Preços ficam em `pricing.json`.

## Documentação

| Assunto | Onde |
|---|---|
| Linguagem visual (Monocromo) | [design/DNA.md](design/DNA.md) |
| Prompt para aplicar o DNA | [design/prompt-template.md](design/prompt-template.md), gerado por `node design/build-prompt-template.js` |
| Regras enviadas a cada instância | [rules.default.md](rules.default.md) |
| Notas para quem contribui | [CLAUDE.md](CLAUDE.md) |

## Problemas comuns

- **Link do Cloudflare perde a sessão no meio do deploy**: apague a pasta `~/.wrangler` vazia e use o token de API.
- **Porta 4317 ocupada**: feche a outra instância do ModelMark.
- **Instâncias parecidas demais**: costuma ser viés do modelo ou do prompt (por exemplo, "inspirado na Binance"), não contexto compartilhado. Cada instância do agy usa uma conversa separada.

## Contribuir

Issues e PRs são bem-vindos. Leia o [CLAUDE.md](CLAUDE.md) e o [design/DNA.md](design/DNA.md) antes de mexer na interface. Para traduzir este README, copie `docs/readme/README.en.md` e abra um PR.
