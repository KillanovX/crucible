// Gera o brandbook do ModelMark: node design/brandbook/build.js
// Sem dependências. Precisa de um Chrome/Edge/Chromium (MM_BROWSER aponta outro executável).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const DIR = __dirname;
const HTML = path.join(DIR, 'brandbook.html');
const PDF = path.join(DIR, 'ModelMark-brandbook.pdf');
const FONTS = '../../hyperframes/assets/fonts';
const SHOTS = '../../marketing';

// ---------- marca e tokens (mesmos valores de design/DNA.md e public/) ----------
const M = 'M4 5L10 11V27H4V5ZM13 14L16 17L19 14V27H13V14ZM22 11L28 5V27H22V11Z';
const M_APP = 'M8 8L12 12V24H8V8ZM14 14L16 16L18 14V24H14V14ZM20 12L24 8V24H20V12Z';
const L = { bg: '#FFFFFF', surface: '#FFFFFF', elevated: '#F7F7F7', field: '#F2F2F2', border: '#E6E6E6', 'border-strong': '#8C8C8C', 'text-muted': '#6B6B6B', 'text-secondary': '#474747', text: '#111111', primary: '#111111', 'on-primary': '#FFFFFF', 'primary-hover': '#333333', 'primary-active': '#4D4D4D', 'field-hover': '#EDEDED', success: '#17784C', warning: '#8C5E00', danger: '#CA2A30' };
const D = { bg: '#0A0A0A', surface: '#0F0F0F', elevated: '#171717', field: '#1A1A1A', border: '#262626', 'border-strong': '#666666', 'text-muted': '#858585', 'text-secondary': '#A3A3A3', text: '#EDEDED', primary: '#EDEDED', 'on-primary': '#0A0A0A', 'primary-hover': '#CFCFCF', 'primary-active': '#B3B3B3', 'field-hover': '#1E1E1E', success: '#3DD68C', warning: '#E8B931', danger: '#FF6369' };

