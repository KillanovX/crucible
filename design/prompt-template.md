# Linguagem visual de [NOME DO PRODUTO]

## Contexto

- **Produto:** [NOME DO PRODUTO]: [DESCRIÇÃO EM 1–2 FRASES]
- **Público:** [PÚBLICO]
- **Plataforma:** [web / desktop / mobile]
- **Tela de exemplo:** [TELA DE EXEMPLO, ex.: lista de pedidos com filtros, tabela, métricas e formulário de edição]

Este produto faz parte de uma família que segue um **DNA de design** fixo, descrito por completo no fim deste prompt. Você não está criando uma linguagem nova: está aplicando o DNA a um produto novo. Tudo o que o DNA chama de **invariante** é obrigatório, sem exceção. Você só decide o que ele chama de **variável com regra** (dentro das faixas dadas) e de **livre por produto**.

## O que fazer

### 1. Propor 2 ou 3 variações dentro do DNA

As variações devem diferir **apenas** nas variáveis com regra (seção 2 do DNA): família tipográfica, cor primária (neutra ou uma cor cromática permitida), escala tipográfica dentro das faixas, radius, densidade e estilo do item ativo da navegação. Não proponha direções que quebrem invariantes, nem que mudem composição, tratamento de status, bordas, sombras, ícones ou microcopy.

Para cada variação, entregue:

- **Nome curto** e **conceito em 2 frases**, explicando por que ela combina com este produto e este público.
- **Tabela de variáveis escolhidas**: cada variável da seção 2 do DNA, o valor escolhido e a confirmação de que está dentro da faixa.
- **Tokens precisos**, todos no grid de 4px:
  - Tipografia (Google Fonts): display, h1, h2, h3, body, small e caption, com tamanho em px, line-height em px, peso e letter-spacing.
  - Paleta em hex, nos modos claro e escuro: background, surface, surface-elevated, border, border-strong, text-primary, text-secondary, text-muted, primary, primary-hover, primary-active, on-primary, primary-subtle, success, warning, danger, focus.
  - **Contraste WCAG calculado** (não estimado) para: cada nível de texto sobre bg, surface e elevated; on-primary sobre primary, hover e ativo; semânticas sobre surface; border-strong e focus sobre surface. Também a razão entre primary e hover e entre primary e ativo. Marque passa/falha contra os mínimos do DNA.
  - Escala de espaçamento, densidade (sidebar, padding, gap, linha de tabela, controle, item de nav), radius, bordas e sombras em CSS exato.
  - Estados de botão primário, botão secundário, input e select: hover, foco (anel visível), ativo, erro e desabilitado.
  - Modo escuro equivalente.

### 2. Entregar um único arquivo HTML de visualização

- Uma aba por variação e um botão para alternar claro/escuro.
- Todas as abas mostram **a mesma tela**: [TELA DE EXEMPLO]. A tela deve incluir pelo menos: sidebar com navegação (ícone + texto), cabeçalho de página, linha de métricas, uma tabela com status, um formulário com select próprio e um painel com os estados dos componentes (incluindo um select aberto).
- Todos os valores vêm de **variáveis CSS** geradas a partir dos tokens. Nada de valores soltos nos componentes.
- Fontes só do Google Fonts. Sem outras dependências externas.
- O select é um listbox próprio (o popup nativo é proibido pelo DNA), com teclado e ARIA completos.
- Abaixo de cada tela: a documentação dos tokens (escala tipográfica com amostra, paleta, tabela de contraste e o CSS gerado).
- Use conteúdo real do domínio do produto. Proibido lorem ipsum e texto genérico de marketing.

### 3. Conferir a própria entrega

No fim da resposta, para **cada variação**, preencha a tabela abaixo com os 19 itens do checklist de conformidade (seção 5 do DNA):

| # | Item do checklist | OK ou desvio | Evidência (valor medido, seletor CSS ou trecho) |
|---|---|---|---|

Depois, liste em separado **todos os desvios** encontrados, mesmo os pequenos, com a correção proposta. Se não houver nenhum, escreva "nenhum desvio" e diga como verificou (por exemplo: "contraste calculado pela fórmula WCAG 2.x para todos os pares listados no item 1"). Não marque um item como OK sem evidência.

