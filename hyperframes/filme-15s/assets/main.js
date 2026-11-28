// Liga o filme ao relógio do HyperFrames. O GSAP só move o tempo; cada quadro é render(t).
(function (FM) {
  window.__hf = window.__hf || {};
  window.__hf.buildReady = window.__hf.buildReady || {};
  window.__timelines = window.__timelines || {};

  const fonts = ['400 16px Geist', '500 16px Geist', '600 16px Geist', '400 16px "Geist Mono"'];
  const ready = Promise.all(fonts.map((f) => document.fonts.load(f))).then(() => document.fonts.ready).then(() => {
    FM.build();
    const render = (t) => { for (const scene of FM.scenes) scene(t); };
    let now = 0;
    const clock = { get t() { return now; }, set t(v) { now = v; render(v); } };
    const tl = gsap.timeline({ paused: true });
    tl.fromTo(clock, { t: 0 }, { t: window.MARKS.duration, duration: window.MARKS.duration, ease: 'none' }, 0);
    render(0);
    window.__timelines['filme-15s'] = tl;
    tl.seek(0);
  });
  window.__hf.buildReady.film = ready;
})(window.FM);
