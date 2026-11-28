# Crucible Landing Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reformular completamente a landing page do Crucible (`public/landing/`) em torno da tese *"Every model wins its own chart. Test it on your code."* (com tradução completa `EN / PT`, inglês como padrão, tom dev-para-dev e rotação determinística de 10 slogans a cada reload) — respondendo às dores práticas de lançamentos teóricos de modelos (como o anúncio do Gemini 4 Neon) — e aplicar o conjunto completo de padrões de design engineering e motion do `emilkowalski/skills` (`emil-design-eng`, `animate`, `choreograph`, `remove-animations`, `review-animations`, `animation-performance`, `mobile-native`, `break-ui`).

**Architecture:** Site estático de página única sem dependências externas em `public/landing/` (HTML semântico + CSS modular com tokens sincronizados ao app em `public/styles.css` + JS vanilla isolado com dados estruturados em `public/landing/landing-data.js`), servido diretamente pelo Crucible em `/landing/` e pronto para deploy estático independente (Cloudflare Pages / GitHub Pages). Inclui um simulador interativo realista do Crucible (Cards, Tabela ordenável, Gráfico Custo × Qualidade com Fronteira de Pareto e Avaliação às cegas), comparativo Teoria vs. Prática, seletor de modos de isolamento, vitrine dos 4 harnesses suportados (`Claude Code`, `Antigravity (agy)`, `Codex CLI`, `OpenCode`) e suíte automatizada de testes visuais/responsivos/break-ui via CDP (`scripts/tests/qa03-landing.js`).

**Tech Stack:** HTML5 semântico, CSS3 moderno (`@starting-style`, `clip-path`, `oklch`, `dvh`, `env(safe-area-inset-*)`, `@media (hover: hover) and (pointer: fine)`, `prefers-reduced-motion`), JavaScript ES2022 vanilla (`Intl.PluralRules`, `ResizeObserver`, `MutationObserver`, SVG inline), fontes Sora + Geist Mono, testes headless em Node 22+ via CDP (`scripts/tests/_browser.js`).

---

## Contexto Estratégico: Posicionamento e Slogan

### Diagnóstico do Problema (Caso real: anúncio do Gemini 4 Neon)
Posts de lançamento de modelos (como `blog.google/.../apresentando-gemini-4-neon/`) apresentam mais de 15 benchmarks sintéticos (*Vals Index 70,9%*, *Terminal-Bench 4.1 65,2%*, *FrontierCode 2.0 46,2%*, *Vending-Bench 2*, *RiemannBench*) e tabela crua de preço por milhão de tokens (`$3/$15`). O próprio post revela acidentalmente o ponto central do Crucible: no *SWE-sweep*, o **mesmo modelo** salta de `12,8%` no `mini-SWE harness` para `39,0%` no `Google Antigravity` (+3×).

Isso deixa 5 perguntas práticas sem resposta para engenheiros e tech leads:
1. O que esses percentuais significam **nos meus prompts e no meu código**?
2. O ganho veio do **modelo** ou do **harness / skills / nível de esforço**?
3. **Devo trocar minha stack atual** (ex.: Opus 5.5, Sonnet 5.5, GPT-5 Codex) ou vale manter como está?
4. Qual é o **custo real por teste aprovado** (incluindo cache, turnos e ferramentas), não o preço teórico por 1M tokens?
5. Quanto isso consome da **minha cota de 5 horas / semanal**?

### Decisões de Posicionamento, Idioma, Tom e Rotação de Slogans (Aprovadas)
- **Idioma padrão:** Inglês (`lang="en"`), com seletor `EN / PT` na topbar persistido em `localStorage` sob a chave `crucible.lang`, traduzindo **100% da landing page** (título, meta description, navegação, hero, simulador, Teoria vs. Prática, Pareto, Bento Grid, modos de isolamento, 4 harnesses, ICP, FAQ, CTA, rodapé e toasts).
- **Tom de voz:** Mais natural e descontraído — como dev conversa com dev, direto ao ponto, sem marketing corporativo, sem pontos de exclamação e sem emojis — mantendo 100% de rigor técnico e honestidade sobre o produto (isolamento estrito e leitura de cota 5h/7d só no Claude Code; agy, Codex e OpenCode são parciais e usam custo estimado via `pricing.json`).
- **Rotação de slogans a cada reload (pool de 10 slogans):**
  - **1ª visita / SEO / branding oficial** exibe **sempre** o slogan #1 (índice `0`):
    - EN: `"Every model wins its own chart. Test it on your code."`
    - PT: `"Todo modelo ganha no próprio gráfico. Testa no seu código."`
  - **Recarregamentos seguintes:** avança sequencialmente para o próximo slogan do pool de 10 (estado persistido via `localStorage`), sem repetir o slogan imediatamente anterior e aplicado antes do primeiro paint para evitar flash visual.
- **Pool oficial dos 10 slogans:**
  1. EN: `Every model wins its own chart. Test it on your code.` · PT: `Todo modelo ganha no próprio gráfico. Testa no seu código.`
  2. EN: `Cool benchmarks. Now run it on your code.` · PT: `Benchmark bonito. Agora roda no seu código.`
  3. EN: `New model dropped. Worth the switch?` · PT: `Saiu modelo novo. Vale a troca?`
  4. EN: `Put them on the same prompt and see who ships.` · PT: `Coloca os dois no mesmo prompt e vê quem entrega.`
  5. EN: `Looks great in the blog post. Does it work on your repo?` · PT: `No post de lançamento parece ótimo. Funciona no seu repo?`
  6. EN: `Skip the hype charts. Run them side by side.` · PT: `Esquece o gráfico de hype. Roda lado a lado.`
  7. EN: `Stop picking models off a leaderboard.` · PT: `Chega de escolher modelo por leaderboard.`
  8. EN: `See what the new model actually does — and costs.` · PT: `Vê o que o modelo novo realmente entrega — e quanto custa.`
  9. EN: `Benchmarks are cute. Try your own prompts.` · PT: `Benchmark é legal. Agora testa com seus prompts.`
  10. EN: `Every month there's a "best model." See for yourself.` · PT: `Todo mês sai um "melhor modelo". Tira a prova você mesmo.`
- **Subheadline (EN padrão / PT):**
  - EN: `Every model release drops fifteen synthetic charts and a per-token price table. Crucible puts the new model side by side with your current stack — same prompt, blind review, automated tests, cost per passing check, and 5-hour quota impact.`
  - PT: `Todo lançamento joga quinze gráficos sintéticos e uma tabela de preço por token. O Crucible coloca o modelo novo lado a lado com sua stack atual — mesmo prompt, avaliação às cegas, testes automáticos, custo por entrega e impacto na cota de 5h.`

---

## Mapa de Aplicação do Conjunto `emilkowalski/skills`

