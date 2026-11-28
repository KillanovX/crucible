import React from 'react';
import {AbsoluteFill, Audio, interpolate, interpolateColors, staticFile, useCurrentFrame} from 'remotion';
import cues from './cues.json';
import {Copy, getCopy, Lang, tools} from './content';
import {barShape, COLUMN_W, FINAL_LOGO, IN_OUT, OUT, ramp, ROW_Y, SWAP, TABLE_H, TABLE_Y, toClip} from './geometry';
import {Preview} from './Previews';

const C = {bg: '#0A0A0A', elevated: '#171717', border: '#262626', strong: '#666666', text: '#EDEDED', second: '#A3A3A3', muted: '#858585'};
const SANS = 'Geist, system-ui, sans-serif';
const MONO = '"Geist Mono", ui-monospace, monospace';

// Texto que entra e sai por uma máscara, como uma peça deslizando no trilho.
const Roll: React.FC<{from: string; to: React.ReactNode; at: number; style: React.CSSProperties; h: number}> = ({from, to, at, style, h}) => {
  const frame = useCurrentFrame();
  const p = ramp(frame, at, 30, IN_OUT);
  return (
    <div style={{height: h, overflow: 'hidden', ...style}}>
      <div style={{translate: `0px ${-p * h}px`}}>
        <div style={{height: h, lineHeight: `${h}px`}}>{from}</div>
        <div style={{height: h, lineHeight: `${h}px`}}>{to}</div>
      </div>
    </div>
  );
};

const Digit: React.FC<{d: number; at: number; h: number}> = ({d, at, h}) => {
  const frame = useCurrentFrame();
  const p = ramp(frame, at, 44, OUT);
  return (
    <span style={{display: 'inline-block', height: h, overflow: 'hidden', verticalAlign: 'top'}}>
      <span style={{display: 'block', translate: `0px ${-(10 + d) * h * p}px`}}>
        {Array.from({length: 20}, (_, n) => (
          <span key={n} style={{display: 'block', height: h, lineHeight: `${h}px`}}>{n % 10}</span>
        ))}
      </span>
    </span>
  );
};

const Num: React.FC<{v: string; at: number; h: number}> = ({v, at, h}) => (
  <span style={{display: 'inline-block', height: h, lineHeight: `${h}px`, whiteSpace: 'pre'}}>
    {[...v].map((c, n) => (/\d/.test(c) ? <Digit key={n} d={Number(c)} at={at + n * 2} h={h} /> : <span key={n} style={{display: 'inline-block', verticalAlign: 'top'}}>{c}</span>))}
  </span>
);