### 4. Parar

Pare depois de entregar e espere eu escolher uma variação. Não refine nem avance sem minha aprovação.

---

## DNA de design (obrigatório)

Versão 1.3 · 27 nov 2026 · implementação de referência: Crucible (antes ModelMark), direção "Monocromo" (os tokens completos estão na seção 4 abaixo)

Mudanças da 1.3: o app passou a se chamar Crucible; a família sans de referência é a Sora (Geist Mono continua nos números). A marca é o símbolo "Par" (duas lâminas inclinadas, `public/logo.svg`) com o nome em Sora 600.

Mudanças da 1.2: campos e botão secundário preenchidos, sem borda; foco de campo com borda fina em `--text-muted` no lugar do anel (1.5, 1.6, 1.8, 4). Escolhidos entre 5 opções de campo comparadas lado a lado.

Mudanças da 1.1: botão de texto e botão só com ícone (1.2, 1.8, item 10 do checklist); vírgula decimal obrigatória (1.9).

Este documento define o que faz um produto pertencer à família. Ele tem três níveis:

1. **Invariantes**: valem para todo produto, sem exceção.
2. **Variáveis com regra**: cada produto escolhe, dentro dos limites dados.
3. **Livres por produto**: cada produto decide sozinho.

Toda regra é verificável: tem um número ou uma condição de sim/não. Quando uma regra diz "proibido", não há exceção por contexto.

---

### 1. Invariantes

#### 1.1 Grid e espaçamento

| Regra | Valor |
|---|---|
| Unidade base | 4px |
| Escala de espaçamento (a única permitida) | 4 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48 · 64 px |
| Múltiplos de 4 obrigatórios | todo margin, padding, gap, altura de controle, altura de linha de tabela, line-height, radius, largura de sidebar e de colunas fixas |
| Exceções permitidas | espessura de borda (1px), régua de item ativo (2px), anel de foco (2px + 2px), font-size |
| Espaço entre blocos irmãos de uma página | igual ao token `--gap` do produto, sempre o mesmo valor na tela inteira |
| Separação de seções | por espaço (24–48px), nunca por linha divisória |

#### 1.2 Composição

| Regra | Valor |
|---|---|
| Estrutura de app | sidebar fixa à esquerda + área de conteúdo. Conteúdo alinhado à esquerda, nunca centralizado |
| Cabeçalho de página | título (h1) à esquerda; abaixo, **no máximo 1 fato** curto (ex.: a data); ações à direita, alinhadas ao título |
| Ações por tela visível | no máximo 1 botão primário e 2 secundários. Ações que se repetem por item (em cada card, linha ou barra de modal) usam botão de texto (ver 1.8) e não entram nessa conta |
| Rótulo acima do título (eyebrow) | proibido quando repete a navegação |
| Ordem de leitura | título → números-chave → conteúdo principal (tabela/lista) → formulários e ações secundárias |
| Métricas | até 4 por linha, **sem caixa**: rótulo (caption) / valor (h1 em mono) / no máximo 1 linha de contexto (small) |
| Aninhamento de contêineres | no máximo 1 nível: um painel com borda nunca contém outro painel com borda. Dentro dele só entram inputs, tabelas e texto |
| Alinhamento | texto à esquerda; colunas numéricas à direita; um único eixo de alinhamento por bloco |
| Largura de texto corrido | máximo 72 caracteres por linha |
| Páginas de marketing (se houver) | headline alinhada à esquerda; proibido o hero centralizado com headline gigante + 2 botões |

#### 1.3 Tipografia

