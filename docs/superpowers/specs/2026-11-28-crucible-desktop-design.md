# Especificação de Design — Crucible Desktop & Armazenamento Persistente

- **Data:** 2026-11-28
- **Projeto:** Crucible (`KillanovX/crucible`)
- **Alvo inicial:** Windows (uso pessoal imediato, arquitetura pronta para distribuição `.exe` NSIS e futura expansão para macOS/Linux)
- **Status:** Planejado (aguardando revisão final antes da implementação na branch `feat/desktop-app`)

---

## 1. Objetivos e Escopo

Transformar o Crucible (hoje um servidor Node local aberto via navegador em `localhost:4317`) em um **aplicativo desktop nativo no Windows** com:

1. **Armazenamento persistente fora da pasta de instalação** (`%LOCALAPPDATA%\Crucible` por padrão, configurável pelo usuário), baseado em **SQLite** para todos os dados estruturados (benchmarks, instâncias, custos, tokens, notas, cotas, suítes, pastas, compartilhamentos e preferências de interface) + pastas dedicadas no disco para workspaces gerados e logs brutos.
2. **Controle de disco sem perder histórico**: ação dedicada para limpar arquivos pesados de workspace mantendo 100% das métricas, custos, tokens, notas e presença no Histórico/Pareto.
3. **Backup, restauração, troca de pasta de dados e importação manual da pasta legada** (`runs/`, `suites/`, `data/`), começando limpo no app desktop.
4. **Experiência desktop nativa**: titlebar integrada ao tema (`titleBarOverlay`), System Tray com execução contínua em segundo plano, notificações nativas ao concluir benchmarks e segredos protegidos via DPAPI (`safeStorage`).
5. **Auto-update contínuo a cada commit na `main`**: build automatizado no GitHub Actions gerando instalador NSIS + `.blockmap` + `latest.yml`, verificado automaticamente pelo app via `electron-updater` (com suporte a repositório público ou privado e bloqueio de reinício durante benchmarks ativos).
6. **Preservação integral do modo web/CLI e da suíte de testes**: `node server.js` e `node scripts/tests/run-all.js` continuam funcionando sem depender do Electron.

### Fora de escopo (v1)
- Sincronização em nuvem multi-máquina em tempo real (a troca de pasta de dados + backup/restore atende portabilidade sem introduzir conflitos distribuídos).
- Assinatura de código EV/OV paga (o instalador funciona para uso pessoal com `verifyUpdateCodeSignature: false`; assinatura fica preparada para quando houver distribuição pública ampla).
- Builds automáticos para macOS/Linux no CI (arquitetura compatível, workflow inicial focado em `windows-latest`).

---

## 2. Arquitetura Geral

```mermaid
flowchart LR
    subgraph Electron["Processo Principal Electron (desktop/main.js)"]
        Boot["bootstrap.json\n(userData -> dataDir)"]
        PathEnv["path-env.js\n(PATH CLIs Windows)"]
        Tray["System Tray +\nNotificações Nativas"]
        Updater["updater.js\n(electron-updater)"]
        Secrets["safeStorage (DPAPI)\nToken Cloudflare"]
        Backend["server.js\ncreateServer(opts)"]
    end

    subgraph Storage["Persistência (<dataDir>)"]
        DB["crucible.db\n(SQLite WAL)"]
        FS["workspaces/ | logs/\nverify/ | shares/ | backups/"]
    end

    subgraph Renderer["BrowserWindow (sandboxed)"]
        UI["public/ (HTML/CSS/JS + WebGL2)\nhttp://127.0.0.1:<port>"]
        Preload["desktop/preload.js\nwindow.crucibleDesktop"]
        Preview["iframe preview isolado (CR-01)\nhttp://127.0.0.1:<previewPort>"]
    end

    Boot --> Backend
    PathEnv --> Backend
    Secrets --> Backend
    Secrets --> Updater
    Backend --> DB
    Backend --> FS
    Backend <-->|HTTP + WebSocket| UI
    Backend -->|Preview isolado| Preview
    Backend -->|Eventos run/suite| Tray
    Preload <-->|IPC restrito| Electron
```

### Decisões Arquiteturais Chave

