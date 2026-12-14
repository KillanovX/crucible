// Crucible · GlyphBackground (WebGL Animated Monospace Glyph Cloud & Interactive Waves)
// Port fiel e sem dependências externas do componente GlyphBackground.
(function () {
  const CHARACTERS =
    'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const MAX_WAVES = 12;
  const TRAIL = 12;
  const TRAIL_LIFE = 700;
  const WAVE_LIFE = 4;
  const WAVE_GAP = 0.3;
  const WAVE_SPEED = 560;
  const WAVE_SLOWDOWN = 0.66;
  const WAVE_EDGE = 10;
  const WAVE_TAIL = 30;
  const DRIFT = [-30, 12];
  const ACTIVITY_DECAY = 900;
  const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

  const VERTEX = `
attribute vec2 position;
void main() {
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

  const FRAGMENT = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D atlas;
uniform vec2 size;
uniform vec2 cell;
uniform float dpr;
uniform float count;
uniform float time;
uniform float rest;
uniform float haze;
uniform float hoverInk;
uniform float activity;
uniform vec2 drift;
uniform vec2 seedOffset;
uniform vec3 color;
uniform vec3 accent;
uniform vec4 waves[${MAX_WAVES * 2}];
uniform vec4 trail[${TRAIL}];

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float smoothNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float clouds(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  for (int i = 0; i < 4; i++) {
    v += a * smoothNoise(p);
    p = p * 2.02 + vec2(17.1, 9.4);
    a *= 0.5;
  }
  return v;
}

float outline(float kind, float angle, float phase) {
  if (kind < 0.5) return 1.0;
  if (kind < 1.5) {
    float s = sin(angle);
    float c = cos(angle);
    return (2.0 - 2.0 * s + s * sqrt(abs(c)) / (s + 1.4)) * 0.42;
  }
  return 1.0 + 0.14 * sin(3.0 * angle + phase) + 0.08 * sin(5.0 * angle - phase * 1.3);
}

void main() {
  vec2 pixel = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  vec2 index = floor(pixel / cell);
  vec2 point = (index + 0.5) * cell / dpr;

  float ring = 0.0;
  for (int i = 0; i < ${MAX_WAVES}; i++) {
    vec4 a = waves[i * 2];
    vec4 b = waves[i * 2 + 1];
    if (a.w <= 0.0) continue;
    vec2 v = point - a.xy;
    float angle = atan(-v.y, v.x);
    float shape = mix(1.0, outline(b.x, angle, b.z), b.y);
    shape *= 1.0 + 0.07 * sin(3.0 * angle + b.z + b.w) + 0.05 * sin(5.0 * angle - b.z * 1.7 - b.w * 1.3) + 0.03 * sin(9.0 * angle + b.w * 2.1);
    float d = length(v) - a.z * shape;
    float k = d > 0.0 ? d / ${WAVE_EDGE.toFixed(1)} : d / ${WAVE_TAIL.toFixed(1)};
    ring = max(ring, exp(-k * k) * a.w);
  }

  float hover = 0.0;
  for (int i = 0; i < ${TRAIL}; i++) {
    vec4 t = trail[i];
    if (t.w <= 0.0) continue;
    vec2 v = point - t.xy;
    hover += t.w * exp(-dot(v, v) / (2.0 * t.z * t.z));
  }
  hover = min(hover, 1.0);

  mat2 turn = mat2(0.82, 0.57, -0.57, 0.82);
  vec2 q = turn * (point - drift);
  float blob = smoothNoise(vec2(q.x / 140.0, q.y / 80.0) + vec2(time * 0.04, 0.0)) * 0.62
    + smoothNoise(vec2(q.x / 62.0, q.y / 36.0) + vec2(3.7, time * 0.06)) * 0.38;
  float grain = smoothNoise(vec2(q.x / 30.0, q.y / 14.0) + vec2(time * 0.2, 7.3));
  float cloud = blob * (0.82 + 0.24 * grain);
  float mask = pow(smoothstep(0.47 - 0.2 * activity, 0.84, cloud), 2.6);

  vec2 seededIndex = index + seedOffset;
  float seed = hash(seededIndex);
  float epoch = floor(time * 0.08 * (0.4 + seed) + seed * 97.0);
  float character = floor(hash(seededIndex + epoch * 0.137) * count);
  vec2 local = fract(pixel / cell);
  float ink = pow(texture2D(atlas, vec2((character + local.x) / count, local.y)).a, 1.7);

  float grey = ink * clamp(rest + haze * mask * (1.0 + 0.3 * activity) + hoverInk * hover * (0.6 + 0.4 * mask), 0.0, 1.0);
  float blue = ink * ring * 0.72;
  float alpha = grey + blue - grey * blue;
  vec3 tint = color * grey * (1.0 - blue) + accent * blue;
  gl_FragColor = vec4(tint, alpha);
}
`;

  let colorProbe = null;
  function toRgb(color) {
    if (!colorProbe) {
      const c = document.createElement('canvas');
      c.width = 1;
      c.height = 1;
      colorProbe = c.getContext('2d', { willReadFrequently: true });
    }
    if (!colorProbe) return [0.9, 0.9, 0.9];
    colorProbe.clearRect(0, 0, 1, 1);
    colorProbe.fillStyle = color;
    colorProbe.fillRect(0, 0, 1, 1);
    const data = colorProbe.getImageData(0, 0, 1, 1).data;
    return [data[0] / 255, data[1] / 255, data[2] / 255];
  }

  function prefersReducedMotion() {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return !!window.matchMedia(REDUCED_MOTION_QUERY).matches;
  }

  function compile(gl, type, source) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  function drawAtlas(cellWidth, cellHeight, font) {
    const atlas = document.createElement('canvas');
    atlas.width = Math.max(1, Math.ceil(cellWidth * CHARACTERS.length));
    atlas.height = Math.max(1, Math.ceil(cellHeight));
    const ctx = atlas.getContext('2d');
    if (!ctx) return atlas;
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    for (let i = 0; i < CHARACTERS.length; i++) {
      ctx.fillText(CHARACTERS[i], (i + 0.5) * cellWidth, cellHeight / 2);
    }
    return atlas;
  }

  function createRenderer(gl, initialOpts) {
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
    const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    const program = gl.createProgram();
    if (!vertex || !fragment || !program) {
      if (vertex) gl.deleteShader(vertex);
      if (fragment) gl.deleteShader(fragment);
      if (program) gl.deleteProgram(program);
      return null;
    }
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return null;
    }
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW
    );
    const position = gl.getAttribLocation(program, 'position');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const at = (name) => gl.getUniformLocation(program, name);
    const uniforms = {
      atlas: at('atlas'),
      size: at('size'),
      cell: at('cell'),
      dpr: at('dpr'),
      count: at('count'),
      time: at('time'),
      rest: at('rest'),
      haze: at('haze'),
      hoverInk: at('hoverInk'),
      activity: at('activity'),
      drift: at('drift'),
      seedOffset: at('seedOffset'),
      color: at('color'),
      accent: at('accent'),
      waves: at('waves'),
      trail: at('trail'),
    };
    gl.uniform1i(uniforms.atlas, 0);
    gl.uniform1f(uniforms.count, CHARACTERS.length);
    gl.uniform1f(uniforms.rest, initialOpts.rest);
    gl.uniform1f(uniforms.haze, initialOpts.haze);
    gl.uniform1f(uniforms.hoverInk, initialOpts.hoverInk);

    return {
      atlas(image) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          image
        );
      },
      draw(frame) {
        gl.useProgram(program);
        gl.viewport(0, 0, frame.width, frame.height);
        gl.uniform2f(uniforms.size, frame.width, frame.height);
        gl.uniform2f(uniforms.cell, frame.cell[0], frame.cell[1]);
        gl.uniform1f(uniforms.dpr, frame.dpr);
        gl.uniform1f(uniforms.time, frame.time);
        gl.uniform1f(uniforms.rest, frame.rest);
        gl.uniform1f(uniforms.haze, frame.haze);
        gl.uniform1f(uniforms.hoverInk, frame.hoverInk);
        gl.uniform1f(uniforms.activity, frame.activity);
        gl.uniform2f(uniforms.drift, frame.drift[0], frame.drift[1]);
        gl.uniform2f(uniforms.seedOffset, frame.seedOffset[0], frame.seedOffset[1]);
        gl.uniform3f(uniforms.color, frame.color[0], frame.color[1], frame.color[2]);
        gl.uniform3f(uniforms.accent, frame.accent[0], frame.accent[1], frame.accent[2]);
        gl.uniform4fv(uniforms.waves, frame.waves);
        gl.uniform4fv(uniforms.trail, frame.trail);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
      dispose() {
        gl.deleteTexture(texture);
        gl.deleteBuffer(buffer);
        gl.deleteProgram(program);
      },
    };
  }

  function numAttr(el, name, fallback) {
    const raw = el.getAttribute(name);
    if (raw === null || raw === '') return fallback;
    const n = Number(raw);
    return Number.isFinite(n) ? n : fallback;
  }

  function mount(container, userOpts = {}) {
    if (!container) return null;
    if (container._glyphBg) return container._glyphBg;

    const opts = {
      glowColor: container.getAttribute('data-glyph-glow') || undefined,
      shapeColor: container.getAttribute('data-glyph-shape') || undefined,
      fontSize: numAttr(container, 'data-glyph-font-size', 10),
      interactive: container.getAttribute('data-glyph-interactive') !== 'false',
      rest: numAttr(container, 'data-glyph-rest', 0),
      haze: numAttr(container, 'data-glyph-haze', 0.1),
      hoverInk: numAttr(container, 'data-glyph-hover-ink', 0.3),
      ...userOpts,
    };

    const canvas = document.createElement('canvas');
    canvas.className = 'glyph-bg-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    container.prepend(canvas);
    container.setAttribute('data-slot', 'glyph-background');

    let gl = null;
    let renderer = null;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let cell = [7, 13];
    let frames = 0;
    let colorKey = '';
    let color = [0.9, 0.9, 0.9];
    let accent = [0.9, 0.9, 0.9];
    const wavesBuf = new Float32Array(MAX_WAVES * 8);
    const trailBuf = new Float32Array(TRAIL * 4);
    let wavesList = [];
    let trailList = [];
    let activityState = { value: 0, at: 0 };
    let timeMs = 0;
    let lastNow = 0;
    let rafId = null;
    let inView = true;
    let pageVisible = typeof document === 'undefined' ? true : !document.hidden;
    let reduce = prefersReducedMotion();
    let disposed = false;

    const timeOffset = Math.random() * 600;
    const driftOffset = [(Math.random() - 0.5) * 4000, (Math.random() - 0.5) * 4000];
    const seedOffset = [Math.random() * 1000, Math.random() * 1000];
    const speedFactor = 0.88 + Math.random() * 0.24;

    const initGl = () => {
      try {
        gl = canvas.getContext('webgl', {
          premultipliedAlpha: true,
          preserveDrawingBuffer: true,
          antialias: false,
        });
      } catch {
        gl = null;
      }
      renderer = gl ? createRenderer(gl, opts) : null;
      return !!renderer;
    };

    if (!initGl()) {
      canvas.remove();
      return null;
    }

    const resize = () => {
      if (disposed || !renderer) return;
      const rect = container.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      if (width <= 0 || height <= 0) return;
      dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      const font = `${opts.fontSize * dpr}px Menlo, ui-monospace, SFMono-Regular, Consolas, monospace`;
      const measure = document.createElement('canvas').getContext('2d');
      if (measure) {
        measure.font = font;
        cell = [
          Math.max(1, Math.round(measure.measureText('0').width)),
          Math.max(1, Math.round(opts.fontSize * 1.25 * dpr)),
        ];
      }
      renderer.atlas(drawAtlas(cell[0], cell[1], font));
    };

    const draw = (time, looping = false) => {
      if (disposed || !renderer || width <= 0 || height <= 0) return;
      if (!looping || frames++ % 30 === 0) {
        const text = getComputedStyle(container).color || '#e5e5e5';
        const key = `${opts.glowColor ?? text}|${opts.shapeColor ?? text}`;
        if (key !== colorKey) {
          colorKey = key;
          color = toRgb(opts.glowColor ?? text);
          accent = toRgb(opts.shapeColor ?? text);
        }
      }
      wavesBuf.fill(0);
      const aliveWaves = [];
      for (let i = 0; i < wavesList.length; i++) {
        const wave = wavesList[i];
        const age = (time - wave.startMs) / 1000;
        if (age >= WAVE_LIFE) continue;
        aliveWaves.push(wave);
        if (age <= 0) continue;
        const slot = aliveWaves.length - 1;
        if (slot >= MAX_WAVES) continue;
        const radius = (WAVE_SPEED * age) / (1 + WAVE_SLOWDOWN * age);
        const fade =
          Math.min(1, age / 0.05) *
          Math.exp(-Math.max(0, age - 0.4) / 1.3) *
          Math.min(1, (WAVE_LIFE - age) / 0.5);
        wavesBuf[slot * 8] = wave.x;
        wavesBuf[slot * 8 + 1] = wave.y;
        wavesBuf[slot * 8 + 2] = radius;
        wavesBuf[slot * 8 + 3] = fade * wave.strength;
        wavesBuf[slot * 8 + 4] = wave.kind;
        wavesBuf[slot * 8 + 5] = 0.12 + 0.5 * Math.min(1, age / 2.2);
        wavesBuf[slot * 8 + 6] = wave.phase;
        wavesBuf[slot * 8 + 7] = age * 3;
      }
      wavesList = aliveWaves;

      trailBuf.fill(0);
      for (let i = 0; i < trailList.length && i < TRAIL; i++) {
        const pt = trailList[i];
        const age = (time - pt.t) / TRAIL_LIFE;
        if (age < 0 || age >= 1) continue;
        trailBuf[i * 4] = pt.x;
        trailBuf[i * 4 + 1] = pt.y;
        trailBuf[i * 4 + 2] = 40 + 25 * age;
        trailBuf[i * 4 + 3] = 0.3 * (1 - age) * (1 - age);
      }

      const seconds = time / 1000;
      const animSeconds = seconds * speedFactor;
      const activity =
        activityState.value *
        Math.exp(-Math.max(0, time - activityState.at) / ACTIVITY_DECAY);

      renderer.draw({
        activity,
        width: canvas.width,
        height: canvas.height,
        dpr,
        cell,
        time: animSeconds + timeOffset,
        rest: opts.rest,
        haze: opts.haze,
        hoverInk: opts.hoverInk,
        drift: [driftOffset[0] + DRIFT[0] * animSeconds, driftOffset[1] + DRIFT[1] * animSeconds],
        seedOffset,
        color,
        accent,
        waves: wavesBuf,
        trail: trailBuf,
      });
    };

    const isPlaying = () => !disposed && !!renderer && inView && pageVisible && !reduce;

    const tick = (now) => {
      rafId = null;
      if (!isPlaying()) return;
      if (!container.isConnected) {
        api.dispose();
        return;
      }
      const delta = lastNow > 0 ? Math.max(0, now - lastNow) : 16.67;
      lastNow = now;
      timeMs += Math.min(delta, 64);
      draw(timeMs, true);
      if (isPlaying()) rafId = requestAnimationFrame(tick);
    };

    const syncLoop = () => {
      if (isPlaying()) {
        if (rafId === null) {
          lastNow = 0;
          rafId = requestAnimationFrame(tick);
        }
      } else if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const spawn = (x, y) => {
      const kind = 1 + Math.floor(Math.random() * 2);
      const phase = Math.random() * Math.PI * 2;
      const now = timeMs;
      for (const [delay, strength] of [
        [0, 1],
        [WAVE_GAP, 0.55],
      ]) {
        wavesList = [
          ...wavesList.slice(1 - MAX_WAVES),
          { x, y, kind, phase, strength, startMs: now + delay * 1000 },
        ];
      }
    };

    const pointFromEvent = (event) => {
      const rect = container.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };

    const onPointerMove = (event) => {
      if (!opts.interactive || reduce || disposed) return;
      const { x, y } = pointFromEvent(event);
      const now = timeMs;
      const last = trailList[trailList.length - 1];
      const current =
        activityState.value *
        Math.exp(-Math.max(0, now - activityState.at) / ACTIVITY_DECAY);
      activityState = {
        value: Math.min(
          1,
          current + (last ? Math.hypot(x - last.x, y - last.y) : 0) / 600
        ),
        at: now,
      };
      if (last && Math.hypot(x - last.x, y - last.y) < 18) return;
      trailList = [
        ...trailList.filter((p) => now - p.t < TRAIL_LIFE).slice(1 - TRAIL),
        { x, y, t: now },
      ];
    };

    const onPointerDown = (event) => {
      if (!opts.interactive || reduce || disposed) return;
      const { x, y } = pointFromEvent(event);
      spawn(x, y);
    };

    const onVisibilityChange = () => {
      pageVisible = !document.hidden;
      syncLoop();
    };

    const onThemeChange = () => {
      colorKey = '';
      draw(timeMs);
    };

    const onContextLost = (e) => {
      e.preventDefault();
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      renderer = null;
    };

    const onContextRestored = () => {
      if (disposed) return;
      if (initGl()) {
        colorKey = '';
        resize();
        draw(timeMs);
        syncLoop();
      }
    };

    container.addEventListener('pointermove', onPointerMove);
    container.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);
    document.addEventListener('visibilitychange', onVisibilityChange);
    document.addEventListener('mm-theme', onThemeChange);

    let mqlMotion = null;
    const onMotionChange = () => {
      reduce = prefersReducedMotion();
      syncLoop();
      if (reduce) draw(timeMs);
    };
    let mqlScheme = null;
    if (window.matchMedia) {
      mqlMotion = window.matchMedia(REDUCED_MOTION_QUERY);
      if (typeof mqlMotion.addEventListener === 'function') {
        mqlMotion.addEventListener('change', onMotionChange);
      }
      mqlScheme = window.matchMedia('(prefers-color-scheme: dark)');
      if (typeof mqlScheme.addEventListener === 'function') {
        mqlScheme.addEventListener('change', onThemeChange);
      }
    }

    let resizeObserver = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        resize();
        draw(timeMs);
      });
      resizeObserver.observe(container);
    }

    let intersectionObserver = null;
    if (typeof IntersectionObserver !== 'undefined') {
      intersectionObserver = new IntersectionObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        inView = entry.isIntersecting;
        syncLoop();
      });
      intersectionObserver.observe(container);
    }

    resize();
    draw(timeMs);
    syncLoop();

    const api = {
      canvas,
      spawn,
      redraw() {
        colorKey = '';
        draw(timeMs);
      },
      setOptions(next) {
        const fontChanged = next.fontSize != null && next.fontSize !== opts.fontSize;
        Object.assign(opts, next);
        colorKey = '';
        if (fontChanged) resize();
        draw(timeMs);
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        resizeObserver?.disconnect();
        resizeObserver = null;
        intersectionObserver?.disconnect();
        intersectionObserver = null;
        container.removeEventListener('pointermove', onPointerMove);
        container.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('webglcontextlost', onContextLost);
        canvas.removeEventListener('webglcontextrestored', onContextRestored);
        document.removeEventListener('visibilitychange', onVisibilityChange);
        document.removeEventListener('mm-theme', onThemeChange);
        if (mqlMotion && typeof mqlMotion.removeEventListener === 'function') {
          mqlMotion.removeEventListener('change', onMotionChange);
        }
        if (mqlScheme && typeof mqlScheme.removeEventListener === 'function') {
          mqlScheme.removeEventListener('change', onThemeChange);
        }
        if (renderer) {
          try { renderer.dispose(); } catch {}
          renderer = null;
        }
        if (gl) {
          try {
            if (!gl.isContextLost()) {
              gl.getExtension('WEBGL_lose_context')?.loseContext();
            }
          } catch {}
          gl = null;
        }
        canvas.remove();
        delete container._glyphBg;
      },
    };

    container._glyphBg = api;
    return api;
  }

  function mountAll(root = document, opts) {
    if (!root) return [];
    const nodes = root.matches?.('[data-glyph-bg]')
      ? [root, ...root.querySelectorAll('[data-glyph-bg]')]
      : [...root.querySelectorAll('[data-glyph-bg]')];
    const mounted = [];
    for (const el of nodes) {
      const inst = mount(el, opts);
      if (inst) mounted.push(inst);
    }
    return mounted;
  }

  function dispose(el) {
    el?._glyphBg?.dispose();
  }

  function disposeAll(root = document) {
    if (!root) return;
    if (root._glyphBg) root._glyphBg.dispose();
    const nodes = root.querySelectorAll?.('[data-glyph-bg]') || [];
    for (const el of nodes) {
      if (el._glyphBg) el._glyphBg.dispose();
    }
  }

  window.CrucibleGlyph = { mount, mountAll, dispose, disposeAll };
})();
