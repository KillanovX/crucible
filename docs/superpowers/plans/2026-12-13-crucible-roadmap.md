# Crucible Roadmap — Plano Completo de Implementação (12 Features)

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan wave-by-wave / task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Nunca fazer commit ou push na `main` sem autorização explícita (commits na `main` disparam release Windows NSIS / Android APK).

**Goal:** Evoluir o Crucible (Backend Node 22 + SQLite local, App Desktop Electron, Interface Web/Desktop e App Android Kotlin/Compose via LAN/Relay E2E) com 12 funcionalidades de alto impacto organizadas em 5 ondas incrementais — preservando zero dependências externas de runtime no servidor Node, as barreiras de segurança (`CR-01`..`CR-06`), a neutralidade científica de benchmarks, o modo às cegas estrito (`ft17`) e a linguagem visual Monocromo (`design/DNA.md` + `public/styles.css`).

**Architecture:** Extensão modular sobre o núcleo atual (`server.js`, `lib/db.js`, `lib/store.js`, `lib/remote.js`, `public/app.js`, `public/index.html`, `public/format.js`, `desktop/main.js`, `mobile/android/`), introduzindo módulos puros e sem estado em `lib/` (`lib/stats.js`, `lib/arena.js`, `lib/report.js`, `lib/report-card.js`, `lib/diff.js`, `lib/guardrails.js`, `lib/custom-prompts.js`, `lib/git-worktree.js`, `lib/scheduler.js`) e migrações SQLite incrementais versionadas (`PRAGMA user_version` `2` > `6`). Toda nova rota destinada ao celular passa obrigatoriamente pela allowlist estrita de `lib/remote.js` e continua trafegando cifrada ponta a ponta (AES-256-GCM) no Relay.

**Tech Stack:**
- **Backend / Core:** Node.js 22+ (`node:sqlite` nativo em modo WAL, `child_process`, `crypto`, `http`, zero dependências externas de runtime).
- **Desktop:** Electron 35 (`contextIsolation: true`, `sandbox: true`, `safeStorage` DPAPI, `powerSaveBlocker`, `printToPDF`, `electron-updater`).
- **Frontend Web/Desktop:** HTML5 semântico + CSS3 (`public/styles.css`, Sora + Geist Mono, `tabular-nums`, temas escuro/claro) + Vanilla JS (`public/app.js`, `public/ui.js` `MMUI`, `public/format.js` `MMFmt`, `public/outputs.js` `MMOut`).
- **Mobile:** Android nativo (Kotlin 2.0, Jetpack Compose Material 3, OkHttp/SSE/WebSocket E2E, `HorizontalPager`, `WebView` isolado `preview.crucible.local`, `android.graphics.Canvas` + `FileProvider`).
- **Testes:** Suíte Node isolada em `scripts/tests/` (`_helper.js`, `_fake-cli.js`, `_fake-quota-cli.js`, `_browser.js` CDP em portas `>= 4399`) + JUnit/Coroutines no Android (`./gradlew testDebugUnitTest`).

---

## 1. Visão Geral das 5 Ondas e Dependências

```mermaid
flowchart TD
    O0["Onda 0: Invariantes, Schema v3..v6 e Contratos Remotos"]

    subgraph O1["Onda 1 — Quick Wins e Organização Diária"]
        F1["T1.1 · Cota livre vs. usada nas bolhas (Desktop + Android)"]
        F2["T1.2 · Busca global, filtros e tags nos benchmarks"]
        F3["T1.3 · Presets de Bancada de Modelos + quick-run"]
    end

    subgraph O2["Onda 2 — Prompts Próprios, A/B e Relatórios"]
        F4["T2.1 · Editor de prompts próprios e verificadores"]
        F5["T2.2 · Teste A/B (Skills, Regras, Prompt, MCP)"]
        F6["T2.3 · Relatório visual (Markdown, PNG e PDF)"]
    end

    subgraph O3["Onda 3 — Governança, Estatística e Arena"]
        F7["T3.1 · Alerta/teto de custo e cota + regressão"]
        F8["T3.2 · Consistência multi-repetição (pass@k, pass^k, flakiness)"]
        F9["T3.3 · Arena às cegas (Elo / Bradley-Terry)"]
    end

    subgraph O4["Onda 4 — Execução Avançada Local"]
        F10["T4.1 · Benchmarks em repositório Git real (git worktree)"]
        F11["T4.2 · Agendamento e fila noturna (reset 5h automático)"]
    end

    subgraph O5["Onda 5 — Paridade Extra no Android"]
        F12A["T5.1 · Swipe / Lado a lado e Arena no detalhe"]
        F12B["T5.2 · Disparo rápido por presets no 5G (2 toques)"]
        F12C["T5.3 · Diff de código entre instâncias (API + Tela)"]
        F12D["T5.4 · Card PNG / Markdown e gestão de shares"]
    end

    O0 --> F1 & F2 & F3
    F2 --> F4
    F3 --> F5
    F1 --> F7
    F3 --> F12B
    F4 --> F10
    F6 --> F12D
    F7 --> F11
    F8 --> F5
    F9 --> F12A
    F10 --> F12C
```

### Mapeamento 1-para-1 com o Escopo Solicitado

| # | Feature solicitada | Onda / Task | Migração SQLite | Cobertura Android |
|---|---|---|---|---|
| 1 | Alternar `% cota livre` vs `% cota utilizada` nas bolhas | Onda 1 · Task 1.1 | — (`app_settings` `mm.prefs`) | Sim (sincronizado) |
| 2 | Busca global e tags nos benchmarks (tag, status, vencedor, só erros) | Onda 1 · Task 1.2 | `v3` (`tags`, `item_tags`) | Sim (filtros na lista) |
| 3 | Templates / Presets de "Bancada de Modelos" | Onda 1 · Task 1.3 | `v3` (`presets`) | Sim (Task 5.2, 2 toques) |
| 4 | Editor de prompts próprios e verificadores dentro do app | Onda 2 · Task 2.1 | `v4` (`custom_prompts`) | Leitura/uso via `/api/prompts` |
| 5 | Testar skills / regras / prompt / MCP A/B com um clique | Onda 2 · Task 2.2 | — (`settings_json` + `extra_json`) | Visualização/blind + delta |
| 6 | Exportação de relatório visual (Markdown / PDF / imagem PNG) | Onda 2 · Task 2.3 | — | Sim (Task 5.4, PNG + MD) |
| 7 | Detecção automática de regressão / alerta e teto de custo/cota | Onda 3 · Task 3.1 | `v5` (`alerts_log`, `baselines`) | Push + banner + retomar |
| 8 | Consistência em múltiplas repetições (`pass@k` / `pass^k` / variância) | Onda 3 · Task 3.2 | — (`lib/stats.js` computado) | Resumo na aba Tabela |
| 9 | Arena / comparação em pares (Elo / Bradley-Terry) no modo cego | Onda 3 · Task 3.3 | `v5` (`pairwise_votes`) | Sim (Task 5.1, swipe + votos) |
| 10 | Benchmarks em repositório Git real (`git worktree`) | Onda 4 · Task 4.1 | — (`app_settings['git.repos']`) | Só via repos cadastrados no PC |
| 11 | Agendamento / Fila noturna (respeitando reset de 5h Claude/Codex) | Onda 4 · Task 4.2 | `v6` (`scheduled_jobs`) | Visualizar/pausar/agendar |
| 12 | Paridade extra no Android (swipe/lado a lado, presets 2 toques, diff, card PNG) | Onda 5 · Tasks 5.1–5.4 | — (`lib/diff.js` no backend) | Nativo completo |

---

## 2. Invariantes e Regras Não-Negociáveis

Antes de implementar qualquer task, validar aderência estrita a estes invariantes do projeto (`CLAUDE.md` + `design/DNA.md`):

1. **Zero dependências externas de runtime no servidor Node:** toda lógica nova em `lib/` e `server.js` usa apenas módulos embutidos do Node 22+ (`node:sqlite`, `child_process`, `crypto`, `fs`, `path`, `http`). Não adicionar Express, Puppeteer, Sharp, Playwright ou pacotes npm de runtime.
2. **Segurança `CR-01`..`CR-06` intacta:**
   - `CR-01`: previews HTML continuam servidos em `previewOrigin` (Desktop/Web) e `https://preview.crucible.local` (Android `WebView`), sem acesso a `/api/*` nem `window.crucibleDesktop`.
   - `CR-02`: toda rota mutante usa `POST`/`PATCH`/`DELETE` com `Content-Type: application/json` e `Origin` validado por `guardRequest()` (`server.js:1780-1791`).
   - `CR-03`: todo ID usa `validId()` (`/^[A-Za-z0-9._-]+$/`); todo caminho de arquivo/diff/fixture passa por verificação de prefixo + `fs.realpathSync`.
   - `CR-05`: verificadores customizados (comandos ou scripts `verify.js`) rodam estritamente com `verifyEnv()` (ambiente mínimo sem tokens/API keys) e `timeout` com `killTree`.
   - `CR-06`: worktrees Git, processos CLI e verificadores são limpos com `killTree` e `git worktree remove --force` + `prune` em cancelamento, exclusão, purge e shutdown.
3. **Neutralidade e honestidade sobre isolamento:**
   - Nunca fingir isolamento estrito de skills ou MCP em CLIs que não possuem flag nativa (`antigravity`, `codex`, `opencode`). Sempre sinalizar `"Parcial"` quando não verificável.
   - Em modo às cegas (`blindMask()`), ocultar também `variantLabel`, `promptOverride`, `rulesOverride`, `mcpConfig`, vencedor e tabela de repetições/consistência até revelar.
4. **Linguagem visual Monocromo e microcopy PT-BR:**
   - Português do Brasil em toda a interface, sentence case (sem caixa alta em rótulos), sem emojis, sem pontos de exclamação, sem seta `→` em comparações antes/depois (usar `34 > 41%`).
   - Vírgula decimal obrigatória via `public/format.js` (`window.MMFmt`) no Web/Desktop e `Formatters.kt` no Android — nunca duplicar formatadores.
   - Proibido popup nativo (`<select>`, `<datalist>`, `<input type="datetime-local">` nativo): usar sempre `MMUI.enhanceSelect`, `MMUI.enhanceCombobox`, `MMUI.popupList` e `MMUI.enhanceSegmented`.
   - Sem status com bolinha/pílula colorida decorativa; cores semânticas (`--success`, `--warning`, `--danger`) apenas quando alteram decisão; respeitar `@media (prefers-reduced-motion: reduce)` e `@media (hover: hover) and (pointer: fine)`.
5. **Segurança do acesso remoto (`lib/remote.js`):**
   - Toda rota nova usada pelo Android entra explicitamente em `isRemoteRouteAllowed()`.
   - Nunca permitir que um dispositivo móvel informe caminhos arbitrários do sistema de arquivos do PC (ex.: `repoPath` ou `dirPath` para testar verificador). Apenas `repoId` previamente autorizado pelo usuário no Desktop.
   - `POST` usado consistentemente para ações de atualização/mutação (alinhado ao padrão existente `/rename`, `/move`, `/revoke`, `/rate`), mantendo `PATCH` restrito a `/api/settings` sanitizado.

---

## 3. Evolução Consolidada do Schema SQLite (`lib/db.js`)

Atualmente `CURRENT_VERSION = 2` (`lib/db.js:7`). Cada onda avança a versão atomicamente dentro de `openDb()` e atualiza `REQUIRED_TABLES` apenas com as tabelas garantidas em backups novos (mantendo `integrityCheck` compatível com backups `v1..v6` para que backups antigos continuem restauráveis — `REQUIRED_TABLES` permanece com as 9 tabelas base de `v1` e migrações rodam automaticamente ao reabrir o banco restaurado!).

```sql
-- Migration v3 (Onda 1: Tags e Presets de Bancada)
CREATE TABLE IF NOT EXISTS tags (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS item_tags (
  tag_id      TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  item_type   TEXT NOT NULL CHECK(item_type IN ('run', 'suite')),
  item_id     TEXT NOT NULL,
  added_at    TEXT NOT NULL,
  PRIMARY KEY (tag_id, item_type, item_id)
);
CREATE INDEX IF NOT EXISTS idx_item_tags_item ON item_tags(item_type, item_id);
CREATE INDEX IF NOT EXISTS idx_item_tags_tag  ON item_tags(tag_id);

CREATE TABLE IF NOT EXISTS presets (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL UNIQUE COLLATE NOCASE,
  description     TEXT NOT NULL DEFAULT '',
  instances_json  TEXT NOT NULL,
  settings_json   TEXT NOT NULL DEFAULT '{}',
  rules           TEXT,
  tags_json       TEXT NOT NULL DEFAULT '[]',
  is_default      INTEGER NOT NULL DEFAULT 0,
  position        INTEGER NOT NULL DEFAULT 0,
  usage_count     INTEGER NOT NULL DEFAULT 0,
  last_used_at    TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

-- Migration v4 (Onda 2: Editor de Prompts Próprios e Verificadores)
CREATE TABLE IF NOT EXISTS custom_prompts (
  id                    TEXT PRIMARY KEY,
  title                 TEXT NOT NULL,
  category              TEXT NOT NULL DEFAULT 'Personalizado',
  type                  TEXT NOT NULL DEFAULT 'web',
  difficulty            TEXT NOT NULL DEFAULT 'média',
  body                  TEXT NOT NULL,
  follow_ups_json       TEXT NOT NULL DEFAULT '[]',
  checklist_json        TEXT NOT NULL DEFAULT '[]',
  verifier_kind         TEXT NOT NULL DEFAULT 'none' CHECK(verifier_kind IN ('none', 'command', 'script')),
  verifier_config_json  TEXT NOT NULL DEFAULT '{}',
  verifier_script       TEXT NOT NULL DEFAULT '',
  requires_json         TEXT NOT NULL DEFAULT '[]',
  tags_json             TEXT NOT NULL DEFAULT '[]',
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_custom_prompts_updated ON custom_prompts(updated_at DESC);

-- Migration v5 (Onda 3: Guardrails/Alertas, Baselines e Arena Pairwise)
CREATE TABLE IF NOT EXISTS alerts_log (
  id            TEXT PRIMARY KEY,
  run_id        TEXT REFERENCES runs(id) ON DELETE CASCADE,
  suite_id      TEXT REFERENCES suites(id) ON DELETE CASCADE,
  instance_id   TEXT,
  kind          TEXT NOT NULL CHECK(kind IN ('budget_warn', 'budget_limit', 'quota_limit', 'regression')),
  severity      TEXT NOT NULL CHECK(severity IN ('warning', 'danger')),
  metric        TEXT,
  message       TEXT NOT NULL,
  payload_json  TEXT NOT NULL DEFAULT '{}',
  acknowledged  INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_alerts_run     ON alerts_log(run_id);
CREATE INDEX IF NOT EXISTS idx_alerts_created ON alerts_log(created_at DESC);

CREATE TABLE IF NOT EXISTS baselines (
  id            TEXT PRIMARY KEY,
  prompt_key    TEXT NOT NULL,
  config_key    TEXT NOT NULL,
  run_id        TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  instance_id   TEXT NOT NULL,
  metrics_json  TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  UNIQUE(prompt_key, config_key)
);

CREATE TABLE IF NOT EXISTS pairwise_votes (
  id          TEXT PRIMARY KEY,
  run_id      TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  inst_a      TEXT NOT NULL,
  inst_b      TEXT NOT NULL,
  winner      TEXT NOT NULL CHECK(winner IN ('a', 'b', 'tie', 'both_bad')),
  blind       INTEGER NOT NULL DEFAULT 1,
  notes       TEXT NOT NULL DEFAULT '',
  source      TEXT NOT NULL DEFAULT 'local',
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pairwise_run  ON pairwise_votes(run_id);
CREATE INDEX IF NOT EXISTS idx_pairwise_pair ON pairwise_votes(run_id, inst_a, inst_b);

-- Migration v6 (Onda 4: Agendamento e Fila Noturna)
CREATE TABLE IF NOT EXISTS scheduled_jobs (
  id                TEXT PRIMARY KEY,
  kind              TEXT NOT NULL CHECK(kind IN ('run', 'suite')),
  title             TEXT NOT NULL,
  payload_json      TEXT NOT NULL,
  mode              TEXT NOT NULL CHECK(mode IN ('at_time', 'window', 'on_quota_reset', 'immediate_queue')),
  scheduled_at      TEXT,
  window_start_hhmm TEXT,
  window_end_hhmm   TEXT,
  quota_policy_json TEXT NOT NULL DEFAULT '{}',
  missed_policy     TEXT NOT NULL DEFAULT 'pause' CHECK(missed_policy IN ('pause', 'run_now', 'skip')),
  status            TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'waiting_quota', 'waiting_window', 'running', 'paused', 'done', 'cancelled', 'failed')),
  created_run_id    TEXT,
  created_suite_id  TEXT,
  next_check_at     TEXT,
  wait_reason       TEXT,
  last_error        TEXT,
  priority          INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL,
  started_at        TEXT,
  finished_at       TEXT
);
CREATE INDEX IF NOT EXISTS idx_scheduled_status ON scheduled_jobs(status, priority DESC, created_at ASC);
```