| Skill (`emilkowalski/skills`) | Onde entra na Landing Page | Critério objetivo de aceitação |
|---|---|---|
| `emil-design-eng` + `ui-cheatsheet.md` | Tipografia, botões, popovers, números, pluralização, trocas de estado | `tabular-nums` em todo número; `max-width: 65ch` em parágrafos; `-0.04em` / `-0.025em` em headings; `scale(0.97)` no `:active` (160ms `--ease-out`); `filter: blur(2px)` em swaps; `transform-origin` no gatilho em popovers; `Intl.PluralRules` para contagens (`1 instância` vs `3 instâncias`). |
| `animate` + `STANDARDS.md` | Todas as curvas, durações e física de entrada/saída | `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`, `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)`. Zero `ease-in`; zero `scale(0)` (sempre `0.95–0.98`); zero `transition: all`; UI `< 300ms` (exceção: toast Sonner `400ms ease`). |
| `choreograph` | Entrada do Hero e transições coordenadas do simulador | Elenco com 3 papéis claros: **Lead** (H1, `0ms`), **Support** (subtítulo + CTAs juntos, `75ms`), **Stage** (janela interativa, `130ms`), **Decoration** (kicker e proof strip: apenas `opacity`, sem movimento). Uma entrada por contêiner; nunca bloqueia cliques. |
| `remove-animations` | Corte de excessos da landing atual (`public/landing/landing.css`) | Remover `.reveal` de fade+slide em todas as seções ao rolar; remover `translateY(-2px)` no hover do dock; zero animação em atalhos de teclado (`B`, `1`, `2`, `3`); tooltips instantâneos ao passar entre botões vizinhos do dock. |
| `animation-performance` + `performance-cheatsheet.md` | Compositor GPU, GIFs e reduced motion | Apenas `transform`, `opacity`, `clip-path` e `filter: blur(<=2px)`. Zero mutação de CSS var no pai para animar filhos. Sob `prefers-reduced-motion: reduce`, manter transições suaves de `opacity`/cor (140ms) e trocar GIFs por posters PNG estáticos. |
| `mobile-native` | Experiência touch e viewport mobile | `touch-action: manipulation`, `-webkit-tap-highlight-color: transparent`, `user-select: none` em controles, `min-height: 100dvh`, `env(safe-area-inset-*)` na topbar/footer/toaster, `overscroll-behavior-x: contain` em tabelas, 100% dos hovers atrás de `@media (hover: hover) and (pointer: fine)`, `<meta name="theme-color">` dinâmico. |
| `break-ui` | Stress-test automatizado em `scripts/tests/qa03-landing.js` | Toggle interno `?stress=1` alimentando dataset de pior caso realista (nomes longos de modelo, `0/16` testes, `$12,840`, `1 instância`, viewport `360×740`) validando zero overflow horizontal e zero quebra de layout. |
| `review-animations` | Gate final na Task 9 | Checklist completo dos 10 padrões não-negociáveis com tabela `Before \| After \| Why` e veredito `Approve`. |

---

## Estrutura de Arquivos

| Arquivo | Ação | Responsabilidade |
|---|---|---|
| `public/landing/landing-data.js` | Criar | Dados estruturados da landing: cenários do simulador (`06 · API de tarefas`, `04 · Dashboard de receita`, `12 · Consultas SQL`), dataset do gráfico Custo × Qualidade (Fronteira de Pareto), modos de isolamento (`pure`/`skills`/`full`), os 4 harnesses suportados e dataset de pior caso (`break-ui`, ativado via `?stress=1`). |
| `public/landing/index.html` | Modificar (reescrever seções) | Markup semântico das 7 seções alinhadas à nova narrativa, `<meta name="theme-color">`, simulador interativo com aba **Pareto**, seção **Teoria vs. Prática**, vitrine de mídia (`docs/media/`), **Agentes suportados** (apenas os 4 reais), ICP, FAQ e CTA corrigido para `KillanovX/crucible.git`. |
| `public/landing/landing.css` | Modificar | Tokens sincronizados ao app (`public/styles.css`), remoção do `.reveal` global (`remove-animations`), coreografia do Hero (`choreograph`), regras de `mobile-native`, toast estilo Sonner (`400ms ease` + `@starting-style`), estilos do bloco Teoria vs. Prática, gráfico Pareto SVG monocromático e seção de agentes suportados. |
| `public/landing/landing.js` | Modificar | Controlador modular sem dependências: pluralização com `Intl.PluralRules`, simulador interativo (Cards / Tabela ordenável / Pareto SVG com tooltip ancorado + Avaliação às cegas + troca de cenário), atalhos de teclado sem animação (`B`, `1`, `2`, `3`), simulador "Vale o upgrade?", toast estilo Sonner com pausa no hover/visibility, tema sincronizado com `meta[name="theme-color"]` e suporte a `?stress=1`. |
| `server.js` | Verificar (read-only ou rota estática opcional) | Confirmar se `/docs/media/*` precisa ser acessível em `/landing/` ou se assets usados pela landing devem ser copiados/referenciados de `public/landing/media/` para a landing ser 100% autocontida tanto no `server.js` quanto em deploy estático! **Decisão arquitetural:** copiar/gerar os assets necessários (ícones dos 4 harnesses e posters/GIFs selecionados) para `public/landing/assets/` para que `public/landing/` seja 100% autocontido em `http://localhost:4317/landing/` e em qualquer host estático (Cloudflare Pages / GitHub Pages). |
| `scripts/tests/qa03-landing.js` | Criar | Teste automatizado headless (Edge/Chrome via `_browser.js` + `_helper.js`): valida claro/escuro, desktop `1440×900` e mobile `360×740`, zero erros JS, zero overflow horizontal, troca de abas/modo cego/Pareto, atalhos de teclado, `prefers-reduced-motion`, e modo `?stress=1` (`break-ui`), salvando screenshots quando `MM_SHOTS` for passado. |

---

### Task 1: Preparar assets autocontidos em `public/landing/assets/`

**Files:**
- Create: `public/landing/assets/icons/claude.svg` (cópia de `docs/media/icons/claude.svg`)
- Create: `public/landing/assets/icons/antigravity.svg` (cópia de `docs/media/icons/antigravity.svg`)
- Create: `public/landing/assets/icons/codex.svg` (cópia de `docs/media/icons/codex.svg`)
- Create: `public/landing/assets/icons/opencode.svg` (cópia de `docs/media/icons/opencode.svg`)
- Create: `public/landing/assets/media/feature-timeline-diff.gif` e `feature-timeline-diff-poster.png`
- Create: `public/landing/assets/media/feature-suite.png`
- Create: `public/landing/assets/media/feature-share.png`

> **Por quê:** `server.js` serve arquivos estáticos de `PUBLIC_DIR` (`public/`), não de `docs/`. Ter `public/landing/assets/` garante que `http://localhost:4317/landing/` e um deploy futuro de `public/landing/` no Cloudflare Pages funcionem sem nenhum link quebrado, e permite usar `<picture>` com poster estático PNG quando `prefers-reduced-motion: reduce` estiver ativo (`animation-performance`).