1. **Electron + Backend Node Desacoplado (`createServer`)**:
   - Reaproveita 100% de `server.js`, `lib/`, `prompts/*/verify.js` e `cloudflare-publish.js` sem reescrita em Rust/sidecar.
   - `server.js` passa a exportar `createServer({ rootDir, dataDir, port, previewPort, isDesktop, secretStore, onEvent })`.
   - No modo Desktop, `port: 0` e `previewPort: 0` (ou tentativa em `4317`/`4318` com fallback automático para porta livre em `127.0.0.1`) eliminam conflitos de porta. Como as preferências saem do `localStorage` e vão para o SQLite, a origem/porta não afeta persistência.
   - A barreira **CR-01** permanece intacta: `BrowserWindow` usa `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`; previews de código gerado por LLMs continuam servidos em uma segunda porta isolada (`previewServer`), sem qualquer acesso a `window.crucibleDesktop` ou IPC.
2. **Driver SQLite com Abstração Fina (`lib/db.js`)**:
   - O Node 24 do sistema já possui `node:sqlite` (`DatabaseSync`).
   - Na Fase 0 (smoke test do Electron instalado), valida-se se o binário do Electron escolhido expõe `require('node:sqlite')` no processo `main`.
   - Se sim: **zero dependências nativas C++** (`node:sqlite` direto). Se não: fallback pré-definido para `better-sqlite3` (prebuild Windows x64) atrás da mesma interface `lib/db.js`, sem alterar nenhuma query ou serviço.
3. **Empacotamento de Recursos Externos (`extraResources`)**:
   - `prompts/`, `providers.json`, `pricing.json`, `rules.default.md` e `share-viewer/` são empacotados fora do `.asar` (`process.resourcesPath`) para que processos filhos (`claude`, `agy`, `codex`, `opencode` e `node verify.js`) leiam fixtures e verificadores diretamente no sistema de arquivos real.
4. **Resolução de `PATH` no Windows (`desktop/path-env.js`)**:
   - Ao abrir pelo Menu Iniciar/atalho, o Electron pode herdar um `PATH` incompleto. No boot, o app mescla `HKCU\Environment` / `HKLM\...\Environment` e diretórios conhecidos (`%USERPROFILE%\.local\bin`, `%LOCALAPPDATA%\agy\bin`, `%LOCALAPPDATA%\Programs\OpenAI\Codex\bin`, `%APPDATA%\npm`) sem sobrescrever entradas já presentes.

---

## 3. Modelo de Dados Persistente (SQLite + Disco)

### 3.1 Estrutura de Pastas

- **Configuração de bootstrap fixa em `app.getPath('userData')`** (`%LOCALAPPDATA%\Crucible\bootstrap.json`):
  ```json
  { "dataDir": "C:\\Users\\<user>\\AppData\\Local\\Crucible" }
  ```
- **Diretório ativo de dados (`<dataDir>`)**:
  ```text
  <dataDir>/
    crucible.db               # Banco SQLite único (WAL mode)
    crucible.db-wal / -shm    # Arquivos temporários do WAL
    workspaces/<runId>/<instId>/   # Código/mídia produzidos pelos CLIs
    logs/<runId>/<instId>.log      # Log legível
    logs/<runId>/<instId>.raw.log  # Stream bruto do CLI
    logs/<runId>/<instId>.timeline.jsonl
    verify/<runId>/           # Cópia congelada do verificador do benchmark
    shares/                   # Pacotes ZIP/HTML gerados pelo Compartilhar
    backups/                  # Snapshots automáticos pré-restauração
    secrets.enc               # Segredos encriptados via DPAPI (Desktop) ou cloudflare.json (Web)
  ```

### 3.2 Schema SQLite (`PRAGMA user_version = 1`)

Configurações obrigatórias na abertura (`lib/db.js`):
- `PRAGMA journal_mode = WAL;`
- `PRAGMA synchronous = NORMAL;`
- `PRAGMA foreign_keys = ON;`
- `PRAGMA busy_timeout = 5000;`