const PromptScene: React.FC<{copy: Copy}> = ({copy}) => {
  const frame = useCurrentFrame();
  const count = Math.floor(interpolate(frame, [cues.typeStart, cues.typeEnd], [0, copy.prompt.length], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}));
  const spread = ramp(frame, cues.split, 42, OUT);
  const cursorOn = frame < cues.typeStart ? frame % 14 < 8 : frame < cues.enter;
  if (frame > cues.open + 60) return null;
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', left: 120, top: 80, height: 64, overflow: 'hidden', fontFamily: SANS, fontSize: 48, lineHeight: '64px', fontWeight: 500, letterSpacing: '-0.02em', color: C.text}}>
        <div style={{translate: `0px ${(1 - ramp(frame, cues.split + 16, 30, OUT)) * 100}%`}}>{copy.same}</div>
      </div>
      {[0, 1, 2].map((i) => {
        const y = ROW_Y[1] + (ROW_Y[i] - ROW_Y[1]) * spread;
        const isTyped = i === 1;
        return (
          <div key={i} style={{position: 'absolute', left: 120, top: y, width: 1680, opacity: isTyped ? 1 : spread > 0.02 ? 1 : 0}}>
            <div style={{height: 36, overflow: 'hidden', fontFamily: SANS, fontSize: 28, lineHeight: '36px', fontWeight: 500, color: C.muted}}>
              <div style={{translate: `0px ${(1 - ramp(frame, cues.split + 24 + i * 7, 30, OUT)) * 100}%`}}>{tools[i]}</div>
            </div>
            <div style={{marginTop: 8, fontFamily: SANS, fontSize: 72, lineHeight: '72px', fontWeight: 500, letterSpacing: '-0.03em', color: C.text, whiteSpace: 'pre'}}>
              {copy.prompt.slice(0, count)}
              {isTyped && cursorOn ? <span style={{display: 'inline-block', width: 4, height: 64, marginLeft: 6, verticalAlign: -8, background: C.text}} /> : null}
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

const Bar: React.FC<{i: number; copy: Copy}> = ({i, copy}) => {
  const frame = useCurrentFrame();
  const shape = barShape(frame, i);
  const left = Math.min(...shape.map(([x]) => x));
  const paper = ramp(frame, cues.open + 18 + i * 5, 46, IN_OUT);
  // A cor sai das três ao mesmo tempo, antes da fusão, para nenhuma saída denunciar quem é quem.
  const drain = ramp(frame, cues.swap - 18, 26, IN_OUT);
  const labelOut = 1 - ramp(frame, cues.rows - 2, 14, IN_OUT);
  const letter = ramp(frame, cues.swap + 58, 16, OUT);
  return (
    <div style={{position: 'absolute', inset: 0, clipPath: toClip(shape), background: frame > cues.open + 70 ? C.elevated : C.text}}>
      {frame >= cues.open && frame < cues.swap + 12 ? (
        <div style={{position: 'absolute', left, top: 0, width: COLUMN_W, height: 1080}}>
          <Preview i={i} copy={copy} />
        </div>
      ) : null}
      <div style={{position: 'absolute', inset: 0, background: C.text, translate: `0px ${-paper * 100}%`}} />
      <div style={{position: 'absolute', inset: 0, translate: `0px ${(drain - 1) * 100}%`, background: interpolateColors(frame, [cues.rows, cues.rows + 40, cues.close, cues.close + 30], [C.text, C.elevated, C.elevated, C.text])}} />
      {frame >= cues.open && frame < cues.rows + 14 ? (
        <div style={{position: 'absolute', left, top: 968, width: COLUMN_W, height: 72, background: C.bg, paddingLeft: 24, boxSizing: 'border-box', opacity: Math.min(labelOut, ramp(frame, cues.open + 40, 20)), fontFamily: SANS, fontSize: 32, fontWeight: 500, color: C.text}}>
          <Roll from={tools[i]} to={<>{copy.model} <span style={{opacity: letter}}>{'ABC'[SWAP[i]]}</span></>} at={cues.labels} h={72} style={{}} />
        </div>
      ) : null}
    </div>
  );
};

const NotchCaption: React.FC<{copy: Copy}> = ({copy}) => {
  const frame = useCurrentFrame();
  const inP = ramp(frame, cues.open + 44, 30, OUT);
  const out = ramp(frame, cues.rows - 8, 18, IN_OUT);
  if (frame < cues.open || frame > cues.rows + 12) return null;
  return (
    <div style={{position: 'absolute', left: 672, top: 56, width: 576, height: 80, overflow: 'hidden'}}>
      <div style={{translate: `0px ${(1 - inP + out) * 100}%`}}>
        <Roll from={copy.outputs} to={copy.blind} at={cues.labels} h={80} style={{fontFamily: SANS, fontSize: 64, fontWeight: 500, letterSpacing: '-0.03em', color: C.text}} />
      </div>
    </div>
  );
};

const COLS = [{r: 1000}, {r: 1250}, {r: 1520}, {r: 1784}];

const Table: React.FC<{copy: Copy}> = ({copy}) => {
  const frame = useCurrentFrame();
  const fade = 1 - ramp(frame, cues.close - 10, 16, IN_OUT);
  const titleP = ramp(frame, cues.table - 16, 36, OUT);
  if (frame < cues.table - 20 || frame > cues.close + 10) return null;
  return (
    <AbsoluteFill style={{opacity: fade, fontFamily: SANS, color: C.text}}>
      <div style={{position: 'absolute', left: 96, top: 88, height: 104, overflow: 'hidden', fontSize: 88, lineHeight: '104px', fontWeight: 500, letterSpacing: '-0.035em'}}>
        <div style={{translate: `0px ${(1 - titleP) * 100}%`}}>{copy.measured}</div>
      </div>
      {copy.headers.map((h, n) => (
        <div key={h} style={{position: 'absolute', top: 244, right: 1920 - COLS[n].r, fontSize: 28, lineHeight: '36px', fontWeight: 500, color: C.muted, opacity: ramp(frame, cues.table + n * 4, 24)}}>{h}</div>
      ))}
      {copy.rows.map((row, r) => {
        const at = cues.table + 8 + r * 7;
        const cells = [row.time, row.tokens, row.cost, `${row.check}/15`];
        return (
          <div key={r} style={{position: 'absolute', left: 0, top: TABLE_Y[r], width: 1920, height: TABLE_H}}>
            <div style={{position: 'absolute', left: 136, top: 50, fontSize: 52, lineHeight: '64px', fontWeight: 500, letterSpacing: '-0.02em', opacity: ramp(frame, at, 20)}}>
              {copy.model} {'ABC'[r]}
            </div>
            {cells.map((v, n) => (
              <div key={n} style={{position: 'absolute', top: 50, right: 1920 - COLS[n].r, fontFamily: MONO, fontSize: 52, fontWeight: 500, opacity: ramp(frame, at + n * 3, 10)}}>
                <Num v={v} at={at + n * 5} h={64} />
              </div>
            ))}
            <div style={{position: 'absolute', left: COLS[3].r - 176, top: 132, width: 176, height: 4, background: C.border}}>
              <div style={{height: 4, width: `${(row.check / 15) * 100 * ramp(frame, at + 24, 50, OUT)}%`, background: C.text}} />
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

const Signature: React.FC<{copy: Copy}> = ({copy}) => {
  const frame = useCurrentFrame();
  const name = ramp(frame, cues.word, 44, OUT);
  const tag = ramp(frame, cues.word + 18, 40, OUT);
  const x = FINAL_LOGO.x + 28 * FINAL_LOGO.scale + 64;
  if (frame < cues.word) return null;
  return (
    <div style={{position: 'absolute', left: x, top: 392, fontFamily: SANS, color: C.text}}>
      <div style={{height: 176, overflow: 'hidden'}}>
        <div style={{fontSize: 152, lineHeight: '176px', fontWeight: 500, letterSpacing: '-0.04em', translate: `${(name - 1) * 100}% 0px`}}>ModelMark</div>
      </div>
      <div style={{marginTop: 16, height: 64, overflow: 'hidden'}}>
        <div style={{fontSize: 44, lineHeight: '64px', fontWeight: 400, color: C.second, translate: `0px ${(1 - tag) * 100}%`}}>{copy.tagline}</div>
      </div>
    </div>
  );
};

// Pequeno impulso de câmera nas batidas em que a forma muda de estado.
const Camera: React.FC<{children: React.ReactNode}> = ({children}) => {
  const frame = useCurrentFrame();
  const kick = [cues.split, cues.open + 30, cues.swap + 40, cues.rows + 34, cues.close + 40]
    .reduce((sum, at) => sum + (frame >= at ? 0.014 * Math.exp(-(frame - at) / 11) : 0), 0);
  return <AbsoluteFill style={{scale: String(1 + kick)}}>{children}</AbsoluteFill>;
};

export const ModelMarkFilm: React.FC<{lang: Lang}> = ({lang}) => {
  const copy = getCopy(lang);
  return (
    <AbsoluteFill style={{background: C.bg, overflow: 'hidden'}}>
      <Audio src={staticFile('modelmark-15s.wav')} />
      <Camera>
        <PromptScene copy={copy} />
        {[0, 1, 2].map((i) => <Bar key={i} i={i} copy={copy} />)}
        <NotchCaption copy={copy} />
        <Table copy={copy} />
        <Signature copy={copy} />
      </Camera>
    </AbsoluteFill>
  );
};
