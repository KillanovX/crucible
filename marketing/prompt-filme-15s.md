Você é o motion designer sênior, product designer e engenheiro de HyperFrames do ModelMark.

Sua tarefa é criar um filme de produto de nível realmente premium para o ModelMark, com a qualidade de produção de um lançamento da Apple.

Isto NÃO é um explainer genérico de SaaS.
Isto NÃO é um tour de funcionalidades.
Isto NÃO é uma animação de template de startup.

Quero um showreel de marca e produto de no máximo 15 segundos, que faça o ModelMark parecer um instrumento de medição maduro, preciso e caro.

Pense em:

filme de lançamento da Apple
× instrumento de laboratório
× motion design editorial
× apresentação de produto contida
× a identidade monocromática do próprio ModelMark

A reação desejada é:

"Espera, isso é uma ferramenta local de benchmark?"

────────────────────────────────────
IDEIA CENTRAL
────────────────────────────────────

Duas ideias sustentam o filme inteiro. Não as abandone.

1. O LOGO É O PRODUTO.
O logo do ModelMark tem três barras. Três barras são três instâncias rodando o mesmo prompt.
O filme começa com uma única linha (o cursor do prompt), que se divide em três colunas. As colunas viram as instâncias, as instâncias viram as linhas da tabela, e no fim tudo se comprime de volta nas três barras do logo.

2. A ÚNICA COR DO FILME É O QUE OS MODELOS FIZERAM.
Tudo é preto, branco e cinza. A cor só aparece dentro dos previews, porque ela é a saída dos modelos.
Quando um preview nasce no meio do monocromo, o olhar vai direto para ele, sem nenhum efeito.

────────────────────────────────────
REPOSITÓRIO / FONTE DA VERDADE
────────────────────────────────────

Antes de desenhar qualquer coisa, inspecione o projeto real.

Leia primeiro:

  CLAUDE.md
  README.md
  design/DNA.md
  public/styles.css
  public/index.html
  public/app.js
  public/outputs.js
  public/logo.svg

Referências visuais das telas atuais:

  marketing/modelmark-telas-escuro-1920x1080.png
  marketing/modelmark-telas-claro-1920x1080.png

Infraestrutura de vídeo já existente:

  hyperframes/                      promo 20 s
  hyperframes/apresentacao/         apresentação 30 s, escura
  hyperframes/apresentacao-claro/   apresentação 30 s, clara

NÃO substitua, NÃO altere e NÃO regrida nenhum desses filmes.
NÃO force a história da apresentação de 30 s neste filme.

Crie um projeto novo e independente em:

  hyperframes/filme-15s/

Pode copiar para ele as fontes locais, GSAP, Three.js, utilitários e a base do gerador de áudio (`hyperframes/apresentacao/scripts/build-audio.mjs`). Criativamente, este é um filme novo.

Se precisar ver a interface funcionando, suba uma CÓPIA do app com `scripts/tests/_helper.js` (porta >= 4399) e use o provider `fake`.
Nunca toque na porta 4317, em `runs/`, `data/` ou `shares/`, nunca reinicie o servidor do usuário e nunca rode um CLI real. Este trabalho não pode gastar cota.

────────────────────────────────────
LINGUAGEM VISUAL REAL
────────────────────────────────────

Use o DNA v1.2. Tokens do tema escuro (master):

  Fundo:              #0A0A0A
  Superfície:         #0F0F0F
  Elevado:            #171717
  Campo:              #1A1A1A
  Borda:              #262626
  Borda forte:        #666666
  Texto:              #EDEDED
  Texto secundário:   #A3A3A3
  Texto discreto:     #858585
  Primária:           #EDEDED (texto sobre ela: #0A0A0A)

Tokens do tema claro (variante):

  Fundo e superfície: #FFFFFF
  Elevado:            #F7F7F7
  Campo:              #F2F2F2
  Borda:              #E6E6E6
  Borda forte:        #8C8C8C
  Texto:              #111111
  Texto secundário:   #474747
  Texto discreto:     #6B6B6B
  Primária:           #111111 (texto sobre ela: #FFFFFF)

Se o DNA e `public/styles.css` divergirem em uma medida, vale `public/styles.css`, que é o app real.

Tipografia:
  Geist, pesos 400, 500 e 600.
  Geist Mono somente em números e código.

Logo:
  Use o path exato de `public/logo.svg`. Ele tem três subpaths, um por barra: anime cada um separadamente.
  Não redesenhe nem aproxime o logo.

