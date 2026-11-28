import React from 'react';
import {loadFont} from '@remotion/fonts';
import {AbsoluteFill, Composition, continueRender, delayRender, registerRoot, staticFile} from 'remotion';
import {ComoRodarBenchmark} from './ComoRodarBenchmark';
import {ModelMarkFilm} from './modelmark-15s/Film';

const fontes = delayRender('Carregando Geist');
Promise.all([
  ...['400', '500', '600'].map((weight) => loadFont({family: 'Geist', url: staticFile(`fonts/geist-${weight}.woff2`), weight})),
  ...['400', '500'].map((weight) => loadFont({family: 'Geist Mono', url: staticFile(`fonts/geist-mono-${weight}.woff2`), weight})),
]).then(() => continueRender(fontes));

const Inicio: React.FC = () => <AbsoluteFill style={{backgroundColor: '#fff'}} />;

const Root: React.FC = () => (
  <>
    <Composition id="Inicio" component={Inicio} durationInFrames={30} fps={30} width={1080} height={1920} />
    <Composition id="ComoRodarBenchmark" component={ComoRodarBenchmark} durationInFrames={840} fps={60} width={1920} height={1080} />
    <Composition id="ModelMark15s" component={ModelMarkFilm} defaultProps={{lang: 'pt' as const}} durationInFrames={900} fps={60} width={1920} height={1080} />
    <Composition id="ModelMark15sEN" component={ModelMarkFilm} defaultProps={{lang: 'en' as const}} durationInFrames={900} fps={60} width={1920} height={1080} />
  </>
);

registerRoot(Root);
