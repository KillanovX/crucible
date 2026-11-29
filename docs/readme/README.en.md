<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../media/logo-white.svg" />
    <source media="(prefers-color-scheme: light)" srcset="../media/logo-dark.svg" />
    <img src="../media/logo-white.svg" alt="Crucible" width="371" />
  </picture>
  <p>
    <a href="https://github.com/KillanovX/crucible/releases/latest"><img src="https://img.shields.io/github/v/release/KillanovX/crucible?style=flat-square&label=Windows%20App&color=52525b&labelColor=27272a" alt="Windows App Release" /></a>
    <img src="https://img.shields.io/badge/storage-local%20SQLite-52525b?style=flat-square&labelColor=27272a" alt="Local SQLite" />
    <img src="https://img.shields.io/badge/node-22%2B-52525b?style=flat-square&labelColor=27272a" alt="Node 22+" />
    <img src="https://img.shields.io/badge/prompts-15-52525b?style=flat-square&labelColor=27272a" alt="15 prompts" />
  </p>
  <p><sub>
    <a href="../../README.md" lang="pt-BR">Português</a> · <strong lang="en">English</strong> · <a href="README.es.md" lang="es">Español</a>
  </sub></p>
  <h2>Same prompt, many models, side by side.</h2>
  <p>Local Windows desktop app and Web/CLI runner to benchmark Claude Code, Antigravity (<code>agy</code>), Codex CLI, OpenCode, and any CLI agent — with guided onboarding, local SQLite storage, folders, live previews, tool timelines, tokens, cost, and continuous quota tracking.</p>
  <h3><a href="#get-started"><ins>Download / Get started</ins></a> &nbsp;·&nbsp; <a href="#features"><ins>Features</ins></a> &nbsp;·&nbsp; <a href="#desktop-app--persistence"><ins>Desktop App</ins></a> &nbsp;·&nbsp; <a href="#supported-agents"><ins>Agents</ins></a> &nbsp;·&nbsp; <a href="#sharing-results"><ins>Share →</ins></a></h3>
</div>

<p align="center">
  <img src="../media/overview.png" alt="Side-by-side comparison of three instances in Crucible with harness icons, sidebar folders, live previews, metrics, quota rings and floating dock" width="960" /><br />
  <sub>Three instances, the same prompt · sidebar folders, harness icons, quota rings &amp; default dark theme</sub>
</p>

## Features

<table>
<tr>
<td width="50%" valign="middle">

### Guided welcome &amp; onboarding

On first launch, Crucible greets you in dark mode with **ChromeArcs WebGL** and a 3-step wizard: auto-detects installed CLIs in your `PATH`, shows your local SQLite data folder (with legacy import), and sets up your first benchmark without spending quota.

</td>
<td width="50%">
  <img src="../media/feature-onboarding.gif" alt="Crucible onboarding with ChromeArcs WebGL backdrop and 3-step wizard for CLI detection, SQLite storage and starter benchmark" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Tabbed builder &amp; metallic CTA

Redesigned form split into three tabs (**Prompt &amp; instances**, **Standardization**, and **Neutrality**), inline harness icons, a 15-prompt verified library, up to 5 follow-up turns, suite creation, and a WebGL2 metallic **Run benchmark** CTA.

</td>
<td width="50%">
  <img src="../media/feature-builder.gif" alt="Redesigned New Benchmark screen with tabs, harness icons, follow-up turns and suite builder" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Live runs, folders &amp; continuous quota

Running cards render the **GlyphBackground WebGL** animation while models execute, sidebar folders organize runs and suites (drag-and-drop or collapse with live `Running` indicator), and background quota rings expose detailed usage on hover.

</td>
<td width="50%">
  <img src="../media/feature-live-run.gif" alt="Live benchmark run with WebGL GlyphBackground on active cards, sidebar folders and continuous quota popover" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Compare side by side

Switch cleanly between live preview cards, a sortable metrics table, and a side-by-side breakdown with prompt and run config — plus a floating dock that lets you purge heavy workspace files while keeping all metrics.

