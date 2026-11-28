<div align="center">
  <img src="../media/logo-white.svg" alt="Crucible" width="371" />
  <p>
    <img src="https://img.shields.io/badge/node-18%2B-52525b?style=flat-square&labelColor=27272a" alt="Node 18+" />
    <img src="https://img.shields.io/badge/dependencies-0-52525b?style=flat-square&labelColor=27272a" alt="Zero dependencies" />
    <img src="https://img.shields.io/badge/runs-locally-52525b?style=flat-square&labelColor=27272a" alt="Runs locally" />
    <img src="https://img.shields.io/badge/prompts-15-52525b?style=flat-square&labelColor=27272a" alt="15 prompts" />
  </p>
  <p><sub>
    <a href="../../README.md" lang="pt-BR">Português</a> · <strong lang="en">English</strong> · <a href="README.es.md" lang="es">Español</a>
  </sub></p>
  <h2>Same prompt, many models, side by side.</h2>
  <p>Local, zero-dependency benchmark for Claude Code, Antigravity (<code>agy</code>), Codex CLI, OpenCode, and any CLI agent — with live previews, tool timelines, tokens, cost, and quota.</p>
  <h3><a href="#get-started"><ins>Get started</ins></a> &nbsp;·&nbsp; <a href="#features"><ins>Features</ins></a> &nbsp;·&nbsp; <a href="#supported-agents"><ins>Supported Agents</ins></a> &nbsp;·&nbsp; <a href="#sharing-results"><ins>Share →</ins></a></h3>
</div>

<p align="center">
  <img src="../media/overview.png" alt="Side-by-side comparison of three instances in Crucible with live preview, metrics, score and quota" width="960" /><br />
  <sub>Three instances, the same prompt · dark theme</sub>
</p>

## Features

<table>
<tr>
<td width="50%" valign="middle">

### Compare side by side

Write the prompt once, choose tool, model, effort and mode, and switch between live preview cards, a sortable comparison table, and a side-by-side breakdown.

</td>
<td width="50%">
  <img src="../media/feature-compare.gif" alt="Switching between card previews, sortable metrics table, and side-by-side comparison" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Blind evaluation

Cards turn into "Model A / B / C" in random order, hiding provider names, models, and metrics until you turn blind mode off.

</td>
<td width="50%">
  <img src="../media/feature-blind.gif" alt="Toggling blind evaluation mode to shuffle cards into Model A, B and C" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Responsive preview &amp; checklist

Inspect rendered output across Desktop, Tablet, and Mobile viewports, switch between output types (page, test report, table, image, video), and score against a hidden evaluation checklist.

</td>
<td width="50%">
  <img src="../media/feature-preview.gif" alt="Responsive Desktop/Tablet/Mobile preview and checklist grading modal" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Tool timeline &amp; code diff

Inspect every tool call by category and duration, model thinking vs. tool execution time, time to first file written, and a file-by-file diff between any two instances.

</td>
<td width="50%">
  <img src="../media/feature-timeline-diff.gif" alt="Tool timeline breakdown and file-by-file code diff modal" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Prompt library, multi-turn &amp; suites

Pick from 15 prompts with automatic verification, queue up to 5 follow-up turns in the same session, or run an entire prompt suite sequentially.

</td>
<td width="50%">
  <img src="../media/feature-builder.gif" alt="Prompt library selector, follow-up turns, and suite builder" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Consolidated suite scoreboard

Run multiple prompts across the same configurations and view a unified leaderboard ranked by test pass rate, checklist, score, total cost, and duration.

</td>
<td width="50%">
  <img src="../media/feature-suite.png" alt="Suite view with consolidated configuration leaderboard and per-prompt matrix" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### History, ranking &amp; Pareto frontier

Analyze runs across tools, prompts, and time ranges with an aggregated ranking table and a cost × quality scatter plot highlighting the Pareto frontier.

</td>
<td width="50%">
  <img src="../media/feature-history.png" alt="History view showing cost vs quality chart and Pareto frontier" width="100%" />
</td>
</tr>
<tr>
<td width="50%" valign="middle">

### Share via link or offline ZIP

Publish a blind or identified package to your own Cloudflare Pages account with expiry, instant revocation, and viewer voting — or export a self-contained ZIP.

</td>
<td width="50%">
  <img src="../media/feature-share.png" alt="Share modal with blind package, Cloudflare link expiry, and voting options" width="100%" />
</td>
</tr>
</table>

**Also in the box:**

- **Pre-run estimates**: estimates cost from past runs and how much of Claude's 5-hour quota window a run will consume.
- **Repetitions &amp; resume**: "Run again" creates a new repetition while keeping history; interrupted instances can be resumed in one click.
- **Neutral by design**: identical rules (`CLAUDE.md`, `AGENTS.md`, `GEMINI.md`), permissions, timeout, and context leak checks on Claude.
- **Local, zero dependencies**: pure Node.js 18+ — no `npm install`, no external database, no account required.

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

Requires [Node 18+](https://nodejs.org) and the CLIs you want to compare, already installed and signed in (`claude`, `agy`, `codex`, `opencode`).

```sh
git clone https://github.com/KillanovX/crucible.git
cd crucible
node server.js
```

On Windows you can also double-click `start.cmd`. Open http://localhost:4317, pick a prompt from the library, select instances and run.

> [!WARNING]
> Claude Code benchmarks spend the same 5-hour quota as your subscription. Do not restart the server while a benchmark is running: running instances are interrupted.

## Modes

| Mode | Claude Code | agy / Codex |
|---|---|---|
| Model only | `--setting-sources project --strict-mcp-config --disable-slash-commands` | partial (no flags to disable global context) |
| With skills | same, plus chosen skills copied to `.claude/skills` | copied to `.agents/skills` |
| Free | your normal environment | your normal environment |

Only on Claude can the app **verify** what was loaded (plugins, skills, MCP).

## Sharing results

- **Link** (Cloudflare Pages): view-only page, 1 to 90 days or no expiry, instant revocation.
- **Zip**: opens offline, no expiry or revocation.

Link setup (once): create an API token with **Account → Cloudflare Pages: Edit** and **Workers KV Storage: Edit**, then run `node cloudflare-publish.js token <token>`, `node cloudflare-publish.js account <account id>` and `node cloudflare-publish.js setup`. Secrets stay in `data/cloudflare.json`, which is not versioned.

## More

Full details (isolation layout, prompt format, `providers.json`, pricing, troubleshooting) are in the [Portuguese README](../../README.md). Contributions are welcome: see [CLAUDE.md](../../CLAUDE.md).