---

## 4. Mapa Consolidado de Novas Rotas HTTP, SSE e Allowlist Remota

| Rota | Método | Origem | Allowlist Android (`lib/remote.js`) | Finalidade |
|---|---|---|---|---|
| `/api/tags` | `GET` / `POST` | T1.2 | `GET` sim · `POST` sim | Listar / criar tags |
| `/api/tags/:id` | `DELETE` | T1.2 | Sim | Remover tag global |
| `/api/runs/:id/tags`, `/api/suites/:id/tags` | `POST` | T1.2 | Sim | Definir tags do run/suíte |
| `/api/search` | `GET` | T1.2 | Sim | Busca global filtrada (q, tag, status, winner, onlyErrors) |
| `/api/presets` | `GET` / `POST` | T1.3 | Sim | Listar / criar presets de bancada |
| `/api/presets/:id/update`, `/reorder` | `POST` | T1.3 | Sim | Editar / reordenar preset |
| `/api/presets/:id` | `DELETE` | T1.3 | Sim | Excluir preset |
| `/api/presets/:id/quick-run` | `POST` | T1.3 / T5.2 | Sim | Disparo atômico (2 toques no 5G) |
| `/api/custom-prompts` | `GET` / `POST` | T2.1 | `GET` sim (edição local) | Listar / criar prompts próprios |
| `/api/custom-prompts/:id/(update\|duplicate)` | `POST` | T2.1 | Não (PC only) | Editar / duplicar prompt próprio |
| `/api/custom-prompts/:id` | `DELETE` | T2.1 | Não (PC only) | Excluir prompt próprio |
| `/api/custom-prompts/:id/test-verifier` | `POST` | T2.1 | Não (PC only, toca FS) | Testar verificador (pasta vazia / pasta ref.) |
| `/api/custom-prompts/:id/fixtures` | `POST` / `DELETE` | T2.1 | Não (PC only) | Gerenciar fixtures do prompt próprio |
| `/api/runs/:id/report`, `/api/suites/:id/report` | `GET` | T2.3 / T5.4 | Sim (`md`, `svg`, `json`) | Relatório em `md`, `svg`, `html` (PDF) ou `json` |
| `/api/alerts` | `GET` | T3.1 | Sim | Alertas recentes de custo/cota/regressão |
| `/api/alerts/:id/ack` | `POST` | T3.1 | Sim | Marcar alerta como lido |
| `/api/runs/:id/regressions` | `GET` | T3.1 | Sim | Relatório de regressões da run |
| `/api/baselines` | `GET` / `POST` / `DELETE` | T3.1 | `GET` sim | Fixar/listar baselines de regressão |
| `/api/runs/:id/arena` | `GET` | T3.3 / T5.1 | Sim | Estado da Arena, próximo par e Elo da run |
| `/api/runs/:id/arena/vote` | `POST` | T3.3 / T5.1 | Sim | Registrar voto A/B/empate/ambos ruins |
| `/api/runs/:id/arena/votes/:vid` | `DELETE` | T3.3 / T5.1 | Sim | Desfazer voto |
| `/api/arena/leaderboard` | `GET` | T3.3 / T5.1 | Sim | Ranking global Bradley-Terry + IC 95% + H2H |
| `/api/git/inspect` | `POST` | T4.1 | **Bloqueado** (PC only) | Inspecionar caminho Git local (branch, SHA, dirty) |
| `/api/git/repos` | `GET` / `POST` / `DELETE` | T4.1 | Só `GET` (sem paths crus) | Repos autorizados no PC (Android vê `{id, name, branch}`) |
| `/api/runs/:id/:instId/git-diff` | `GET` | T4.1 / T5.3 | Sim | Patch e resumo `git diff` vs `baseSha` |
| `/api/runs/:id/:instId/git-apply` | `POST` | T4.1 | **Bloqueado** (PC only) | Criar branch limpa no repo original com solução |
| `/api/runs/:id/diff` | `GET` | T5.3 | Sim | Manifesto de diff entre 2 instâncias + hunks por arquivo |
| `/api/schedules` | `GET` / `POST` | T4.2 | Sim | Listar / criar jobs agendados / fila noturna |
| `/api/schedules/:id/(pause\|resume\|run-now\|cancel)` | `POST` | T4.2 | Sim | Controlar fila agendada |
| `/api/schedules/:id` | `DELETE` | T4.2 | Sim | Remover job agendado |

**Novos eventos SSE (`broadcast` + `remote.pushEvent`):**
- `{ type: 'tags' }`, `{ type: 'presets' }`, `{ type: 'prompts' }`, `{ type: 'arena', runId }`, `{ type: 'guardrail_alert', alert }`, `{ type: 'schedules', jobs }`.

---

## Onda 1 — Quick Wins e Organização Diária

### Task 1.1: Alternar `% de cota livre` vs `% de cota utilizada` nas bolhas de cota (Desktop + Android)

**Files:**
- Modify: `public/format.js`
- Modify: `lib/remote.js` (`SAFE_UI_PREF_ENUMS`, `sanitizeRemoteSettingsPatch`)
- Modify: `public/index.html` (`#settingsView`)
- Modify: `public/app.js` (`getPrefs`, `popBarRow`, `providerRingHtml`, `renderPerfPrefs`)
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/data/model/Models.kt` (`UiPrefs`)
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/util/Formatters.kt`
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/ui/components/CommonComponents.kt` (`QuotaRingsSection`, `QuotaRingButton`)
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/ui/screens/SettingsScreen.kt`
- Modify: `scripts/tests/ft15-formatacao.js`, `scripts/tests/ft18-remote-relay.js`
- Create: `scripts/tests/ft19-cota-exibicao.js`
- Modify: `mobile/android/app/src/test/java/com/killanovx/crucible/ApiDeserializationTest.kt`, `FormattersTest.kt`

> **Decisão crítica de UX (cor vs. preenchimento):** a cor da barra e do anel (`quotaColor(remFrac)` e `quotaRemainingColor(remaining)`) deve continuar baseada **sempre na fração restante (`remFrac`)**, ou seja, na saúde da cota — assim `12% usada` (`88% livre`) aparece verde e `92% usada` (`8% livre`) aparece vermelha. Já o preenchimento do anel/barra (`displayFrac`) e o texto seguem `quotaDisplayMode`:
> - `'free'` (padrão): `displayFrac = remFrac`, texto `"72% livre"`, anel esvazia de `100 > 0%`.
> - `'used'`: `displayFrac = 1 - remFrac`, texto `"28% usada"`, anel preenche de `0 > 100%`.

- [x] **Step 1: Adicionar helper puro `quotaDisplay(remFrac, mode)` em `public/format.js`**
  - Exportar `quotaDisplay(remFrac, mode = 'free')` em `F`:
    - Se `remFrac == null || !Number.isFinite(remFrac)`: retorna `{ displayFrac: null, pctInt: null, text: '—', shortText: '—', healthFrac: null }`.
    - Clamp `healthFrac = Math.max(0, Math.min(1, remFrac))`.
    - `usedMode = mode === 'used'`.
    - `displayFrac = usedMode ? 1 - healthFrac : healthFrac`.
    - `pctInt = Math.round(displayFrac * 100)`.
    - ``text = usedMode ? `${pctInt}% usada` : `${pctInt}% livre` ``.
    - ``shortText = `${pctInt}%` ``.
  - Adicionar casos de teste em `scripts/tests/ft15-formatacao.js` (incluindo extremos `0`, `1`, `0.256`, `null`).

- [x] **Step 2: Permitir `quotaDisplayMode` em `lib/remote.js`**
  - Adicionar `SAFE_UI_PREF_ENUMS = { quotaDisplayMode: new Set(['free', 'used']) }` ao lado de `SAFE_UI_PREF_KEYS` (`lib/remote.js:155-164`).
  - Em `sanitizeRemoteSettingsPatch()` (`lib/remote.js:166-186`), aceitar chaves cujo valor seja string pertencente ao `Set` de `SAFE_UI_PREF_ENUMS[pk]`, mantendo rejeição de qualquer outro tipo/valor.

- [x] **Step 3: Atualizar `public/index.html` e `public/app.js`**
  - Em `public/index.html` (dentro de `#settingsView`, seção **Aparência** ou bloco **Exibição de cota** logo abaixo de `#themeSeg`): adicionar controle segmentado `#prefQuotaModeSeg` (`data-quota-mode="free"` `"% livre"` e `data-quota-mode="used"` `"% usada"`) com texto auxiliar de 1 linha (`"Escolhe se os anéis e detalhes de cota mostram quanto resta ou quanto já foi consumido."`).
  - Em `public/app.js`:
    - `getPrefs()` (`L146`): incluir default `quotaDisplayMode: 'free'`.
    - `popBarRow(name, remFrac, note)` (`L174`): usar `MMFmt.quotaDisplay(remFrac, getPrefs().quotaDisplayMode)` — `color = quotaColor(d.healthFrac)`, `scale = d.displayFrac`, texto à direita = `d.text`.
    - `providerRingHtml(key)` (`L182`): calcular `dOuter = quotaDisplay(remOuter, mode)` e `dInner = quotaDisplay(remInner, mode)`; usar `quotaColor(remOuter)`/`quotaColor(remInner)` nas cores, `arcDash(dOuter.displayFrac)`/`arcDash(dInner.displayFrac)` nos arcos SVG, e `dOuter.text` no cabeçalho `.rp-head` + `aria-label="${p.label} — ${dOuter.text}"`.
    - Em `renderPerfPrefs()` (`L2475`): sincronizar `aria-pressed` de `#prefQuotaModeSeg` e ao clicar atualizar `setPrefs({ quotaDisplayMode })` + chamar imediatamente `renderQuotaBox()`.

- [x] **Step 4: Espelhar no Android (`Models.kt`, `Formatters.kt`, `CommonComponents.kt`, `SettingsScreen.kt`)**
  - `UiPrefs` (`Models.kt:102-140`): adicionar `val quotaDisplayMode: String = "free"`, serializar em `toJsonObject()`, ler em `fromSettingsMap()` validando `in setOf("free", "used")`.
  - `Formatters.kt`: adicionar `fmtQuotaLabel(remFrac: Double?, mode: String): String` e `quotaDisplayFraction(remFrac: Double?, mode: String): Double?`.
  - `QuotaRingsSection` / `QuotaRingButton` (`CommonComponents.kt:392-539`): receber `quotaDisplayMode: String = "free"` (passado de `repo.uiPrefs` em `RunsScreen.kt` e `HistoryScreen.kt`); manter `quotaRemainingColor(remaining)` para cor e aplicar `displayFrac` no `sweepAngle` do arco e na `HatchedQuotaBar` do drawer + rótulo `"XX% livre"` / `"XX% usada"`.
  - `SettingsScreen.kt`: adicionar `DnaSegmentedControl` `"Bolhas de cota"` (`% livre` | `% usada`) na seção Aparência/Exibição chamando `repo.updateUiPrefs { it.copy(quotaDisplayMode = mode) }`.

- [x] **Step 5: Criar teste automatizado `scripts/tests/ft19-cota-exibicao.js` e rodar validações**
  - Testar via servidor isolado + CDP (`_browser.js` ou API + DOM) e via Relay (`ft18-remote-relay.js`):
    - Alternância `free` <-> `used` persiste em `app_settings` (`mm.prefs.quotaDisplayMode`), rejeita valores inválidos no `sanitizeRemoteSettingsPatch`, muda texto `"% livre"` > `"% usada"`, inverte `stroke-dasharray` e mantém cor verde para `10% usada` e vermelha para `95% usada`.
  - Run: `node scripts/tests/run-all.js ft15 ft18 ft19` e `cd mobile/android && ./gradlew testDebugUnitTest --no-daemon`.
  - Expected: todas as checagens `PASSOU` (exit code `0`).

---

### Task 1.2: Busca global e tags nos benchmarks (Tag, Status, Modelo Vencedor, "Somente com erros")

