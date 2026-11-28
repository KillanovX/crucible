export type Lang = 'pt' | 'en';

// Valores sintéticos: nenhum número aqui vem de um benchmark real.
const metrics = [
  {time: '3m42s', tokens: ['148,2k', '148.2k'], cost: ['~$0,58', '~$0.58'], check: 13},
  {time: '2m16s', tokens: ['96,4k', '96.4k'], cost: ['~$0,19', '~$0.19'], check: 11},
  {time: '5m08s', tokens: ['203,7k', '203.7k'], cost: ['~$1,06', '~$1.06'], check: 15},
];

export const tools = ['Claude Code', 'Codex', 'Antigravity'];

export const getCopy = (lang: Lang) => {
  const i = lang === 'pt' ? 0 : 1;
  return {
    prompt: ['Crie uma landing page para a Grão Norte.', 'Build a landing page for Grão Norte.'][i],
    same: ['Mesmo prompt.', 'Same prompt.'][i],
    outputs: ['Três saídas.', 'Three outputs.'][i],
    blind: ['Às cegas.', 'Blind.'][i],
    measured: ['Medido, não achado.', 'Measured, not guessed.'][i],
    model: ['Modelo', 'Model'][i],
    headers: [
      ['Tempo', 'Tokens', 'Custo', 'Checklist'],
      ['Time', 'Tokens', 'Cost', 'Checklist'],
    ][i],
    tagline: ['Mesmo prompt, vários modelos, lado a lado.', 'Same prompt, many models, side by side.'][i],
    rows: metrics.map((m) => ({time: m.time, tokens: m.tokens[i], cost: m.cost[i], check: m.check})),
    site: {
      roast: ['Torra da semana', 'Roast of the week'][i],
      hero: [
        ['Café de altitude, torrado aqui.', 'Highland coffee, roasted here.'][i],
        ['Acorde com o norte.', 'Wake up facing north.'][i],
        ['Grão bom não tem pressa.', 'Good beans take time.'][i],
      ],
      cta: ['Ver cardápio', 'See the menu'][i],
      items: [
        ['Espresso', 'Coado', 'Cappuccino'],
        ['Espresso', 'Filter', 'Cappuccino'],
      ][i],
      prices: [
        ['R$ 9', 'R$ 12', 'R$ 15'],
        ['$3', '$4', '$5'],
      ][i],
      hours: ['Aberto das 7h às 19h', 'Open 7 am to 7 pm'][i],
    },
  };
};

export type Copy = ReturnType<typeof getCopy>;
