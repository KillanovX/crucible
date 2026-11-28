// Três landing pages fictícias, em 1280 × 800. São a saída dos modelos: a única cor do filme.
// Cada elemento .b é um bloco que "nasce" durante a construção do preview.
(function (FM) {
  const bars = (vals, cls) => vals.map((v) => `<i class="${cls}" style="height:${v}%"></i>`).join('');

  FM.PREVIEWS = [
    `<div class="pv pv1">
      <nav class="b"><strong><em></em>Norteia</strong><span>Produto</span><span>Preços</span><span>Clientes</span><a>Começar</a></nav>
      <div class="hero">
        <p class="b tag">Novo: conciliação automática</p>
        <h1 class="b">Feche o mês em dias, não em semanas.</h1>
        <p class="b sub">Banco, cobrança e razão em um só lugar, conciliados sozinhos.</p>
        <div class="b cta"><a>Testar grátis</a><a class="alt">Ver demonstração</a></div>
      </div>
      <div class="b logos"><span>Halcyon</span><span>Brisa</span><span>Northpeak</span><span>Quillo</span><span>Tessera</span></div>
    </div>`,

    `<div class="pv pv2">
      <nav class="b"><strong>Verbena</strong><span>Como funciona</span><span>Planos</span><a>Entrar</a></nav>
      <div class="split">
        <div>
          <h1 class="b">Seu caixa, sem surpresas.</h1>
          <p class="b sub">Previsão de 13 semanas, atualizada a cada lançamento.</p>
          <a class="b btn">Criar conta</a>
        </div>
        <div class="b panel">
          <small>Saldo projetado</small>
          <b>R$ 184.320</b>
          <div class="chart">${bars([34, 42, 38, 52, 48, 61, 58, 70, 66, 78, 74, 88, 96], 'bar')}</div>
        </div>
      </div>
    </div>`,

    `<div class="pv pv3">
      <nav class="b"><strong>Saldo Vivo</strong><a>Agendar conversa</a></nav>
      <h1 class="b">Cada real,<br />no lugar certo.</h1>
      <div class="grid">
        <div class="b tile t1"><small>A receber</small><b>R$ 48,2 mil</b></div>
        <div class="b tile t2"><small>A pagar</small><b>R$ 21,7 mil</b></div>
        <div class="b tile t3"><small>Margem</small><b>32%</b></div>
      </div>
    </div>`,
  ];
})(window.FM);
