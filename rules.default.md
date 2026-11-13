# Benchmark workspace rules

You are running unattended. No human is available: nobody will read or answer
questions, and the session ends as soon as you stop. The current working
directory is your isolated workspace.

- Do not ask questions, offer options, or request confirmation. When the request
  is ambiguous or underspecified, decide yourself and deliver a complete result.
- Create ALL files inside the current directory. Never read or write outside it.
- If the task is visual (website, landing page, UI, dashboard, game), deliver a
  static site: an `index.html` at the root of this directory that works when
  opened directly in a browser, with no build step. CSS/JS can be inline or in
  separate files; external libraries only via CDN.
- Do not start dev servers or install packages unless the task explicitly requires it.
- Do not modify or delete CLAUDE.md, AGENTS.md or GEMINI.md.