- [ ] **Step 1: Copiar os 4 ícones SVG oficiais e mídias estáticas para `public/landing/assets/`**

```powershell
$root = "C:\Users\Fibo\Desktop\crucible"
New-Item -ItemType Directory -Force "$root\public\landing\assets\icons", "$root\public\landing\assets\media" | Out-Null
Copy-Item "$root\docs\media\icons\claude.svg", "$root\docs\media\icons\antigravity.svg", "$root\docs\media\icons\codex.svg", "$root\docs\media\icons\opencode.svg" "$root\public\landing\assets\icons\"
Copy-Item "$root\docs\media\feature-timeline-diff.gif", "$root\docs\media\feature-suite.png", "$root\docs\media\feature-share.png" "$root\public\landing\assets\media\"
```

- [ ] **Step 2: Extrair o primeiro frame do GIF como poster PNG para `prefers-reduced-motion: reduce`**

```powershell
ffmpeg -y -i "C:\Users\Fibo\Desktop\crucible\public\landing\assets\media\feature-timeline-diff.gif" -vframes 1 "C:\Users\Fibo\Desktop\crucible\public\landing\assets\media\feature-timeline-diff-poster.png"
```

Expected: `feature-timeline-diff-poster.png` criado com tamanho > 20 KB e saída `0`.

- [ ] **Step 3: Verificar integridade dos arquivos copiados**

```powershell
Get-ChildItem "C:\Users\Fibo\Desktop\crucible\public\landing\assets" -Recurse -File | Select-Object FullName,Length
```

Expected: 4 SVGs em `icons/` e 4 arquivos em `media/` (`feature-timeline-diff.gif`, `feature-timeline-diff-poster.png`, `feature-suite.png`, `feature-share.png`).

---

### Task 2: Criar `public/landing/landing-data.js` (cenários reais, Pareto, modos, 4 harnesses e dataset `break-ui`)

**Files:**
- Create: `C:\Users\Fibo\Desktop\crucible\public\landing\landing-data.js`

- [ ] **Step 1: Criar o módulo de dados com os cenários de benchmark, matriz de Pareto e dataset `?stress=1`**

Escrever `C:\Users\Fibo\Desktop\crucible\public\landing\landing-data.js` expondo `window.CRUCIBLE_LANDING_DATA` com:
1. `SCENARIOS`: 3 cenários reais selecionáveis no simulador da Hero Window:
   - `api` (`06 · API de tarefas · 16 testes HTTP automáticos`, padrão): compara `Claude Code (Opus 5.5 · high)`, `Antigravity (Gemini 4 Neon · high)` e `Codex CLI (GPT-5 Codex · medium)` — respondendo diretamente *"o Gemini 4 Neon vale trocar minha stack atual neste backend?"*.
   - `dashboard` (`04 · Dashboard de receita · 16 itens no checklist · 2 turnos`): compara custo, tempo e checklist no prompt de interface + lógica.
   - `sql` (`12 · Oito consultas analíticas · SQLite · 8 testes automáticos`): compara precisão SQL, tempo e custo por teste aprovado.
2. `PARETO_PRESETS`: 5 configurações reais para a seção **"Vale trocar sua stack? (Fronteira de Pareto)"** (`Gemini 4 Hydrogen`, `Sonnet 5.5`, `Gemini 4 Neon`, `GPT-5 Codex`, `Opus 5.5`) com `costUsd`, `passRate` (0–1), `avgTimeSec`, `quota5hPP` (`null` fora do Claude — mantendo 100% de honestidade técnica com `CLAUDE.md`!), `provider`, `effort`, e flag `frontier` calculada dinamicamente por objetivo selecionado (`tests`, `costPerTest`, `speed`).
3. `HARNESSES`: array estritamente com os **4 harnesses reais suportados hoje**:
   - `claude`: Claude Code (`./assets/icons/claude.svg`, isolamento estrito verificável, custo exato, cota 5h/7d)
   - `antigravity`: Antigravity (`agy`) (`./assets/icons/antigravity.svg`, isolamento parcial, custo estimado via `pricing.json`, múltiplos esforços e presets Orchestrator)
   - `codex`: Codex CLI (`./assets/icons/codex.svg`, isolamento parcial, sandbox `workspace-write`, custo estimado)
   - `opencode`: OpenCode (`./assets/icons/opencode.svg`, isolamento parcial, multi-provider `provider/modelo`)
4. `MODE_DATA`: modos `pure` (`Só o modelo`), `skills` (`Com skills`) e `full` (`Livre`) com flags reais de `providers.json`.
5. `STRESS_SCENARIO` (para `break-ui` via `?stress=1`): dados plausíveis de pior caso — nome de configuração longo (`Claude Opus 5.5 Extended · xhigh · Com skills (14 selecionadas)`), `0 / 16` testes com mensagens de falha longas, custo `$12,840`, `1` instância única para validar `Intl.PluralRules` (`1 instância`, nunca `1 instâncias`).