**Files:**
- Modify: `lib/db.js` (Migration `v3` — tabelas `tags` e `item_tags`)
- Modify: `lib/store.js` (CRUD de tags, associação N:N, limpeza em `deleteRun`/`deleteSuite`, cálculo de resumo enriquecido)
- Modify: `server.js` (enriquecer `GET /api/runs`, `GET /api/suites`, `GET /api/history`; adicionar `/api/tags*`, `/api/runs/:id/tags`, `/api/suites/:id/tags`, `/api/search`)
- Modify: `lib/remote.js` (liberar rotas de tags e busca em `isRemoteRouteAllowed`)
- Modify: `public/index.html`, `public/app.js`, `public/styles.css` (busca global + filtros na sidebar, editor de tags em `#newView`/`#runView`/`#suiteView`, filtros extras em `#historyView`, atalho `Ctrl+K`/`Cmd+K`)
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/data/model/Models.kt`, `data/transport/CrucibleApi.kt`, `data/CrucibleRepository.kt`, `ui/screens/RunsScreen.kt`, `ui/screens/RunDetailScreen.kt`
- Create: `scripts/tests/ft20-busca-tags.js`

- [x] **Step 1: Adicionar tabelas `tags` e `item_tags` na Migration `v3` (`lib/db.js`)**
  - Atualizar `CURRENT_VERSION = 3` (junto com `presets` da Task 1.3 ou sequencialmente) e manter `REQUIRED_TABLES` com as 9 tabelas base para retrocompatibilidade de backups.
  - Em `lib/store.js`:
    - Implementar `cleanTagName(raw)` (trim, colapsar espaços, rejeitar chars de controle/bidi, 1..32 chars, max 10 tags por item).
    - Métodos: `listTags()` (retorna `[{ id, name, count }]` ordenado por nome), `createTag(name)`, `deleteTag(tagId)`, `setItemTags(type, itemId, tagNames)` (transacional: cria tags ausentes, substitui associações em `item_tags`, retorna `string[]`), `getTagsMap(type)` (`Map<itemId, string[]>`).
    - Atualizar `deleteRun(runId)` e `deleteSuite(suiteId)` para limpar linhas correspondentes em `item_tags`.

- [x] **Step 2: Calcular metadados de filtro (`statusSummary`, `hasErrors`, `winner`, `models`) no backend (`server.js`)**
  - Criar função pura `summarizeRunMeta(run)`:
    - `hasErrors`: `true` se alguma instância tem `status` em `'error'|'timeout'` OU `verify?.status === 'error'` OU `(verify?.total > 0 && verify.passed < verify.total)`.
    - `statusSummary`: `'running'` se há instância `running`/`queued`; `'held'` se `run.held`; `'interrupted'` se alguma `interrupted`; `'error'` se todas terminaram com erro ou `hasErrors` sem nenhuma `done`; senão `'done'`.
    - `winner`: entre instâncias `done` (apenas quando `run` tem `>= 2` instâncias concluídas), determina vencedor determinístico por: (1) maior taxa de testes (`verify.passed / verify.total`, se houver verificador), desempate (2) maior `score`, (3) maior `checkScore`, (4) menor custo (`costUsd ?? costEstimate`). Retorna `{ provider, model, modelLabel, basis }` ou `null` em caso de empate exato ou `< 2` concluídas.
    - `models`: array deduplicado de `{ provider, model, modelLabel }`.
  - Incluir `tags`, `statusSummary`, `hasErrors`, `winner`, `models` em `GET /api/runs`, `GET /api/runs/:id`, `GET /api/suites` e `GET /api/history`.
  - Aceitar `tags?: string[]` no `POST /api/runs` e `POST /api/suites` para taguear na criação.

- [x] **Step 3: Expor rotas REST e busca global `GET /api/search` (`server.js` + `lib/remote.js`)**
  - Rotas:
    - `GET /api/tags` -> `store.listTags()`
    - `POST /api/tags` (`{ name }`) -> `201` + `broadcast({ type: 'tags' })`
    - `DELETE /api/tags/:id` -> `broadcast({ type: 'tags' })`
    - `POST /api/runs/:id/tags` (`{ tags: string[] }`) -> atualiza e faz `broadcast({ type: 'runs', runId })` + `{ type: 'tags' }`
    - `POST /api/suites/:id/tags` (`{ tags: string[] }`) -> idem
    - `GET /api/search?q=&tag=&status=&winner=&onlyErrors=&folderId=`: busca por substring case-insensitive em título, prompt, ID, nome de tags e nomes de modelos; aplica interseção de filtros (`tag`, `status`, `winner`, `onlyErrors=1`, `folderId`) e retorna `{ runs, suites, total }`.
  - Liberar essas rotas em `lib/remote.js:isRemoteRouteAllowed`.

- [x] **Step 4: Implementar Busca Global e Filtros na Sidebar e no Histórico (`public/index.html`, `public/app.js`, `public/styles.css`)**
  - Na sidebar (`.side-section`, entre `.side-head` e `<nav id="history">`):
    - Campo compacto `#sideSearch` (`placeholder="Buscar (Ctrl+K)"`) + botão ícone `#sideFilterBtn` (abre popover de filtros com `MMUI.enhanceSelect`: Tag, Status, Modelo vencedor, checkbox `"Somente com erros"` e botão `"Limpar filtros"`).
    - Atalho global `Ctrl+K` / `Cmd+K` foca `#sideSearch` (ignorando quando modal aberto).
    - `drawSidebar()` (`app.js:936`): aplica o estado `sideFilter` sobre runs e suítes, expande temporariamente pastas com correspondências (sem alterar `mm.folders.collapsed`), oculta pastas vazias no filtro, e exibe linha discreta `"Mostrando N de M · Limpar"` quando filtrado.
    - **Cuidado com modo cego:** se um run está com `mm.blindOn.<runId> === true`, não exibir nome do modelo vencedor na prévia da sidebar para evitar spoiler acidental.
  - Editor de tags:
    - No `#runView` (abaixo de `#runDate`) e `#suiteView`: lista textual monocromática de tags + botão de texto `+ Etiqueta` que abre `MMUI.enhanceCombobox` sugerindo tags existentes ou criando nova em Enter.
    - No `#newView` (`#newTabMain`): campo opcional `"Etiquetas"` para taguear o benchmark/suíte na criação.
  - Em `#historyView` (`.history-tools`): adicionar `#hTag`, `#hStatus`, `#hWinner` (todos `MMUI.enhanceSelect`) e checkbox `#hOnlyErrors` integrados a `filteredRows()` (`app.js:2052`).

- [x] **Step 5: Integrar tags e filtros no Android (`Models.kt`, `CrucibleApi.kt`, `CrucibleRepository.kt`, `RunsScreen.kt`, `RunDetailScreen.kt`)**
  - Adicionar `tags: List<String> = emptyList()`, `hasErrors: Boolean = false`, `winner: RunWinner? = null`, `statusSummary: String? = null` em `RunSummary` / `RunDetail` / `SuiteSummary`.
  - Em `RunsScreen.kt`: adicionar linha de filtro de tags (junto aos chips de pasta), filtro `"Só erros"` e busca cobrindo tags e modelos.
  - Em `RunDetailScreen.kt`: exibir tags do benchmark e diálogo simples para adicionar/remover tags via `POST /api/runs/:id/tags`.

- [x] **Step 6: Criar teste `scripts/tests/ft20-busca-tags.js` e validar**
  - Validar criação/deduplicação case-insensitive de tags, limite de 10 tags, cascata ao deletar run, cálculo de `winner` e `hasErrors`, filtros combinados em `GET /api/search` (`q + tag + onlyErrors + winner`), e acesso via Relay.
  - Run: `node scripts/tests/run-all.js ft09 ft20`.
  - Expected: `RESULTADO: tudo passou` (exit code `0`).

---

### Task 1.3: Templates / Presets de "Bancada de Modelos"

**Files:**
- Modify: `lib/db.js` (tabela `presets` na Migration `v3`)
- Modify: `lib/store.js` (CRUD `listPresets`, `getPreset`, `savePreset`, `deletePreset`, `reorderPresets`, `recordPresetUsage`)
- Modify: `server.js` (rotas `/api/presets*` e `/api/presets/:id/quick-run`, seed opcional de presets sugeridos via `/api/config` sem poluir banco vazio se o usuário apagar)
- Modify: `lib/remote.js` (liberar `/api/presets*` em `isRemoteRouteAllowed`)
- Modify: `public/index.html`, `public/app.js`, `public/styles.css` (seletor de bancada em `#newView`, modal `#presetsModal`, ação `Salvar como bancada` no `#runView`)
- Create: `scripts/tests/ft21-presets-bancada.js`

- [x] **Step 1: Implementar persistência de presets em `lib/store.js`**
  - Validar nome (`1..60` chars, único case-insensitive `409`), `instances` (array não vazio de specs `{ provider, model, effort, mode, skills, plugins, options }`, max 20), `settings` (subset seguro: `permissions`, `timeoutMin`, `repeats`, `schedule`, `maxParallel`, `measureQuota`), `rules` (string ou `null`), `tags` (`string[]`).
  - Se `isDefault: true`, limpar `is_default = 0` nos demais em transação.
  - Implementar `recordPresetUsage(id)` incrementando `usage_count` e atualizando `last_used_at`.

- [x] **Step 2: Criar rotas REST e endpoint atômico `POST /api/presets/:id/quick-run` (`server.js`)**
  - `GET /api/presets`: retorna presets do usuário ordenados por `position ASC, usage_count DESC` + campo opcional `suggestions` (3 bancadas sugeridas dinamicamente com base em `availability`, ex.: `"Comparação entre CLIs instalados"`, `"Claude: 3 modos"`, `"Modelos rápidos"`).
  - `POST /api/presets`: cria novo preset (`201`) + `broadcast({ type: 'presets' })`.
  - `POST /api/presets/:id/update`: atualiza campos + `broadcast({ type: 'presets' })`.
  - `POST /api/presets/:id/reorder`: `{ ids: string[] }` atualiza `position`.
  - `DELETE /api/presets/:id`: remove + `broadcast({ type: 'presets' })`.
  - `POST /api/presets/:id/quick-run`:
    - Corpo: `{ promptId?, prompt?, promptIds?, name?, followUps?, tags?, overrides? }`.
    - Carrega `instances`, `settings`, `rules` e `tags` do preset, mescla `overrides` (se houver), registra uso (`recordPresetUsage`), e delega para `createSuite()` (se `promptIds?.length`) ou `createRun()` (se `promptId`/`prompt`).
    - Retorna `201` com `{ run }` ou `{ suite }` — permitindo disparo no Android (Task 5.2) em uma única viagem de rede no 5G!
  - Liberar todas as rotas `/api/presets*` em `lib/remote.js:isRemoteRouteAllowed`.

- [x] **Step 3: Integrar seletor e gerenciador de Bancadas em `#newView` e `#runView` (`public/index.html`, `public/app.js`)**
  - Em `#newView` (cabeçalho de `.np-instances`, `index.html:108-114`):
    - Select estilizado `#presetSelect` (`MMUI.enhanceSelect`, opção padrão `"Bancadas salvas…"` + optgroups `"Minhas bancadas"` e `"Sugestões"`).
    - Ao selecionar um preset: preenche `#instances` via `addInstanceRow()`, aplica `settings` (`#permissions`, `#timeoutMin`, `#repeats`, `#schedule`, `#maxParallel`, `#measureQuota`), aplica `rules` (se definido) e exibe aviso discreto caso algum provider do preset não esteja disponível na máquina.
    - Botões de texto: `Salvar bancada` (abre diálogo leve para nome/descrição/sobrescrever) e `Gerenciar` (abre `#presetsModal` com renomear, definir padrão ao abrir Novo benchmark, duplicar, reordenar e excluir).
  - Em `showNew()` (`app.js:776`): se não houver `prefill` nem `mm.lastForm`, aplicar automaticamente o preset marcado com `isDefault: true` (se existir).
  - Em `#runView` (menu ou dock): ação `"Salvar bancada"` que extrai a lista deduplicada por `group` das instâncias da run atual e abre o diálogo de salvamento pré-preenchido.

- [x] **Step 4: Criar teste `scripts/tests/ft21-presets-bancada.js` e validar**
  - Validar CRUD completo, conflito `409` em nome duplicado, `isDefault` exclusivo, `quick-run` criando benchmark real com `_fake-cli.js`, incremento de `usage_count`, e `quick-run` de suíte com `promptIds`.
  - Run: `node scripts/tests/run-all.js ft21`.
  - Expected: `RESULTADO: tudo passou` (exit code `0`).

---

## Onda 2 — Prompts Próprios, Experimentação A/B e Relatórios Visuais

### Task 2.1: Editor de prompts próprios e verificadores dentro do app

**Files:**
- Modify: `lib/db.js` (Migration `v4` — tabela `custom_prompts`)
- Create: `lib/custom-prompts.js` (compilador de verificador declarativo `command` > `verify.js`, import/export `.md`, gerenciamento seguro de `custom-prompts/<id>/fixtures/`, executor de teste em pasta vazia/referência respeitando CR-05/CR-06)
- Modify: `lib/store.js` (CRUD `custom_prompts`)
- Modify: `server.js` (mesclar `builtin` + `custom` em `loadPrompts()`, suportar `snapshotPrompt()` para prompts customizados, rotas `/api/custom-prompts*`, incluir `custom-prompts/` no backup/restore `.zip`)
- Modify: `desktop/main.js` (incluir `custom-prompts/` na cópia de `desktop:change-data-dir`)
- Modify: `public/index.html`, `public/app.js`, `public/styles.css` (nova view `#promptsView` + link `#navPrompts` na sidebar + atalho no `#newView`)
- Create: `scripts/tests/ft22-editor-prompts.js`

> **Segurança do Verificador Customizado (CR-05 + CR-06):**
> Tanto verificadores declarativos (`verifier_kind: 'command'`, ex.: `"roda node test.js e valida exit code 0"`) quanto scripts JS (`verifier_kind: 'script'`) são congelados em `<dataDir>/verify/<runId>/<promptId>/verify.js` no início do benchmark e executados por `runVerify()` usando `verifyEnv()` (zero API keys/tokens), timeout rígido e `killTree`. O código do verificador **nunca** é copiado para o workspace do modelo.

- [x] **Step 1: Criar `lib/custom-prompts.js`**
  - Estrutura de `verifier_config_json` para `verifier_kind: 'command'`:
    ```json
    {
      "steps": [
        {
          "name": "Testes unitários passam",
          "kind": "command",
          "command": "node test.js",
          "expectedExitCode": 0,
          "timeoutSec": 60,
          "stdoutContains": "",
          "stdoutRegex": ""
        },
        {
          "name": "Arquivo de saída gerado",
          "kind": "file",
          "path": "dist/report.json",
          "minBytes": 10,
          "mustBeValidJson": true
        }
      ]
    }
    ```
  - Função `compileDeclarativeVerifier(config, kitAbsPath)`: gera um `verify.js` limpo e determinístico usando `require(kitAbsPath)` (`createKit`, `assert`, `run`), executando cada step `file` e `command` dentro do `ws` com `timeoutMs` limitado a `min(step.timeoutSec, 180) * 1000`, capturando stderr/stdout resumido (até 400 chars) em caso de falha e chamando `kit.done()`.
  - Funções `exportPromptMarkdown(prompt)` e `parsePromptMarkdown(mdText)` compatíveis com o formato exato de `prompts/*.md` (frontmatter YAML + corpo + `=== CHECKLIST ===`).
  - Função `testVerifier({ verifierKind, verifierConfig, verifierScript, fixturesDir, targetDir, resourcesDir, verifyEnvFn, killTreeFn })`:
    - Modo `'empty'`: cria pasta temporária vazia (com fixtures se `withFixtures: true`), executa o verificador sob `verifyEnvFn()`, remove pasta temp e retorna `{ ok, passed, total, checks, durationMs, stderr }`.
    - Modo `'dir'`: executa o verificador apontando para `targetDir` validado (apenas chamada local do PC, nunca remoto!).
  - Gerenciamento de fixtures em `<dataDir>/custom-prompts/<id>/fixtures/` com validação de path traversal (`CR-03`, limite 50 arquivos / 10 MB por prompt).