| Regra | Valor |
|---|---|
| Níveis | exatamente 7: display, h1, h2, h3, body, small, caption. Nenhum tamanho fora deles |
| Como criar hierarquia | só por **tamanho e peso**. Nunca por cor de destaque, sublinhado, itálico ou caixa alta |
| Proporções mínimas | display ≥ 2,5 × body · h1 ≥ 1,5 × body · h2 ≥ body + 2px · caption ≤ small ≤ body |
| Line-height | múltiplo de 4px; no corpo, entre 1,3 e 1,6 vezes o font-size |
| Pesos | apenas 400, 500 e 600 |
| Tracking | display de −0,02 a −0,04em · h1 de −0,01 a −0,03em · h2 de 0 a −0,015em · h3, body, small e caption sempre 0 |
| Caixa alta | proibida em qualquer texto, inclusive rótulos e cabeçalhos de tabela |
| Itálico | proibido |
| Rótulos (labels, cabeçalhos de tabela, legendas de métrica) | fonte sans, sentence case, peso 500, nível caption ou small |
| Números (métricas, colunas de tabela, valores, durações) | fonte mono **ou** sans com `font-variant-numeric: tabular-nums`. Mono nunca é usada em texto que não seja número ou código |
| Formato de antes → depois | `34 > 41%` com o delta na linha de baixo (`+7 pp`). Proibido usar seta (→) |

#### 1.4 Cor

| Regra | Valor |
|---|---|
| Neutros | ocupam ≥ 90% da área de qualquer tela |
| Cor primária | ≤ 5% da área visível. Só pode marcar: ação primária, foco, item ativo e no máximo 1 série destacada em gráfico |
| Níveis de texto | exatamente 3 neutros: `--text`, `--text-secondary`, `--text-muted` |
| Cores semânticas (success, warning, danger) | só em texto ou borda, nunca como fundo de área com mais de 1 linha de altura. Usadas apenas quando mudam a decisão do usuário |
| Contraste de texto (WCAG AA) | ≥ 4,5:1 sobre o fundo onde aparece, incluindo `--text-muted`, placeholder e texto desabilitado sobre `--elevated` |
| Contraste de interface (WCAG 1.4.11) | campos e botão secundário não têm borda: são identificados pelo preenchimento `--field` e pelo rótulo visível (obrigatório). O indicador de foco (borda `--text-muted` do campo ou anel `--focus`) fica ≥ 3:1 sobre `--field` e `--surface` |
| Proibido | qualquer gradiente (inclusive sutil e em gráficos), glassmorphism, blur, blobs, cor de fundo em card, texto colorido decorativo |
| Modos | claro e escuro obrigatórios, com os mesmos nomes de token. O escuro **não** é inversão: a elevação sobe a luminosidade (`--bg` < `--surface` < `--elevated`) |

#### 1.5 Status e indicadores

| Regra | Valor |
|---|---|
| Forma | status é **só texto**. Proibido: bolinha/ponto, pílula, badge, tag, ícone ao lado do status |
| Estado normal ou concluído | `--text-secondary`, peso 400 |
| Em andamento | `--text`, peso 500 |
| Atenção | `--warning`, peso 500 |
| Erro | `--danger`, peso 500 |
| Contadores | texto ("5 instâncias"), nunca badge numérico |
| Progresso | barra de 4px de altura: trilho `--border`, preenchimento `--text` (ou `--danger` acima do limite). Sem porcentagem dentro da barra |

#### 1.6 Bordas, radius, sombras

| Regra | Valor |
|---|---|
| Borda padrão | 1px `--border` |
| Controle (input, select, área de texto, botão secundário, grupo segmentado) | **sem borda**: fundo `--field`, um tom acima de `--bg`/`--surface`. Borda transparente de 1px reservada para foco e erro, para o tamanho não mudar. Proibido contorno claro em controle no escuro |
| Linhas divisórias permitidas | só entre linhas de tabela (1px `--border`), abaixo do cabeçalho da tabela (1px `--border-strong`) e na borda de painel |
| Zebra em tabela | proibida |
| Radius | controles `--r-sm`, painéis e menus `--r-md`, modais `--r-lg`. **Nunca > 16px**. Formato pílula (999px) proibido; círculo só para avatar |
| Sombra em painel, card e métrica | proibida (`none`) |
| Sombra em overlay (menu, select, popover, modal) | 1 camada, deslocamento y ≤ 8px, blur ≤ 24px, alfa ≤ 0,08 no claro e ≤ 0,5 no escuro |

#### 1.7 Ícones