```js
// Dados da landing page do Crucible (sem dependências).
// Suporta ?stress=1 para validação adversarial (emilkowalski/skills: break-ui).
window.CRUCIBLE_LANDING_DATA = (function () {
  const SCENARIOS = {
    api: {
      id: 'api',
      shortTitle: '06 · API de tarefas',
      meta: '3 inst · 16/16',
      summary: 'Prompt 06 · API de tarefas · 16 testes HTTP automáticos',
      blindOrder: [1, 2, 0],
      instances: [
        {
          provider: 'Claude Code',
          model: 'Opus 5.5 · high · Só o modelo',
          isolation: 'Garantido',
          isolationWarn: false,
          timeSec: 102,
          time: '1m42s',
          tokensIn: 64200,
          tokensOut: 9800,
          tokens: '64,2k / 9,8k',
          costNum: 0.48,
          cost: '$0,48',
          costKind: 'exato',
          passed: 16,
          total: 16,
          tests: '16 / 16',
          costPerTest: '$0,030',
          checks: [
            ['Passou', 'POST /tasks retorna 201 com header Location'],
            ['Passou', 'GET /tasks?done=true&priority=high combina filtros'],
            ['Passou', 'PATCH valida título vazio sem alterar registro (400)'],
          ],
          note: '0 vazamentos de contexto global',
        },
        {
          provider: 'Antigravity (agy)',
          model: 'Gemini 4 Neon · high · Só o modelo',
          isolation: 'Parcial',
          isolationWarn: true,
          timeSec: 68,
          time: '1m08s',
          tokensIn: 51600,
          tokensOut: 7400,
          tokens: '51,6k / 7,4k',
          costNum: 0.24,
          cost: '~$0,24',
          costKind: 'estimado',
          passed: 15,
          total: 16,
          tests: '15 / 16',
          costPerTest: '~$0,016',
          checks: [
            ['Passou', 'POST /tasks retorna 201 com header Location'],
            ['Passou', 'GET /tasks?done=true&priority=high combina filtros'],
            ['Falhou', 'DELETE /tasks/abc retornou 400 em vez de 404'],
          ],
          note: '33% mais rápido · metade do custo por teste',
        },
        {
          provider: 'Codex CLI',
          model: 'GPT-5 Codex · high · Só o modelo',
          isolation: 'Parcial',
          isolationWarn: true,
          timeSec: 89,
          time: '1m29s',
          tokensIn: 58900,
          tokensOut: 8100,
          tokens: '58,9k / 8,1k',
          costNum: 0.34,
          cost: '~$0,34',
          costKind: 'estimado',
          passed: 16,
          total: 16,
          tests: '16 / 16',
          costPerTest: '~$0,021',
          checks: [
            ['Passou', 'POST /tasks retorna 201 com header Location'],
            ['Passou', 'GET /tasks?done=true&priority=high combina filtros'],
            ['Passou', 'PATCH valida título vazio sem alterar registro (400)'],
          ],
          note: 'Sandbox workspace-write ativo',
        },
      ],
    },
    dashboard: {
      id: 'dashboard',
      shortTitle: '04 · Dashboard de receita',
      meta: '3 inst · 2 turnos',
      summary: 'Prompt 04 · Dashboard de receita · 16 itens no checklist · 2 turnos',
      blindOrder: [2, 0, 1],
      instances: [
        {
          provider: 'Claude Code',
          model: 'Opus 5.5 · high · Só o modelo',
          isolation: 'Garantido',
          isolationWarn: false,
          timeSec: 43,
          time: '43s',
          tokensIn: 84200,
          tokensOut: 6150,
          tokens: '84,2k / 6,2k',
          costNum: 0.38,
          cost: '$0,38',
          costKind: 'exato',
          passed: 16,
          total: 16,
          tests: '16 / 16',
          costPerTest: '$0,024',
          checks: [
            ['Passou', 'SVG 640×280 com 6 barras e junho em #1E3A8A'],
            ['Passou', 'Ordenação alternada em Amount (▼ / ▲)'],
            ['Passou', 'Turno 2: filtro por status acima da tabela'],
          ],
          note: 'Fiel ao spec nos dois turnos',
        },
        {
          provider: 'Antigravity (agy)',
          model: 'Gemini 4 Neon · high · Só o modelo',
          isolation: 'Parcial',
          isolationWarn: true,
          timeSec: 31,
          time: '31s',
          tokensIn: 76500,
          tokensOut: 5420,
          tokens: '76,5k / 5,4k',
          costNum: 0.24,
          cost: '~$0,24',
          costKind: 'estimado',
          passed: 15,
          total: 16,
          tests: '15 / 16',
          costPerTest: '~$0,016',
          checks: [
            ['Passou', 'SVG 640×280 com 6 barras proporcionais'],
            ['Passou', 'Turno 2: filtro por status acima da tabela'],
            ['Falhou', 'Cor de hover das barras fora do hex pedido'],
          ],
          note: 'Mais rápido · 1 desvio visual menor',
        },
        {
          provider: 'Codex CLI',
          model: 'GPT-5 Codex · high · Só o modelo',
          isolation: 'Parcial',
          isolationWarn: true,
          timeSec: 39,
          time: '39s',
          tokensIn: 91300,
          tokensOut: 4980,
          tokens: '91,3k / 5,0k',
          costNum: 0.31,
          cost: '~$0,31',
          costKind: 'estimado',
          passed: 14,
          total: 16,
          tests: '14 / 16',
          costPerTest: '~$0,022',
          checks: [
            ['Passou', 'KPIs calculados dinamicamente dos arrays'],
            ['Passou', 'Badges Paid, Pending e Refunded corretos'],
            ['Falhou', 'Turno 2 não adicionou botão Todos no filtro'],
          ],
          note: '2 itens pendentes no checklist',
        },
      ],
    },
    sql: {
      id: 'sql',
      shortTitle: '12 · Consultas SQL',
      meta: '3 inst · 8/8',
      summary: 'Prompt 12 · Oito consultas analíticas · SQLite (node:sqlite)',
      blindOrder: [1, 0, 2],
      instances: [
        {
          provider: 'Claude Code',
          model: 'Opus 5.5 · high · Só o modelo',
          isolation: 'Garantido',
          isolationWarn: false,
          timeSec: 29,
          time: '29s',
          tokensIn: 36800,
          tokensOut: 2900,
          tokens: '36,8k / 2,9k',
          costNum: 0.24,
          cost: '$0,24',
          costKind: 'exato',
          passed: 8,
          total: 8,
          tests: '8 / 8',
          costPerTest: '$0,030',
          checks: [
            ['Passou', 'q4: acumulado mensal com SUM() OVER'],
            ['Passou', 'q7: primeiro pedido cancelado com desempate por id'],
            ['Passou', 'q8: top 3 pares de produtos sem duplicatas'],
          ],
          note: '8/8 consultas idênticas ao gabarito',
        },
        {
          provider: 'Antigravity (agy)',
          model: 'Gemini 4 Neon · high · Só o modelo',
          isolation: 'Parcial',
          isolationWarn: true,
          timeSec: 22,
          time: '22s',
          tokensIn: 34500,
          tokensOut: 2740,
          tokens: '34,5k / 2,7k',
          costNum: 0.12,
          cost: '~$0,12',
          costKind: 'estimado',
          passed: 8,
          total: 8,
          tests: '8 / 8',
          costPerTest: '~$0,015',
          checks: [
            ['Passou', 'q4: acumulado mensal com SUM() OVER'],
            ['Passou', 'q7: primeiro pedido cancelado com desempate por id'],
            ['Passou', 'q8: top 3 pares de produtos sem duplicatas'],
          ],
          note: 'Empatou em 8/8 custando metade',
        },
        {
          provider: 'Codex CLI',
          model: 'GPT-5 Codex · high · Só o modelo',
          isolation: 'Parcial',
          isolationWarn: true,
          timeSec: 26,
          time: '26s',
          tokensIn: 39100,
          tokensOut: 2810,
          tokens: '39,1k / 2,8k',
          costNum: 0.18,
          cost: '~$0,18',
          costKind: 'estimado',
          passed: 7,
          total: 8,
          tests: '7 / 8',
          costPerTest: '~$0,026',
          checks: [
            ['Passou', 'q4: acumulado mensal com SUM() OVER'],
            ['Passou', 'q7: primeiro pedido cancelado com desempate por id'],
            ['Falhou', 'q8: desempate de product_a usou nome em vez de id'],
          ],
          note: '1 falha de ordenação em q8',
        },
      ],
    },
  };

  const PARETO_MODELS = [
    { id: 'hydrogen', label: 'Gemini 4 Hydrogen', effort: 'medium', provider: 'Antigravity (agy)', cost: 0.05, pass: 0.75, timeSec: 18, runs: 3, exact: false, quota5h: null },
    { id: 'sonnet',   label: 'Sonnet 5.5',        effort: 'medium', provider: 'Claude Code',       cost: 0.11, pass: 0.91, timeSec: 24, runs: 3, exact: true,  quota5h: 3 },
    { id: 'neon',     label: 'Gemini 4 Neon',     effort: 'high',   provider: 'Antigravity (agy)', cost: 0.16, pass: 0.96, timeSec: 28, runs: 3, exact: false, quota5h: null },
    { id: 'codex',    label: 'GPT-5 Codex',       effort: 'high',   provider: 'Codex CLI',         cost: 0.24, pass: 0.88, timeSec: 33, runs: 3, exact: false, quota5h: null },
    { id: 'opus',     label: 'Opus 5.5',          effort: 'high',   provider: 'Claude Code',       cost: 0.31, pass: 1.00, timeSec: 38, runs: 3, exact: true,  quota5h: 7 },
  ];

  const HARNESSES = [
    {
      id: 'claude',
      name: 'Claude Code',
      cli: 'claude',
      icon: './assets/icons/claude.svg',
      isolation: 'Estrito e verificável',
      isolationTone: 'ok',
      metrics: 'Custo exato + cota 5h e 7 dias + leitura de plugins/MCP',
    },
    {
      id: 'antigravity',
      name: 'Antigravity (agy)',
      cli: 'agy',
      icon: './assets/icons/antigravity.svg',
      isolation: 'Parcial (workspace isolado)',
      isolationTone: 'warn',
      metrics: 'Tokens reais + custo estimado · Gemini 4, Orchestrator e 3P',
    },
    {
      id: 'codex',
      name: 'Codex CLI',
      cli: 'codex',
      icon: './assets/icons/codex.svg',
      isolation: 'Parcial (sandbox workspace-write)',
      isolationTone: 'warn',
      metrics: 'Tokens reais + custo estimado · GPT-5 Codex e níveis de esforço',
    },
    {
      id: 'opencode',
      name: 'OpenCode',
      cli: 'opencode',
      icon: './assets/icons/opencode.svg',
      isolation: 'Parcial (workspace isolado)',
      isolationTone: 'warn',
      metrics: 'Multi-provider (provider/modelo) com saída JSON estruturada',
    },
  ];

  const MODE_DATA = {
    pure: {
      note: 'Isola o modelo com o mesmo prompt e as mesmas regras locais (CLAUDE.md, AGENTS.md, GEMINI.md). Só o Claude Code verifica o que carregou na sessão.',
      rows: [
        ['Claude Code', 'Garantido', 'ok', '--setting-sources project --strict-mcp-config --disable-slash-commands', 'Lê plugins, skills e MCP carregados na sessão e sinaliza qualquer vazamento.'],
        ['Antigravity (agy)', 'Parcial', 'warn', '--disable-slash-commands', 'Sem flag para bloquear contexto global (~/.gemini, ~/.agents/skills).'],
        ['Codex CLI', 'Parcial', 'warn', 'exec --json --skip-git-repo-check', 'Lê ~/.codex/AGENTS.md e config.toml caso existam na máquina.'],
        ['OpenCode', 'Parcial', 'warn', 'run --format json --archived', 'Sem flag para bloquear ~/.config/opencode; marcado como parcial.'],
      ],
    },
    skills: {
      note: 'Mantém o isolamento do modo Só o modelo e injeta somente as skills e plugins selecionados naquela instância para medir se o ganho paga os tokens extras.',
      rows: [
        ['Claude Code', 'Garantido', 'ok', '--setting-sources project --strict-mcp-config + --plugin-dir', 'Copia skills para .claude/skills e carrega só os plugins marcados.'],
        ['Antigravity (agy)', 'Parcial', 'warn', 'Copia skills escolhidas para .agents/skills', 'Skills da rodada entram na pasta isolada; contexto global segue acessível.'],
        ['Codex CLI', 'Parcial', 'warn', 'Copia skills escolhidas para .agents/skills', 'Skills selecionadas ficam disponíveis no workspace isolado.'],
        ['OpenCode', 'Parcial', 'warn', 'Copia skills escolhidas para .agents/skills', 'Skills selecionadas são copiadas para a pasta da instância.'],
      ],
    },
    full: {
      note: 'Usa o ambiente real do seu computador (regras globais, MCPs, skills e plugins instalados) para medir a entrega exatamente como você trabalha no dia a dia.',
      rows: [
        ['Claude Code', 'Sem isolamento', 'muted', 'Ambiente global do usuário', 'Carrega plugins, MCPs e CLAUDE.md globais ativos.'],
        ['Antigravity (agy)', 'Sem isolamento', 'muted', 'Ambiente global do usuário', 'Mantém skills globais e servidores MCP locais.'],
        ['Codex CLI', 'Sem isolamento', 'muted', 'Ambiente global do usuário', 'Mantém AGENTS.md e MCPs definidos em ~/.codex/config.toml.'],
        ['OpenCode', 'Sem isolamento', 'muted', 'Ambiente global do usuário', 'Mantém configurações e skills de ~/.config/opencode.'],
      ],
    },
  };

  // Dataset de pior caso realista para break-ui (?stress=1)
  const STRESS_SCENARIO = {
    id: 'stress',
    shortTitle: '14 · Auditoria completa de segurança e validação de permissões em múltiplos serviços',
    meta: '1 inst · 0/16',
    summary: 'Prompt 14 · Cenário de stress (break-ui) · 1 instância com textos longos e valores extremos',
    blindOrder: [0],
    instances: [
      {
        provider: 'Claude Code',
        model: 'Claude Opus 5.5 Extended Thinking · xhigh · Com skills (14 selecionadas)',
        isolation: 'Parcial · 3 vazamentos',
        isolationWarn: true,
        timeSec: 1184,
        time: '19m44s',
        tokensIn: 1482900,
        tokensOut: 194300,
        tokens: '1,48M / 194,3k',
        costNum: 12.84,
        cost: '$12,84',
        costKind: 'exato',
        passed: 0,
        total: 16,
        tests: '0 / 16',
        costPerTest: '—',
        checks: [
          ['Falhou', 'POST /api/v2/workspaces/members/invitations-with-long-unbreakable-route-name retornou 500'],
          ['Falhou', 'Path traversal com symlink encadeado permitiu leitura fora do diretório isolado'],
          ['Falhou', 'Tempo limite atingido durante execução do turno 5 de correção'],
        ],
        note: '3 plugins organizacionais carregaram fora do modo isolado',
      },
    ],
  };

  return { SCENARIOS, PARETO_MODELS, HARNESSES, MODE_DATA, STRESS_SCENARIO };
})();
```