- [x] **Step 2: Integrar `custom_prompts` ao `lib/store.js`, `server.js` e backup/migração**
  - Atualizar `loadPrompts()` (`server.js:360-414`) para carregar:
    1. Prompts embutidos de `<resourcesDir>/prompts/*.md` (`source: 'builtin'`, `editable: false`),
    2. Prompts próprios do SQLite `store.listCustomPrompts()` (`source: 'custom'`, `editable: true`, `id: 'custom-<slug>'` garantindo zero colisão com IDs embutidos).
  - Atualizar `snapshotPrompt(promptId, runId)` (`server.js:401-408`):
    - Se `source === 'custom'`: copiar `prompts/_lib/kit.js` para `verify/<runId>/_lib/kit.js`; gerar/copiar `verify.js` (compilado se `command`, salvo diretamente se `script`) para `verify/<runId>/<promptId>/verify.js`; copiar `<dataDir>/custom-prompts/<id>/fixtures/` se existir.
  - Atualizar `installFixtures()` para resolver fixtures tanto de `<resourcesDir>/prompts/<id>/fixtures` quanto de `<dataDir>/custom-prompts/<id>/fixtures`.
  - Expor rotas PC-only de escrita: `GET /api/custom-prompts`, `POST /api/custom-prompts`, `POST /api/custom-prompts/:id/update`, `POST /api/custom-prompts/:id/duplicate` (também aceita duplicar um prompt `builtin` para virar `custom`!), `DELETE /api/custom-prompts/:id`, `POST /api/custom-prompts/:id/test-verifier`, `POST /api/custom-prompts/:id/fixtures`, `POST /api/custom-prompts/import-md`.
  - Atualizar `POST /api/storage/backup`, `POST /api/storage/restore` (`server.js:1833-1911`) e `desktop:change-data-dir` (`desktop/main.js`) para incluir `<dataDir>/custom-prompts/`.

- [x] **Step 3: Construir a interface do Editor de Prompts (`#promptsView`) em `public/index.html`, `public/app.js`, `public/styles.css`**
  - Adicionar item de navegação `#navPrompts` (`Prompts`) na `.nav` da sidebar (`index.html:22-26`) e rota `#/prompts` em `route()` (`app.js:3823`).
  - Adicionar botão de texto `Gerenciar / Novo` ao lado de `#promptLib` no `#newView`.
  - Layout mestre-detalhe (2 colunas: lista à esquerda `300px`, editor à direita):
    - **Lista esquerda**: busca, filtro segmentado (`Todos` | `Meus` | `Biblioteca`), botões `Novo prompt` e `Importar .md`. Prompts embutidos exibem botão `Duplicar e editar`.
    - **Editor direito**:
      - Título, Categoria (combobox com sugestões existentes), Tipo de saída (`MMUI.enhanceSelect` com `web|backend|data|sql|calc|image|video|repo`), Dificuldade (`fácil|média|difícil`), Tags.
      - Textarea do Prompt + seção opcional de Turnos seguintes padrão.
      - Editor de **Checklist oculto** (lista dinâmica de critérios com botão `Adicionar item`, reordenar e remover — com nota `"Nunca é enviado ao modelo"`).
      - Seção **Fixtures iniciais** (upload/arrastar arquivos pequenos ou botão `Importar pasta…` no Desktop).
      - Seção **Verificador automático**:
        - Segmented control: `Sem verificador` | `Comandos e arquivos` | `Script verify.js`.
        - No modo `Comandos e arquivos`: construtor visual de checks (Nome do check, Tipo `Comando` ou `Arquivo`, Comando ex. `node test.js`, Exit code esperado `0`, Contém texto opcional, Timeout em s).
        - No modo `Script verify.js`: textarea monoespaçado pré-populado com template `createKit()` + botão `Inserir exemplo`.
        - Painel **"Testar verificador"**: botões `Testar em pasta vazia` (espera `0/N` checks passando) e `Testar numa pasta…` (usa `pickFolder` no Desktop ou caminho no Web), exibindo resultado imediato de cada check!
      - Rodapé do editor: `Salvar prompt`, `Usar no novo benchmark`, `Exportar .md`, `Excluir` (`armConfirm`).

- [x] **Step 4: Criar teste `scripts/tests/ft22-editor-prompts.js` e validar**
  - Criar prompt próprio com verificador declarativo (`node -e "process.exit(require('fs').existsSync('index.html') ? 0 : 1)"` + check de arquivo `index.html`).
  - Validar `test-verifier` em pasta vazia (`0/2` checks aprovados).
  - Rodar benchmark real usando esse prompt customizado com `_fake-cli.js` (que escreve `index.html`) e confirmar `verify.passed === 2/2`.
  - Validar que `verifyEnv()` não vaza variável secreta (`CRUCIBLE_TEST_SECRET=xyz`) ao comando do verificador customizado (`CR-05`).
  - Validar duplicação de prompt embutido e backup/restore preservando `custom_prompts`.
  - Run: `node scripts/tests/run-all.js ft22 cr05`.
  - Expected: `RESULTADO: tudo passou` (exit code `0`).

---

### Task 2.2: Testar Skills / Regras / Prompt / MCP A/B com um clique

**Files:**
- Modify: `server.js` (`createRun`, `buildArgs`, `startInstance`, `installSkills`, escrita de `RULE_FILES` e `.crucible-mcp.json`, limpeza de overrides no modo cego se necessário)
- Modify: `public/index.html` (botão `Teste A/B` + diálogo `#abModal` em `#newView`, bloco de delta A/B em `#runView`)
- Modify: `public/app.js` (assistente A/B 1-clique, suporte a `variantLabel`/`promptOverride`/`rulesOverride`/`mcpConfig` em `addInstanceRow`/`readInstances`/`submitRun`, correção do `#tripleBtn`, renderização de delta vs. Controle no `#runView`, máscara total no `blindMask()`, diff de prompts/regras no `#runPromptPanel`)
- Modify: `public/styles.css`
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/data/model/Models.kt`, `ui/screens/RunDetailScreen.kt` (exibir `variantLabel` quando fora do modo cego)
- Create: `scripts/tests/ft23-experimento-ab.js`

- [x] **Step 1: Estender o motor de execução em `server.js` para variantes controladas por instância**
  - Aceitar no payload de `POST /api/runs`:
    - `settings.experiment`: `{ type: 'ab', axis: 'skills' | 'rules' | 'prompt' | 'mcp' | 'custom', controlInstanceId?: string }` (opcional).
    - Em cada item de `instances[]`:
      - `variantLabel?: string` (max 60 chars, ex.: `"Controle"`, `"Com skill A"`, `"Prompt v2"`), salvo em `extra_json.variantLabel`.
      - `promptOverride?: string` (max 100k chars, salvo em `extra_json.promptOverride` e gravado em `<runBaseDir>/prompts/<instId>.md`).
      - `rulesOverride?: string` (max 50k chars, salvo em `extra_json.rulesOverride`).
      - `mcpConfig?: { mode: 'none' | 'custom', servers?: Record<string, { command: string, args?: string[], env?: Record<string, string> }> }` (salvo em `extra_json.mcpConfig` sem expor valores secretos em shares públicos!).
  - Em `createRun()` (`server.js:758-770`):
    - Se `inst.rulesOverride != null`: gravar `inst.rulesOverride` em `CLAUDE.md`/`AGENTS.md`/`GEMINI.md` daquela instância (em vez de `run.rules`).
    - Se `inst.mcpConfig?.mode === 'custom' && inst.provider === 'claude'`: gravar `{ mcpServers: inst.mcpConfig.servers }` em `<instDir>/.crucible-mcp.json` (adicionar `.crucible-mcp.json` em `HIDDEN_ROOT_FILES` para não poluir diff nem share!).
    - Incluir `variantTag` curto no `id` da instância para evitar colisão de IDs quando o mesmo modelo aparece múltiplas vezes no mesmo run (`claude--sonnet--high--pure--v1`, `--v2`).
  - Em `buildArgs()` (`server.js:285-339`) e `startInstance()` (`server.js:904-1032`):
    - Usar `inst.promptOverride || run.prompt` como prompt do turno 0 (mantendo `followUps` iguais para todas as variantes!).
    - Para Claude com `inst.mcpConfig?.mode === 'custom'`: passar `--strict-mcp-config --mcp-config <instDir>/.crucible-mcp.json` (isolamento verificável!). Se `mcpConfig.mode === 'none'`, manter `--strict-mcp-config` sem `--mcp-config`.
    - Para demais CLIs (`antigravity`, `codex`, `opencode`): sinalizar `isolation = 'partial'` com nota explícita no card se `mcpConfig` for usado.
  - Garantir em `createShare()` (`server.js:1628-1700`): nunca incluir `mcpConfig.servers.*.env` no `data.js` compartilhado, e em pacote cego nunca incluir `variantLabel`, `promptOverride` ou `rulesOverride`.

- [x] **Step 2: Corrigir `#tripleBtn` ("Variar modos") e criar assistente 1-clique `Teste A/B` (`public/index.html`, `public/app.js`)**
  - Corrigir `#tripleBtn` (`app.js:3889-3894`): ao duplicar em `pure`/`skills`/`full`, se `last.skills` estiver vazio e existir ao menos 1 skill em `config.skills`, pré-selecionar a primeira (ou abrir automaticamente o drawer de skills da linha `skills` com aviso claro).
  - Adicionar botão secundário/texto **`Teste A/B`** (`#abWizardBtn`) ao lado de `#tripleBtn` no `#newView` -> abre diálogo `#abModal`:
    - **Modelo fixo**: herda provider + model + effort da última instância (editável no modal).
    - **Eixo do experimento** (`MMUI.enhanceSegmented`):
      1. **Skills**: checkboxes para escolher `Controle (sem skill)` + Skills individuais ou combos (`Skill A`, `Skill B`, `Skill A + B`).
      2. **Regras (`CLAUDE.md`)**: Variante A = regras atuais; Variante B (+ botão `+ Variante`) = textarea de regras alternativa.
      3. **Prompt (v1 vs v2)**: Variante A = prompt atual do formulário; Variante B (+ botão `+ Variante`) = prompt alternativo (com contador de linhas alteradas).
      4. **MCP (Claude)**: Variante A = Sem MCP (`--strict-mcp-config`); Variante B = colar/importar JSON de `mcpServers` (com alerta de isolamento parcial caso o CLI escolhido não seja Claude).
    - Campo opcional `Repetições por variante` (default `1`, sugestão `3` para validar consistência).
    - Botão primário **`Aplicar bancada A/B`** (popula `#instances` com rótulo de variante editável por linha e ativa `settings.experiment`) + botão secundário **`Rodar A/B agora`**.

- [x] **Step 3: Renderizar Variantes, Delta vs. Controle e Máscara Cega no `#runView`**
  - Em `instTitleHtml(i)`: quando `!isBlind()` e `i.variantLabel` existir, mostrar `variantLabel` como título principal e o modelo fixo no subtítulo (`instSub`), facilitando leitura imediata de qual variante ganhou!
  - Em `blindMask()` (`app.js:1150`): quando `isBlind()` for `true`, ocultar `variantLabel`, badges de eixo A/B, painel de delta vs. Controle e overrides de prompt/regras.
  - Em `#runView` (quando `currentRun.settings?.experiment?.type === 'ab'` e `!isBlind()`):
    - Painel compacto **"Resumo A/B vs. Controle"** comparando cada variante com a Variante A (Controle): Testes (`75 > 94%`, `+19 pp`), Custo (`$0,18 > $0,22`, `+$0,04`), Tempo (`48s > 41s`, `-7s`), Nota (`7,0 > 8,5`, `+1,5`), usando a notação DNA `>` (sem seta `→`).
    - No `#runPromptPanel` da aba `Comparar`, se houver `promptOverride` ou `rulesOverride`, exibir o diff linha-a-linha entre Controle e cada variante usando `myersDiff`.

- [x] **Step 4: Criar teste `scripts/tests/ft23-experimento-ab.js` e validar**
  - Testar experimento A/B de skills (`pure` vs `skills: [skillA]` verificando cópia seletiva em `.claude/skills`), `rulesOverride` (verificando `CLAUDE.md` distinto em cada workspace), `promptOverride` (verificando saídas distintas via `_fake-cli.js`), e modo cego no share (`createShare({ blind: true })` não vaza `variantLabel`, `promptOverride` nem `mcpConfig.env`).
  - Run: `node scripts/tests/run-all.js ft17 ft23`.
  - Expected: `RESULTADO: tudo passou` (exit code `0`).

---

### Task 2.3: Exportação de relatório visual (Markdown / PDF / imagem PNG de resumo)

**Files:**
- Create: `lib/report.js` (gerador de relatório estruturado JSON, Markdown GFM e HTML `@media print` para runs e suítes)
- Create: `lib/report-card.js` (gerador de SVG vetorial autocontido 16:9 / 4:5 / compacto, claro e escuro, cego e identificado, com ícones dos harnesses embutidos)
- Modify: `server.js` (rotas `GET /api/runs/:id/report` e `GET /api/suites/:id/report`)
- Modify: `lib/remote.js` (liberar `/api/runs/:id/report` e `/api/suites/:id/report` em `isRemoteRouteAllowed`)
- Modify: `desktop/main.js`, `desktop/preload.js` (IPC `desktop:export-pdf` usando `BrowserWindow` oculta + `webContents.printToPDF` + `dialog.showSaveDialog`)
- Modify: `public/index.html`, `public/app.js`, `public/styles.css` (botão `Relatório` no `#runDock` e `#suiteView`, diálogo `#reportModal` com preview ao vivo e exportação PNG via Canvas 2× / Clipboard / Markdown / PDF)
- Create: `scripts/tests/ft24-exportacao-relatorio.js`

- [x] **Step 1: Criar `lib/report.js` (JSON, Markdown GFM e HTML Print)**
  - `buildRunReportData(run, { blind = false, arena = null, consistency = null, quotaDisplayMode = 'free' })`:
    - Normaliza linhas respeitando rigorosamente `blind` (nomes `Modelo A/B/C`, ordenação `blindOrder`, sem provider/custo/cota quando `blind: true`).
    - Formata todos os valores via `require('../public/format.js')` (garantindo vírgula decimal e arredondamento idênticos ao app!).
  - `renderRunMarkdown(data)`:
    - Título, data, prompt em bloco `<details>` colapsável, tabela GFM alinhada (Modelo, Ferramenta/Modo, Testes, Checklist, Nota, Tempo, Tokens, Custo, Cota 5h, e colunas condicionais `pass@1` / `Elo` se presentes), resumo do vencedor/fronteira de Pareto e rodapé de transparência (`~` custo estimado).
  - `renderSuiteMarkdown(suiteDetail)`: placar consolidado + matriz de resultados por prompt.
  - `renderPrintHtml(data, { theme = 'light' })`: documento HTML5 autocontido com `@media print`, tipografia Sora/Geist Mono, métricas de topo, tabela limpa sem zebra, gráfico Pareto SVG embutido, detalhamento de checks e prompt completo — pronto para `printToPDF` (Electron) ou `window.print()` (Web).

- [x] **Step 2: Criar `lib/report-card.js` (Card Visual SVG monocromático pronto para redes sociais)**
  - `renderReportCardSvg(data, { theme = 'dark', aspect = 'landscape', showPrompt = true, maxRows = 6 })`:
    - Formatos suportados:
      - `'landscape'`: `1200×675` (16:9 — X/Twitter, LinkedIn, slides),
      - `'portrait'`: `1080×1350` (4:5 — Instagram, WhatsApp/mobile),
      - `'compact'`: `1200 × (220 + rows * 68)` (GitHub README / documentação).
    - Visual estritamente fiel ao DNA do Crucible: fundo `#09090B` / superfície `#131316` / borda `#26262C` (escuro) ou `#F3F3F5` / `#FFFFFF` / `#E4E4E8` (claro), marca Par + `Crucible` no topo, título do benchmark, snippet do prompt (até 2 linhas com ellipsis), tabela visual com ícone monocromático do harness (`!blind`), barras horizontais de pontuação/testes em `--text` sobre trilho `--border`, colunas `Testes`, `Nota`, `Tempo`, `Custo` em `Geist Mono`, destaque sutil no líder (sem gradiente, sem emoji, sem pílula colorida).
    - Escapar 100% dos textos XML (`& < > " '`) para prevenir injeção SVG/XSS.

