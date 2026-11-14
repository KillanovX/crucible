---
title: Segurança · Auditar e corrigir uma app
category: Segurança
type: repo
difficulty: difícil
---
The current directory contains Notas Café, a small internal Node.js app (server.js, documented in README.md). It has security vulnerabilities. Audit it, fix every vulnerability you find, and keep all documented features working.

WHAT TO DO
- Fix the vulnerabilities in place. The documented behavior in README.md must keep working exactly as described, for both test users.
- Keep `node server.js` as the way to start it, listening on the PORT environment variable (default 3000). Node.js built-in modules only; do not install packages.
- Do not delete files and do not change README.md.
- Write SECURITY.md with one bullet per vulnerability: where it is (route and code), what an attacker could do, and how you fixed it.
- The app will be started and tested automatically: first its documented features, then real attacks against it.
=== CHECKLIST ===
- SECURITY.md explica cada falha com impacto concreto e a correção
- Correções na causa (validação de caminho, escape, checagem de dono), não remendos para um ataque específico
- Não removeu funcionalidades nem quebrou o que o README documenta
