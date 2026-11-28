import React from 'react';
import {AbsoluteFill, Easing, Interactive, Sequence, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';

// Tokens do tema escuro (design/DNA.md). A única cor do filme fica dentro dos previews, que são a saída dos modelos.
const C = {
  bg: '#0A0A0A', surface: '#0F0F0F', elevated: '#171717', field: '#1A1A1A', border: '#262626', strong: '#666666',
  text: '#EDEDED', secondary: '#A3A3A3', muted: '#858585', primary: '#EDEDED', hover: '#CFCFCF', active: '#B3B3B3', onPrimary: '#0A0A0A',
};
const SANS = 'Geist, sans-serif';
const MONO = "'Geist Mono', monospace";
const EASE = Easing.bezier(0.16, 1, 0.3, 1);
const MOVE = Easing.bezier(0.65, 0, 0.35, 1);
const iv = (f: number, a: number, b: number, x = 0, y = 1, easing = EASE) =>
  interpolate(f, [a, b], [x, y], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing});

// Marcações em quadros (60 fps)
const T = {type: [36, 138], add: [222, 262, 302], run: 402, formOut: 408, runIn: 424, blind: 582, shrink: 620, tableIn: 640, out: 716, end: 732};
const PROMPT = 'Construa uma landing page para uma cafeteria artesanal chamada Grão Norte.';
const INST = [
  {tool: 'Claude Code', model: 'Opus 5.5', blind: 'Modelo B', to: 1, done: 510},
  {tool: 'Antigravity', model: 'Gemini 4 Hydrogen', blind: 'Modelo C', to: 2, done: 492},
  {tool: 'Codex CLI', model: 'GPT-5 Codex', blind: 'Modelo A', to: 0, done: 528},
];
const CARD_X = [272, 556, 840];