</td>
<td width="50%">
  <img src="../media/feature-compare.gif" alt="Switching between card previews, sortable metrics table, and side-by-side comparison" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Blind evaluation

One click turns instances into shuffled **Model A / B / C** labels, hiding harness icons, provider names, models, and metrics across cards, table, comparison, and code diff until you reveal them.

</td>
<td width="50%">
  <img src="../media/feature-blind.gif" alt="Toggling blind evaluation mode to shuffle cards into Model A, B and C hiding icons and names" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Responsive preview &amp; checklist

Inspect rendered output across **Desktop**, **Tablet**, and **Mobile** viewports inside the app, switch output types (page, test report, table, JSON, image, video), and score each hidden checklist criterion next to the live preview.

</td>
<td width="50%">
  <img src="../media/feature-preview.gif" alt="Responsive Desktop/Tablet/Mobile preview and split-view checklist grading modal" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Tool timeline &amp; code diff

Inspect every tool call by category and duration, model thinking vs. tool execution time, time to first file written, and a file-by-file diff between any two instances.

</td>
<td width="50%">
  <img src="../media/feature-timeline-diff.gif" alt="Tool timeline breakdown and file-by-file code diff modal with harness icons" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Consolidated suite scoreboard

Run multiple prompts across the same configurations and review a unified leaderboard ranked by test pass rate, checklist, score, total cost, and duration alongside a per-prompt matrix.

</td>
<td width="50%">
  <img src="../media/feature-suite.png" alt="Suite view with consolidated configuration leaderboard and per-prompt matrix" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### History, ranking &amp; Pareto frontier

Analyze runs across tools, prompts, types, and time ranges with an aggregated ranking table and a cost × quality scatter plot highlighting the Pareto frontier.

</td>
<td width="50%">
  <img src="../media/feature-history.png" alt="History view showing cost vs quality chart with Pareto frontier tooltip and ranking" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Desktop app, SQLite, backup &amp; auto-update

Configure Dark/Light/System themes, preview performance switches, automatic 24h model pricing sync, local **SQLite** disk management (change folder, `.db`/`.zip` backup, restore, legacy import), and continuous **auto-updates** with an active-run safety lock.

</td>
<td width="50%">
  <img src="../media/feature-desktop-settings.gif" alt="Crucible Desktop Settings showing themes, preview performance, SQLite storage management, auto-updates and sidebar update banner" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Share via link or offline ZIP

Publish a blind or identified package to your own Cloudflare Pages account (API token encrypted with Windows DPAPI) with expiry, instant revocation, and viewer voting — or export a self-contained offline ZIP.

</td>
<td width="50%">
  <img src="../media/feature-share.png" alt="Share modal with blind package, Cloudflare link expiry, voting and generated packages" width="100%" />
</td>
</tr>
</table>

**Also in the box:**