```sql
CREATE TABLE app_settings (
  key         TEXT PRIMARY KEY,
  value_json  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE suites (
  id                      TEXT PRIMARY KEY,
  name                    TEXT NOT NULL,
  prompt_ids_json         TEXT NOT NULL,
  rules                   TEXT NOT NULL DEFAULT '',
  settings_json           TEXT NOT NULL,
  instances_template_json TEXT NOT NULL,
  status                  TEXT NOT NULL DEFAULT 'running',
  created_at              TEXT NOT NULL,
  finished_at             TEXT
);

CREATE TABLE runs (
  id                TEXT PRIMARY KEY,
  suite_id          TEXT REFERENCES suites(id) ON DELETE SET NULL,
  name              TEXT,
  prompt            TEXT NOT NULL,
  prompt_id         TEXT,
  prompt_ref_json   TEXT,
  follow_ups_json   TEXT NOT NULL DEFAULT '[]',
  rules             TEXT NOT NULL DEFAULT '',
  settings_json     TEXT NOT NULL,
  quota_json        TEXT NOT NULL DEFAULT '{}',
  agy_quota_json    TEXT,
  probe_json        TEXT,
  held              INTEGER NOT NULL DEFAULT 0,
  workspace_purged  INTEGER NOT NULL DEFAULT 0,
  workspace_bytes   INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL,
  finished_at       TEXT
);
CREATE INDEX idx_runs_created_at ON runs(created_at DESC);
CREATE INDEX idx_runs_suite_id   ON runs(suite_id);

CREATE TABLE instances (
  run_id             TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  id                 TEXT NOT NULL,
  position           INTEGER NOT NULL,
  grp                TEXT NOT NULL,
  rep                INTEGER NOT NULL DEFAULT 1,
  rep_total          INTEGER NOT NULL DEFAULT 1,
  provider           TEXT NOT NULL,
  provider_label     TEXT NOT NULL,
  model              TEXT NOT NULL,
  model_label        TEXT NOT NULL,
  effort             TEXT NOT NULL DEFAULT '',
  mode               TEXT NOT NULL DEFAULT 'pure',
  billing            TEXT,
  isolation          TEXT,
  isolation_verified INTEGER NOT NULL DEFAULT 0,
  status             TEXT NOT NULL,
  score              REAL,
  notes              TEXT NOT NULL DEFAULT '',
  duration_ms        INTEGER,
  api_duration_ms    INTEGER,
  turns              INTEGER,
  tokens_in          INTEGER NOT NULL DEFAULT 0,
  tokens_out         INTEGER NOT NULL DEFAULT 0,
  cache_read         INTEGER NOT NULL DEFAULT 0,
  cache_write_5m     INTEGER NOT NULL DEFAULT 0,
  cache_write_1h     INTEGER NOT NULL DEFAULT 0,
  thinking_tokens    INTEGER NOT NULL DEFAULT 0,
  cost_usd           REAL,
  cost_estimate      REAL,
  started_at         TEXT,
  finished_at        TEXT,
  extra_json         TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY (run_id, id)
);
CREATE INDEX idx_instances_provider_model ON instances(provider, model);
CREATE INDEX idx_instances_status         ON instances(status);

CREATE TABLE folders (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  position    INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL
);

CREATE TABLE folder_items (
  folder_id   TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
  item_type   TEXT NOT NULL CHECK(item_type IN ('run', 'suite')),
  item_id     TEXT NOT NULL,
  added_at    TEXT NOT NULL,
  PRIMARY KEY (item_type, item_id)
);
CREATE INDEX idx_folder_items_folder ON folder_items(folder_id);

CREATE TABLE shares (
  id          TEXT PRIMARY KEY,
  run_id      TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  blind       INTEGER NOT NULL DEFAULT 0,
  voting      INTEGER NOT NULL DEFAULT 0,
  url         TEXT,
  folder      TEXT,
  file        TEXT,
  expires_at  TEXT,
  revoked_at  TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_shares_run_id ON shares(run_id);

CREATE TABLE quota_log (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  provider     TEXT NOT NULL,
  captured_at  TEXT NOT NULL,
  source       TEXT NOT NULL DEFAULT 'auto',
  run_id       TEXT,
  instance_id  TEXT,
  payload_json TEXT NOT NULL
);
CREATE INDEX idx_quota_log_provider_at ON quota_log(provider, captured_at DESC);

CREATE TABLE pricing_cache (
  key          TEXT PRIMARY KEY,
  synced_at    TEXT NOT NULL,
  payload_json TEXT NOT NULL
);
```