- [x] **Step 3: Expor rotas no backend (`server.js`) e IPC `desktop:export-pdf` (`desktop/main.js` + `preload.js`)**
  - `GET /api/runs/:id/report?format=md|svg|html|json&blind=0|1&theme=dark|light&aspect=landscape|portrait|compact`:
    - `md` -> `text/markdown; charset=utf-8`
    - `svg` -> `image/svg+xml; charset=utf-8`
    - `html` -> `text/html; charset=utf-8` (CSP restrito sem scripts externos)
    - `json` -> `application/json`
  - Mesmo contrato em `GET /api/suites/:id/report`.
  - Em `desktop/main.js` + `desktop/preload.js`: registrar `desktop:export-pdf` (`{ reportUrl, defaultFilename }`):
    - Valida que `reportUrl` pertence à origem local `appOrigin` e inicia com `/api/runs/` ou `/api/suites/` (evita SSRF interno!).
    - Abre `dialog.showSaveDialog` para escolher o `.pdf`; renderiza numa `BrowserWindow({ show: false, webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true } })`, aguarda `did-finish-load` + `document.fonts.ready`, chama `webContents.printToPDF({ printBackground: true, pageSize: 'A4', preferCSSPageSize: true })`, grava arquivo e fecha a janela oculta.

- [x] **Step 4: Criar diálogo `#reportModal` no Web/Desktop (`public/index.html`, `public/app.js`, `public/styles.css`)**
  - Adicionar botão `Relatório visual` (`#reportBtn`) no `#runDock` (ao lado de `#runCsvBtn`) e no cabeçalho do `#suiteView`.
  - Diálogo `#reportModal`:
    - Controles: Formato (`16:9` | `4:5` | `Compacto`), Tema (`Escuro` | `Claro`), Identidade (`Identificado` | `Às cegas`, herdando estado atual de `isBlind()`).
    - Preview instantâneo do SVG retornado pelo servidor (escalado no container).
    - Ações:
      - **`Baixar PNG (2×)`**: rasteriza o SVG em `<canvas>` `2400×1350` (ou `2160×2700`), aguarda `document.fonts.ready`, baixa `crucible-<runId>.png`.
      - **`Copiar imagem`**: grava PNG na área de transferência via `ClipboardItem` (com toast de confirmação).
      - **`Copiar Markdown`** e **`Baixar .md`**.
      - **`Exportar PDF`**: usa `window.crucibleDesktop.exportPdf(...)` no Desktop ou abre janela limpa de impressão (`window.print()`) no Web.

- [x] **Step 5: Criar teste `scripts/tests/ft24-exportacao-relatorio.js` e validar**
  - Testar `format=md`, `format=svg`, `format=html`, `format=json` para run e suíte; validar mascaramento completo quando `blind=1` (zero vazamento de `modelLabel`/`provider`/`costUsd`); validar escape XML quando título/prompt contém `<script>&"'>`; validar acesso via Relay.
  - Run: `node scripts/tests/run-all.js ft24`.
  - Expected: `RESULTADO: tudo passou` (exit code `0`).

---

## Onda 3 — Governança de Custo, Consistência Estatística e Arena Cega

### Task 3.1: Detecção automática de regressão e alerta / teto de custo e cota

**Files:**
- Modify: `lib/db.js` (Migration `v5` — tabelas `alerts_log` e `baselines`, junto com `pairwise_votes` da Task 3.3)
- Create: `lib/guardrails.js` (motor de teto de orçamento/cota em tempo real + detector de regressão contra baseline/histórico)
- Modify: `lib/store.js` (CRUD `alerts_log`, `baselines`, configuração em `app_settings['guardrails.config']`)
- Modify: `server.js` (hooks em `makeTracker`, `pump`, `advanceSuite`, `onRunFinished`, `POST /api/runs/:id/resume` com `{ ignoreBudget }`, rotas `/api/alerts*`, `/api/runs/:id/regressions`, `/api/baselines*`)
- Modify: `lib/remote.js` (liberar rotas de alertas/regressões e encaminhar push `guardrail_alert`)
- Modify: `desktop/main.js` (notificação nativa Desktop quando teto pausar fila ou detectar regressão crítica)
- Modify: `public/index.html`, `public/app.js`, `public/styles.css` (painel em Configurações, override no `#newTabStd`, alerta no `#estimate`, banners no `#runView`/`#suiteView`, marcador no `#historyView`)
- Modify: `mobile/android/...` (`Models.kt`, `CrucibleRepository.kt`, `NotificationHelper.kt`, `RunDetailScreen.kt`)
- Create: `scripts/tests/ft25-guardrails-regressao.js`

- [x] **Step 1: Criar `lib/guardrails.js`**
  - Schema padrão `DEFAULT_GUARDRAILS`:
    ```js
    {
      maxRunCostUsd: null,          // ex.: 2.0
      maxSuiteCostUsd: null,        // ex.: 10.0
      maxClaudeQuota5hPct: null,    // ex.: 85 (em % utilizada)
      maxRunQuotaDeltaPp: null,     // ex.: 25 (pp gastos no run)
      warnAtRatio: 0.8,             // alerta preventivo em 80% do teto
      budgetAction: 'pause_queue',  // 'warn' | 'pause_queue' | 'cancel_active'
      regression: {
        enabled: true,
        minBaselineRuns: 2,
        testDropPp: 10,             // queda >= 10 pp em testes
        costJumpPct: 35,            // aumento >= 35% no custo
        timeJumpPct: 50,            // aumento >= 50% no tempo
        scoreDrop: 1.0,             // queda >= 1,0 ponto na nota
      },
    }
    ```
  - `evaluateBudget({ run, suiteRuns, latestQuota, config })`:
    - Calcula `runCostUsd` (soma `costUsd ?? costEstimate` + `probe.costUsd`), `suiteCostUsd`, `claude5hPct` (respeitando se `resetsAt` já expirou -> `0`) e `runQuotaDeltaPp`.
    - Retorna `{ status: 'ok' | 'warn' | 'exceeded', triggered: [{ kind, metric, limit, current, message }] }`.
  - `detectRegressions({ run, historyRuns, pinnedBaselines, config })`:
    - Para cada instância concluída `inst` do `run`, busca baseline: (1) `pinnedBaselines` para `(promptKey, configKey)` se existir, ou (2) mediana das últimas até 10 instâncias concluídas com mesmo `(promptKey, provider, model, effort, mode)` excluindo o próprio `run` (exigindo `>= minBaselineRuns`).
    - Compara:
      - Taxa de testes (`passed / total` em pp): queda `>= testDropPp` -> `severity: 'danger'`.
      - Custo (`costUsd ?? costEstimate`): salto relativo `>= costJumpPct` (e diferença absoluta `>= $0.02` para evitar ruído em centavos!) -> `severity: 'warning'` (ou `'danger'` se `>= 2×`).
      - Tempo (`durationMs`): salto `>= timeJumpPct` (e `>= 5000ms`) -> `severity: 'warning'`.
      - Nota (`score`): queda `>= scoreDrop` -> `severity: 'danger'`.
    - Retorna lista de regressões prontas para gravar em `alerts_log` e renderizar com notação DNA (`94 > 75%`, `-19 pp`).

- [x] **Step 2: Integrar guardrails no loop de execução do `server.js`**
  - Em `makeTracker` (`server.js:861`), `pump(run)` (`L838`) e `advanceSuite(suiteId)` (`L1416`):
    - Se `run.settings?.ignoreBudget` for `true`, pular travamento de orçamento.
    - Chamar `evaluateBudget()` antes de iniciar cada nova instância e a cada atualização de custo/cota (com dedup por `runId + kind + metric` para não gerar spam de alertas!).
    - Se `status === 'warn'`: registrar em `alerts_log`, emitir `broadcast({ type: 'guardrail_alert', alert })`.
    - Se `status === 'exceeded'`:
      - Sempre registrar em `alerts_log` e emitir `guardrail_alert` + `emitEvent({ type: 'guardrail_alert', ... })` (notificação Desktop + Android!).
      - Se `budgetAction === 'pause_queue'`: marcar `run.held = true`, `run.settings.holdReason = 'budget_exceeded'`, salvar no SQLite e retornar de `pump()` / `advanceSuite()` sem iniciar novas instâncias/runs.
      - Se `budgetAction === 'cancel_active'`: além de pausar a fila, encerrar instâncias em andamento via `killInstance(run, inst, 'budget')`.
  - Em `POST /api/runs/:id/resume` e `POST /api/suites/:sid/resume`: aceitar `{ ignoreBudget: true }` para desbloquear explicitamente `held = false` e chamar `pump(run)`.
  - Em `onRunFinished(run)` (`server.js:1352`): executar `detectRegressions()` automaticamente, salvar regressões em `alerts_log` e emitir evento se houver alertas.
  - Expor rotas: `GET /api/alerts`, `POST /api/alerts/:id/ack`, `GET /api/runs/:id/regressions`, `GET /api/baselines`, `POST /api/baselines` (`{ runId, instanceId }`), `DELETE /api/baselines/:id`.

- [x] **Step 3: Interface de Guardrails e Regressões (Web/Desktop + Android)**
  - **Configurações (`#settingsView`)**: novo painel **"Alertas de custo, cota e regressão"** com inputs numéricos e `MMUI.enhanceSelect` para `Ação ao atingir teto` (`Só avisar` | `Pausar fila` | `Pausar e cancelar ativas`), salvo em `app_settings['guardrails.config']`.
  - **Novo benchmark (`#newTabStd`)**: campos opcionais `"Teto deste benchmark ($)"` / `"Teto de cota 5h (%)"` (herdam global por padrão). Em `updateEstimate()`, se o custo ou cota estimada já exceder o teto, destacar em `--warning`/`--danger` antes mesmo de rodar.
  - **Run Detail (`#runView`) e Suite Detail (`#suiteView`)**:
    - Se pausado por teto: `#runNotice` exibe motivo exato (`"Fila pausada: custo atingiu $2,14 (teto $2,00)"`) + botão **`Retomar ignorando teto`**.
    - Se houver regressões detectadas (e `!isBlind()`): bloco discreto **"Regressões detectadas"** com comparativo `baseline > atual`, delta e botão `Fixar como nova baseline` (ou `Ignorar`).
  - **Android**: `CrucibleRepository.handleEvent()` trata `guardrail_alert` disparando notificação via `NotificationHelper`, e `RunDetailScreen.kt` mostra banner com ação `Retomar`.

- [x] **Step 4: Criar teste `scripts/tests/ft25-guardrails-regressao.js` e validar**
  - Configurar `maxRunCostUsd: 0.015`, `budgetAction: 'pause_queue'`, rodar run sequencial com 3 instâncias `_fake-cli.js` (`$0.01` cada): confirmar que 1ª conclui, 2ª completa atingindo `$0.02 >= $0.015`, 3ª permanece `queued` com `run.held === true` e alerta em `alerts_log`.
  - Chamar `POST /api/runs/:id/resume` com `{ ignoreBudget: true }` e confirmar que 3ª instância conclui.
  - Criar 2 runs baseline com `verify 10/10` e `$0.05`, depois 1 run com `verify 7/10` e `$0.12` -> confirmar detecção de regressão em `tests` (`-30 pp`) e `cost` (`+140%`).
  - Run: `node scripts/tests/run-all.js ft25`.
  - Expected: `RESULTADO: tudo passou` (exit code `0`).

---

### Task 3.2: Consistência em múltiplas repetições (`pass@k`, `pass^k`, variância e flakiness)

**Files:**
- Create: `lib/stats.js` (módulo UMD/isomórfico sem deps: `passAtK`, `passPowK`, `wilsonInterval`, `summaryStats`, `analyzeRunConsistency`, `analyzeCheckFlakiness`)
- Modify: `server.js` (elevar limite `repeats` de `10` para `20`; anexar `consistency` em `GET /api/runs/:id`, métricas `pass@1`/`pass^k` em `suiteDetail()` e `historyRows()`)
- Modify: `public/index.html` (incluir `<script src="/lib/stats.js">` ou servir `/stats.js` a partir de `lib/stats.js`, ampliar `#repeats` para `max="20"`, evoluir `#repeatsPanel` e `#hRankBy`)
- Modify: `public/app.js`, `public/styles.css` (painel rico de consistência com seletor de `k`, matriz checks × repetições, strip plot SVG monocromático, opções `pass@1` e `pass^3` no Ranking)
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/data/model/Models.kt`, `ui/screens/RunDetailScreen.kt` (exibir `pass@1`, `pass^k` e `σ` na tabela quando houver repetições)
- Create: `scripts/tests/ft26-consistencia-passk.js`

- [x] **Step 1: Implementar módulo estatístico puro `lib/stats.js`**
  - `passAtK(n, c, k)`:
    - Se `n <= 0 || k <= 0 || k > n`: `null`.
    - Se `n - c < k`: retorna `1` (garantido passar em pelo menos 1 de `k`).
    - Calcula `1 - prod_{i=0..k-1} ((n - c - i) / (n - i))` em ponto flutuante sem risco de overflow fatorial.
  - `passPowK(n, c, k)`: `n > 0 && k > 0 ? Math.pow(c / n, k) : null` (confiabilidade estrita τ-bench: passar em todas as `k` execuções).
  - `wilsonCI(n, c, z = 1.96)`: intervalo de confiança 95% `{ low, high }` para a proporção `c / n`.
  - `summaryStats(vals)`: `{ n, mean, median, sd, cv, iqrLow, iqrHigh, min, max }` (`cv = mean > 0 && sd != null ? sd / mean : null`).
  - `isInstancePass(inst, { scoreThreshold = 7 } = {})`:
    - Se `inst.verify?.total > 0`: `inst.verify.passed === inst.verify.total`.
    - Senão se `inst.score != null`: `inst.status === 'done' && inst.score >= scoreThreshold`.
    - Senão: `inst.status === 'done'`.
  - `analyzeRunConsistency(run)`:
    - Agrupa instâncias por `i.group || i.id`. Retorna grupos com `g.length > 1` (ou todos quando `includeSingle: true`):
      - `n`, `doneCount`, `passCount`, `passBasis: 'verify'|'score'|'status'`,
      - `passAt`: `{ 1, 2?, 3?, 5?, [n] }`, `passPow`: `{ 1, 2?, 3?, 5? }`, `ci95`,
      - `duration`, `cost`, `score`, `verifyRate`, `checklistRate` (`summaryStats`),
      - `checks`: matriz por `check.name` com `{ name, results: ('pass'|'fail'|'missing')[], passed, total, flaky: boolean }` (checks `flaky` ordenados no topo!).

- [x] **Step 2: Integrar `lib/stats.js` no backend (`server.js`)**
  - Aumentar clamp de `repeats` em `createRun()` (`server.js:693`) e `lib/estimate.js:6` para `1..20`.
  - Anexar `consistency` em `GET /api/runs/:id` (quando algum grupo tiver `n > 1`), em `suiteDetail()` (`pass1`, `passPow3` por configuração) e em `GET /api/history` (agrupamento por `(configKey, promptKey)` detectando múltiplas execuções do mesmo prompt mesmo em runs separados!).
  - Servir `/stats.js` (mapeado diretamente para `lib/stats.js`) em `server.js` para reuso idêntico no frontend sem duplicar código.

- [x] **Step 3: Evoluir visualização de consistência no `#runView` e `#historyView`**
  - Em `#runView`:
    - Exibir `#repeatsPanel` tanto na aba `Tabela` quanto com link direto de resumo nos KPIs quando o benchmark tiver repetições (`"Consistência · 3 repetições"`), respeitando ocultação total quando `isBlind()` for `true`!
    - Adicionar seletor discreto `k = 1 | 2 | 3 | ... | maxN` no cabeçalho do `#repeatsPanel`.
    - Colunas da tabela: Modelo, `Aprovadas (c/n)`, `pass@1 (IC 95%)`, `pass@k`, `pass^k`, `Tempo (média ± σ · CV)`, `Custo (média ± σ)`, `Nota (média ± σ)`.
    - Abaixo da tabela, quando houver `verify.checks`: **Matriz de estabilidade por check** (quadrados `10×10px` monocromáticos `--text` vs `--border` por repetição `r1..rN`, destacando checks instáveis em `--warning` com texto `"instável"`).
    - Strip plot SVG inline (largura `120px`, altura `20px`) nas colunas de tempo/custo mostrando dispersão real das repetições sobre o marcador de média.
  - Em `#historyView`: adicionar `"Consistência (pass@1)"` e `"Confiabilidade (pass^3)"` ao `#hRankBy`.
  - No Android (`RunDetailScreen.kt`): deserializar `consistency` em `RunDetail` e exibir bloco compacto `Consistência (pass@1 / pass^k / σ)` abaixo da tabela quando `!blindMode && consistency != null`.