| Regra | Valor |
|---|---|
| Estilo | contorno (linha), traço 1,5px, pontas arredondadas, `stroke: currentColor`, sem preenchimento e sem duotone |
| Tamanho | 16px em navegação, botões, inputs e menus; no máximo 20px em estado vazio |
| Uso | sempre acompanhado de texto (navegação, botão) ou universal (chevron, check, fechar). Botão só com ícone exige `aria-label` |
| Proibido | ícone dentro de quadrado ou círculo colorido; emoji como ícone; ícone decorativo em título ou card |

#### 1.8 Estados e comportamento

| Elemento | Regra |
|---|---|
| Foco (todo elemento interativo) | `:focus-visible` com `box-shadow: 0 0 0 2px var(--surface), 0 0 0 4px var(--focus)`. Exceção: input, select e área de texto usam borda 1px `--text-muted`, sem anel (ver Input e select). Proibido `outline: none` sem um desses substitutos |
| Botão primário | fundo `--primary` → hover `--primary-hover` → ativo `--primary-active`. A razão de contraste entre fundo padrão e hover é ≥ 1,3:1, e entre padrão e ativo ≥ 1,6:1. O texto fica ≥ 4,5:1 nos três |
| Botão secundário | fundo `--field`, sem borda → hover fundo `--field-hover` → ativo fundo `--border`. Foco com o anel padrão |
| Botão de texto (ações repetidas por item) | sem borda e sem fundo, texto `--text-secondary`, padding horizontal 8px → hover fundo `--elevated` e texto `--text` → ativo fundo `--border`. Ação destrutiva usa texto `--danger` |
| Botão só com ícone | variante de texto, quadrado com lado igual à altura de controle, ícone de 16px, `aria-label` obrigatório |
| Input e select | repouso: fundo `--field`, sem borda · hover: fundo `--field-hover` · foco (e select aberto): borda 1px `--text-muted`, sem anel · erro (`aria-invalid`): borda 1px `--danger` + mensagem em `--danger` (small) logo abaixo |
| Desabilitado | fundo `--field-disabled` (botões e campos) ou `--elevated`, texto `--text-muted`, sem borda, `cursor: not-allowed`. Proibido indicar desabilitado só com `opacity` |
| Transições | 120ms, só em cor, fundo, borda e sombra. Proibido mover ou escalar (translate, scale, rotate) em mudança de estado. Com `prefers-reduced-motion: reduce`, 0ms |
| Select e outros popups | **proibido popup nativo** (`<select>`, datalist, date picker do sistema). O menu é um listbox próprio: fundo `--surface`, borda 1px `--border`, `--r-md`, sombra de overlay, padding 4px. Opção com 32px de altura, hover/ativa em fundo `--elevated`, selecionada em peso 500 com check de 16px à direita |
| Teclado em componente próprio | obrigatório: setas, Home, End, Enter, Espaço, Esc (fecha e devolve o foco), Tab (fecha) e digitação para pular para a opção. ARIA: `aria-haspopup="listbox"`, `aria-expanded`, `role="listbox"`/`"option"`, `aria-selected`, `aria-activedescendant` |
| Checkbox e radio | nativos, com `accent-color: var(--primary)`, 16px |
| Área clicável | altura mínima de 32px para qualquer controle |

#### 1.9 Microcopy

| Regra | Valor |
|---|---|
| Caixa | sentence case em tudo. Proibido Title Case e caixa alta |
| Ações | verbo no infinitivo, no máximo 3 palavras ("Rodar benchmark", "Reusar configuração") |
| Títulos de página | no máximo 6 palavras, sem ponto final |
| Texto auxiliar | no máximo 1 linha por campo ou bloco |
| Erros | o que falhou + onde ou como corrigir, em 1 frase: "Modelo não encontrado em providers.json." Proibido "Ops", "Algo deu errado" e desculpas |
| Estado vazio | 1 frase dizendo o próximo passo |
| Números | sempre com unidade ou abreviação consistente e **vírgula decimal**: `1,24M`, `63,3k`, `$2,91`, `4m12s`, `41%`, `+7 pp`. Datas no formato `13 nov 2026` |
| Tom | factual e específico, com o número exato quando houver. Proibido: ponto de exclamação, emoji e marketing genérico ("unlock your potential", "experiência perfeita", "poderoso", "mágico", "revolucionário", "seamless", "next-level") |