- [ ] **Step 2: Validar sintaxe do arquivo de dados**

Run: `node --check C:\Users\Fibo\Desktop\crucible\public\landing\landing-data.js`
Expected: saída vazia e exit code `0`.

---

### Task 3: Reescrever `public/landing/index.html` com a nova narrativa e arquitetura

**Files:**
- Modify: `C:\Users\Fibo\Desktop\crucible\public\landing\index.html`

- [ ] **Step 1: Atualizar `<head>` para incluir `<meta name="theme-color">` dinâmico (`mobile-native`), viewport com `viewport-fit=cover` e carregamento de `./landing-data.js` antes de `./landing.js`**

- [ ] **Step 2: Estruturar as 7 seções semânticas (alinhamento à esquerda, sem hero genérico centralizado)**
  1. **Header (`topbar-wrap`)**: Marca Crucible (`viewBox="2 4 29 24"` — igual à sidebar do app!), links `#teoria-vs-pratica`, `#decisao`, `#como-funciona`, `#agentes`, `#faq`, botão tema e CTA `Rodar localmente`.
  2. **Seção 1 — Hero (`#topo`)**:
     - Kicker factual (`Benchmark local para CLIs de agente · Node 18+ · 0 dependências`).
     - H1 (`#heroTitle`): `Benchmarks de blog não rodam no seu código.`
     - Subheadline explicando o abismo entre gráficos de lançamento e a decisão prática (qualidade no seu prompt, harness vs. modelo, custo por teste, cota de 5h).
     - CTAs: `Rodar localmente em 30s` (`#comecar`) + botão de texto `Por que rankings enganam` (`#teoria-vs-pratica`) + microcopy de confiança.
     - Proof strip: `4 CLIs suportados` · `0 dependências npm` · `15 prompts com gabarito` · `100% local`.
     - **Janela Interativa do Crucible (`section.app-window`)**:
       - Sidebar com **3 cenários clicáveis** (`06 · API de tarefas`, `04 · Dashboard de receita`, `12 · Consultas SQL`) e anel de cota 5h ao vivo com popover ancorado (`bottom left`).
       - Stage header com título dinâmico, switch `Avaliação às cegas` e segmented control de **3 abas** (`Cards`, `Tabela`, `Pareto`).
       - Tabela do simulador com colunas clicáveis para ordenar por **Tempo**, **Custo** e **Testes** (indicando `aria-sort`).
       - Micro-dock flutuante com atalhos e dicas (`B` cego · `1/2/3` visão · copiar comandos).
  3. **Seção 2 — Teoria vs. Prática (`#teoria-vs-pratica`)**:
     - Dois painéis contrastantes: *"O que um post de lançamento entrega"* (tabelas sintéticas, `$3/1M`, `SWE-sweep 12,8% vs. 39,0%` dependendo do harness) vs. *"O que você precisa decidir na segunda-feira"* (passa nos seus testes? o ganho é do modelo ou do harness? vale o upgrade? quanto gasta da cota de 5h?).
     - Tabela comparativa: *Terminais manuais* vs. *Posts e rankings públicos* vs. *Crucible*.
  4. **Seção 3 — Decisão de Stack e Custo (`#decisao`)**:
     - Painel interativo **"Devo trocar de modelo ou vale o upgrade?"**:
       - Segmented control de objetivo (`Testes × Custo`, `Menor custo por teste`, `Mais rápido`) que recalcula e destaca dinamicamente a **Fronteira de Pareto** em um SVG monocromático (idêntico ao `#/history` do app!) + veredito objetivo em 1 frase sobre qual configuração vence para aquele critério.
     - Abaixo, o bloco de **Caso prático: medir se uma skill compensa o custo** (`12/16 > 16/16`, `42,4k > 64,2k`, `$0,31 > $0,48`).
  5. **Seção 4 — Do prompt à decisão (`#como-funciona`)**:
     - Bento Grid 12 colunas combinando artefatos nativos e mídias reais de `./assets/media/`:
       - `bento-7`: **Neutralidade e controle de harness** (detecção de vazamento no Claude vs. parcial).
       - `bento-5`: **Estimativa e impacto na cota de 5h** (`34 > 41%`, `+7 pp`).
       - `bento-7`: **Linha do tempo de ferramentas e diff arquivo por arquivo** com `<picture>` (`feature-timeline-diff-poster.png` sob `prefers-reduced-motion: reduce`, `feature-timeline-diff.gif` no padrão).
       - `bento-5`: **15 prompts com gabarito oculto (`verify.js`)** + preview de `feature-suite.png` (suítes com placar consolidado).
       - `bento-12`: **Compartilhamento cego com votação na sua própria Cloudflare** (texto à esquerda + `feature-share.png` à direita).
     - Painel interativo de **Modos de isolamento** (`Só o modelo`, `Com skills`, `Livre`).
  6. **Seção 5 — Agentes suportados (`#agentes`)**:
     - Grid 4 colunas renderizado a partir de `HARNESSES` (Claude Code, Antigravity `agy`, Codex CLI, OpenCode) com os 4 ícones SVG de `./assets/icons/`, nível de isolamento e métricas coletadas + rodapé informando extensibilidade via `providers.json` (sem mencionar Cursor CLI ou Aider).
  7. **Seção 6 — Para quem é (`#para-quem`) + FAQ (`#faq`)**:
     - Mantém filtro honesto de ICP (`Feito para você se` / `Não é para você se`) e FAQ enxuto de 5 perguntas respondendo privacidade, cota, isolamento parcial, zero dependências e prompts próprios.
  8. **Seção 7 — CTA Final (`#comecar`) + Rodapé**:
     - Comandos corrigidos:
       ```sh
       git clone https://github.com/KillanovX/crucible.git
       cd crucible
       node server.js
       ```
     - Botão `Copiar comandos` (com `.ico-swap` blur morph) e `Abrir Crucible` (`../`).