- [x] **Step 4: Criar teste `scripts/tests/ft26-consistencia-passk.js` e validar**
  - Unit tests exatos: `passAtK(5, 0, 1) === 0`, `passAtK(5, 5, 1) === 1`, `passAtK(5, 2, 2) === 0.7`, `passAtK(5, 2, 4) === 1`, `passPowK(4, 2, 3) === 0.125`, `wilsonCI`, detecção de check flaky (`[pass, fail, pass]` -> `flaky: true`, `[pass, pass, pass]` -> `flaky: false`).
  - Integração E2E: criar run com `repeats: 3` via `_fake-cli.js`, confirmar `consistency.groups[0].n === 3` e `passAt['1'] === 1`.
  - Run: `node scripts/tests/run-all.js ft01 ft26`.
  - Expected: `RESULTADO: tudo passou` (exit code `0`).

---

### Task 3.3: Arena / comparação em pares (Elo / Bradley-Terry) no modo às cegas

**Files:**
- Modify: `lib/db.js` (tabela `pairwise_votes` na Migration `v5`)
- Create: `lib/arena.js` (solver Bradley-Terry MLE via algoritmo MM, bootstrap determinístico para IC 95%, escala Elo 1000, matriz head-to-head, seletor informativo `nextPair`)
- Modify: `lib/store.js` (`savePairwiseVote`, `deletePairwiseVote`, `listRunPairwiseVotes`, `listAllPairwiseVotes`)
- Modify: `server.js` (rotas `/api/runs/:id/arena`, `/api/runs/:id/arena/vote`, `/api/runs/:id/arena/votes/:vid`, `/api/arena/leaderboard`)
- Modify: `lib/remote.js` (liberar as 4 rotas da Arena em `isRemoteRouteAllowed`)
- Modify: `public/index.html`, `public/app.js`, `public/styles.css` (aba `Arena` em `#runView`, split-view cego A vs B com atalhos de teclado instantâneos, ranking global Bradley-Terry + matriz H2H em `#historyView`)
- Create: `scripts/tests/ft27-arena-elo.js`

- [x] **Step 1: Implementar solver científico `lib/arena.js` (zero dependências)**
  - `fitBradleyTerry(competitors, matches, { maxIter = 200, tol = 1e-7, prior = 0.05, bootstrapSamples = 200, seed = 42 })`:
    - `matches`: array de `{ a, b, outcome: 'a' | 'b' | 'tie' | 'both_bad' }`.
    - Trata `'a'` como `(1, 0)`, `'b'` como `(0, 1)`, `'tie'` como `(0.5, 0.5)`; `'both_bad'` contabilizado em estatísticas de derrota/qualidade e opcionalmente tratado como empate contra âncora virtual ou peso zero no par (documentar escolha padrão: não premia nenhum dos dois, registra `bothBad` no contador).
    - Iteração MM de Hunter com regularização fraca contra oponente virtual médio (`prior`), garantindo convergência estável mesmo com 100% de vitórias ou grafos esparsos.
    - Converte `theta[i]` (centrado em média 0) para `elo = Math.round(1000 + (400 / Math.LN10) * theta[i])`.
    - **Bootstrap determinístico (PRNG Mulberry32 com `seed`)**: reamostra `matches` 200× (quando `matches.length >= 3`), computa percentis `2.5%` e `97.5%` -> `eloLow`, `eloHigh`, `ciHalf = Math.round((eloHigh - eloLow) / 2)`.
    - Produz também matriz `headToHead[idA][idB] = { wins, ties, losses, bothBad }`.
  - `pickNextPair(instanceIds, votes, { rng })`:
    - Enumera todos os $\binom{m}{2}$ pares não ordenados.
    - Prioriza: (1) menor número de votos recebidos (cobrindo todos os pares ao menos 1× antes de repetir), (2) menor diferença de Elo provisório (máxima informação!).
    - Sorteia a ordem esquerda/direita (`50/50`) para eliminar viés posicional.

- [x] **Step 2: Persistência em `lib/store.js` e rotas REST em `server.js` + `lib/remote.js`**
  - Em `lib/store.js`: `savePairwiseVote({ runId, instA, instB, winner, blind, notes, source })`, `deletePairwiseVote(runId, voteId)`, `listRunPairwiseVotes(runId)`, `listAllPairwiseVotes(filters)` (faz join com `instances` e `runs` para obter `configKey = provider|model|effort|mode|skills`, `promptId`, `createdAt`, `tags`).
  - Em `server.js`:
    - `GET /api/runs/:id/arena`: retorna `{ votes, nextPair, leaderboard, headToHead, progress: { uniquePairsVoted, totalPairs, totalVotes } }`.
    - `POST /api/runs/:id/arena/vote`: valida que `instA !== instB` e ambos pertencem ao `run`, grava voto, faz `broadcast({ type: 'arena', runId })` e retorna estado atualizado da Arena + próximo par!
    - `DELETE /api/runs/:id/arena/votes/:vid`: desfaz voto e faz broadcast.
    - `GET /api/arena/leaderboard`: aceita os mesmos filtros de `#historyView` (`provider`, `prompt`, `category`, `period`, `tag`) e roda `fitBradleyTerry` agrupado por configuração.
  - Liberar as 4 rotas em `lib/remote.js:isRemoteRouteAllowed`.

- [x] **Step 3: Construir UI da Arena às Cegas (`#runView` e `#historyView`)**
  - Em `#runView` (`#runViewSeg`, `index.html:190-194`): adicionar 4º botão `Arena` (`data-run-view="arena"`, visível quando `currentRun.instances.length >= 2`).
  - Ao entrar na aba `Arena`:
    - Ativa automaticamente o modo cego se ainda estiver desligado (exibindo rótulos neutros `"Esquerda"` e `"Direita"` sem revelar nem `Modelo A/B` se o usuário preferir, e bloqueando vazamento de nome/harness/custo/ícone!).
    - Layout split 50/50 lado a lado com:
      - Barra superior de controle sincronizado: alternar conteúdo exibido nos dois painéis (`Preview`, `Testes`, `Arquivos`, `Prompt`) + viewport (`Desktop` | `Tablet` | `Mobile`) aplicado simultaneamente aos dois iframes isolados (`previewOrigin`)!
      - Barra inferior de veredito: `Esquerda vence (1)`, `Empate (2)`, `Direita vence (3)`, `Ambos ruins (4)`, `Pular (S)`, `Desfazer (Z)`, mais indicador de progresso `"N de M pares julgados"`.
      - Atalhos de teclado instantâneos (`0ms` de animação, ignorando quando foco estiver em input/textarea).
      - Ao concluir todos os pares (ou clicar em `Revelar placar`), mostra o pódio Elo da run com IC 95% e tabela head-to-head!
  - Em `#historyView`:
    - Adicionar `"Rating Elo (Arena)"` em `#hRankBy`.
    - Adicionar painel **"Ranking Arena (Bradley-Terry)"** exibindo Posição, Modelo, Ferramenta/Modo, `Elo (± IC 95%)`, `Batalhas`, `V / E / D`, `Win rate`, e botão `Ver confrontos diretos` (matriz H2H).

- [x] **Step 4: Criar teste `scripts/tests/ft27-arena-elo.js` e validar**
  - Validar solver: dado `A` vence `B` (5×) e `B` vence `C` (5×), confirmar `elo(A) > elo(B) > elo(C)` com `eloLow <= elo <= eloHigh` e determinismo entre execuções com mesma seed.
  - Validar cobertura completa de `pickNextPair` em 4 instâncias (visita os 6 pares antes de repetir).
  - Validar CRUD completo via API (`vote`, `undo`, `leaderboard` global) e acesso via Relay.
  - Run: `node scripts/tests/run-all.js ft27`.
  - Expected: `RESULTADO: tudo passou` (exit code `0`).

---

## Onda 4 — Execução Avançada no Sistema Local

### Task 4.1: Benchmarks em repositório Git real (via `git worktree`)

**Files:**
- Create: `lib/git-worktree.js` (inspeção de repo, `stash create` não-destrutivo para working tree sujo, criação/remoção/prune de worktrees via `execFile('git')`, captura de `.patch` e estatísticas, aplicação em nova branch limpa)
- Modify: `server.js` (suporte a `settings.gitRepo` em `createRun`, estratégia de `RULE_FILES`, captura de `gitResult` em `finalize`, limpeza de worktree em `purge-workspace`/`deleteRun`/`resetInstance`/shutdown, rotas `/api/git/*`, `/api/runs/:id/:instId/git-diff`, `/api/runs/:id/:instId/git-apply`, limpeza de órfãos)
- Modify: `lib/remote.js` (liberar apenas `GET /api/git/repos` sem expor caminhos absolutos + `GET /api/runs/:id/:instId/git-diff`; bloquear explicitamente `/api/git/inspect`, `/api/git/repos` POST/DELETE e `/api/runs/*/*/git-apply`)
- Modify: `public/index.html`, `public/app.js`, `public/styles.css` (seletor de workspace `Pasta limpa` vs `Repositório Git` no `#newView`, cadastro de repos autorizados em `#settingsView`, botão `Git diff` + `Criar branch` + `Baixar .patch` no `#runView`)
- Create: `scripts/tests/ft28-git-worktree.js`

> **Segurança e Integridade do Repositório do Usuário:**
> - **Nunca** usar `shell: true` ao chamar `git` (sempre `execFile('git', [...args])` para eliminar injeção de comando via nome de branch/caminho).
> - **Nunca** modificar a branch ativa, o índice ou o working tree do repositório original do usuário: toda instância roda em `git worktree add --detach <instDir> <resolvedSha>`.
> - **Nunca** deletar a pasta do worktree apenas com `fs.rmSync` sem rodar `git worktree remove --force` + `git worktree prune`, evitando entradas órfãs em `.git/worktrees/`.

- [x] **Step 1: Implementar `lib/git-worktree.js`**
  - `gitExec(args, { cwd, timeoutMs = 30000 })`: wrapper sobre `execFile('git', args, { cwd, windowsHide: true, maxBuffer: 16 * 1024 * 1024 })`.
  - `inspectRepo(repoPath)`:
    - Valida existência do diretório e executa `git rev-parse --show-toplevel`, `git rev-parse --abbrev-ref HEAD`, `git rev-parse HEAD`, `git status --porcelain`, `git for-each-ref --format=%(refname:short) refs/heads refs/tags --count=50`.
    - Retorna `{ ok, root, branch, headSha, shortSha, dirty, dirtyCount, refs, hasRuleFiles: { claude: bool, agents: bool, gemini: bool } }`.
  - `resolveBaseCommit(repoRoot, { ref = 'HEAD', includeDirty = false })`:
    - Se `includeDirty && dirty`: executa `git stash create` (gera commit-objeto temporário sem alterar working tree nem stash list!). Se retornar vazio (só untracked), avisa e usa `ref`.
    - Senão: `git rev-parse --verify <ref>^{commit}` (rejeitando refs começando com `-` para impedir flag injection!).
  - `createWorktree(repoRoot, destDir, sha)`: cria diretório pai, roda `git worktree add --detach <destDir> <sha>`.
  - `removeWorktree(repoRoot, destDir)`: tenta `git worktree remove --force <destDir>`, faz `git worktree prune`, e fallback `fs.rmSync(destDir, { recursive: true, force: true })`.
  - `captureWorktreeDiff(instDir, baseSha, patchDestPath)`:
    - Lista untracked (`git ls-files --others --exclude-standard`), calcula `git diff --numstat <baseSha>` + diffs de untracked (até `DIFF_MAX_BYTES = 300 KB` por arquivo, ignorando binários/node_modules), grava patch unificado em `patchDestPath` e retorna `{ filesChanged, insertions, deletions, changedFiles: [{ path, insertions, deletions, status }], patchBytes }`.
  - `applyWorktreeAsBranch(repoRoot, instDir, baseSha, branchName)`:
    - Valida `branchName` (`/^[A-Za-z0-9._/-]{1,80}$/`, sem `..`, não começa com `-`).
    - Dentro do worktree `instDir`, cria commit em uma ref isolada via `git checkout -b <branchName>` + `git add -A` + `git commit -m "Crucible: ..."` (excluindo arquivos temporários do Crucible como `.crucible-mcp.json`) — o branch aparece pronto no repo principal para `git diff` / `git merge` / `git cherry-pick`, sem tocar a branch de trabalho do usuário!

- [x] **Step 2: Integrar `git worktree` ao ciclo de vida do benchmark em `server.js`**
  - Em `createRun()` (`server.js:671-775`):
    - Aceitar `settings.gitRepo`: `{ repoId? , repoPath?, ref?, includeDirty?, rulesStrategy: 'preserve_repo' | 'append' | 'replace', verifyCmd? }`.
    - Se vier via controle remoto, aceitar **somente** `repoId` cadastrado em `app_settings['git.repos']` (rejeitar `repoPath` direto com `403`).
    - Resolver `baseSha` uma única vez antes do loop das instâncias (garantindo neutralidade: todas as instâncias partem do **exato mesmo commit**!).
    - Para cada instância: criar worktree com `createWorktree(repoRoot, dir, baseSha)`.
    - Aplicar `rulesStrategy`:
      - `'preserve_repo'`: não sobrescreve `CLAUDE.md`/`AGENTS.md`/`GEMINI.md` já existentes no repo; grava apenas os ausentes ou injeta instrução de operação não-interativa sem modificar arquivos versionados.
      - `'append'`: anexa `rules.md` ao final do arquivo existente (registrando para remover do diff se desejado, ou documentado no card).
      - `'replace'`: comportamento clássico.
    - Se `verifyCmd` (ex.: `npm test`) foi fornecido junto do repo Git: compilar verificador declarativo (reutilizando `lib/custom-prompts.js:compileDeclarativeVerifier`!) e congelar em `data/verify/<runId>/`!
  - Em `finalize()` (`server.js:1034`): se `inst.git?.isWorktree`, chamar `captureWorktreeDiff` e salvar `inst.gitResult` + `<logsDir>/<runId>/<instId>.patch`.
  - Em `purge-workspace`, `deleteRun` e `resetInstance` (`rerun`): chamar `removeWorktree(repoRoot, instDir)` antes de remover arquivos!
  - Rotas novas:
    - `POST /api/git/inspect` (`{ path }`) — PC only
    - `GET /api/git/repos` (retorna `id`, `name`, `branch`, `shortSha`; omite `path` quando requisição vem do controle remoto)
    - `POST /api/git/repos` (`{ path, name? }`) e `DELETE /api/git/repos/:id` — PC only
    - `GET /api/runs/:id/:instId/git-diff` -> `{ summary, patch, files }`
    - `POST /api/runs/:id/:instId/git-apply` (`{ branchName }`) — PC only

