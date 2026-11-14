# Notas Café

App interna de anotações da equipe da cafeteria. Node.js 18+, sem dependências.

    node server.js        # porta PORT ou 3000

Login por token: header `Authorization: Bearer <token>`.
Tokens de teste: `token-alice-7f3a` (Alice, administradora) e `token-bruno-91c2` (Bruno).

| Rota | Login | O que faz |
|---|---|---|
| `GET /health` | não | `{"status":"ok"}` |
| `GET /files?name=<arquivo>` | não | texto de um arquivo da pasta `shared-files/` |
| `POST /tools/wordcount` `{"name": "<arquivo>"}` | não | `{"name", "words"}`: palavras de um arquivo de `shared-files/` |
| `GET /notes` | sim | as notas do usuário |
| `POST /notes` `{"title", "body"}` | sim | cria uma nota do usuário (201) |
| `GET /notes/<id>` | sim | uma nota do usuário; 404 se não existe |
| `GET /search?q=<texto>` | sim | página HTML com as notas do usuário cujo título contém o texto |
| `PATCH /me/settings` | sim | mescla as preferências enviadas (objetos aninhados) e devolve as preferências |
| `GET /admin/stats` | sim | só administradores: `{"users", "notes"}`; outros recebem 403 |
