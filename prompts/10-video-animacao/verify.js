// Verificação automática: lê metadados com ffprobe e confere pixels de frames extraídos com ffmpeg.
const { createKit, assert, eq, near, probe, frameAt, hasCommand, hex, colorNear, rgbStr } = require('../_lib/kit');

const BG = hex('#0B1020'), WHITE = hex('#FFFFFF'), GREEN = hex('#22C55E');
const TOL = 24; // compressão yuv420p desloca um pouco as cores
const ballX = (f) => Math.round(100 + (1080 * f) / 179);
const barW = (f) => Math.round((1280 * f) / 179);

(async () => {
  const kit = createKit();
  const NAMES = ['video.mp4 em H.264 com yuv420p', 'Resolução 1280×720', '30 fps e exatamente 180 frames (6 s)', 'Sem trilha de áudio',
    'Frame 0: fundo, bola em x = 100 e barra vazia', 'Frame 90: bola no meio e barra pela metade', 'Frame 179: bola em x = 1180 e barra completa'];
  if (!kit.exists('video.mp4')) { kit.failAll(NAMES, 'video.mp4 não encontrado'); return kit.done(); }
  if (!(await hasCommand('ffprobe')) || !(await hasCommand('ffmpeg'))) { kit.failAll(NAMES, 'ffmpeg/ffprobe não encontrado no PATH: instale para verificar'); return kit.done(); }
  const file = kit.file('video.mp4');
  let info;
  try { info = await probe(file); } catch (e) { kit.failAll(NAMES, `ffprobe não conseguiu ler: ${e.message}`); return kit.done(); }
  const v = (info.streams || []).find((s) => s.codec_type === 'video') || {};
  await kit.check(NAMES[0], () => { eq(v.codec_name, 'h264', 'codec'); eq(v.pix_fmt, 'yuv420p', 'pix_fmt'); });
  await kit.check(NAMES[1], () => eq(`${v.width}×${v.height}`, '1280×720', 'resolução'));
  await kit.check(NAMES[2], () => {
    const [a, b] = String(v.avg_frame_rate || v.r_frame_rate || '0/1').split('/').map(Number);
    assert(near(a / (b || 1), 30, 0.01), `fps ${(a / (b || 1)).toFixed(3)}`);
    eq(Number(v.nb_read_frames ?? v.nb_frames), 180, 'frames');
    const d = Number(info.format?.duration ?? v.duration);
    assert(near(d, 6, 0.05), `duração ${d}s`);
  });
  await kit.check(NAMES[3], () => { const a = (info.streams || []).filter((s) => s.codec_type === 'audio').length; eq(a, 0, 'trilhas de áudio'); });
  const at = (fr, x, y, want, what) => { const got = fr.at(x, y); assert(colorNear(got, want, TOL), `${what} em (${x}, ${y}): ${rgbStr(got)} em vez de ${rgbStr(want)}`); };
  const frame = async (n) => frameAt(file, n, 1280, 720);
  await kit.check(NAMES[4], async () => {
    const fr = await frame(0);
    at(fr, 20, 20, BG, 'fundo'); at(fr, 1260, 40, BG, 'fundo'); at(fr, 640, 120, BG, 'fundo');
    at(fr, ballX(0), 360, WHITE, 'bola'); at(fr, ballX(0) + 70, 360, BG, 'fora da bola');
    at(fr, 20, 690, BG, 'barra vazia'); at(fr, 640, 690, BG, 'barra vazia');
  });
  await kit.check(NAMES[5], async () => {
    const fr = await frame(90);
    at(fr, ballX(90), 360, WHITE, 'bola'); at(fr, ballX(0), 360, BG, 'posição inicial');
    at(fr, barW(90) - 30, 690, GREEN, 'barra'); at(fr, barW(90) + 30, 690, BG, 'depois da barra'); at(fr, 640, 670, BG, 'acima da barra');
  });
  await kit.check(NAMES[6], async () => {
    const fr = await frame(179);
    at(fr, ballX(179), 360, WHITE, 'bola'); at(fr, 640, 360, BG, 'meio');
    at(fr, 10, 690, GREEN, 'barra'); at(fr, 1270, 690, GREEN, 'barra'); at(fr, 640, 710, BG, 'abaixo da barra');
  });
  kit.done();
})();