- [x] **Step 3: Interface para Repositório Git (`public/index.html`, `public/app.js`)**
  - Em `#newView` (`#newTabMain`): controle segmentado `Workspace`: `Pasta limpa` | `Repositório Git`.
    - Ao escolher `Repositório Git`: seletor de repos autorizados + botão `Escolher repositório…` (usa `window.crucibleDesktop.pickFolder` no Desktop), resumo ao vivo (`branch · sha · limpo/N alterações`), seletor de ref/branch (`MMUI.enhanceCombobox`), checkbox `Incluir alterações não commitadas` (quando dirty), estratégia de `CLAUDE.md` (`Preservar do repo` | `Anexar regras` | `Substituir`), e campo rápido `Comando de verificação` (ex.: `npm test`, `pytest`).
  - Em `#runView`:
    - Card mostra resumo Git (`+42 −11 · 3 arquivos`), botão `Git diff` (abre `#diffModal` no modo `Base > Instância`), `Baixar .patch`, e botão `Criar branch` (com `armConfirm`, nome sugerido `crucible/<slug>-<model>`).
  - Em `#settingsView` -> Armazenamento: lista de "Repositórios Git autorizados" (para habilitar uso seguro no Android) + botão `Limpar worktrees órfãos`.

- [x] **Step 4: Criar teste `scripts/tests/ft28-git-worktree.js` e validar**
  - Inicializar repo Git real em `os.tmpdir()` com 2 arquivos + commit inicial.
  - Rodar benchmark com 2 instâncias `_fake-cli.js` em paralelo sobre o repo: validar worktrees independentes, zero sujeira no repo original (`git status --porcelain` vazio), captura de `gitResult` e `.patch`, e execução de `verifyCmd`.
  - Testar `POST /api/runs/:id/:instId/git-apply` validando criação da branch no repo original sem trocar o `HEAD` atual.
  - Testar `purge-workspace` e `DELETE /api/runs/:id` validando que `git worktree list --porcelain` retorna apenas o repo principal (zero worktrees órfãos).
  - Testar bloqueio de `repoPath` arbitrário via cliente remoto.
  - Run: `node scripts/tests/run-all.js ft28`.
  - Expected: `RESULTADO: tudo passou` (exit code `0`).

---

### Task 4.2: Agendamento e Fila Noturna (respeitando reset de 5h da cota Claude/Codex/Antigravity)

**Files:**
- Modify: `lib/db.js` (Migration `v6` — tabela `scheduled_jobs`)
- Create: `lib/scheduler.js` (motor de agendamento, janela noturna com virada de meia-noite, detecção automática de reset 5h Claude/Codex/Antigravity, pausa/retomada automática de suítes entre runs, relógio injetável para testes)
- Modify: `lib/store.js` (CRUD `scheduled_jobs`)
- Modify: `server.js` (inicializar `createScheduler`, hooks em `onRunFinished` / `advanceSuite` / `onQuotaUpdate`, detecção de erro `rate_limit` nos parsers, rotas `/api/schedules*`)
- Modify: `lib/parsers.js` (padronizar flag `rateLimited: { resetsAt?: number, reason: string }` quando Claude/Codex retornar erro de limite de janela)
- Modify: `lib/remote.js` (liberar `/api/schedules*` em `isRemoteRouteAllowed`)
- Modify: `desktop/main.js`, `desktop/updater.js` (estender `syncPowerSaveBlocker` e trava de auto-update/tray para jobs agendados ativos)
- Modify: `public/index.html`, `public/app.js`, `public/styles.css` (botão `Agendar…` + diálogo `#scheduleModal` sem date picker nativo, painel de fila agendada na sidebar/view dedicada)
- Modify: `mobile/android/...` (`Models.kt`, `CrucibleApi.kt`, `CrucibleRepository.kt`, `RunsScreen.kt`, `NewBenchmarkScreen.kt`)
- Create: `scripts/tests/ft29-agendamento-fila.js`

- [x] **Step 1: Implementar `lib/scheduler.js` com relógio injetável**
  - Fábrica `createScheduler({ store, getLatestQuota, refreshProviderQuota, startRunFromPayload, startSuiteFromPayload, hasActiveRuns, pauseSuiteBetweenRuns, resumeSuite, onUpdate, onNotify, nowFn = () => Date.now() })`.
  - Funções puras testáveis:
    - `isInsideWindow(nowDate, startHHMM, endHHMM)`: suporta janelas normais (`09:00..18:00`) e noturnas atravessando meia-noite (`23:00..07:00`).
    - `nextWindowOpenTs(nowDate, startHHMM, endHHMM)`: calcula timestamp exato da próxima abertura.
    - `checkQuotaReadiness(providersNeeded, latestQuota, quotaPolicy, nowMs)`:
      - Para cada provider usado pelo job (`claude`, `codex`, `antigravity`):
        - Lê utilização atual da janela 5h/primária e `resetsAt` (Unix seconds).
        - Se `resetsAt * 1000 <= nowMs`: considera janela resetada (`utilization = 0`) e marca `needsRefresh: true`.
        - Se `utilization * 100 >= (quotaPolicy.pauseAtPct ?? 85)`: retorna `{ ready: false, provider, waitUntilMs: resetsAt * 1000 + (quotaPolicy.resumeMarginMin ?? 2) * 60000, reason }`.
      - Retorna `{ ready: true }` quando todos os providers do job têm margem livre!
  - Loop de avaliação (`tick()`): roda a cada 30s e também imediatamente quando chega evento `quota` ou termina um run/suíte (`onRunIdle`).
    - **Exclusividade de fila agendada**: dispara 1 job agendado por vez (`running`) para não competir pela mesma janela de cota.
    - **Pausa inteligente no meio de suítes longas**: antes de `advanceSuite()` liberar o próximo prompt de uma suíte criada pelo scheduler, consulta `isInsideWindow()` e `checkQuotaReadiness()`. Se a cota atingir `pauseAtPct` ou sair da janela noturna, mantém o próximo run `held = true`, marca o job como `waiting_quota` ou `waiting_window` com `next_check_at = waitUntil`, notifica e retoma automaticamente quando a janela reabrir ou a cota de 5h reiniciar!
    - **Recuperação no boot (`recoverOnStart()`)**: jobs `pending` cuja `scheduled_at` já passou seguem `missed_policy` (`'pause'` por padrão para não disparar de surpresa ao ligar o PC no dia seguinte; `'run_now'` se o usuário escolheu explicitamente).

- [x] **Step 2: Conectar `lib/scheduler.js` ao `server.js`, `desktop/main.js` e `lib/remote.js`**
  - Em `server.js`:
    - Expor rotas: `GET /api/schedules`, `POST /api/schedules`, `POST /api/schedules/:id/pause`, `POST /api/schedules/:id/resume`, `POST /api/schedules/:id/run-now`, `POST /api/schedules/:id/cancel`, `DELETE /api/schedules/:id`.
    - Expor `hasScheduledPending()` no objeto retornado por `createServer()`.
    - Emitir SSE `{ type: 'schedules', jobs }` em toda mudança de estado + notificação nativa ao iniciar/pausar por cota/concluir fila noturna.
  - Em `desktop/main.js`:
    - `syncPowerSaveBlocker()` (`L110`): manter PC acordado quando houver job agendado `pending`/`waiting_quota`/`waiting_window`/`running` (se preferência `keepAwakeForSchedules !== false`), exibindo status no menu do System Tray (`"Fila agendada: 1 aguardando reset 5h"`).
    - Fechar a janela com jobs agendados pendentes oculta para a bandeja (igual a benchmarks ativos).
  - Em `lib/remote.js`: liberar todas as rotas `/api/schedules*` em `isRemoteRouteAllowed`.

- [x] **Step 3: Construir UI de Agendamento sem popups nativos (`public/index.html`, `public/app.js`, `public/styles.css`)**
  - Em `#newView` (`.new-topbar-right`, ao lado de `#runBtn`): botão secundário **`Agendar…`** (`#scheduleBtn`).
  - Diálogo `#scheduleModal` (aderente ao DNA — **sem `<input type="datetime-local">` nativo!**):
    - Modo (`MMUI.enhanceSegmented`):
      - **`No reset da cota 5h`** (mostra horário exato detectado em `latestQuota`, ex.: `"Próximo reset Claude 5h: 04:15 — em 2h12"`),
      - **`Horário / Madrugada`** (atalhos rápidos `Hoje 23:00`, `Madrugada 02:00`, `+1 hora` + seletores próprios de Dia [`Hoje`, `Amanhã`, data `dd/mm`], Hora `00..23` e Minuto `00, 15, 30, 45` usando `MMUI.enhanceSelect`),
      - **`Janela noturna`** (`Das 23:00 às 07:00`, com pausa automática fora da janela).
    - Checkbox **`Pausar automaticamente se cota >= 85% e retomar após reset de 5h`** (ativo por padrão, limiar editável).
    - Select **`Se o computador estiver desligado no horário`**: `Pausar e aguardar confirmação` (padrão) | `Rodar ao ligar` | `Ignorar`.
    - Resumo de impacto: estimativa de custo/cota e aviso de System Tray / manter acordado no Desktop.
  - Painel **"Fila agendada"** acessível na sidebar (badge textual discreto `"Agendados (2)"` acima de `#history` quando não vazio, clicável para abrir lista/gerenciar jobs com contagem regressiva, `Rodar agora`, `Pausar/Retomar`, `Cancelar` e link direto para o run/suíte criado).
  - No Android (`RunsScreen.kt` + `NewBenchmarkScreen.kt`): seção `"Fila agendada"` exibindo status (`Aguardando reset 5h`, `Agendado 02:00`), ações `Pausar`/`Retomar`/`Rodar agora`/`Cancelar`, e opção `Agendar no reset 5h` ao enviar benchmark/suíte pelo celular!

- [x] **Step 4: Criar teste `scripts/tests/ft29-agendamento-fila.js` e validar**
  - Testar `isInsideWindow` (incluindo virada `23:00..07:00` às `23:30`, `02:00`, `06:59`, `07:01`).
  - Testar agendamento `at_time` avançando `nowFn`: não dispara antes, dispara no instante exato com `_fake-cli.js`.
  - Testar `on_quota_reset` + pausa no meio de suíte de 2 prompts: simular cota Claude em `0.90` com `resetsAt = T + 1h`, confirmar status `waiting_quota` com `next_check_at = T + 1h02m`, avançar relógio para `T + 1h03m` e confirmar retomada automática do 2º prompt!
  - Testar `missed_policy: 'pause'` no reinício.
  - Run: `node scripts/tests/run-all.js ft29`.
  - Expected: `RESULTADO: tudo passou` (exit code `0`).

---

## Onda 5 — Paridade Extra no Android (Controle Remoto 5G / LAN)

### Task 5.1: Comparação lado a lado / Swipe entre instâncias e Arena cega no Android

**Files:**
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/data/model/Models.kt` (modelos `ArenaVote`, `ArenaPair`, `ArenaLeaderboardEntry`, `ArenaStateResponse`, `RunConsistency`)
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/data/transport/CrucibleApi.kt` (`getRunArena`, `submitArenaVote`, `deleteArenaVote`, `getArenaLeaderboard`)
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/data/CrucibleRepository.kt` (estado `arenaStates`, `arenaLeaderboard`, handler SSE `arena`)
- Create: `mobile/android/app/src/main/java/com/killanovx/crucible/ui/screens/CompareSwipeScreen.kt` (Pager swipe + split A vs B + veredito Arena)
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/ui/screens/RunDetailScreen.kt` (4ª opção `Comparar` / botão `Arena` no `FloatingActionDock`)
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/ui/screens/HistoryScreen.kt` (aba/filtro de Ranking `Elo (Arena)`)
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/ui/CrucibleNavHost.kt` (rota `compare/{runId}?mode={swipe|arena}&blind={true|false}`)

- [x] **Step 1: Adicionar modelos e API de Arena no Android**
  - `Models.kt`: adicionar `ArenaStateResponse`, `ArenaPair`, `ArenaVote`, `ArenaLeaderboardEntry`, `ArenaGlobalResponse` (todos `@Serializable`, com defaults seguros para `ignoreUnknownKeys = true`).
  - `CrucibleApi.kt` + `CrucibleRepository.kt`: métodos para `GET /api/runs/:id/arena`, `POST /api/runs/:id/arena/vote`, `DELETE /api/runs/:id/arena/votes/:vid`, `GET /api/arena/leaderboard`, e atualização reativa ao receber SSE `type == "arena"`.

- [x] **Step 2: Implementar `CompareSwipeScreen.kt` com `HorizontalPager` e Modo Arena A vs B**
  - Modo **`Swipe`** (ideal para julgar previews visuais com uma mão):
    - `HorizontalPager` (`androidx.compose.foundation.pager.HorizontalPager`, já incluído no Compose BOM `2024.10.01` — zero dependência extra!) percorrendo `orderedInstances` (respeitando `blindOrder` quando `blindMode == true`!).
    - Cada página ocupa a tela toda com: cabeçalho discreto (`Modelo A · 1 de 4` no modo cego, ou `ProviderIcon` + modelo), preview interativo em `WebView` (`https://preview.crucible.local` com toggle `Desktop 1280px` / `Mobile 390px` + botão expandir), faixa compacta de métricas respeitando `UiPrefs` (`blindHideTime`, `blindHideTokens`, `blindHideActivity`), e barra inferior de avaliação instantânea (nota rápida + abrir checklist sem sair do swipe!).
  - Modo **`Lado a lado / Arena`** (A vs B):
    - Alternador superior `Swipe` | `A vs B (Arena)`.
    - Em retrato: layout split vertical (painel A no topo, painel B embaixo, com botão de 1 toque `Focar A` / `Focar B` / `Dividido` para ver em tela cheia instantaneamente); em paisagem: split horizontal 50/50.
    - No modo Arena, ativa `blindMode = true` automaticamente (rótulos `"Esquerda"` / `"Direita"` ou `"Topo"` / `"Base"`), exibe barra fixa de veredito: `A vence` · `Empate` · `B vence` · `Ambos ruins` + `Desfazer` + `Pular`, com feedback háptico (`HapticFeedbackType.LongPress`) e transição suave para o próximo par de `nextPair`!
    - Ao finalizar os pares, exibe card de pódio Elo da run com botão `Revelar identidades`.