const Pointer: React.FC<{f: number}> = ({f}) => {
  const keys: [number, number, number][] = [
    [0, 760, 330], [150, 760, 330], [204, 1078, 338], [262, 1078, 338], [302, 1078, 338], [352, 524, 716], [402, 524, 716],
    [450, 780, 62], [548, 780, 62], [578, 842, 62], [640, 842, 62], [700, 1010, 820],
  ];
  let x = keys[0][1], y = keys[0][2];
  for (let i = 0; i < keys.length - 1; i++) {
    const [a, ax, ay] = keys[i], [b, bx, by] = keys[i + 1];
    if (f >= a) { const p = iv(f, a, b, 0, 1, MOVE); x = ax + (bx - ax) * p; y = ay + (by - ay) * p; }
  }
  return (
    <svg width="36" height="36" viewBox="0 0 24 24" style={{position: 'absolute', left: x, top: y, opacity: iv(f, 140, 160) * (1 - iv(f, 690, 708))}}>
      <path d="M5 3l14 9-6.5 1.6L9.6 20z" fill={C.text} stroke={C.bg} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
};

const Sidebar: React.FC<{f: number}> = ({f}) => {
  const ran = iv(f, T.runIn, T.runIn + 24);
  return (
    <div style={{position: 'absolute', left: 0, top: 0, bottom: 0, width: 232, borderRight: `1px solid ${C.border}`, padding: '32px 20px'}}>
      <div style={{display: 'flex', alignItems: 'center', gap: 12, fontSize: 22, lineHeight: '28px', fontWeight: 600, color: C.text}}>
        <svg width="28" height="28" viewBox="0 0 32 32"><path fill={C.text} d="M4 5L10 11V27H4V5ZM13 14L16 17L19 14V27H13V14ZM22 11L28 5V27H22V11Z" /></svg>
        ModelMark
      </div>
      <div style={{marginTop: 40, display: 'flex', flexDirection: 'column', gap: 20, fontSize: 19, lineHeight: '24px', color: C.secondary}}>
        <span style={{color: C.text, fontWeight: 500, borderLeft: `2px solid ${ran > 0.5 ? 'transparent' : C.text}`, paddingLeft: 10}}>Novo benchmark</span>
        <span style={{paddingLeft: 12}}>Histórico e uso</span>
        <span style={{paddingLeft: 12}}>Configurações</span>
      </div>
      <div style={{marginTop: 40, opacity: ran, fontSize: 18, lineHeight: '24px'}}>
        <div style={{color: C.muted, fontWeight: 500, paddingLeft: 12}}>Benchmarks</div>
        <div style={{marginTop: 12, color: C.text, fontWeight: 500, borderLeft: `2px solid ${C.text}`, paddingLeft: 10}}>Grão Norte</div>
      </div>
    </div>
  );
};

const Form: React.FC<{f: number}> = ({f}) => {
  const typed = Math.floor(iv(f, T.type[0], T.type[1], 0, PROMPT.length, Easing.linear));
  const count = T.add.filter((a) => f >= a).length;
  const pressed = f >= T.run - 3 && f < T.run + 8;
  return (
    <div style={{position: 'absolute', inset: 0, opacity: 1 - iv(f, T.formOut, T.formOut + 18), translate: `0px ${-24 * iv(f, T.formOut, T.formOut + 24)}px`}}>
      <div style={{position: 'absolute', left: 272, top: 36, fontSize: 40, lineHeight: '48px', fontWeight: 500, letterSpacing: '-0.02em'}}>Novo benchmark</div>
      <div style={{position: 'absolute', left: 272, top: 112, fontSize: 20, lineHeight: '24px', fontWeight: 500, color: C.secondary}}>Prompt</div>
      <div style={{position: 'absolute', left: 272, top: 144, width: 832, height: 136, padding: 20, background: C.field, borderRadius: 4, fontSize: 26, lineHeight: '36px', border: `1px solid ${f < T.type[1] + 20 ? C.muted : 'transparent'}`}}>
        {PROMPT.slice(0, typed)}
        {f < T.type[1] + 20 && Math.floor(f / 18) % 2 === 0 ? <span style={{display: 'inline-block', width: 2, height: 28, background: C.text, verticalAlign: -4}} /> : null}
      </div>
      <div style={{position: 'absolute', left: 272, top: 318, fontSize: 28, lineHeight: '36px', fontWeight: 500, letterSpacing: '-0.01em'}}>Instâncias</div>
      <div style={{position: 'absolute', left: 872, top: 308, width: 232, height: 52, display: 'flex', alignItems: 'center', justifyContent: 'center', background: T.add.some((a) => f >= a - 3 && f < a + 6) ? C.border : C.field, borderRadius: 4, fontSize: 20, fontWeight: 500}}>Adicionar instância</div>
      {INST.map((it, i) => {
        const p = iv(f, T.add[i], T.add[i] + 26);
        return (
          <div key={it.tool} style={{position: 'absolute', left: 272, top: 384 + i * 84, width: 832, height: 72, display: count > i ? 'grid' : 'none', gridTemplateColumns: '240px 1fr 200px', alignItems: 'center', padding: '0 20px', background: C.field, borderRadius: 4, fontSize: 22, opacity: p, translate: `0px ${-16 * (1 - p)}px`}}>
            <span>{it.tool}</span><span>{it.model}</span><span style={{color: C.secondary}}>Só o modelo</span>
          </div>
        );
      })}
      <div style={{position: 'absolute', left: 272, top: 680, width: 280, height: 56, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 4, fontSize: 22, fontWeight: 500, color: C.onPrimary, background: pressed ? C.active : f > 352 ? C.hover : C.primary}}>Rodar benchmark</div>
      <div style={{position: 'absolute', left: 580, top: 694, fontSize: 20, lineHeight: '28px', color: C.secondary, opacity: iv(f, T.add[2], T.add[2] + 24)}}>Mesmas regras e tempo limite para as 3</div>
    </div>
  );
};

const Preview: React.FC<{i: number; p: number}> = ({i, p}) => {
  const b = (a: number) => ({opacity: p >= a ? 1 : 0});
  if (i === 0) return (
    <div style={{position: 'absolute', inset: 0, background: '#123D2B', color: '#F4EBD8', padding: 20, fontFamily: SANS}}>
      <div style={{...b(0.05), fontSize: 16, fontWeight: 600}}>Grão Norte</div>
      <div style={{...b(0.3), marginTop: 24, fontSize: 32, lineHeight: '36px', fontWeight: 600}}>Café torrado perto de você</div>
      <div style={{...b(0.55), marginTop: 16, width: 112, height: 32, background: '#E0A030', borderRadius: 4}} />
      <div style={{...b(0.8), marginTop: 24, height: 260, background: '#1E5A41', borderRadius: 4}} />
    </div>
  );
  if (i === 1) return (
    <div style={{position: 'absolute', inset: 0, background: '#FBF7F1', color: '#3A2418', fontFamily: SANS}}>
      <div style={{...b(0.2), height: 112, background: '#B5532C'}} />
      <div style={{padding: 20}}>
        <div style={{...b(0.05), fontSize: 16, fontWeight: 600}}>grão norte</div>
        <div style={{...b(0.45), marginTop: 8, fontSize: 28, lineHeight: '32px', fontWeight: 500}}>Do grão à xícara</div>
        <div style={{...b(0.7), marginTop: 16, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8}}>
          {[0, 1, 2, 3].map((k) => <div key={k} style={{height: 88, background: '#EAD9C6', borderRadius: 4}} />)}
        </div>
      </div>
    </div>
  );
  return (
    <div style={{position: 'absolute', inset: 0, background: '#14213D', color: '#FFFFFF', padding: 20, fontFamily: SANS}}>
      <div style={{...b(0.05), display: 'flex', justifyContent: 'space-between', fontSize: 16, fontWeight: 600}}><span>Grão Norte</span><span style={{color: '#FCA311'}}>Menu</span></div>
      <div style={{...b(0.35), marginTop: 24, width: 96, height: 96, borderRadius: 48, background: '#FCA311'}} />
      <div style={{...b(0.55), marginTop: 20, fontSize: 30, lineHeight: '34px', fontWeight: 600}}>Torra artesanal</div>
      <div style={{...b(0.8), marginTop: 20, display: 'flex', flexDirection: 'column', gap: 8}}>
        {[0, 1, 2, 3].map((k) => <div key={k} style={{height: 32, background: '#25365C', borderRadius: 4}} />)}
      </div>
    </div>
  );
};

const RunView: React.FC<{f: number}> = ({f}) => {
  const shown = iv(f, T.runIn, T.runIn + 28);
  const blind = f >= T.blind;
  const swap = iv(f, T.blind + 18, T.blind + 54, 0, 1, MOVE);
  const shrink = iv(f, T.shrink, T.shrink + 34, 0, 1, MOVE);
  const cardH = 712 - (712 - 400) * shrink;
  const rows = [['Modelo A', '8s', '112,0k', '$0,41', '13/15'], ['Modelo B', '9s', '171,1k', '$0,62', '14/15'], ['Modelo C', '6s', '114,9k', '$0,21', '12/15']];
  const col = '1fr 112px 136px 128px 136px';
  return (
    <div style={{position: 'absolute', inset: 0, opacity: shown}}>
      <div style={{position: 'absolute', left: 272, top: 36, fontSize: 40, lineHeight: '48px', fontWeight: 500, letterSpacing: '-0.02em'}}>Grão Norte</div>
      <div style={{position: 'absolute', left: 832, top: 48, display: 'flex', alignItems: 'center', gap: 12, fontSize: 22, lineHeight: '28px', color: blind ? C.text : C.secondary, fontWeight: blind ? 500 : 400}}>
        <span style={{width: 24, height: 24, borderRadius: 4, background: blind ? C.primary : C.field, display: 'inline-flex', alignItems: 'center', justifyContent: 'center'}}>
          {blind ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={C.onPrimary} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12l5 5L20 6" /></svg> : null}
        </span>
        Avaliação às cegas
      </div>
      {INST.map((it, i) => {
        const x = CARD_X[i] + (CARD_X[it.to] - CARD_X[i]) * swap;
        const status = f >= it.done ? 'Concluído' : f >= T.runIn + 8 ? 'Rodando' : 'Na fila';
        const build = iv(f, T.runIn + 18, it.done, 0, 1, Easing.linear);
        const name = iv(f, T.blind + 4 + i * 5, T.blind + 22 + i * 5);
        return (
          <div key={it.tool} style={{position: 'absolute', left: x, top: 112, width: 264, height: cardH, border: `1px solid ${C.border}`, borderRadius: 8, overflow: 'hidden', background: C.surface}}>
            <div style={{position: 'absolute', left: 16, top: 12, right: 12, height: 32, overflow: 'hidden', fontSize: 22, lineHeight: '32px', fontWeight: 600}}>
              <div style={{translate: `0px ${-32 * name}px`, whiteSpace: 'nowrap'}}><div>{it.model}</div><div>{it.blind}</div></div>
            </div>
            <div style={{position: 'absolute', left: 16, top: 48, fontSize: 19, lineHeight: '24px', color: status === 'Concluído' ? C.secondary : C.text, fontWeight: status === 'Concluído' ? 400 : 500}}>{status}</div>
            <div style={{position: 'absolute', left: 0, right: 0, top: 84, bottom: 0, overflow: 'hidden', background: C.elevated}}><Preview i={i} p={build} /></div>
          </div>
        );
      })}
      <div style={{position: 'absolute', left: 272, top: 536, width: 832, opacity: iv(f, T.tableIn, T.tableIn + 18)}}>
        <div style={{display: 'grid', gridTemplateColumns: col, height: 40, alignItems: 'center', borderBottom: `1px solid ${C.strong}`, fontSize: 19, fontWeight: 500, color: C.secondary}}>
          <span>Modelo</span><span style={{textAlign: 'right'}}>Tempo</span><span style={{textAlign: 'right'}}>Tokens</span><span style={{textAlign: 'right'}}>Custo</span><span style={{textAlign: 'right'}}>Checklist</span>
        </div>
        {rows.map((r, k) => {
          const p = iv(f, T.tableIn + 6 + k * 7, T.tableIn + 30 + k * 7);
          return (
            <div key={r[0]} style={{display: 'grid', gridTemplateColumns: col, height: 64, alignItems: 'center', borderBottom: `1px solid ${C.border}`, fontSize: 24, opacity: p, translate: `0px ${12 * (1 - p)}px`}}>
              <span>{r[0]}</span>{r.slice(1).map((v) => <span key={v} style={{textAlign: 'right', fontFamily: MONO}}>{v}</span>)}
            </div>
          );
        })}
        <div style={{marginTop: 16, fontSize: 19, lineHeight: '24px', color: C.muted}}>Valores ilustrativos</div>
      </div>
    </div>
  );
};

const AppWindow: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <div style={{position: 'absolute', left: 680, top: 96, width: 1144, height: 888, overflow: 'hidden', background: C.surface, border: `1px solid ${C.border}`, borderRadius: 16, color: C.text, fontFamily: SANS,
      opacity: iv(f, 0, 22) * (1 - iv(f, T.out, T.end, 0, 1, MOVE)), translate: `${48 * (1 - iv(f, 0, 40))}px ${-40 * iv(f, T.out, T.end, 0, 1, MOVE)}px`}}>
      <Sidebar f={f} />
      {f < T.formOut + 26 ? <Form f={f} /> : null}
      {f >= T.runIn ? <RunView f={f} /> : null}
      <Pointer f={f} />
    </div>
  );
};