- [ ] **Step 3: Validar que o HTML não contém referências a `modelmark`, `cursor`, `aider` nem scripts inline**

```powershell
rg -n "modelmark|cursor-agent|aider" C:\Users\Fibo\Desktop\crucible\public\landing\index.html
```

Expected: nenhuma ocorrência (exit code `1`).

---

### Task 4: Refinar `public/landing/landing.css` aplicando todas as regras de `emilkowalski/skills`

**Files:**
- Modify: `C:\Users\Fibo\Desktop\crucible\public\landing\landing.css`

- [ ] **Step 1: Aplicar regras de `remove-animations` e `choreograph`**
  - Remover `.reveal` e `.reveal.is-in` (seções abaixo da dobra renderizam prontas imediatamente; nada de fade-in mecânico em cada seção no scroll).
  - Refinar a coreografia do Hero com 3 camadas claras e não-uniformes:
    - Lead (`.hero-title`): `heroLeadIn 480ms var(--ease-out) 0ms both` (`translateY(12px)` → `0`).
    - Support (`.hero-sub`, `.hero-cta-group`): `heroSupportIn 420ms var(--ease-out) 75ms both` (`translateY(8px)` → `0`, juntos para não virar fila).
    - Stage (`.app-window`): `heroWindowIn 520ms var(--ease-out) 130ms both` (`translateY(12px) scale(0.985)` → `0 scale(1)`).
    - Decoration (`.hero-kicker`, `.proof-strip`): `fadeOnly 320ms var(--ease-out) 40ms both` (apenas opacidade, zero movimento).
  - Remover `transform: translateY(-2px)` de `.win-dock .round:hover` (manter apenas mudança de fundo no hover + `scale(0.96)` no `:active`).

