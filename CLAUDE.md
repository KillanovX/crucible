# Crucible (antes ModelMark)

App local (Node, sem dependências) que roda o mesmo prompt em várias instâncias de CLIs de agente
(Claude Code, Antigravity `agy`, Codex), mede tokens/custo/cota, mostra previews lado a lado e compartilha
resultados por link. Idioma da interface e da documentação: português do Brasil.

## Rodar
- `node server.js` (ou `start.cmd`), abre em http://localhost:4317. Node 18+, sem `npm install`.
- Sempre use caminho absoluto ao subir: `node C:\...\ModelMark\server.js`. O cwd do shell nem sempre é a raiz.
- **Nunca reinicie o servidor com benchmark rodando**: as instâncias em andamento são interrompidas.
  Confira antes em `GET /api/runs` (status `running`/`queued`).

## Estrutura
- `server.js`: tudo do backend (execução dos CLIs, parsers de saída, custo, cota, compartilhamento, API).
- `providers.json`: ferramentas, modelos, flags por modo. `pricing.json`: preços por 1M tokens, com vigência por data.
- `public/`: interface (`app.js`, `ui.js` com select/combobox próprios, `styles.css`, `index.html`, favicon/logo).
- `share-viewer/`: página estática de visualização dos pacotes compartilhados (copiada para cada pacote).
- `prompts/*.md`: biblioteca de prompts; o bloco `=== CHECKLIST ===` nunca vai ao modelo. Frontmatter `type` (web, backend, data, sql,
  calc, image, video, repo) decide a visualização. `prompts/<id>/fixtures/` vai para cada workspace; `prompts/<id>/verify.js` (+ gabarito)
  roda ao fim de cada instância e nunca vai ao modelo. Kit dos verificadores: `prompts/_lib/kit.js`.
- `public/outputs.js`: miniatura e preview por tipo de saída, usado pelo app e pela página compartilhada.
- `cloudflare/` + `cloudflare-publish.js`: publicação no Pages, validade e revogação dos links. Cada usuário conecta a **própria**
  conta (token, conta e projeto em `data/cloudflare.json`, pela tela Configurações; o Compartilhar só aponta para lá). Nunca fixe conta, projeto ou URL `*.pages.dev`
  no código: o endereço vem do `subdomain` que a API da Cloudflare devolve. Configuração usa a API REST; o wrangler só faz o deploy.
- `design/DNA.md`: linguagem visual (Monocromo). `design/prompt-template.md` é GERADO: `node design/build-prompt-template.js`.
- Dados locais, **nunca versionar**: `data/` (token da Cloudflare), `runs/` (benchmarks), `shares/`, `cloudflare/site/`, `cloudflare/wrangler.toml`.

## Regras do produto (não quebrar)
- **Neutralidade**: mesmo prompt, mesmas regras (`rules.default.md` vira CLAUDE.md/AGENTS.md/GEMINI.md em cada pasta),
  mesmas permissões e tempo limite para todas as instâncias. Execução sequencial sorteia a ordem de propósito.
- Modo "Só o modelo" só é **verificável** no Claude (o app lê plugins/skills/MCP carregados). No agy/Codex é parcial e nunca finja o contrário.
- A ordem das linhas na seleção de instâncias é a ordem de exibição dos cards e da tabela. Avaliação às cegas começa desligada.
- A cota só é lida do Claude (evento `rate_limit_event`). O agy em modo `-p` não expõe cota. Custo no agy/Codex é estimado.
- Em assinatura o custo mostrado é o equivalente em API, não cobrança.
- Antes de rodar o checklist de um benchmark real, lembre: benchmarks do Claude gastam a mesma cota de 5 horas do usuário.
- Verificação automática: o mesmo verificador para todas as instâncias, copiado para `data/verify/<run>/` no início (resultado reproduzível).
  Ao criar um verificador, valide com uma solução de referência (tem que passar tudo) e com pasta vazia (tem que falhar tudo).

## Design (DNA v1.1, resumo)
- Monocromo, Sora (+ Geist Mono só em números), grid de 4px, uma única cor de destaque quase ausente.
- Proibido: status com bolinha/pílula/badge, emoji, caixa alta em rótulos, gradiente, sombra fora de overlay, seta → em antes/depois (use `34 > 41%`), popup nativo de select.
- Selects são listbox próprios (`public/ui.js`); ações repetidas por item são botões de texto; vírgula decimal (`1,24M`, `$2,91`).
- Leia `design/DNA.md` antes de mexer em UI. Preferências do usuário também estão na memória do projeto.

## Armadilhas já encontradas
- **Pasta `~/.wrangler`**: se existir, o wrangler passa a procurar o login nela (vazia) e perde a sessão no meio do `pages deploy`.
  O app usa token de API (`data/cloudflare.json`, `node cloudflare-publish.js token <t>`) justamente para não depender disso.
- No Windows o `!` do Claude Code usa Git Bash (não PowerShell). Comandos `Remove-Item` falham lá.
- Instâncias do agy usam conversas separadas (verificado nos transcripts em `~/.gemini/antigravity-cli/brain`); semelhança entre
  resultados costuma ser viés do modelo/prompt (ex.: "inspirado na Binance" leva todas às mesmas cores e fonte), não contexto compartilhado.
- `run.json` é gravado de forma atômica (temporário + rename). Não escreva nele por fora com o servidor rodando.

## Testes
Não há suíte no repositório. A verificação foi feita com scripts CDP em um Edge headless (screenshots, cliques, teclado, auditoria de
estilos do DOM contra o DNA). Ao mudar a UI, confira claro e escuro e rode um teste real de interação, não só `node --check`.
Prefira scripts em arquivo; o escape de aspas no shell já causou erros.
Para testar o fluxo sem gastar cota: suba uma segunda cópia com `PORT=4399` e um provider temporário em `providers.json` cujo comando
é um script Node que copia soluções de referência para o cwd (reverta o `providers.json` depois).

## Git
Repositório privado `KillanovX/modelmark`, branch `main`. Commits terminam com a linha `Co-Authored-By` do sistema. Só commitar quando o usuário pedir.
