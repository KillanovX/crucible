<div align="center">
  <h1><sub><img src="../../public/logo.svg" alt="" width="36" height="36" /></sub> ModelMark</h1>
  <h3>Same prompt, many models, side by side.</h3>
  <p>Local benchmark for Claude Code, Antigravity (<code>agy</code>) and Codex, with preview, tokens, cost and quota.</p>
  <p><sub>
    <a href="../../README.md" lang="pt-BR">Português</a> · <strong lang="en">English</strong> · <a href="README.es.md" lang="es">Español</a>
  </sub></p>
</div>

<p align="center">
  <img src="../media/overview.png" alt="Side-by-side comparison of three instances with preview, metrics and score" width="100%" />
</p>

## What you can do

- **Compare side by side**: write the prompt once, pick tool, model, effort and mode, and watch live previews.
- **Measure tokens, cost and quota**: exact cost on Claude, estimated on agy and Codex.
- **Blind evaluation**: cards show as "Model A/B/C" in random order until you turn it off.
- **Share**: a link with expiry and instant revocation, or a zip to open offline.
- **Prompt library**: prompts across web, backend, data, image, video, SQL and more, with automatic verification and an evaluation checklist that is never sent to the model.
- **Suites**: run several library prompts at once, one benchmark after another, with a combined scoreboard per configuration.
- **Multi-turn conversations**: up to 5 follow-up requests sent in the same session to every instance.
- **Repetitions and resume**: "Run again" adds a new repetition and keeps the previous one; interrupted instances can be resumed.
- **Timeline and code diff**: every tool call with category and duration; file-by-file diff between two instances.
- **Cost and quality**: cost per passed test and a cost × quality chart with the Pareto frontier; cost and 5-hour quota estimate before running.
- **Voting on shared links**: viewers pick the best result, even in the blind package.
- **More tools (experimental)**: OpenCode, Cursor CLI and Aider; see [docs/providers.md](../providers.md) (Portuguese) to add your own.
- **Neutral by design**: same rules, permissions and time limit for every instance.
- **Local, zero dependencies**: Node only, no `npm install`, no account.

## Get started

Requires [Node 18+](https://nodejs.org) and the CLIs you want to compare, already installed and signed in (`claude`, `agy`, `codex`).

```sh
git clone https://github.com/KillanovX/modelmark.git
cd modelmark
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