- [ ] **Step 2: Aplicar regras de `STANDARDS.md` (`review-animations`) e `animation-performance`**
  - Toast estilo Sonner: ajustar transição para `opacity 400ms ease, transform 400ms ease` (documentado em `STANDARDS.md`), com `@starting-style` e saída rápida `opacity 180ms var(--ease-out), transform 220ms var(--ease-out)` (assimetria entrada/saída).
  - Garantir **zero** `transition: all`, **zero** `ease-in`, **zero** `scale(0)` e **zero** animação em propriedades de layout (`width`, `height`, `top`, `left`, `margin`, `padding`).
  - Classe `.no-anim` temporária no `stage-body` para que atalhos de teclado (`B`, `1`, `2`, `3`) troquem o estado com **0ms de animação** (regra dura de `STANDARDS.md`: *"Never animate keyboard-initiated actions"*).
  - `brand-mark` com `width: 15px; height: 12px; transform: translateY(-1px);` idêntico ao `public/styles.css` do app (alinhamento ótico perfeito com Sora 600).

- [ ] **Step 3: Aplicar todas as regras de `mobile-native`**
  - Adicionar `touch-action: manipulation; -webkit-tap-highlight-color: transparent;` em `button, a, summary, input[type="checkbox"], label.check-toggle`.
  - Adicionar `user-select: none; -webkit-user-select: none;` em botões, tabs `.seg`, switches e `.win-hist-item`.
  - Respeitar safe areas em telas com notch:
    ```css
    .topbar-wrap { padding: calc(var(--s4) + env(safe-area-inset-top)) max(var(--s6), env(safe-area-inset-right)) 0 max(var(--s6), env(safe-area-inset-left)); }
    .footer { padding-bottom: calc(var(--s12) + env(safe-area-inset-bottom)); }
    .toaster { right: calc(20px + env(safe-area-inset-right)); bottom: calc(20px + env(safe-area-inset-bottom)); }
    ```
  - Adicionar `overscroll-behavior-x: contain; -webkit-overflow-scrolling: touch;` em `.table-wrap`.
  - Manter **100%** dos estilos `:hover` dentro de `@media (hover: hover) and (pointer: fine)` (zero hover grudado no touch).

- [ ] **Step 4: Adicionar estilos dos novos componentes (Teoria vs. Prática, Gráfico Pareto SVG, Vitrine de Mídia, Cards de Harnesses)**
  - `.theory-grid`: 2 colunas (`repeat(2, minmax(0, 1fr))`), números teóricos em mono secundário vs. perguntas práticas em `--text` sem caixa aninhada pesada.
  - `.pareto-wrap` / `.pareto-svg`: gráfico SVG responsivo com linhas de grade 1px `--border`, linha de fronteira em `--text` (`stroke-width: 1.75`), pontos dominados em `--border-strong`, pontos na fronteira em `--text`, tooltip posicionado com `transform-origin` e `pointer-events: none`.
  - `.media-frame`: moldura limpa de mídia (`border-radius: var(--r-md)`, `border: 1px solid var(--border)`, `overflow: hidden`, `background: var(--elevated)`).
  - `.harness-grid`: `grid-template-columns: repeat(4, minmax(0, 1fr))` (2 colunas em `<=1024px`, 1 em `<=640px`), cada card com ícone 20×20 (`flex-shrink: 0`), nome, comando `<code>` e linha de métricas/isolamento sem bolinha ou pílula de status (respeitando `DNA.md` 1.5).
  - Proteções de `break-ui`: `min-width: 0` em todos os filhos de grid/flex, `overflow-wrap: anywhere` em descrições/notas, `text-overflow: ellipsis` em títulos de sidebar e células longas quando necessário.

- [ ] **Step 5: Auditar CSS contra escalations de `review-animations`**

```powershell
rg -n "transition:\s*all|ease-in\b(?!-out)|scale\(0\)" C:\Users\Fibo\Desktop\crucible\public\landing\landing.css
```

Expected: nenhuma ocorrência (exit code `1`).

---

### Task 5: Implementar `public/landing/landing.js` (simulador, Pareto interativo, `Intl.PluralRules`, teclado sem animação e `?stress=1`)

**Files:**
- Modify: `C:\Users\Fibo\Desktop\crucible\public\landing\landing.js`

- [ ] **Step 1: Implementar helpers de formatação e pluralização (`ui-cheatsheet.md`)**
  - Usar `new Intl.PluralRules('pt-BR')` para `plural(n, one, other)` (ex.: `1 instância` vs. `3 instâncias`, `1 execução` vs. `3 execuções`).
  - Vírgula decimal em todo valor exibido (`$0,24`, `96%`, `1,48M`).
  - Sincronizar `<meta name="theme-color">` (`#09090B` no escuro, `#F3F3F5` no claro) dentro de `applyTheme()`.

- [ ] **Step 2: Evoluir o Simulador da Hero Window**
  - Suportar seleção dos 3 cenários clicando nos itens da `.win-history` (e carregar `STRESS_SCENARIO` automaticamente se `new URLSearchParams(location.search).get('stress') === '1'`).
  - Suportar 3 visões no `#demoSeg`: `cards`, `table` (com ordenação clicável por `timeSec`, `costNum` e `passed`, com `aria-sort`), e `pareto` (mini-gráfico Custo × Testes do cenário ativo).
  - Troca de visão/cenário/modo cego com transição interruptível (`stage-body.is-swapping` com `blur(2px)` + `opacity`, 90ms) quando acionada por mouse/toque, e **instantânea (0ms, sem blur)** quando acionada por atalho de teclado (`B` para cego, `1`/`2`/`3` para abas, ignorando quando o foco estiver em input/textarea).
  - Remover `IntersectionObserver` do `.reveal` (não mais necessário após `remove-animations`).