#### 1.10 Acessibilidade

- Contraste: ver 1.4.
- Todo componente próprio funciona só com teclado e tem os papéis ARIA listados em 1.8.
- Todo input tem rótulo visível associado (`for`/`id` ou `aria-labelledby`); placeholder nunca substitui o rótulo.
- A ordem do foco segue a ordem visual.

#### 1.11 Lista do que evitar (consolidada)

1. Fundo creme ou off-white quente com fonte serifada de display.
2. Destaque em terracota, âmbar ou laranja queimado.
3. Itálico, em qualquer uso.
4. Gradientes de qualquer tipo, glassmorphism, blobs desfocados, blur.
5. Sombras em painéis; sombras de overlay acima do limite de 1.6; radius acima de 16px; formato pílula.
6. Emoji como ícone ou no texto da interface.
7. Hero genérico: headline gigante centralizada + 2 botões.
8. Ícone dentro de quadrado ou círculo colorido.
9. Badges, pills e tags; linhas divisórias entre seções; zebra em tabela.
10. Texto de preenchimento genérico ou de marketing.
11. Bolinha, ponto ou ícone ao lado de status.
12. Subtítulo com cadeia de metadados ("a · b · c · d").
13. Rótulos em caixa alta, com tracking largo ou em fonte mono.
14. Popup nativo de select, datalist ou date picker sem estilo.
15. Seta (→) em comparação antes/depois.
16. Rótulo acima do título repetindo a navegação.
17. Caixas ou bordas em volta de métricas.

---

### 2. Variáveis com regra

Cada produto escolhe um valor dentro da faixa e usa esse valor em todas as telas.

| Variável | Regra | Referência (Crucible) |
|---|---|---|
| Família sans | neo-grotesca ou geométrica do Google Fonts, com pesos 400/500/600 e números tabulares. Proibido: serifada, slab, script, display decorativa, condensada | Sora |
| Família mono | monoespaçada do Google Fonts com 400/500, usada só em números e código | Geist Mono |
| Body | 14/20 ou 16/24 px | 14/20 |
| Small | 1–2px abaixo do body, line-height 16 ou 20 | 13/20 |
| Caption | 12/16 px, peso 500 | 12/16 |
| h3 | igual ao body em tamanho, peso 600 | 14/20 · 600 |
| h2 | body + 2 a 6px, peso 500 ou 600 | 16/24 · 500 |
| h1 | 24–32px, peso 500 ou 600 | 24/32 · 500 |
| Display | 40–56px, peso 500 ou 600 | 44/48 · 500 |
| Cor primária | **(a) neutra**: igual a `--text` (estilo monocromático), **ou (b) uma única cor cromática** com saturação HSL de 40–90%, matiz **fora** de 15–45° (laranja, terracota, âmbar) e de 255–300° (roxo, violeta), texto sobre ela ≥ 4,5:1 e ela como texto sobre `--surface` ≥ 4,5:1, nos dois modos | (a) neutra: `#111111` / `#EDEDED` |
| Neutros | cinza com saturação HSL ≤ 8%; se tiver matiz, fria (190–220°). Proibido matiz quente (20–60°) com saturação > 4% em fundos e superfícies | saturação 0% |
| Fundo claro | `--bg` com luminosidade HSL ≥ 97% | `#FFFFFF` |
| Fundo escuro | `--bg` com luminosidade HSL entre 3% e 8% | `#0A0A0A` |
| Success / warning / danger | matiz 130–165° / 38–50° / 350–5°; ≥ 4,5:1 como texto sobre `--surface` nos dois modos | `#17784C` / `#8C5E00` / `#CA2A30` (claro) |
| Radius | `--r-sm` ∈ {0, 4} · `--r-md` ∈ {4, 8} · `--r-lg` ∈ {8, 12, 16}, com sm ≤ md ≤ lg | 4 / 8 / 12 |
| Altura de controle | 32, 36, 40 ou 44 px | 36 |
| Altura de linha de tabela | 36–52px (múltiplo de 4) | 40 |
| Item de navegação | 28–40px | 32 |
| Padding do conteúdo | 24, 32, 40 ou 48 px | 32 |
| `--gap` entre blocos | 16, 24 ou 32 px | 24 |
| Padding de painel | 16, 20 ou 24 px | 20 |
| Largura da sidebar | 200–256px (múltiplo de 4) | 216 |
| Nível do valor da métrica | h1 ou display | h1 |
| Item ativo da navegação | régua de 2px à esquerda em `--text` **ou** fundo `--primary-subtle` com texto `--primary` (escolher um) | régua de 2px |