Regras do DNA que valem também no filme:

  sentence case em tudo
  sem caixa alta, sem itálico, sem tracking positivo
  sem gradiente, glassmorphism, blur, blobs ou glow
  status é só texto: sem bolinha, pílula, badge ou tag
  radius máximo de 16 px, nunca formato pílula
  métricas sem caixa: rótulo, valor, no máximo uma linha de contexto
  vírgula decimal: 1,24M, 63,3k, $2,91, 4m12s, 41%
  antes e depois no formato 34 > 41%, nunca com seta
  sem emoji e sem ponto de exclamação
  headline alinhada à esquerda, nunca hero centralizado

Exceções deste filme, e somente estas:

  a câmera pode mover, escalar e inclinar a interface
  títulos podem passar do tamanho de display, mantendo peso 500 e tracking de -0,035em
  uma superfície 3D pode ter sombreamento real de material, desde que discreto

Pense em:
grafite
papel
tinta
régua de precisão
instrumento calibrado
confiança silenciosa

NÃO pense em:
cyberpunk
cripto
neon
gamer
roxo genérico de IA
gradiente arco-íris
cérebro, robô, faísca ou qualquer clichê visual de IA

────────────────────────────────────
REGRAS DO PRODUTO NO FILME
────────────────────────────────────

Isto é crítico. O ModelMark vende neutralidade, então o filme não pode quebrá-la.

1. O filme NUNCA coroa um modelo ou fornecedor real. Sem vencedor, troféu, linha destacada ou ranking com nome real.

2. Nomes reais de modelos e ferramentas aparecem apenas ANTES de existir qualquer métrica. Quando números aparecem, as instâncias já são "Modelo A", "Modelo B" e "Modelo C". Nunca revele quem é quem.

3. Use valores sintéticos e plausíveis. Eles não podem parecer resultado de um benchmark real atribuído a um modelo real.

4. Use apenas texto para citar ferramentas e modelos. Não use logos da Anthropic, Google, OpenAI ou de qualquer outra empresa.

5. Não invente funções. O que existe e pode aparecer: mesmo prompt para várias instâncias, previews lado a lado, avaliação às cegas, tokens, custo, checklist, linha do tempo, comparativo, compartilhamento por link e votação.

6. Não afirme que o custo é exato para todos: ele é exato no Claude e estimado no agy e no Codex. A cota só é lida do Claude. Se isso não couber com honestidade em um quadro, não mostre.

7. Não exponha dados pessoais, nome de usuário, caminhos locais, token, conta da Cloudflare ou URL `*.pages.dev`.

8. As landing pages dos previews devem ser fictícias e visivelmente diferentes entre si, cada uma com a própria cor. Se forem quase iguais, a ideia de comparar perde o sentido.

────────────────────────────────────
REGRAS CRIATIVAS
────────────────────────────────────

Siga sem piedade:

1. UM PLANO = UMA IDEIA.
2. Toda cena precisa de espaço para respirar.
3. A interface é a protagonista.
4. Não espalhe texto explicativo.
5. Não use corte seco sem um motivo rítmico deliberado.
6. Prefira transições guiadas por objetos: uma forma real vira a próxima.
7. Easing premium. Nenhum movimento linear.
8. Os movimentos se sobrepõem. Os elementos não começam nem param todos no mesmo quadro.
9. Profundidade com moderação: perspectiva, parallax suave, escala, separação entre planos.
10. Nenhum efeito existe só porque é bonito.
11. Sem partículas.
12. Sem cards 3D girando à toa.
13. Sem zoom constante.
14. Sem 20 estilos de animação diferentes.
15. Sem interface quicando.
16. Sem parágrafo de marketing.
17. Não imite um comercial específico da Apple plano a plano. Capture a filosofia e a qualidade de produção.

A confiança visual vem da contenção.

────────────────────────────────────
FORMATO
────────────────────────────────────

Master:

  1920 × 1080
  60 fps
  16:9
  H.264
  duração máxima: 15,0 s
  duração-alvo: 14,0 a 15,0 s

Precisa funcionar sem som em redes sociais.

Depois que o master escuro estiver aprovado por você, gere:

  1. variante clara, predominantemente branca com detalhes em preto, a partir dos mesmos tokens
  2. variante vertical 1080 × 1920 realmente recomposta, sem simplesmente cortar o 16:9

O master é a prioridade.

────────────────────────────────────
HISTÓRIA / ARCO EMOCIONAL
────────────────────────────────────

Não é uma lista de funções. É um único pensamento contínuo:

DÚVIDA > MESMO TESTE > MEDIDA > CLAREZA > MODELMARK

A pergunta implícita é: "qual modelo eu uso?"
Mostre a resposta do produto em vez de explicá-la.

O primeiro 1,5 s já precisa parecer premium.
O primeiro momento real de produto acontece até 2 s.
Sem intro de logo de cinco segundos.

────────────────────────────────────
STORYBOARD SUGERIDO (15 s, 120 BPM)
────────────────────────────────────