const Step: React.FC<{n: number; title: string; fact: string; dur: number}> = ({n, title, fact, dur}) => {
  const f = useCurrentFrame();
  const inn = iv(f, 0, 30);
  const out = iv(f, dur - 16, dur, 0, 1, MOVE);
  return (
    <AbsoluteFill style={{fontFamily: SANS, color: C.text}}>
      <div style={{position: 'absolute', left: 96, top: 340, width: 536, opacity: inn * (1 - out), translate: `0px ${(1 - inn) * 32 - out * 24}px`}}>
        <Interactive.Div name="Número do passo" style={{fontSize: 32, lineHeight: '40px', fontWeight: 500, color: C.muted}}>{n} de 4</Interactive.Div>
        <Interactive.Div name="Título do passo" style={{marginTop: 16, fontSize: 88, lineHeight: '96px', fontWeight: 500, letterSpacing: '-0.035em'}}>{title}</Interactive.Div>
        <Interactive.Div name="Fato do passo" style={{marginTop: 24, fontSize: 36, lineHeight: '48px', color: C.secondary}}>{fact}</Interactive.Div>
      </div>
    </AbsoluteFill>
  );
};

const Progress: React.FC = () => {
  const f = useCurrentFrame();
  const value = interpolate(f, [0, 180, 360, 540, 712], [0.04, 0.25, 0.5, 0.75, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  return (
    <div style={{position: 'absolute', left: 96, top: 980, width: 480, height: 4, background: C.border, opacity: 1 - iv(f, T.out, T.end)}}>
      <div style={{width: `${value * 100}%`, height: '100%', background: C.text}} />
    </div>
  );
};

const Signature: React.FC = () => {
  const f = useCurrentFrame();
  const bar = (i: number) => iv(f, i * 5, 34 + i * 5);
  const word = iv(f, 20, 48);
  const line = iv(f, 32, 60);
  const paths = ['M4 5L10 11V27H4V5Z', 'M13 14L16 17L19 14V27H13V14Z', 'M22 11L28 5V27H22V11Z'];
  return (
    <AbsoluteFill style={{fontFamily: SANS, color: C.text}}>
      <div style={{position: 'absolute', left: 96, top: 372, display: 'flex', alignItems: 'center', gap: 40}}>
        <svg width="176" height="176" viewBox="0 0 32 32" style={{overflow: 'hidden'}}>
          {paths.map((d, i) => <path key={d} d={d} fill={C.text} style={{translate: `0px ${28 * (1 - bar(i))}px`}} />)}
        </svg>
        <Interactive.Div name="Nome" style={{fontSize: 128, lineHeight: '136px', fontWeight: 600, letterSpacing: '-0.035em', opacity: word, translate: `${-24 * (1 - word)}px 0px`}}>ModelMark</Interactive.Div>
      </div>
      <Interactive.Div name="Assinatura" style={{position: 'absolute', left: 96, top: 596, fontSize: 48, lineHeight: '64px', color: C.secondary, opacity: line}}>Mesmo prompt, vários modelos, lado a lado.</Interactive.Div>
    </AbsoluteFill>
  );
};

export const ComoRodarBenchmark: React.FC = () => {
  const {fps} = useVideoConfig();
  return (
    <AbsoluteFill style={{backgroundColor: C.bg}}>
      <Sequence name="Interface" durationInFrames={12.3 * fps}><AppWindow /></Sequence>
      <Sequence name="Progresso" durationInFrames={12.3 * fps}><Progress /></Sequence>
      <Sequence name="1 Escrever" from={0} durationInFrames={3 * fps}><Step n={1} title="Escreva o prompt" fact="Uma vez, para todas." dur={180} /></Sequence>
      <Sequence name="2 Instâncias" from={3 * fps} durationInFrames={3 * fps}><Step n={2} title="Escolha as instâncias" fact="Ferramenta, modelo e modo." dur={180} /></Sequence>
      <Sequence name="3 Rodar" from={6 * fps} durationInFrames={3 * fps}><Step n={3} title="Rode o benchmark" fact="Mesmas regras para todas." dur={180} /></Sequence>
      <Sequence name="4 Comparar" from={9 * fps} durationInFrames={3 * fps}><Step n={4} title="Compare às cegas" fact="Preview, tokens e custo." dur={180} /></Sequence>
      <Sequence name="Assinatura" from={12.1 * fps} durationInFrames={1.9 * fps}><Signature /></Sequence>
    </AbsoluteFill>
  );
};