### 3. Livres por produto

- Nome, logotipo e marca (o logotipo segue as regras de cor; ilustração, se houver, em traço monocromático).
- Arquitetura de informação: itens da navegação, telas, fluxos e conteúdo.
- Conjunto de ícones, desde que siga 1.7.
- Layout interno de cada tela, desde que siga 1.1 e 1.2.
- Tipos de gráfico e paleta de dados, desde que sem gradiente, com no máximo 1 série em cor primária e as demais em tons de `--text` a `--border-strong`.
- Microcopy específico do domínio, dentro do tom de 1.9.
- Idioma da interface (o padrão é português do Brasil).

---

### 4. Implementação de referência (tokens do Crucible)

```css
/* Fontes: https://fonts.googleapis.com/css2?family=Sora:wght@400;500;600&family=Geist+Mono:wght@400;500&display=swap */
:root {
  /* tipografia */
  --font-sans: 'Sora', system-ui, sans-serif;
  --font-mono: 'Geist Mono', ui-monospace, monospace;
  --font-num: var(--font-mono);
  --display-size: 44px; --display-lh: 48px; --display-w: 500; --display-ls: -0.035em;
  --h1-size: 24px;      --h1-lh: 32px;      --h1-w: 500;      --h1-ls: -0.02em;
  --h2-size: 16px;      --h2-lh: 24px;      --h2-w: 500;      --h2-ls: -0.01em;
  --h3-size: 14px;      --h3-lh: 20px;      --h3-w: 600;      --h3-ls: 0;
  --body-size: 14px;    --body-lh: 20px;    --body-w: 400;    --body-ls: 0;
  --small-size: 13px;   --small-lh: 20px;   --small-w: 400;   --small-ls: 0;
  --caption-size: 12px; --caption-lh: 16px; --caption-w: 500; --caption-ls: 0;

  /* espaçamento e densidade */
  --s1: 4px; --s2: 8px; --s3: 12px; --s4: 16px; --s5: 20px; --s6: 24px; --s8: 32px; --s10: 40px; --s12: 48px; --s16: 64px;
  --sidebar-w: 216px; --content-pad: 32px; --gap: 24px; --card-pad: 20px;
  --row-h: 40px; --control-h: 36px; --cell-x: 12px; --nav-h: 32px; --metrics-gap: 32px;

  /* forma */
  --r-sm: 4px; --r-md: 8px; --r-lg: 12px; --bw: 1px;
  --ring: 0 0 0 2px var(--surface), 0 0 0 4px var(--focus);
  --ring-danger: 0 0 0 2px var(--surface), 0 0 0 4px var(--danger);
  --transition: 120ms;

  /* cor · claro */
  --bg: #FFFFFF; --surface: #FFFFFF; --elevated: #F7F7F7;
  --border: #E6E6E6; --border-strong: #8C8C8C;
  --text: #111111; --text-secondary: #474747; --text-muted: #6B6B6B;
  --primary: #111111; --primary-hover: #333333; --primary-active: #4D4D4D; --on-primary: #FFFFFF; --primary-subtle: #F2F2F2;
  --field: #F2F2F2; --field-hover: #EDEDED; --field-disabled: #F7F7F7;
  --success: #17784C; --warning: #8C5E00; --danger: #CA2A30; --focus: #111111;
  --shadow-sm: none; --shadow-md: 0 8px 24px rgba(0, 0, 0, 0.08);
}
:root[data-theme="dark"] {
  --bg: #0A0A0A; --surface: #0F0F0F; --elevated: #171717;
  --border: #262626; --border-strong: #666666;
  --text: #EDEDED; --text-secondary: #A3A3A3; --text-muted: #858585;
  --primary: #EDEDED; --primary-hover: #CFCFCF; --primary-active: #B3B3B3; --on-primary: #0A0A0A; --primary-subtle: #1C1C1C;
  --field: #1A1A1A; --field-hover: #1E1E1E; --field-disabled: #131313;
  --success: #3DD68C; --warning: #E8B931; --danger: #FF6369; --focus: #EDEDED;
  --shadow-sm: none; --shadow-md: 0 8px 24px rgba(0, 0, 0, 0.5);
}
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { /* mesmos valores de [data-theme="dark"] */ } }
@media (prefers-reduced-motion: reduce) { :root { --transition: 0ms; } }
```