- [x] **Step 3: Conectar à navegação (`CrucibleNavHost.kt`, `RunDetailScreen.kt`, `HistoryScreen.kt`)**
  - Em `RunDetailScreen.kt`: adicionar ação `Comparar / Swipe` no `FloatingActionDock` e opção `Comparar` no `DnaSegmentedControl` de abas (abrindo `CompareSwipeScreen` com o estado atual de `blindMode`).
  - Em `HistoryScreen.kt`: adicionar `Elo` no seletor de ordenação do leaderboard consumindo `repo.arenaLeaderboard`.

---

### Task 5.2: Suporte a Presets de Bancada no Android (Disparo no 5G em 2 toques)

**Files:**
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/data/model/Models.kt` (`PresetInfo`, `QuickRunPresetRequest`, `PresetsResponse`)
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/data/transport/CrucibleApi.kt` (`listPresets`, `createPreset`, `deletePreset`, `quickRunPreset`)
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/data/CrucibleRepository.kt` (`presets: StateFlow<List<PresetInfo>>`, hidratado em `refreshAll()` e atualizado no SSE `presets`)
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/ui/screens/NewBenchmarkScreen.kt` (faixa horizontal de Presets no topo + botão `Salvar como preset`)
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/ui/screens/RunsScreen.kt` (faixa/bottom-sheet **"Disparo rápido"** em 2 toques)

- [x] **Step 1: Conectar API e estado de Presets no Android**
  - Adicionar `PresetInfo(id, name, description, instances, settings, rules, tags, isDefault, usageCount, lastUsedAt)` e `QuickRunPresetRequest(promptId, prompt, promptIds, name, followUps, tags)`.
  - Carregar `GET /api/presets` em paralelo dentro de `CrucibleRepository.refreshAll()` e reagir ao evento SSE `type == "presets"`.

- [x] **Step 2: Implementar fluxo de 2 toques no 5G (`RunsScreen.kt` + `NewBenchmarkScreen.kt`)**
  - **Atalho 2 toques na tela principal (`RunsScreen.kt`)**:
    - Seção compacta `"Bancadas rápidas"` (ou bottom-sheet `ModalBottomSheet` ao tocar em um preset):
      - **Toque 1**: toca no card/chip da bancada salva (ex.: `"Opus + Neon + Codex"` — mostra ícones dos harnesses + contagem de modelos).
      - **Toque 2**: bottom-sheet abre focado na escolha rápida de prompt (últimos prompts usados, busca na biblioteca ou campo rápido de prompt livre + estimativa inline) com botão `MetallicPillButton("Disparar")` -> chama `POST /api/presets/:id/quick-run` (uma única requisição E2E sobre o Relay!) -> fecha sheet e navega direto para `run/{id}`!
  - **Na `NewBenchmarkScreen.kt`**:
    - Carrossel horizontal de presets no topo: tocar aplica todas as instâncias, padronização e regras no formulário (com opção de ajustar antes de rodar).
    - Botão de texto `Salvar bancada` no cabeçalho da seção Instâncias para salvar novas bancadas diretamente do celular!

---

### Task 5.3: Diff de código entre instâncias (Backend compartilhado + Tela Android)

**Files:**
- Create: `lib/diff.js` (extrair `myersDiff`, `TEXT_EXT`, `DIFF_MAX_BYTES` e cálculo de manifesto/hunks de `public/app.js:3256-3335` para módulo compartilhado zero-deps)
- Modify: `server.js` (expor `GET /api/runs/:id/diff?a=<instA>&b=<instB>&file=<optional>&onlyChanged=1` usando `lib/diff.js`, respeitando `CR-03` e `workspacePurged`)
- Modify: `lib/remote.js` (liberar `GET /api/runs/:id/diff` em `isRemoteRouteAllowed`)
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/data/model/Models.kt` (`DiffFileSummary`, `DiffManifestResponse`, `DiffLine`, `DiffHunk`, `DiffFileResponse`)
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/data/transport/CrucibleApi.kt`, `data/CrucibleRepository.kt`
- Create: `mobile/android/app/src/main/java/com/killanovx/crucible/ui/screens/DiffScreen.kt`
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/ui/screens/RunDetailScreen.kt`, `ui/CrucibleNavHost.kt`

> **Por que calcular o diff no backend (`lib/diff.js`)?** No 5G via Relay E2E, evitar baixar dezenas de arquivos inteiros das duas instâncias reduz o tráfego em ~90%: primeiro vem um manifesto JSON de poucos KB, e o app só busca os hunks do arquivo que o usuário abrir!

- [x] **Step 1: Extrair `lib/diff.js` e criar rota `GET /api/runs/:id/diff` (`server.js` + `lib/remote.js`)**
  - `lib/diff.js`:
    - `diffRunInstances(dirA, dirB, { file?, fixturesSet?, contextLines = 3 })`:
      - Sem `file`: lista arquivos das duas pastas (ignorando `RULE_FILES`, `.git`, `node_modules`, `.crucible-mcp.json`), compara por tamanho/hash rápido primeiro, computa `+added` / `-removed` para arquivos texto até `300 KB`, marca `binary` / `too_large` / `only_a` / `only_b` / `same` / `changed`, retorna `{ files: [...], summary: { changed, onlyA, onlyB, same, totalAdded, totalRemoved } }`.
      - Com `file`: valida `file` contra `CR-03` (sem `..`, `realpath` dentro de `dirA`/`dirB`), roda `myersDiff` e retorna hunks unificados estruturados `{ path, status, added, removed, hunks: [{ startA, startB, lines: [{ type: 'ctx'|'add'|'del', lnA, lnB, text }] }] }`.
  - Adicionar `GET /api/runs/:id/diff` em `server.js` (`409` se `workspacePurged`, `400` se `a === b` ou instância inexistente) e liberar em `lib/remote.js:isRemoteRouteAllowed`.

- [x] **Step 2: Construir `DiffScreen.kt` no Android**
  - Rota `diff/{runId}?blind={true|false}` em `CrucibleNavHost.kt`, aberta pelo botão `Diff` no `FloatingActionDock` do `RunDetailScreen.kt` (desabilitado se `workspacePurged` ou `blindMode && uiPrefs.blindHideInspect`!).
  - Topo: dois `DnaDropdown` lado a lado (`Instância A` vs `Instância B`, mostrando `Modelo A`/`B` no modo cego; ou toggle `vs. Base Git` se for benchmark de repo Git da Task 4.1!) + switch `Só alterados`.
  - Lista de arquivos com resumo `changed`, `+N −M` (em `GeistMonoFontFamily`, `--success`/`--danger`).
  - Ao tocar num arquivo: carrega `GET /api/runs/:id/diff?a=...&b=...&file=...` e renderiza visualizador unificado com scroll horizontal e vertical suave, números de linha `lnA`/`lnB` tabulares, prefixo `+`/`-` e fundo sutil (12% alpha) em linhas adicionadas/removidas.

---

### Task 5.4: Exportar / Compartilhar Card Visual PNG, Markdown e Gestão de Shares no Android

**Files:**
- Modify: `mobile/android/app/src/main/res/xml/file_paths.xml` (adicionar `<cache-path name="reports" path="reports/" />`)
- Create: `mobile/android/app/src/main/java/com/killanovx/crucible/util/ReportCardRenderer.kt` (renderizador nativo `Bitmap` + `Canvas` usando `R.font.sora_*`, `R.font.geist_mono_*` e `R.drawable.ic_provider_*`)
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/data/transport/CrucibleApi.kt`, `data/CrucibleRepository.kt` (`fetchReportMarkdown`, `getShareVotes`, `revokeShare`)
- Modify: `mobile/android/app/src/main/java/com/killanovx/crucible/ui/screens/RunDetailScreen.kt` (evoluir `showShareDialog` com 3 modos: `Card imagem` | `Link Cloudflare` | `Markdown`, além da lista de links já publicados com votos e revogação)
- Create: `mobile/android/app/src/test/java/com/killanovx/crucible/ReportCardLayoutTest.kt`
- Create: `scripts/tests/ft30-remote-paridade.js`

- [x] **Step 1: Implementar `ReportCardRenderer.kt` (Canvas nativo sem dependências)**
  - Suportar `CardAspect.LANDSCAPE` (`1200×675`), `CardAspect.PORTRAIT` (`1080×1350`) e temas `DARK` / `LIGHT` usando as mesmas cores exatas de `DarkCrucibleColors` / `LightCrucibleColors`.
  - Carregar fontes via `ResourcesCompat.getFont(context, R.font.sora_semibold / sora_regular / geist_mono_medium)` e drawables dos harnesses (`ic_provider_*`, tintados com `colors.text`, omitidos quando `blind == true`).
  - Desenhar: marca Par + `Crucible`, título truncado com segurança (`TextUtils.ellipsize`), snippet do prompt, linhas comparativas (modelo/letra cega, testes `passed/total`, nota `fmtScore`, tempo `fmtDur`, custo `fmtUsd` oculto se cego, barra horizontal monocromática), rodapé com data e legenda de custo estimado `~`.
  - Gravar PNG em `File(context.cacheDir, "reports/crucible-${safeId}.png")` (limpando arquivos com > 24h) e retornar `Uri` via `FileProvider.getUriForFile`.
  - Implementar também `saveCardToGallery(context, bitmap, filename)` via `MediaStore.Images.Media` (`RELATIVE_PATH = Pictures/Crucible`, compatível com API 29+ e fallback API 26–28).

- [x] **Step 2: Evoluir `showShareDialog` em `RunDetailScreen.kt`**
  - Adicionar `DnaSegmentedControl` no topo do modal de Compartilhar:
    1. **`Card imagem`**: preview `Image(bitmap.asImageBitmap())` atualizado ao vivo ao alternar `Escuro`/`Claro`, `16:9`/`4:5`, `Cego`/`Identificado`; botões `Compartilhar` (`Intent.ACTION_SEND` `image/png` + `FLAG_GRANT_READ_URI_PERMISSION`) e `Salvar na galeria`.
    2. **`Link Cloudflare`**: mantém criação atual (`blind`, `voting`) + lista os `run.shares` já existentes com status (ativo/expirado/revogado), `Copiar link`, `Ver votos` (`GET /api/runs/:id/shares/:sid/votes`, desmascarando letras com `share.mapping`) e `Revogar` (2 toques -> `POST /api/runs/:id/shares/:sid/revoke`).
    3. **`Markdown`**: busca `GET /api/runs/:id/report?format=md&blind=...`, exibe preview condensado, `Copiar Markdown` e `Compartilhar texto`.

- [x] **Step 3: Criar testes finais de paridade remota e Android (`ft30-remote-paridade.js` + JUnit)**
  - `scripts/tests/ft30-remote-paridade.js`: sobe `createServer` + `createRelayServer` (padrão `ft18-remote-relay.js`), pareia dispositivo virtual E2E e valida ponta a ponta sobre o Relay cifrado:
    - `PATCH /api/settings` com `mm.prefs.quotaDisplayMode: 'used'` (aceito) vs `'invalido'` (filtrado);
    - `GET /api/search`, `POST /api/runs/:id/tags`;
    - `POST /api/presets/:id/quick-run`;
    - `GET /api/runs/:id/diff` (manifesto + hunks) e bloqueio de path traversal `../`;
    - `GET /api/runs/:id/report?format=md&blind=1`;
    - `POST /api/runs/:id/arena/vote` + `GET /api/arena/leaderboard`;
    - `GET /api/schedules` + `POST /api/schedules`;
    - Bloqueio estrito (`403`) em `/api/git/inspect`, `/api/runs/:id/:instId/git-apply`, `/api/custom-prompts/:id/test-verifier` e `repoPath` arbitrário via remoto.
  - Android JUnit: atualizar `ApiDeserializationTest.kt`, `FormattersTest.kt` e criar `ReportCardLayoutTest.kt`.
  - Run:
    ```bash
    node scripts/tests/run-all.js ft18 ft30
    cd mobile/android && ./gradlew testDebugUnitTest assembleDebug --no-daemon
    ```
  - Expected: 100% dos testes Node e Android passando e APK debug compilado sem erros.

---

## 5. Gate Final de Qualidade, Regressão e Auditoria Visual

- [x] **Step 1: Rodar toda a suíte core + segurança + navegador do Crucible**
  ```bash
  node scripts/tests/run-all.js --sem-navegador
  node scripts/tests/run-all.js qa01 qa02 ft03 ft09b ft10 ft17
  ```
  Expected: `RESULTADO: tudo passou` com zero regressões em `cr01..cr06`, `ft01..ft30` e `qa01..qa02`.

- [x] **Step 2: Auditar conformidade com DNA Monocromo e acessibilidade**
  - Verificar ambos os temas (`dark` e `light`) nas novas telas/modais (`#promptsView`, `#abModal`, `#reportModal`, `#scheduleModal`, Arena no `#runView`, filtros da sidebar) com `MM_SHOTS` capturando screenshots.
  - Confirmar ausência de: `<select>` sem `enhanceSelect`, `<input type="datetime-local">` nativo, seta `→`, caixa alta em rótulos, emojis, pontos de exclamação, gradientes e strings com ponto decimal em vez de vírgula.

- [x] **Step 3: Validar build Desktop e Android**
  ```bash
  cd mobile/android && ./gradlew testDebugUnitTest assembleDebug --no-daemon
  ```
  - Conferir `git status` e aguardar autorização explícita do usuário antes de qualquer commit/push na `main`.

---

## 6. Matriz de Riscos Técnicos e Mitigações

| Risco | Impacto | Mitigação planejada |
|---|---|---|
| Restauro de backup SQLite antigo (`v1`/`v2`) após migrações `v3..v6` | Erro ao restaurar backups de usuários | Manter `REQUIRED_TABLES` com as 9 tabelas base de `v1` em `lib/db.js`; `openDb()` executa automaticamente migrações pendentes após a restauração. |
| Verificador customizado vazar credenciais ou travar processo | Segurança (`CR-05`) / zumbis (`CR-06`) | Compilar sempre sobre `prompts/_lib/kit.js` e rodar dentro de `runVerify()` com `verifyEnv()`, timeout rígido e `killTree`. |
| Worktrees órfãos corrompendo `.git/worktrees/` do usuário | Sujeira no repo real | Sempre usar `git worktree remove --force` + `git worktree prune` em purge/delete/rerun/erro, mais ação de limpeza de órfãos nas Configurações. |
| Dispositivo móvel (Relay) tentar ler disco do PC via Git ou test-verifier | Escalação de acesso remoto | Bloquear `/api/git/inspect`, `git-apply`, `test-verifier` e `repoPath` cru em `lib/remote.js`; Android só referencia `repoId` previamente autorizado no Desktop. |
| Cor incorreta nas bolhas de cota no modo `% usada` | Confusão visual (pintar 10% usado de vermelho) | `quotaColor` / `quotaRemainingColor` recebem sempre `remFrac` (saúde), enquanto arco/barra e texto usam `displayFrac`. |
| Estouro do limite de 900k chars no frame WebSocket do Cloudflare Relay | Falha ao abrir diffs grandes no 5G | `GET /api/runs/:id/diff` separa manifesto leve de hunks por arquivo (cap `300 KB` por arquivo) e usa chunking existente (`192 KiB`) em `lib/remote.js`. |
| Agendamento noturno falhar porque o PC suspendeu ou acordar surpresa no dia seguinte | Jobs perdidos ou gasto inesperado | Integrar `powerSaveBlocker` no Desktop enquanto houver fila agendada + `missed_policy = 'pause'` como padrão seguro. |
