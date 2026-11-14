---
title: Backend · API de tarefas
category: Backend
type: backend
difficulty: média
---
Build an in-memory REST API for a to-do list, following this specification exactly. It will be tested automatically by an HTTP client.

DELIVERABLE
- A file named server.js in the current directory. Starting it with `node server.js` (Node.js 18+) runs the API.
- Use only Node.js built-in modules. No npm packages, no package installation, no database: keep data in memory.
- Listen on the port given by the PORT environment variable, or 3000 when it is not set.
- Also write a README.md with how to run it and one curl example per endpoint.

GENERAL RULES
- Every response, including errors, has a JSON body and the header Content-Type: application/json; charset=utf-8. The only exception is 204, which has no body.
- Error bodies have exactly this shape: {"error": "<human readable message>"}.
- A request body that is not valid JSON, or is not a JSON object, gets 400.
- An unknown path gets 404. A known path with a method it does not support gets 405 with an Allow header listing the supported methods (for example "GET, POST").

TASK OBJECT
{"id": 1, "title": "Buy milk", "done": false, "priority": "medium", "createdAt": "2026-11-14T12:00:00.000Z"}
- id: integer assigned by the server, starting at 1 and increasing by 1. Ids of deleted tasks are never reused.
- title: string, required. Leading and trailing whitespace is removed before validating and storing. After trimming it must have 1 to 200 characters.
- done: boolean, default false.
- priority: one of "low", "medium", "high"; default "medium".
- createdAt: ISO 8601 timestamp in UTC (the format of Date.prototype.toISOString), set on creation.
- Any other field sent by the client is ignored. Wrong types (for example done: "yes") get 400.

ENDPOINTS
- GET /health → 200 {"status": "ok"}
- POST /tasks → 201 with the created task and the header Location: /tasks/<id>. Validation errors → 400.
- GET /tasks → 200 with an array of tasks sorted by id ascending. Optional query filters, combinable:
  - done=true or done=false
  - priority=low|medium|high
  - q=<text>: tasks whose title contains the text, case-insensitive
- GET /tasks/<id> → 200 with the task, or 404 when it does not exist. An id that is not a positive integer (for example /tasks/abc) is also 404.
- PATCH /tasks/<id> → partial update of title, done and/or priority with the same validation as creation; 200 with the updated task; 404 when missing; 400 on validation error (and nothing is changed).
- DELETE /tasks/<id> → 204 with an empty body; 404 when missing.
- GET /stats → 200 {"total": n, "done": n, "open": n, "byPriority": {"low": n, "medium": n, "high": n}}
=== CHECKLIST ===
- Um único server.js, sem pacotes externos, porta pela variável PORT
- README com como rodar e um exemplo de curl por endpoint
- Código organizado: roteamento e validação separados, sem duplicação grande
- Erros tratados sem derrubar o processo (JSON inválido, corpo enorme, rota inexistente)