const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const lum = h => { const [r, g, b] = rgb(h).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const fmt = n => n.toFixed(2).replace('.', ',') + ':1';

const sym = (size, color = 'currentColor', extra = '') => `<svg width="${size}" height="${size}" viewBox="0 0 32 32" ${extra} aria-hidden="true"><path fill="${color}" d="${M}"/></svg>`;
const appIcon = (size, bg, fg) => `<svg width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="${bg}"/><path fill="${fg}" d="${M_APP}"/></svg>`;
const lockup = (k = 1, color = 'currentColor') => `<span class="lockup" style="gap:${8 * k}px;font-size:${14 * k}px;line-height:${20 * k}px;color:${color}">${sym(20 * k, color)}<span>ModelMark</span></span>`;
const ico = d => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICONS = {
  Rodar: '<path d="M7 4l13 8-13 8z"/>', Confirmar: '<path d="M4 12l5 5L20 6"/>', Fechar: '<path d="M6 6l12 12M18 6L6 18"/>', Abrir: '<path d="M6 9l6 6 6-6"/>',
  Buscar: '<circle cx="11" cy="11" r="7"/><path d="M16 16l5 5"/>', Tempo: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  Copiar: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>', Compartilhar: '<path d="M12 3v12M7 8l5-5 5 5M5 14v7h14v-7"/>',
};

const table = (heads, rows, numCols = []) => `<table><thead><tr>${heads.map((h, i) => `<th class="${numCols.includes(i) ? 'r' : ''}">${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td class="${numCols.includes(i) ? 'r num' : ''}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const swatch = (t, name) => { const h = t[name]; return `<div class="sw"><div class="chip" style="background:${h};${lum(h) > 0.8 || (t === D && lum(h) < 0.03) ? `box-shadow:inset 0 0 0 1px ${t.border}` : ''}"></div><div class="t-cap">${name}</div><div class="num c2">${h}</div><div class="num c3">${rgb(h).join(' ')}</div></div>`; };
const NEUTRAL = ['bg', 'surface', 'elevated', 'field', 'border', 'border-strong', 'text-muted', 'text-secondary', 'text', 'primary'];

const misuse = [
  ['Aplicar cor', sym(64, '#2F6FED')],
  ['Usar gradiente', `<svg width="64" height="64" viewBox="0 0 32 32"><defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2F6FED"/><stop offset="1" stop-color="#17A67A"/></linearGradient></defs><path fill="url(#g1)" d="${M}"/></svg>`],
  ['Distorcer', `<svg width="112" height="48" viewBox="0 0 32 32" preserveAspectRatio="none"><path fill="currentColor" d="${M}"/></svg>`],
  ['Girar', sym(64, 'currentColor', 'style="transform:rotate(-16deg)"')],
  ['Aplicar sombra', sym(64, 'currentColor', 'style="filter:drop-shadow(4px 6px 3px rgba(0,0,0,.45))"')],
  ['Usar só contorno', `<svg width="64" height="64" viewBox="0 0 32 32"><path fill="none" stroke="currentColor" stroke-width=".8" d="${M}"/></svg>`],
  ['Pôr em forma colorida', `<span style="display:inline-flex;padding:12px;background:#2F6FED;border-radius:32px">${sym(40, '#FFFFFF')}</span>`],
  ['Redesenhar as colunas', `<svg width="64" height="64" viewBox="0 0 32 32"><path fill="currentColor" d="M4 5H10V27H4ZM13 5H19V27H13ZM22 5H28V27H22Z"/></svg>`],
];

// ---------- páginas ----------
const pages = [];
const page = (section, title, fact, html, opt = {}) => pages.push({ section, title, fact, html, ...opt });

page('Marca', 'A marca em uma frase', 'O que o ModelMark é e o que entrega', `
<div class="cols c-2-1"><div class="stack-l">
  <p class="display">Mesmo prompt, vários modelos, lado a lado.</p>
  <p class="lead">O ModelMark é um app local que roda o mesmo pedido em várias instâncias de CLIs de agente, mede tokens, custo e cota, mostra os resultados lado a lado e compartilha por link.</p>
</div><div class="stack">
  <h3>Para quem</h3><p class="c2">Quem usa agentes de código e precisa escolher modelo, esforço e modo com dados do próprio trabalho.</p>
  <h3>Papel da marca</h3><p class="c2">Ser o instrumento de medição: discreto, preciso e sem preferência por nenhum modelo.</p>
</div></div>
<div class="metrics mt">
  <div><span class="t-cap c3">Ferramentas validadas</span><b class="num">3</b><small class="c2">Claude Code, Antigravity e Codex</small></div>
  <div><span class="t-cap c3">Prompts na biblioteca</span><b class="num">15</b><small class="c2">com checklist de avaliação</small></div>
  <div><span class="t-cap c3">Tipos de benchmark</span><b class="num">8</b><small class="c2">de web a vídeo e SQL</small></div>
  <div><span class="t-cap c3">Dependências</span><b class="num">0</b><small class="c2">só Node 18+</small></div>
</div>`);

page('Marca', 'Quatro princípios', 'Toda decisão de marca passa por eles', `
<div class="grid-2">
  <div><h2>Neutralidade</h2><p class="c2">Mesmo prompt, mesmas regras, mesmas permissões e mesmo tempo limite. A marca nunca favorece um modelo, nem em cor, ordem ou destaque.</p><small class="c3">Na prática: a ordem de execução é sorteada.</small></div>
  <div><h2>Medição</h2><p class="c2">O número vem antes da opinião. Sempre que houver um valor exato, ele aparece com a unidade.</p><small class="c3">Na prática: <span class="num">26 &gt; 41%</span> no lugar de "gastou bastante".</small></div>
  <div><h2>Honestidade</h2><p class="c2">A marca diz o que sabe e o que não sabe. Estimativa é chamada de estimativa, e verificação parcial é chamada de parcial.</p><small class="c3">Na prática: custo no agy e no Codex aparece como estimado.</small></div>
  <div><h2>Autonomia</h2><p class="c2">Roda na máquina de quem usa, sem conta e sem instalar pacotes. Quem compartilha usa a própria conta da Cloudflare.</p><small class="c3">Na prática: nenhuma conta ou endereço fixo no código.</small></div>
</div>`);

page('Marca', 'Voz e tom', 'Fala como um relatório bem escrito', `
<div class="cols c-1-2"><div class="stack">
  <p class="lead">A voz é factual e específica. Prefere o número exato ao adjetivo e uma frase curta a um parágrafo.</p>
  <p class="c2">Português do Brasil é o idioma padrão. Sentence case em tudo, sem ponto de exclamação e sem emoji.</p>
</div>${table(['Atributo', 'Somos', 'Não somos'], [
  ['Factual', 'Mostramos o que foi medido', 'Promocionais'],
  ['Específica', 'Citamos número, arquivo e unidade', 'Vagos'],
  ['Direta', 'Uma ideia por frase', 'Prolixos'],
  ['Honesta', 'Declaramos limites e estimativas', 'Absolutos'],
  ['Calma', 'Erro tem causa e correção', 'Alarmistas ou informais'],
])}</div>`);

page('Marca', 'Como escrever', 'Exemplos para interface e divulgação', table(['Situação', 'Evite', 'Use'], [
  ['Erro', 'Ops, algo deu errado', 'Modelo não encontrado em providers.json.'],
  ['Ação', 'Clique aqui para iniciar', 'Rodar benchmark'],
  ['Estado vazio', 'Nada por aqui ainda', 'Escolha um prompt para rodar o primeiro benchmark.'],
  ['Divulgação', 'A plataforma poderosa e revolucionária', 'Rode o mesmo prompt em vários modelos e compare.'],
  ['Custo', 'Custo: US$ 2.91', '<span class="num">$2,91</span> estimado'],
  ['Antes e depois', '26 → 41%', '<span class="num">26 &gt; 41%</span>'],
  ['Título', 'Histórico E Uso!', 'Histórico e uso'],
  ['Data', '11/13/26', '<span class="num">13 nov 2026</span>'],
]));

page('Logo', 'O símbolo', 'Três colunas formam um M', `
<div class="cols c-1-1 center"><div class="concept">
  <svg width="220" height="160" viewBox="0 0 44 32"><path fill="var(--border-strong)" d="M4 5L10 11V27H4V5Z"/><path fill="var(--border-strong)" transform="translate(4 0)" d="M13 14L16 17L19 14V27H13V14Z"/><path fill="var(--border-strong)" transform="translate(8 0)" d="M22 11L28 5V27H22V11Z"/></svg>
  ${sym(160)}
</div><div class="stack">
  <h2>Comparar é a ideia central</h2>
  <p class="c2">Cada coluna representa um resultado. Elas têm a mesma largura e a mesma base, como instâncias que recebem as mesmas condições.</p>
  <p class="c2">Lado a lado, as três formam a inicial do nome. As diagonais do topo desenham o M sem precisar de um traço que una as colunas.</p>
  <p class="c2">A forma também lembra um gráfico de barras, o formato mais direto de comparar medidas.</p>
</div></div>`);

const gridLines = Array.from({ length: 33 }, (_, i) => `<path d="M${i} 0V32M0 ${i}H32" stroke="var(--border)" stroke-width="${i % 4 ? 0.03 : 0.07}"/>`).join('');
page('Logo', 'Construção', 'Grade de 32 unidades', `
<div class="cols c-1-1 center"><svg width="424" height="424" viewBox="0 0 32 32">${gridLines}<path fill="var(--text)" d="${M}"/></svg>
${table(['Medida', 'Unidades'], [['Quadro', '32 × 32'], ['Largura de cada coluna', '6'], ['Vão entre colunas', '3'], ['Altura externa', '22'], ['Margem lateral', '4'], ['Margem superior e inferior', '5'], ['Ângulo das diagonais', '45°']], [1])}</div>`);

page('Logo', 'Logotipo', 'Símbolo e nome em Geist 600', `
<div class="cols c-1-1"><div class="stack-l">
  <div class="stage tall">${lockup(3.2)}</div>
  <p class="c2">O nome é sempre uma palavra, com M maiúsculos: ModelMark. Proporção fixa de símbolo, vão e texto: <span class="num">20 : 8 : 14</span>.</p>
</div><div class="stack-l">
  <div class="stage tall"><div class="clear">${lockup(2)}</div></div>
  ${table(['Regra', 'Valor'], [['Área de proteção', 'metade do símbolo'], ['Mínimo do logotipo em tela', '<span class="num">20 px</span> de símbolo'], ['Mínimo do símbolo em tela', '<span class="num">16 px</span>'], ['Mínimo do símbolo impresso', '<span class="num">5 mm</span>']])}
</div></div>`);

page('Logo', 'Versões', 'A marca só existe em preto ou claro', `
<div class="grid-4">
  <div><div class="stage" style="background:#FFF;box-shadow:inset 0 0 0 1px #E6E6E6;color:#111">${lockup(1.6, '#111111')}</div><h3>Sobre claro</h3><small class="num c2">#111111</small></div>
  <div><div class="stage" style="background:#0A0A0A;color:#EDEDED">${lockup(1.6, '#EDEDED')}</div><h3>Sobre escuro</h3><small class="num c2">#EDEDED</small></div>
  <div><div class="stage" style="background:#F7F7F7">${appIcon(80, '#111111', '#FFFFFF')}</div><h3>Ícone do app, claro</h3><small class="c2">Quadro com raio de 8 em 32</small></div>
  <div><div class="stage" style="background:#0A0A0A">${appIcon(80, '#EDEDED', '#0A0A0A')}</div><h3>Ícone do app, escuro</h3><small class="c2">Mesma forma, tons invertidos</small></div>
</div>
<p class="c2 mt">Use o ícone do app em favicon, atalho e avatar. Nele as colunas têm desenho próprio, mais compacto, para continuar legível em tamanhos pequenos.</p>`);

page('Logo', 'Usos incorretos', 'O símbolo não muda', `<div class="grid-4 misuse">${misuse.map(([t, s]) => `<div><div class="stage small">${s}</div><small class="c2">${t}</small></div>`).join('')}</div>`);

page('Cor', 'Neutros no tema claro', 'Ocupam pelo menos 90% da área', `<div class="swatches">${NEUTRAL.map(n => swatch(L, n)).join('')}</div>`);
page('Cor', 'Neutros no tema escuro', 'A elevação sobe a luminosidade', `<div class="swatches">${NEUTRAL.map(n => swatch(D, n)).join('')}</div>`, { dark: true });

page('Cor', 'Proporção e cores semânticas', 'Cor só quando muda a decisão', `
<div class="stack-l">
<div><div class="ratio"><i style="flex:90;background:var(--field)"></i><i style="flex:5;background:var(--text-muted)"></i><i style="flex:5;background:var(--text)"></i></div>
<div class="ratio-l"><small style="flex:90" class="c2">Neutros, no mínimo <span class="num">90%</span></small><small class="c2">Primária, no máximo <span class="num">5%</span></small></div></div>
<div class="cols c-1-1">
  ${[['Tema claro', L, ''], ['Tema escuro', D, 'dark-box']].map(([n, t, c]) => `<div class="sem ${c}" style="background:${t.surface};color:${t.text}"><h3>${n}</h3>
  ${[['Sucesso', 'success', 'Passou em 15 de 15 testes'], ['Atenção', 'warning', 'Poucas amostras'], ['Erro', 'danger', 'Tempo limite atingido']].map(([a, k, x]) => `<div class="sem-row"><span style="color:${t['text-secondary']}">${a}</span><span style="color:${t[k]};font-weight:500">${x}</span><span class="num" style="color:${t['text-secondary']}">${t[k]}</span></div>`).join('')}</div>`).join('')}
</div>
<p class="c2">Cores semânticas aparecem só em texto ou borda. A marca não tem cor de destaque: a primária é o próprio tom do texto.</p>
</div>`);

const cRow = (n, a, b) => [n, fmt(ratio(L[a], L[b])), fmt(ratio(D[a], D[b]))];
page('Cor', 'Contraste', 'Calculado pela fórmula WCAG 2.x', `
<div class="cols c-2-1">${table(['Par', 'Claro', 'Escuro'], [
  cRow('Texto sobre fundo', 'text', 'bg'), cRow('Texto secundário sobre superfície', 'text-secondary', 'surface'), cRow('Texto apagado sobre elevado', 'text-muted', 'elevated'),
  cRow('Texto apagado sobre campo', 'text-muted', 'field'), cRow('Texto do botão primário', 'on-primary', 'primary'), cRow('Sucesso sobre superfície', 'success', 'surface'),
  cRow('Atenção sobre superfície', 'warning', 'surface'), cRow('Erro sobre superfície', 'danger', 'surface'),
], [1, 2])}<div class="stack"><h2>Mínimos</h2><p class="c2">Texto precisa de pelo menos <span class="num">4,5:1</span> sobre o fundo onde aparece, inclusive placeholder.</p><p class="c2">Indicador de foco precisa de pelo menos <span class="num">3:1</span> sobre campo e superfície.</p></div></div>`);

page('Tipografia', 'Famílias', 'Geist para texto, Geist Mono para números', `
<div class="cols c-1-1"><div class="stack-l"><div class="spec">Aa</div><div><h2>Geist</h2><p class="c2">Interface, títulos e texto corrido. Pesos 400, 500 e 600.</p></div>
<div class="weights"><span style="font-weight:400">Regular 400</span><span style="font-weight:500">Medium 500</span><span style="font-weight:600">Semibold 600</span></div>
<p class="c2">ABCDEFGHIJKLMNOPQRSTUVWXYZ<br>abcdefghijklmnopqrstuvwxyz àáâãçéêíóôõú</p></div>
<div class="stack-l"><div class="spec num">0,1</div><div><h2>Geist Mono</h2><p class="c2">Só números e código. Pesos 400 e 500.</p></div>
<div class="weights num"><span style="font-weight:400">1,24M</span><span style="font-weight:500">$2,91</span><span style="font-weight:400">4m12s</span></div>
<p class="num c2">0123456789<br>$ % + − : , . / #</p></div></div>`);

page('Tipografia', 'Escala', 'Exatamente sete níveis', `<div class="scale">${[
  ['Display', '44/48', '500', '−0,035em', 'display', 'Lado a lado'], ['h1', '24/32', '500', '−0,02em', 'h1x', 'Histórico e uso'], ['h2', '16/24', '500', '−0,01em', 'h2x', 'Comparativo'],
  ['h3', '14/20', '600', '0', 'h3x', 'Configuração'], ['Body', '14/20', '400', '0', '', 'Mesmo prompt para todas as instâncias.'], ['Small', '13/20', '400', '0', 'smallx', 'Reinicia em 3h12'], ['Caption', '12/16', '500', '0', 't-cap', 'Cota de 5 horas'],
].map(([n, s, w, l, c, x]) => `<div class="scale-row"><span class="t-cap c3">${n}</span><span class="${c}">${x}</span><span class="num c2 r">${s}</span><span class="num c2 r">${w}</span><span class="num c2 r">${l}</span></div>`).join('')}</div>
<p class="c2 mt">Hierarquia vem só de tamanho e peso. Sem caixa alta, sem itálico e sem tracking positivo.</p>`);

page('Tipografia', 'Números e formatos', 'O número é o conteúdo principal', `
<div class="metrics"><div><span class="t-cap c3">Tokens</span><b class="num">1,24M</b><small class="c2">entrada e saída</small></div><div><span class="t-cap c3">Custo</span><b class="num">$2,91</b><small class="c2">equivalente em API</small></div><div><span class="t-cap c3">Tempo</span><b class="num">4m12s</b><small class="c2">média por instância</small></div><div><span class="t-cap c3">Cota de 5 horas</span><b class="num">26 &gt; 41%</b><small class="c2 num">+15 pp</small></div></div>
<div class="mt">${table(['Tipo', 'Formato', 'Regra'], [['Decimal', '<span class="num">63,3k</span>', 'Sempre vírgula'], ['Moeda', '<span class="num">$0,62</span>', 'Símbolo colado ao valor'], ['Duração', '<span class="num">4m12s</span>', 'Sem espaço entre as unidades'], ['Variação', '<span class="num">+7 pp</span>', 'Sinal explícito, na linha de baixo'], ['Data', '<span class="num">13 nov 2026</span>', 'Mês abreviado em minúsculas']])}</div>`);

page('Sistema', 'Grid e espaçamento', 'Tudo é múltiplo de 4', `
<div class="spaces">${[4, 8, 12, 16, 20, 24, 32, 40, 48, 64].map(n => `<div><i style="width:${n}px;height:${n}px"></i><span class="num c2">${n}</span></div>`).join('')}</div>
<div class="cols c-1-1 mt">${table(['Medida', 'Valor'], [['Altura de controle', '36'], ['Linha de tabela', '40'], ['Item de navegação', '32'], ['Espaço entre blocos', '24']], [1])}${table(['Medida', 'Valor'], [['Padding de conteúdo', '32'], ['Padding de painel', '20'], ['Raio de controle e painel', '4 e 8'], ['Raio de modal', '12']], [1])}</div>
<p class="c2 mt">Seções se separam por espaço, nunca por linha divisória.</p>`);

page('Sistema', 'Forma e ícones', 'Pouca forma, nenhum enfeite', `
<div class="cols c-1-1"><div class="stack-l"><h2>Raio</h2><div class="radii">${[[4, 'Controle'], [8, 'Painel e menu'], [12, 'Modal']].map(([r, n]) => `<div><i style="border-radius:${r}px"></i><span class="num">${r}</span><small class="c2">${n}</small></div>`).join('')}</div>
<p class="c2">Raio máximo de <span class="num">16 px</span>. Sem pílula, sem gradiente e sem sombra em painel. Sombra só em overlay, com uma camada.</p></div>
<div class="stack-l"><h2>Ícones</h2><div class="icons">${Object.entries(ICONS).map(([n, d]) => `<div>${ico(d)}<small class="c2">${n}</small></div>`).join('')}</div>
<p class="c2">Contorno de <span class="num">1,5 px</span>, pontas arredondadas, <span class="num">16 px</span> e cor do texto. Nunca dentro de quadrado ou círculo colorido.</p></div></div>`);

page('Sistema', 'Componentes', 'Controles preenchidos, sem borda', `
<div class="cols c-1-1"><div class="stack-l">
  <div><h3 class="mb">Botões</h3><div class="row"><span class="btn pri">${ico(ICONS.Rodar)}Rodar benchmark</span><span class="btn sec">Compartilhar</span><span class="btn txt">Ver log</span><span class="btn dis">Retomar</span></div></div>
  <div class="two"><div><label>Modelo</label><div class="input"><span>claude-opus-5-5</span>${ico(ICONS.Abrir)}</div></div><div><label>Tempo limite</label><div class="input focus"><span class="num">20 min</span></div></div></div>
  <div class="quota"><div class="row sb"><span class="t-cap">Cota de 5 horas</span><span class="t-cap num">41%</span></div><div class="meter"><i style="width:41%"></i></div></div>
</div><div>${table(['Modelo', 'Tempo', 'Custo', 'Checklist'], [['Modelo A', '9s', '$0,62', '14/15'], ['Modelo B', '6s', '$0,21', '12/15'], ['Modelo C', '8s', '$1,14', '15/15'], ['Modelo D', '8s', 'sem preço', '13/15']], [1, 2, 3])}<small class="c3 block">Valores ilustrativos.</small></div></div>`);

page('Sistema', 'Status', 'Status é só texto', `
<div class="cols c-2-1">${table(['Estado', 'Exemplo', 'Cor', 'Peso'], [
  ['Normal ou concluído', '<span style="color:var(--text-secondary)">Concluído</span>', 'text-secondary', '400'],
  ['Em andamento', '<span style="font-weight:500">Rodando</span>', 'text', '500'],
  ['Atenção', '<span style="color:var(--warning);font-weight:500">Parcial</span>', 'warning', '500'],
  ['Erro', '<span style="color:var(--danger);font-weight:500">Falhou</span>', 'danger', '500'],
], [3])}<div class="stack"><h2>Proibido em status</h2><p class="c2">Bolinha, pílula, badge, tag ou ícone ao lado do texto.</p><p class="c2">Contador também é texto: <span class="num">5</span> instâncias.</p></div></div>`);

page('Aplicação', 'A marca no produto', 'Telas do app no tema escuro', `<img class="full" src="${SHOTS}/modelmark-telas-escuro-1920x1080.png" alt="">`, { bleed: true, dark: true });
page('Aplicação', 'Peças de divulgação', 'Mesmas regras em qualquer formato', `
<div class="cols c-pieces"><img class="wide" src="${SHOTS}/modelmark-telas-claro-1920x1080.png" alt=""><img class="tall-img" src="${SHOTS}/modelmark-telas-escuro-1080x1920.png" alt="">
<div class="stack"><h2>Regras</h2><p class="c2">Mostre a tela real, com dados reais ou marcados como exemplo.</p><p class="c2">Título à esquerda, sem hero centralizado.</p><p class="c2">Compare modelos sem declarar um vencedor fora do contexto medido.</p><p class="c2">Formatos atuais: <span class="num">16:9</span> e <span class="num">9:16</span>, nos temas claro e escuro.</p></div></div>`);

page('Aplicação', 'Checklist da marca', 'Antes de publicar qualquer peça', `<div class="checks">${[
  'O logotipo está em preto ou claro, sem efeitos.', 'A área de proteção e o tamanho mínimo foram respeitados.', 'Só aparecem Geist e Geist Mono, nos pesos permitidos.', 'Mono está só em números e código.',
  'Não há caixa alta, itálico, emoji ou ponto de exclamação.', 'Não há gradiente, blur, pílula ou sombra em painel.', 'Neutros ocupam pelo menos 90% da área.', 'Todo texto tem contraste de pelo menos 4,5:1.',
  'Números usam vírgula decimal e unidade.', 'Estimativas estão identificadas como estimativas.', 'Nenhum modelo recebe destaque sem medição.', 'A peça funciona nos temas claro e escuro.',
].map(t => `<div>${ico(ICONS.Confirmar)}<span>${t}</span></div>`).join('')}</div>`);

// ---------- montagem ----------
const OFFSET = 2; // capa e sumário
const firstPage = {};
pages.forEach((p, i) => { if (!firstPage[p.section]) firstPage[p.section] = i + OFFSET + 1; });
const about = { Marca: 'Essência, princípios e voz', Logo: 'Símbolo, construção e usos', Cor: 'Paleta, proporção e contraste', Tipografia: 'Famílias, escala e números', Sistema: 'Grid, forma e componentes', 'Aplicação': 'Produto, divulgação e checklist' };

const cover = `<section class="p dark cover"><div class="cover-mark">${sym(760)}</div><div class="cover-top">${lockup(1.2)}</div><div class="cover-txt"><h1 class="display">Brandbook</h1><p class="c2">Versão 1.0, novembro de 2026</p></div></section>`;
const toc = `<section class="p"><header><h1 class="display">Sumário</h1></header><div class="toc">${Object.entries(firstPage).map(([s, n], i) => `<div><span class="num c3">${i + 1}</span><h2>${s}</h2><span class="c2">${about[s]}</span><span class="num r">${n}</span></div>`).join('')}</div><footer><span>ModelMark brandbook</span><span class="num">2</span></footer></section>`;
const body = pages.map((p, i) => p.bleed
  ? `<section class="p dark bleed">${p.html}<div class="bleed-cap"><h1 class="h1x">${p.title}</h1><small>${p.fact}</small></div></section>`
  : `<section class="p ${p.dark ? 'dark' : ''}"><header><h1 class="display">${p.title}</h1><p class="c2">${p.fact}</p></header><div class="content">${p.html}</div><footer><span>${p.section}</span><span class="num">${i + OFFSET + 1}</span></footer></section>`).join('\n');
const back = `<section class="p dark back">${sym(64)}<p class="display">Mesmo prompt, vários modelos, lado a lado.</p><small class="c2">Regras completas em design/DNA.md</small></section>`;

const face = (f, w, file) => `@font-face{font-family:'${f}';font-weight:${w};src:url('${FONTS}/${file}-${w}.woff2') format('woff2')}`;
const vars = t => Object.entries(t).map(([k, v]) => `--${k}:${v}`).join(';');
const css = `${[400, 500, 600].map(w => face('Geist', w, 'geist')).join('')}${[400, 500].map(w => face('Geist Mono', w, 'geist-mono')).join('')}
@page{size:1120px 632px;margin:0}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}html,body{margin:0;background:#fff}
h1,h2,h3,p{margin:0}.p{${vars(L)};position:relative;width:1120px;height:632px;overflow:hidden;padding:40px 48px 56px;background:var(--bg);color:var(--text);font:400 14px/20px Geist,sans-serif;break-after:page;font-kerning:normal}
.p.dark{${vars(D)}}.p:last-child{break-after:auto}header{display:flex;flex-direction:column;gap:4px;margin-bottom:32px}.display{font-size:44px;line-height:48px;font-weight:500;letter-spacing:-.035em}
.h1x{font-size:24px;line-height:32px;font-weight:500;letter-spacing:-.02em}.h2x,h2{font-size:16px;line-height:24px;font-weight:500;letter-spacing:-.01em}.h3x,h3{font-size:14px;line-height:20px;font-weight:600}small,.smallx{font-size:13px;line-height:20px}.t-cap,th,label{font-size:12px;line-height:16px;font-weight:500}
.num{font-family:'Geist Mono',monospace;font-variant-numeric:tabular-nums}.c2{color:var(--text-secondary)}.c3{color:var(--text-muted)}.r{text-align:right}.block{display:block;margin-top:12px}.mt{margin-top:32px}.mb{margin-bottom:12px}
footer{position:absolute;left:48px;right:48px;bottom:24px;display:flex;justify-content:space-between;color:var(--text-muted);font-size:12px;line-height:16px;font-weight:500}
.lockup{display:inline-flex;align-items:center;font-weight:600}.cols{display:grid;gap:48px}.c-1-1{grid-template-columns:1fr 1fr}.c-2-1{grid-template-columns:2fr 1fr}.c-1-2{grid-template-columns:1fr 2fr}.center{align-items:center}.stack{display:flex;flex-direction:column;gap:12px}.stack-l{display:flex;flex-direction:column;gap:24px}.lead{font-size:16px;line-height:24px;color:var(--text-secondary);max-width:600px}
.grid-2{display:grid;grid-template-columns:1fr 1fr;gap:40px 64px}.grid-2>div{display:flex;flex-direction:column;gap:8px;max-width:440px}.grid-4{display:grid;grid-template-columns:repeat(4,1fr);gap:24px}.grid-4>div{display:flex;flex-direction:column;gap:4px}.stage{display:flex;align-items:center;justify-content:center;height:208px;border-radius:8px;background:var(--elevated);margin-bottom:8px}.stage.tall{height:176px;margin:0}.stage.small{height:152px}
.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:32px}.metrics>div{display:flex;flex-direction:column;gap:4px}.metrics b{font-size:24px;line-height:32px;font-weight:500;letter-spacing:-.02em}
table{width:100%;border-collapse:collapse}th{text-align:left;color:var(--text-secondary);height:32px;padding:0 12px;border-bottom:1px solid var(--border-strong)}td{height:40px;padding:0 12px;border-bottom:1px solid var(--border)}th:first-child,td:first-child{padding-left:0}th:last-child,td:last-child{padding-right:0}th.r{text-align:right}
.concept{display:flex;gap:16px;align-items:center}.clear{padding:20px;outline:1px dashed var(--border-strong)}.swatches{display:grid;grid-template-columns:repeat(5,1fr);gap:24px}.sw{display:flex;flex-direction:column;gap:0}.sw .chip{height:112px;border-radius:8px;margin-bottom:8px}.sw .num{font-size:12px;line-height:16px}
.ratio{display:flex;height:48px;border-radius:4px;overflow:hidden;gap:4px}.ratio i{display:block}.ratio-l{display:flex;justify-content:space-between;margin-top:8px}.sem{padding:20px;border-radius:8px;box-shadow:inset 0 0 0 1px #E6E6E6}.dark-box{box-shadow:none}.sem-row{display:grid;grid-template-columns:80px 1fr 72px;gap:12px;margin-top:12px}
.spec{font-size:44px;line-height:48px;font-weight:500;letter-spacing:-.035em}.weights{display:flex;gap:32px}.scale-row{display:grid;grid-template-columns:88px 1fr 72px 56px 96px;align-items:center;min-height:40px;gap:12px;border-bottom:1px solid var(--border)}.scale-row:first-child{min-height:64px}
.spaces{display:flex;align-items:flex-end;gap:32px}.spaces>div{display:flex;flex-direction:column;gap:8px}.spaces i{display:block;background:var(--text)}.radii{display:flex;gap:32px}.radii>div{display:flex;flex-direction:column;gap:4px}.radii i{display:block;width:96px;height:96px;background:var(--field);margin-bottom:4px}.icons{display:grid;grid-template-columns:repeat(4,1fr);gap:24px}.icons>div{display:flex;flex-direction:column;gap:8px}.ico{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:2.25;stroke-linecap:round;stroke-linejoin:round;flex:none}
.row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.sb{justify-content:space-between}.btn{display:inline-flex;align-items:center;gap:8px;height:36px;padding:0 16px;border-radius:4px;font-size:13px;line-height:20px;font-weight:500}.pri{background:var(--primary);color:var(--on-primary)}.sec{background:var(--field)}.txt{color:var(--text-secondary);padding:0 8px}.dis{background:#F7F7F7;color:var(--text-muted)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:16px}label{display:block;margin-bottom:4px}.input{display:flex;align-items:center;justify-content:space-between;height:36px;padding:0 12px;background:var(--field);border:1px solid transparent;border-radius:4px;font-size:13px}.input.focus{border-color:var(--text-muted)}.quota{display:flex;flex-direction:column;gap:8px}.meter{height:4px;background:var(--border)}.meter i{display:block;height:100%;background:var(--text)}
.full{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.bleed{padding:0}.bleed-cap{position:absolute;left:32px;bottom:32px;display:flex;flex-direction:column;padding:16px 20px;background:#0A0A0A;color:#EDEDED;border-radius:8px}.c-pieces{grid-template-columns:544px 172px 1fr;gap:24px}.wide,.tall-img{display:block;width:100%;height:306px;object-fit:cover;border-radius:8px}
.checks{display:grid;grid-template-columns:1fr 1fr;gap:0 48px}.checks>div{display:flex;align-items:center;gap:12px;height:56px;border-bottom:1px solid var(--border)}.toc{display:flex;flex-direction:column}.toc>div{display:grid;grid-template-columns:48px 240px 1fr 48px;align-items:center;height:64px;border-bottom:1px solid var(--border)}
.cover{padding:48px}.cover-mark{position:absolute;right:-96px;top:-64px;color:#171717}.cover-top,.cover-txt{position:relative}.cover-txt{position:absolute;left:48px;bottom:48px;display:flex;flex-direction:column;gap:4px}.back{display:flex;flex-direction:column;justify-content:flex-end;gap:24px;padding:48px}.back .display{max-width:640px}`;

fs.writeFileSync(HTML, `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>ModelMark brandbook</title><style>${css}</style></head><body>${cover}${toc}${body}${back}</body></html>`);

// ---------- PDF ----------
function findBrowser() {
  const env = process.env, pf = env.ProgramFiles, pf86 = env['ProgramFiles(x86)'], local = env.LOCALAPPDATA || '';
  const list = [env.MM_BROWSER, `${pf86}/Microsoft/Edge/Application/msedge.exe`, `${pf}/Microsoft/Edge/Application/msedge.exe`, `${pf}/Google/Chrome/Application/chrome.exe`, `${local}/Google/Chrome/Application/chrome.exe`];
  const pw = path.join(local, 'ms-playwright');
  if (fs.existsSync(pw)) for (const d of fs.readdirSync(pw)) if (d.startsWith('chromium_headless_shell-')) list.push(path.join(pw, d, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'));
  list.push(`${pf}/BraveSoftware/Brave-Browser/Application/brave.exe`);
  const found = list.find(p => p && fs.existsSync(p));
  if (!found) throw new Error('Navegador não encontrado. Defina MM_BROWSER com o caminho do Chrome ou Edge.');
  return found;
}
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-brandbook-'));
try {
  execFileSync(findBrowser(), ['--headless', '--disable-gpu', `--user-data-dir=${profile}`, '--no-pdf-header-footer', `--print-to-pdf=${PDF}`, 'file:///' + HTML.replace(/\\/g, '/')], { stdio: 'ignore', timeout: 120000 });
} finally { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); }
console.log(`${pages.length + 3} páginas: ${PDF} (${(fs.statSync(PDF).size / 1048576).toFixed(1).replace('.', ',')} MB)`);
