import React from 'react';
import {loadFont as loadArchivo} from '@remotion/google-fonts/Archivo';
import {loadFont as loadPlayfair} from '@remotion/google-fonts/PlayfairDisplay';
import {loadFont as loadSpace} from '@remotion/google-fonts/SpaceGrotesk';
import {useCurrentFrame} from 'remotion';
import cues from './cues.json';
import {Copy} from './content';
import {COLUMN_W, OUT, ramp} from './geometry';

const playfair = loadPlayfair('normal', {weights: ['500'], subsets: ['latin']}).fontFamily;
const space = loadSpace('normal', {weights: ['500', '700'], subsets: ['latin']}).fontFamily;
const archivo = loadArchivo('normal', {weights: ['800'], subsets: ['latin']}).fontFamily;

// Os três sites são a saída fictícia dos modelos: a única cor do filme mora aqui.
const THEMES = [
  {bg: '#123C2F', ink: '#F2E9D8', accent: '#E5B94E', font: playfair, weight: 500, size: 76, gap: 88},
  {bg: '#F4F0E6', ink: '#1E2A44', accent: '#D8442E', font: space, weight: 700, size: 62, gap: 66},
  {bg: '#1F4FD8', ink: '#FFFFFF', accent: '#FFD84D', font: archivo, weight: 800, size: 84, gap: 112},
];

const Reveal: React.FC<{at: number; children: React.ReactNode; style?: React.CSSProperties}> = ({at, children, style}) => {
  const frame = useCurrentFrame();
  const p = ramp(frame, at, 34, OUT);
  return (
    <div style={{overflow: 'hidden', ...style}}>
      <div style={{translate: `0px ${(1 - p) * 110}%`}}>{children}</div>
    </div>
  );
};

const Art: React.FC<{i: number; ink: string; accent: string; at: number}> = ({i, ink, accent, at}) => {
  const frame = useCurrentFrame();
  const p = ramp(frame, at, 60, OUT);
  if (i === 0) {
    return (
      <svg width="496" height="240" viewBox="0 0 496 240">
        {[0, 1, 2, 3].map((n) => (
          <circle key={n} cx="248" cy="240" r={(60 + n * 56) * p} fill="none" stroke={n === 0 ? accent : ink} strokeWidth="2" />
        ))}
      </svg>
    );
  }
  if (i === 1) {
    return (
      <svg width="496" height="240" viewBox="0 0 496 240">
        <rect width={300 * p} height="240" fill={accent} />
        <circle cx="372" cy="120" r={112 * p} fill={ink} />
      </svg>
    );
  }
  return (
    <svg width="496" height="240" viewBox="0 0 496 240">
      {[0, 1, 2, 3, 4, 5].map((n) => (
        <rect key={n} x={n * 84} y={240 - (60 + (n % 3) * 60 + n * 8) * p} width="72" height={240} fill={n % 2 ? ink : accent} />
      ))}
    </svg>
  );
};

export const Preview: React.FC<{i: number; copy: Copy}> = ({i, copy}) => {
  const frame = useCurrentFrame();
  const t = THEMES[i];
  const start = cues.open + 26 + i * 9;
  const beat = [13, 9, 17][i];
  const scroll = ramp(frame, cues.open + 130 + i * 8, 190, OUT) * [84, 24, 60][i];
  const site = copy.site;
  return (
    <div style={{position: 'absolute', inset: 0, width: COLUMN_W, height: 1080, background: t.bg, color: t.ink, fontFamily: t.font, overflow: 'hidden'}}>
      <div style={{position: 'absolute', left: 48, right: 48, top: [248, 304, 248][i], translate: `0px ${-scroll}px`}}>
        <Reveal at={start}>
          <div style={{fontSize: 24, fontWeight: 500, color: t.accent}}>Grão Norte</div>
        </Reveal>
        <Reveal at={start + beat} style={{marginTop: 24}}>
          <div style={{fontSize: t.size, fontWeight: t.weight, lineHeight: 1.04, letterSpacing: '-0.02em'}}>{site.hero[i]}</div>
        </Reveal>
        <Reveal at={start + beat * 2} style={{marginTop: 32}}>
          <div style={{display: 'inline-block', padding: '16px 28px', background: t.accent, color: t.bg, fontSize: 24, fontWeight: 500, borderRadius: [0, 8, 16][i]}}>{site.cta}</div>
        </Reveal>
        <div style={{marginTop: 40}}>
          <Art i={i} ink={t.ink} accent={t.accent} at={start + beat * 3} />
        </div>
        <div style={{marginTop: 32}}>
          {site.items.map((item, n) => (
            <Reveal key={item} at={start + beat * (4 + n)}>
              <div style={{display: 'flex', justifyContent: 'space-between', fontSize: 28, lineHeight: '48px', fontWeight: 500}}>
                <span>{item}</span>
                <span style={{color: t.accent}}>{site.prices[n]}</span>
              </div>
            </Reveal>
          ))}
        </div>
        <Reveal at={start + beat * 7} style={{marginTop: 24}}>
          <div style={{fontSize: 22}}>{site.hours}</div>
        </Reveal>
      </div>
    </div>
  );
};