- **Pre-run estimates**: estimates cost from past runs and how much of Claude's 5-hour quota window a run will consume.
- **Disk cleanup without losing history**: purge heavy workspace/log files from the dock while preserving 100% of metrics, costs, notes, and Pareto data.
- **Repetitions &amp; resume**: "Run again" creates a new repetition while keeping history; interrupted instances can be resumed in one click.
- **Neutral by design**: identical rules (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`), permissions, timeout, sandboxed preview origin (**CR-01**), and context leak checks on Claude.

---

## Supported Agents

Works with **any CLI agent** configured in [`providers.json`](../../providers.json).

<p>
  <a href="#modes"><kbd><img src="../media/icons/claude.svg" alt="Claude Code" width="16" valign="middle" /> Claude Code</kbd></a> &nbsp;
  <a href="#modes"><kbd><img src="../media/icons/antigravity.svg" alt="Antigravity (agy)" width="16" valign="middle" /> Antigravity (agy)</kbd></a> &nbsp;
  <a href="#modes"><kbd><img src="../media/icons/codex.svg" alt="Codex CLI" width="16" valign="middle" /> Codex CLI</kbd></a> &nbsp;
  <a href="../providers.md"><kbd><img src="../media/icons/opencode.svg" alt="OpenCode" width="16" valign="middle" /> OpenCode</kbd></a> &nbsp;
  <a href="../providers.md"><kbd>+ any CLI via providers.json</kbd></a>
</p>

> <sub>See [docs/providers.md](../providers.md) (Portuguese) to add or customize tools.</sub>

---

## Get started

Prerequisite: have the agent CLIs you want to benchmark already installed and signed in (`claude`, `agy`, `codex`, `opencode`). No API keys need to be pasted into Crucible.

### Option 1 · Windows Desktop App (recommended)

Download the latest NSIS installer (`Crucible-Setup-*.exe`) from **[GitHub Releases](https://github.com/KillanovX/crucible/releases/latest)**.

- Continuous auto-updates built from `main`, with an active-benchmark safety lock.
- Automatic Windows `PATH` resolution even when launched from the Start Menu.
- Persistent **SQLite** database in `%LOCALAPPDATA%\Crucible`, preserved across updates.
- Minimizes to the System Tray during active runs and sends native Windows notifications on completion.

### Option 2 · Run from source (Desktop dev or Web/CLI)

Requires **[Node 22+](https://nodejs.org)** (uses built-in `node:sqlite`).

```sh
git clone https://github.com/KillanovX/crucible.git
cd crucible
```

- **Desktop mode (Electron dev):**
  ```sh
  npm install
  npm run dev
  ```
- **Web / CLI mode (zero external runtime dependencies):**
  ```sh
  node server.js
  ```
  On Windows you can also double-click `start.cmd` (or run `npm run web`). Open `http://localhost:4317`, complete the onboarding wizard or jump straight into **New benchmark**.

> [!WARNING]
> Claude Code benchmarks spend the same 5-hour quota as your subscription. Do not shut down the server while a benchmark is running: active instances are interrupted and marked for resume in SQLite.

---

## Desktop App &amp; Persistence

- **Local SQLite (`crucible.db`, WAL mode)**: stores runs, instances, metrics, costs, notes, suites, folders, shares, quota history, pricing cache, and UI preferences in `%LOCALAPPDATA%\Crucible` (configurable in **Settings → Storage &amp; data**).
- **Workspace cleanup**: purge large generated files and logs from the run dock while keeping full metrics, costs, notes, and Pareto history.
- **Backup, restore &amp; legacy migration**: export consistent `.db` (`VACUUM INTO`) or full `.zip` backups, restore safely with automatic pre-restore snapshots, or run a read-only idempotent import from legacy `runs/`/`suites/`/`data/` folders.
- **System Tray, notifications &amp; DPAPI**: active runs keep executing in the tray when the window is closed; Cloudflare API tokens are encrypted at rest via Windows DPAPI (`safeStorage`).
- **Auto-updates**: checks GitHub Releases automatically, surfaces an unobtrusive sidebar banner, and supports "Install when finished" if a benchmark is running.

---

## Modes

| Mode | Claude Code | agy / Codex |
|---|---|---|
| Model only | `--setting-sources project --strict-mcp-config --disable-slash-commands` | partial (no flags to disable global context) |
| With skills | same, plus chosen skills copied to `.claude/skills` | copied to `.agents/skills` |
| Free | your normal environment | your normal environment |

Only on Claude can the app **verify** what was loaded (plugins, skills, MCP).

---

## Sharing results

- **Link** (Cloudflare Pages): view-only page, 1 to 90 days or no expiry, instant revocation, and optional viewer voting backed by Cloudflare KV.
- **Zip**: opens offline, no expiry or revocation.

Link setup (once): create an API token with **Account → Cloudflare Pages: Edit** and **Workers KV Storage: Edit**, then connect it in **Settings → Public links on Cloudflare** (or run `node cloudflare-publish.js token <token>`, `account <id>`, and `setup`).

---

## More

Full details (data layout, prompt format, `providers.json`, pricing sync, test suite, troubleshooting) are in the [Portuguese README](../../README.md). Contributions are welcome — see [CLAUDE.md](../../CLAUDE.md) and [design/DNA.md](../../design/DNA.md).