### 3.3 Preferências Migradas do `localStorage` para `app_settings`
Todas as chaves de UI passam a ser carregadas no boot em `GET /api/config` (`config.settings`) e gravadas via `PATCH /api/settings`:
- `ui.theme` (`'' | 'light' | 'dark'`)
- `ui.livePreviews`, `ui.hoverPreviews`, `ui.glyphAnim`
- `ui.lastForm` (últimas instâncias e configurações de Padronização)
- `ui.suitePick`
- `ui.foldersCollapsed` (mapa `folderId -> boolean`)
- `ui.blindByRun` (mapa `runId -> boolean`)
- `quota.config` (`{ claudeStartupProbe, staleMin, pollMin }`)
- `desktop.windowBounds` (`{ x, y, width, height, maximized }`)
- `desktop.updates` (`{ autoCheck: true, installOnIdle: false }`)

---

## 4. Limpeza de Workspace, Backup, Troca de Pasta e Migração Legada

### 4.1 Limpar Workspace Preservando Métricas e Custos
- **Endpoint**: `POST /api/runs/:id/purge-workspace`
- **Regras**:
  - Retorna `409 Conflict` se qualquer instância do benchmark estiver `queued`, `running` ou com verificação em andamento.
  - Remove `workspaces/<runId>/` e `logs/<runId>/` do disco.
  - Atualiza `runs.workspace_purged = 1, workspace_bytes = 0`.
  - Mantém intactos todos os registros em `runs`, `instances` e `shares` — o benchmark segue contabilizado em **Histórico e uso**, ranking, gráfico Pareto e total de custos/tokens.
- **UI**:
  - Ação **"Limpar arquivos"** no dock do benchmark (com confirmação inline, distinta de "Segure para excluir").
  - Quando `run.workspacePurged === true`, exibe aviso discreto no topo do benchmark ("Arquivos do workspace removidos para liberar espaço — métricas, custos e notas preservados"), oculta preview/diff/log e mantém cards de métricas, tabela, notas, CSV e "Reusar configuração".

### 4.2 Seção `Armazenamento e dados` em Configurações
- **Novos endpoints**:
  - `GET /api/storage` — retorna caminho ativo, tamanho do SQLite, tamanho dos workspaces, logs, shares, total em bytes e contagem de benchmarks (total, com workspace, só métricas).
  - `POST /api/storage/backup` — cria backup consistente via `VACUUM INTO` (`.crucible-backup.db`) ou pacote `.zip` incluindo `workspaces/` quando solicitado.
  - `POST /api/storage/restore` — bloqueia com `409` se houver benchmark rodando; valida `PRAGMA integrity_check` e tabelas obrigatórias no arquivo escolhido; grava snapshot de segurança em `<dataDir>/backups/pre-restore-<timestamp>.db`; substitui `crucible.db` e reinicializa `store` + notifica UI via WebSocket.
  - `POST /api/storage/migrate-legacy` — lê a pasta legada escolhida pelo usuário (`runs/`, `suites/`, `data/`) em modo **somente leitura** e importa tudo de forma **idempotente** (pula `id`s já existentes, copia `workspaces/`, `logs/`, `verify/`), devolvendo `{ imported: { runs, suites, folders, quotaEntries }, skipped, warnings }`.
  - IPC Desktop `crucibleDesktop.changeDataDir(targetDir)` — bloqueado durante benchmarks ativos; copia/valida todo `<dataDir>` para `targetDir`, atualiza `bootstrap.json` e reinicia o servidor interno apontando para o novo local.

---

## 5. Experiência Desktop Nativa (Windows)