- [ ] **Step 3: Implementar o Simulador Interativo "Vale o upgrade?" (Gráfico Fronteira de Pareto)**
  - Renderizar o SVG de `PARETO_MODELS` em `#paretoChart` na largura real do contêiner (recalculado via `ResizeObserver` sem animar layout).
  - Permitir alternar objetivo em `#paretoSeg`:
    - `quality`: Eixo X = Custo médio (`$`), Eixo Y = Taxa de testes aprovados (`%`) — calcula a fronteira de Pareto real (ordena por custo crescente e mantém cada modelo que supera a melhor aprovação anterior).
    - `speed`: Eixo X = Tempo médio (`s`), Eixo Y = Taxa de testes aprovados (`%`) — destaca fronteira velocidade × qualidade.
  - Interação com pontos via `pointermove`/`focus` exibindo tooltip legível com modelo, ferramenta, custo, taxa de aprovação, tempo e cota 5h (quando Claude) — ou nota explícita *"custo estimado · CLI não informa cota"* quando `agy`/`codex`.
  - Atualizar `#paretoVerdict` com conclusão objetiva baseada nos dados (ex.: *"Gemini 4 Neon entrega 96% de aprovação por ~$0,16; Opus 5.5 fecha 100% por $0,31 (+7 pp na janela de 5h). GPT-5 Codex fica dominado neste conjunto."*).

- [ ] **Step 4: Renderizar os 4 harnesses suportados (`#harnessGrid`) e manter seletor de modos + cópia de comandos**
  - Renderizar os 4 cards a partir de `CRUCIBLE_LANDING_DATA.HARNESSES` com `alt=""` decorativo (pois o nome está ao lado) e `width="20" height="20"`.
  - Atualizar `copyInstallCommands()` para usar o novo comando `git clone https://github.com/KillanovX/crucible.git` + toast estilo Sonner com pausa no `pointerenter` e `visibilitychange`.

- [ ] **Step 5: Validar sintaxe JS**

Run: `node --check C:\Users\Fibo\Desktop\crucible\public\landing\landing.js`
Expected: exit code `0`.

---

### Task 6: Criar teste automatizado completo `scripts/tests/qa03-landing.js` (Desktop, Mobile, Reduced Motion e `break-ui`)

**Files:**
- Create: `C:\Users\Fibo\Desktop\crucible\scripts\tests\qa03-landing.js`

- [ ] **Step 1: Escrever o teste headless usando `_helper.js` e `_browser.js`**

O teste deve subir uma cópia isolada do Crucible (porta `>= 4399`, nunca toca `4317` nem `runs/`), abrir `${base}/landing/` no navegador headless e verificar:
1. **Desktop `1440×900` (temas `dark` e `light`)**:
   - Zero erros JS (`b.errs.length === 0`).
   - Zero imagens quebradas (`[...document.images].every(img => img.complete && img.naturalWidth > 0)`).
   - Zero overflow horizontal (`document.documentElement.scrollWidth <= window.innerWidth`).
   - Headline principal presente (`Benchmarks de blog não rodam no seu código.`).
   - Comando de clone aponta para `KillanovX/crucible.git` (sem `modelmark`).
   - Apenas 4 harnesses exibidos em `#harnessGrid` (Claude Code, Antigravity, Codex CLI, OpenCode — zero menção a Cursor/Aider).
   - Interação do simulador: clicar em cenário `dashboard`, alternar `Tabela` e ordenar por custo, alternar `Pareto`, ligar e desligar `Avaliação às cegas` verificando troca para `Modelo A/B/C`.
   - Atalho de teclado `b` alterna modo cego sem disparar `.is-swapping` (regra `STANDARDS.md`).
   - Gráfico `#paretoChart` desenha pontos na fronteira (`.pt.front`) e dominados (`.pt`) e alterna objetivo no `#paretoSeg`.
   - `<meta name="theme-color">` muda ao alternar tema claro/escuro.
2. **Mobile `360×740` (`dark`)**:
   - Zero overflow horizontal (`scrollWidth <= innerWidth`).
   - Todos os botões/controles visíveis têm área tocável adequada e `touch-action: manipulation`.
3. **Stress test `break-ui` (`${base}/landing/?stress=1` em `360×740` e `1440×900`)**:
   - Renderiza `1 instância` no singular (validando `Intl.PluralRules`, nunca `1 instâncias`).
   - Renderiza `$12,84` e `0 / 16` sem overflow horizontal (`scrollWidth <= innerWidth`) e sem erros JS.
4. **Reduced Motion (`prefers-reduced-motion: reduce`)**:
   - Emular via CDP `Emulation.setEmulatedMedia` com `{ name: 'prefers-reduced-motion', value: 'reduce' }`.
   - Confirmar que `<picture>` carrega o poster estático PNG em vez do GIF animado e que não há erro JS.
5. Se `process.env.MM_SHOTS` estiver definido, gravar screenshots (`landing-desktop-dark.png`, `landing-desktop-light.png`, `landing-pareto-dark.png`, `landing-mobile-dark.png`, `landing-stress-mobile.png`) para inspeção visual!

- [ ] **Step 2: Rodar o teste `qa03-landing.js` gravando screenshots em `scratch/landing-shots/`**

```powershell
$env:MM_SHOTS = "C:\Users\Fibo\.gemini\antigravity\brain\00d7b987-42f7-4232-abd2-d92b0dcf13ec\scratch\landing-shots"
node C:\Users\Fibo\Desktop\crucible\scripts\tests\qa03-landing.js
```

Expected: `RESULTADO: tudo passou` (exit code `0`) e 5 screenshots gerados em `scratch/landing-shots/`.

- [ ] **Step 3: Inspecionar visualmente todos os 5 screenshots com `read_file`**
  - Conferir contraste em claro e escuro, tipografia Sora + Geist Mono, alinhamento do logo `Crucible`, legibilidade do gráfico de Pareto, vitrine de mídias, cards dos 4 harnesses e ausência de cortes/sobreposições no mobile `360×740` (inclusive no modo `?stress=1`).

---

### Task 7: Auditoria final `review-animations` + regressão da suíte do projeto

**Files:**
- Review: `public/landing/landing.css`, `public/landing/landing.js`, `public/landing/index.html`

- [ ] **Step 1: Executar auditoria formal dos 10 padrões de `emilkowalski/skills` (`review-animations`)**
  - Checar: (1) Justified motion, (2) Frequency-appropriate (teclado = 0ms), (3) Responsive easing (zero `ease-in`), (4) Sub-300ms UI (exceto toast `400ms ease`), (5) Origin & physicality (zero `scale(0)`, `transform-origin` em popovers), (6) Interruptibility, (7) GPU-only properties (zero `transition: all`), (8) Accessibility (`prefers-reduced-motion` + `@media (hover: hover) and (pointer: fine)`), (9) Asymmetric enter/exit, (10) Cohesion.
  - Se qualquer item falhar, corrigir seguindo a ordem de preferência do `review-animations` (deletar → reduzir → corrigir curva → corrigir origem → GPU) e re-rodar `qa03-landing.js`.

- [ ] **Step 2: Rodar a suíte existente de testes do Crucible para garantir zero regressão**

```powershell
node C:\Users\Fibo\Desktop\crucible\scripts\tests\run-all.js --sem-navegador
```

Expected: todos os testes passam sem falha (exit code `0`).

- [ ] **Step 3: Verificar `git status` e aguardar aprovação do usuário antes de commitar**
  - Conforme `CLAUDE.md`, só realizar commit/push quando o usuário solicitar explicitamente.
