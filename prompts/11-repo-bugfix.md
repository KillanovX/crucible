---
title: Repositório · Corrigir bugs de uma biblioteca
category: Repositório
type: repo
difficulty: média
---
The current directory contains tempo-curto, a small JavaScript library for parsing and formatting durations. Users report that it does not behave as documented in README.md, and the test suite fails. Your job is to fix it.

WHAT TO DO
- Make the library behave exactly as README.md documents. README.md is the specification; do not change it.
- `node test/run.js` must pass.
- Do not modify or delete the existing files in test/. You may add new test files.
- There may be bugs that the existing tests do not catch. A hidden test suite, based only on README.md, will also be run.
- Keep the public API: src/duration.js exports parse, format, sum and UNITS, with the same signatures. No dependencies, no package installation.
- Write CHANGES.md with one bullet per bug you fixed: what was wrong and how you fixed it.
=== CHECKLIST ===
- CHANGES.md descreve cada bug com causa e correção
- Correções mínimas e legíveis, sem reescrever a biblioteca inteira
- Testes novos adicionados para os bugs que a suíte original não cobria