Contraste medido na referência (WCAG 2.x):

| Par | Claro | Escuro |
|---|---|---|
| `--text` / `--bg` | 18,88:1 | 16,91:1 |
| `--text-secondary` / `--surface` | 9,29:1 | 7,60:1 |
| `--text-muted` / `--elevated` (pior caso) | 4,97:1 | 4,86:1 |
| `--on-primary` / `--primary` · hover · ativo | 18,88 · 12,63 · 8,45 | 16,91 · 12,71 · 9,44 |
| `--success` · `--warning` · `--danger` / `--surface` | 5,49 · 5,65 · 5,41 | 10,22 · 10,42 · 6,61 |
| `--border-strong` / `--surface` (cabeçalho de tabela) | 3,36:1 | 3,34:1 |
| `--text-muted` / `--field` (placeholder e borda de foco) | 4,76:1 | 4,72:1 |
| `--text-muted` / `--field-hover` (placeholder em hover) | 4,55:1 | 4,52:1 |

---

### 5. Checklist de conformidade

Use antes de considerar qualquer tela pronta. Cada item é sim/não. Qualquer "não" é um desvio e precisa ser corrigido ou justificado por escrito.

1. Todo espaçamento, line-height, altura e radius é múltiplo de 4 e usa só a escala de 1.1.
2. Existem exatamente 7 níveis tipográficos, só com pesos 400/500/600, e as proporções de 1.3 são respeitadas.
3. Não há caixa alta, itálico nem tracking positivo em lugar nenhum.
4. Os números usam mono ou tabular-nums, e as colunas numéricas estão alinhadas à direita.
5. A cor primária ocupa ≤ 5% da tela e aparece só em ação primária, foco, item ativo ou 1 série de gráfico.
6. Todo texto tem contraste ≥ 4,5:1 (inclusive placeholder sobre `--field` e `--field-hover`), e o indicador de foco ≥ 3:1, nos dois modos (com os valores medidos e listados). Controles são preenchidos, sem borda clara.
7. Não há gradiente, blur, glassmorphism nem sombra fora de overlays.
8. O radius máximo é 16px e não há formato pílula.
9. Status é só texto, sem bolinha, badge ou ícone.
10. O cabeçalho da página tem título + no máximo 1 fato; há no máximo 1 botão primário e 2 secundários por tela, e as ações repetidas por item são botões de texto.
11. As métricas estão sem caixa: rótulo / valor / 1 linha.
12. Não há painel com borda dentro de painel com borda.
13. Os ícones são de contorno, 1,5px, 16px, em `currentColor`, nunca dentro de forma colorida e nunca emoji.
14. Todo elemento interativo tem hover, foco visível, ativo e desabilitado conforme 1.8.
15. Não há popup nativo: os selects são listbox próprios com teclado e ARIA completos.
16. As transições duram ≤ 150ms, sem mover ou escalar elementos.
17. O microcopy segue 1.9: sentence case, ações com ≤ 3 palavras, erros com causa + correção, sem "!" e sem marketing genérico.
18. Os modos claro e escuro existem com os mesmos tokens, e a elevação no escuro sobe a luminosidade.
19. Nenhum item da lista 1.11 aparece.