Cada batida dura 0,5 s. Os momentos importantes caem na batida.
Trate isto como um ponto de partida forte, não como um molde rígido.

─────────────────
0,0 a 1,5 · O CURSOR

Fundo quase preto.
Um cursor de 1 px pisca uma vez, em silêncio.
Ele se estende e vira a linha de base do campo de prompt real.
Um prompt curto é digitado em ritmo humano.

Nenhum outro texto.

─────────────────
1,5 a 5,0 · UM PROMPT, TRÊS INSTÂNCIAS

O momento-chave do filme.

No clique de "Rodar benchmark", o campo de prompt se divide em três colunas, com a geometria exata das três barras do logo.
As colunas se abrem e se tornam os cards reais de instância, cada um com nome de ferramenta e modelo.
O mesmo texto do prompt desce pelas três ao mesmo tempo, para mostrar que é idêntico.

Os previews começam a se construir, cada um em seu ritmo. A primeira cor do filme aparece aqui.

Texto possível: "Mesmo prompt."

─────────────────
5,0 a 8,5 · ÀS CEGAS

Sem trocar de tela. A câmera se aproxima da linha de título dos cards.
Os nomes reais são substituídos por "Modelo A", "Modelo B" e "Modelo C", com uma máscara precisa, um card de cada vez.
Os cards trocam de lugar uma única vez, em movimento pesado e limpo.

A partir daqui ninguém sabe quem é quem. O ritmo fica mais calmo.

Texto possível: "Sem saber quem é quem."

─────────────────
8,5 a 12,0 · A MEDIDA

As métricas no rodapé de cada card se soltam e deslizam até se alinharem em colunas.
Os três cards se achatam nas três linhas da tabela Comparativo real.
Os números resolvem em Geist Mono, com tabular-nums, sem contador exagerado.
Uma barra de progresso de 4 px ou a coluna de checklist fecha o movimento.

Nenhuma linha é destacada como vencedora.

Texto possível: "Medido, não achado."

─────────────────
12,0 a 15,0 · ASSINATURA

A câmera recua.
As três linhas da tabela giram 90° como uma peça usinada e se comprimem nas três barras do logo.
A escuridão volta em volta dele.
O nome ModelMark resolve ao lado do logo, com composição alinhada à esquerda.
Uma frase curta abaixo.

Avalie estas opções e escolha com base no posicionamento real:

  "Mesmo prompt, vários modelos, lado a lado." (a frase oficial do README)
  "Compare antes de escolher."
  "Meça. Depois escolha."

O último quadro fica parado por pelo menos 0,8 s.
Termine com confiança, sem CTA gigante.

────────────────────────────────────
TRANSIÇÕES
────────────────────────────────────

Esta é uma das partes mais importantes.
Quero transições que façam a pessoa pensar:

"Claro que a próxima cena veio daquilo."

Bom:

  cursor vira linha de base do campo
  campo se divide nas três barras
  barra vira card
  rodapé do card vira linha da tabela
  número do card vira célula da tabela
  linha da tabela vira barra do logo
  geometria compartilhada e máscaras com formas reais do produto

Ruim:

  crossfade
  wipe aleatório
  giro
  glitch
  whip-pan a cada dois segundos
  slide-left genérico de SaaS
  zoom com blur

────────────────────────────────────
MOVIMENTO
────────────────────────────────────

O movimento precisa ter peso.

Use curvas próximas de cubic-bezier(0.16, 1, 0.3, 1) quando fizer sentido.

Prefira:

  antecipação
  overshoot abaixo de 2%
  assentamento
  continuidade de movimento
  velocidade compartilhada entre cenas

Evite elasticidade de desenho animado.
A câmera deve parecer uma filmagem macro de um objeto físico caro, embora seja software.

────────────────────────────────────
LUZ / MATERIAL
────────────────────────────────────

O DNA proíbe glow, blur e gradiente, então a sensação de luz vem de valor e geometria:

  contraste entre os níveis de cinza dos tokens
  bordas de 1 px que se acendem de #262626 até #666666 no momento certo
  uma linha fina que percorre a aresta de uma superfície, como um reflexo especular
  sombreamento real e discreto de material, apenas em superfícies 3D

A interface fica sempre nítida.
Não desfoque o produto para parecer cinematográfico.

────────────────────────────────────
TIPOGRAFIA
────────────────────────────────────

Muito pouco texto, sempre em português do Brasil.
Nenhuma frase compete com o produto.
No máximo 3 ou 4 palavras por cena, em uma linha.
A tipografia pode crescer muito e virar um dispositivo de transição.
Evite o comportamento genérico de animar cada palavra separadamente: o texto se move como um objeto desenhado.