- **Titlebar integrada**: `frame: true`, `titleBarStyle: 'hidden'`, `titleBarOverlay: { color, symbolColor, height: 36 }`. Uma faixa fina e discreta no topo permite arrastar a janela (`-webkit-app-region: drag`) sem deslocar o alinhamento horizontal de `Crucible`, as pills e `Rodar benchmark`. Ao trocar tema (`mm-theme`), o frontend chama `crucibleDesktop.setTitleBarTheme(theme)`.
- **Instância única**: `app.requestSingleInstanceLock()` restaura e foca a janela existente caso o usuário clique no atalho novamente.
- **System Tray + Notificações**:
  - Ao clicar no `X` da janela:
    - Se `hasActiveRuns()` for `true`: oculta a janela (`win.hide()`), atualiza tooltip/menu do tray e exibe notificação informando que o benchmark segue em segundo plano.
    - Se `hasActiveRuns()` for `false`: encerra o app limpo (fecha HTTP servers, mata sondas ativas, executa `PRAGMA wal_checkpoint(TRUNCATE)` e fecha o SQLite).
  - Quando um benchmark ou suíte termina com a janela oculta ou sem foco: dispara `Notification` nativa do Windows com resumo (ex.: `"Benchmark concluído · 3 instâncias"`); clicar na notificação reabre a janela direto na rota `#/run/<id>` ou `#/suite/<id>`.
  - Clicar em `Sair` no menu do tray durante um benchmark pede confirmação nativa (`dialog.showMessageBox`) antes de encerrar e marcar instâncias ativas como `interrupted`.

---

## 6. Auto-Update Contínuo a Cada Commit na `main`

### 6.1 Fluxo CI/CD (`.github/workflows/release-desktop.yml`)
- **Gatilho**: `push` na branch `main` (ignorando alterações exclusivas de `docs/**`, `README.md`, `CLAUDE.md`) + `workflow_dispatch`.
- **Versionamento monotônico**:
  - Lê `major.minor` do `package.json` (ex.: `0.2`) e gera `0.2.<github.run_number>` (semver estritamente crescente para cada build da `main`).
  - Grava `desktop/build-info.json` com `{ version, commitSha, shortSha, commitMessage, builtAt }`.
- **Pipeline (`windows-latest`)**:
  1. `npm ci`
  2. Validação automática (`node scripts/tests/run-all.js --sem-navegador`)
  3. Build NSIS + blockmap (`npx electron-builder --win nsis --publish always`)
  4. Publicação automática na GitHub Release (`latest.yml`, `Crucible-Setup-<version>.exe` e `.blockmap` para updates diferenciais rápidos).

### 6.2 Cliente de Atualização no App (`desktop/updater.js`)
- Usa `electron-updater` apontando para o provider `github` público (`KillanovX/crucible`), sem necessidade de token ou configuração manual.
- **Política de verificação e instalação segura**:
  - Check automático 5 s após abrir a janela + a cada 6 h em background (desligável em Configurações).
  - Botão **"Verificar agora"** em **Configurações → Atualizações** exibindo versão instalada, commit (`shortSha`), status e changelog/commit da nova versão.
  - Download em segundo plano com progresso exibido na UI.
  - **Proteção contra perda de execução**: nunca reinicia automaticamente enquanto `hasActiveRuns()` for `true`. Se o usuário pedir para instalar durante um benchmark, oferece a opção **"Instalar assim que terminar"**, disparando `quitAndInstall()` automaticamente no término da última instância ativa.

---

## 7. Riscos, Tradeoffs e Mitigações

| Risco | Impacto | Mitigação |
|---|---|---|
| Build do Electron escolhido desabilitar `node:sqlite` | Bloqueia abertura do DB | Smoke test obrigatório na Fase 0; fallback imediato para `better-sqlite3` (prebuild Windows x64) encapsulado em `lib/db.js`. |
| SmartScreen do Windows sem certificado EV pago | Aviso na 1ª execução em PCs de terceiros | Documentado; `verifyUpdateCodeSignature: false` para uso pessoal; estrutura pronta para adicionar certificado futuramente via secrets do GitHub Actions. |
| Múltiplos commits seguidos na `main` | Builds empilhados no CI | `paths-ignore` para docs/Markdown + `concurrency: { group: release-main, cancel-in-progress: true }` (cancela build anterior se chegarem 2 commits seguidos na `main`). |
| Quebra de segurança CR-01 dentro do Electron | Código gerado por LLM acessando APIs do desktop | `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, preview isolado em 2ª porta HTTP sem preload, e `setWindowOpenHandler` restrito. |
| Corrupção de `crucible.db` ao encerrar/restaurar | Perda de histórico | `WAL mode`, checkpoint no `before-quit`, backup via `VACUUM INTO`, validação `integrity_check` + snapshot automático em `backups/` antes de qualquer restore. |