────────────────────────────────────
SOM / RITMO
────────────────────────────────────

Corte a 120 BPM: premium, cinético, sofisticado, nunca frenético.

A trilha também é código: sintetizada em Node a partir de senoides e ruído, em um script próprio do filme. Não use nenhum áudio externo.

Linguagem sonora:

  impacto grave e suave nas revelações principais
  cliques táteis e contidos na interface
  tique tonal metálico quando uma forma encaixa
  três notas, uma por instância, na divisão em três barras
  as mesmas três notas formam um acorde resolvido no logo

Evite:

  boom de trailer
  riser de EDM
  whoosh em todo lugar
  som de "interface tecnológica" de banco de áudio
  grave agressivo

Sincronize os eventos de áudio com os mesmos tempos usados na animação, a partir de uma única tabela de marcações.

────────────────────────────────────
IMPLEMENTAÇÃO
────────────────────────────────────

Trabalhe somente em `hyperframes/filme-15s/`.

Estrutura limpa, com primitivas reutilizáveis para:

  superfície de câmera
  moldura do produto
  transições com máscara
  revelação de texto
  revelação de regiões da interface
  elementos compartilhados entre cenas

Recrie as telas em HTML e CSS com os tokens reais, para que cada região possa ser animada. Não escale screenshots gigantes.
O resultado ainda precisa ser reconhecível como o ModelMark.

Evite um único arquivo de 1.500 linhas.

A animação precisa ser determinística e guiada pela timeline do GSAP.
Sem setTimeout, sem Math.random sem semente, sem depender do relógio.
Mantenha 60 fps em todo o filme.

Fixe a versão `hyperframes@0.9.72`, a mesma dos outros filmes. Consulte a ajuda do CLI para as opções de render em vez de supor.

────────────────────────────────────
NÃO PARE NA PRIMEIRA IMPLEMENTAÇÃO
────────────────────────────────────

Esta é uma tarefa visual. Você PRECISA revisar o resultado renderizado.

Fluxo obrigatório:

1. Inspecione o repositório, a marca e o produto.

2. Escreva um storyboard conciso com:
   - tempos exatos
   - visual-chave
   - lógica da transição
   - texto
   - ritmo emocional

3. Implemente.

4. Rode `hyperframes check`.

5. Renderize quadros representativos em aproximadamente:
   0,0 s
   1,0 s
   2,5 s
   4,5 s
   6,5 s
   8,5 s
   10,5 s
   12,5 s
   14,0 s
   14,8 s

6. OLHE ESSAS IMAGENS.

Não confirme apenas que o render terminou. Pergunte:

   Parece um filme de produto de nível Apple?
   Alguma coisa parece template?
   Tem coisa demais na tela?
   A interface está legível?
   As transições têm ligação lógica?
   O monocromo parece caro ou só parece vazio?
   A cor dos previews é a única cor na tela?
   Algum quadro sugere um modelo vencedor?
   Todo quadro está composto?

7. Corrija as fraquezas visuais.

8. Renderize o filme completo.

9. Extraia com ffmpeg vários quadros exatos do MP4 final e inspecione esses quadros, não apenas capturas do navegador.

10. Confira no MP4 final com ffprobe a resolução, o fps, o codec e a duração.

11. Itere de novo se necessário.

Não declare sucesso porque compilou. O entregável é o FILME.

────────────────────────────────────
BARRA DE QUALIDADE
────────────────────────────────────

Rejeite seu próprio resultado se parecer:

  um template de SaaS
  uma animação de PowerPoint
  uma gravação de tela de site
  uma demo genérica de HyperFrames
  um anúncio de cripto
  um promo gerado por IA
  cinco screenshots deslizando
  marketing em excesso
  uma propaganda a favor de um modelo específico

Todo quadro importante deve ser bom o bastante para virar um anúncio estático.

Prefiro 3 momentos visuais extraordinários a 10 animações medianas de funções.

────────────────────────────────────
ENTREGÁVEIS
────────────────────────────────────

Salve tudo em `hyperframes/filme-15s/out/`:

  1. Storyboard final
  2. MP4 master 1920 × 1080, 60 fps
  3. Pôster (quadro final)
  4. Contact sheet com quadros representativos do filme
  5. Variantes clara e vertical, se o master estiver aprovado

E informe na resposta final:

  1. Duração exata
  2. Telas e assets reais do ModelMark usados
  3. Explicação breve da linguagem de movimento
  4. Concessões visuais restantes
  5. Comandos para reproduzir o render

Não faça deploy.
Não rode `hyperframes publish`.
Não faça commit.
Não altere o app, os dados locais nem os filmes existentes.

Vá com tudo na criatividade, mas com contenção implacável.

Faça o ModelMark parecer caro.
