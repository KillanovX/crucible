// Crucible · ChromeArcs (WebGL1 Glossy Black Chrome Rings + Iridescent Thin-Film Streaks)
// Port fiel e sem dependências externas do componente ChromeArcs (Louis Studios).
(function () {
  const LOOP = 10;
  const TAU = Math.PI * 2;
  const REF_W = 1179;
  const REF_H = 1967;
  const VIEW_X = 590;
  const VIEW_Y = 984;
  const SWAY = 26;
  const PULL = 0.42;
  const MAX_PIXELS = 2560 * 1600;

  const VERT = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

  const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform vec4 uView;
uniform vec3 uMotion;
uniform mat3 uTint;
uniform float uSeed;

const vec2 C = vec2(3777.39, 2674.21);
const float R0 = 6657.9;
const float D1 = 2264.66;
const float LNQ = 0.0670042;

float sq(float x) { return x * x; }

const float CORE = 0.24;
const vec2 TAIL_R = vec2(0.40033, 0.33513);
const vec2 TAIL_G = vec2(0.38067, 0.32096);
const vec2 TAIL_B = vec2(0.35736, 0.32278);
const float BLOOM = 2.2;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

float nudge(vec2 p) {
  vec2 q = clamp(p, vec2(0.0), vec2(${REF_W}.0, ${REF_H}.0)) / 1000.0 - vec2(0.6, 1.0);
  float X = q.x, Y = q.y;
  return -0.01066 + Y * (-0.0588 + Y * (0.02479 + Y * 0.12054))
    + X * (0.00943 + Y * (0.08212 + Y * 0.05649)) + X * X * (0.06149 - 0.00377 * Y) - 0.01411 * X * X * X;
}

float envelope(vec2 q, float a, float bx, float by, float bxx, float byy, float bxy, float cap) {
  return exp(min(a + bx * q.x + by * q.y + bxx * q.x * q.x + byy * q.y * q.y + bxy * q.x * q.y, cap));
}

vec2 meet(float ra, float x0, float sx) {
  float A = x0 - 1000.0 * sx - C.x;
  float a = sx * sx + 1.0, b = 2.0 * (A * sx - C.y), c = A * A + C.y * C.y - ra * ra;
  float y = (-b - sqrt(max(b * b - 4.0 * a * c, 0.0))) / (2.0 * a);
  return vec2(atan(y - C.y, x0 + sx * (y - 1000.0) - C.x), y);
}

float radius(float k) { return R0 - D1 * exp(LNQ * (k - 1.0)); }

float lobe(float d, float outer, float inner) {
  return 1.0 * exp(-sq(d / CORE)) + 0.31106 * exp(-abs(d) / (d > 0.0 ? outer : inner));
}
vec3 sheen(float phi) {
  return vec3(
    16.614 * lobe(phi - 0.11247, TAIL_R.x, TAIL_R.y),
    16.018 * lobe(phi + 0.040111, TAIL_G.x, TAIL_G.y),
    16.169 * lobe(phi + 0.17831, TAIL_B.x, TAIL_B.y));
}

vec3 band(float kp, float t, float th, float r, float w, float aa, vec4 env) {
  float m = uView.w, flow = uMotion.x;
  float kc = 4.5 + (kp + 0.5 - flow - 4.5) / m;

  float crest = 0.46263 + 0.070742 * (kc - 4.0) - 0.0040818 * (degrees(th) + 150.0);
  float spread = t < crest ? max(0.38553 - 0.071703 * (kc - 4.0), 0.03) : 0.12301;
  vec3 col = vec3(env.x * exp(-sq((t - crest) / spread)));
  col += env.y * exp(-sq((1.0 - t) / 0.16965)) * vec3(0.55, 0.7, 1.0);

  float t0 = 0.26151 + 0.032207 * (kc - 4.5);
  float ta = meet(radius(4.5 + (kp + t0 - flow - 4.5) / m), 536.54 + uMotion.y, 0.014062).x;
  float u = (th - ta) * r / w;
  float dt = t - t0;
  float bend = dt < 0.0 ? 8.3036 : 3.5178 - 0.021064 * (kc - 4.5);
  float phi = (-u + bend * dt * dt - 0.37954) * (1.0471 - 0.14429 * (kc - 4.5));
  col += uTint * sheen(phi) * env.w;
  col += BLOOM * env.w * exp(-sq((phi - 0.12) / 0.42) - sq(dt / 0.2)) * vec3(1.0, 0.9, 0.78);

  float rw = sqrt(0.000144 + aa * aa * 0.35);
  float prof = 0.012 / rw * exp(-sq(t / rw));
  if (prof > 1e-4) {
    float rk = radius(4.5 + (kp - flow - 4.5) / m);
    vec2 g = meet(rk, 613.43 + uMotion.y, 0.0);
    float s = (th - g.x) * rk;
    float hl = max(137.51 + 0.37297 * (g.y - 1000.0), 10.0);
    float o = -s - hl, i = s - hl;
    vec3 glint = exp(-max(max(vec3(o - 20.938, o, o + 31.302), vec3(i + 20.938, i, i - 31.302)), 0.0) / 76.225);
    col += prof * (vec3(env.z) + uTint * (25.0 * env.w * glint));
  }
  return col;
}

vec3 encode(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  vec2 fc = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 p = uView.xy + (fc - 0.5 * uRes) * uView.z;
  vec2 d = p - C;
  float r = length(d);
  float th = atan(d.y, d.x);
  float gap = max(R0 - r, 1.0);
  float m = uView.w;
  float K = 4.5 + (1.0 + log(gap / D1) / LNQ + nudge(p) - 4.5) * m + uMotion.x;
  float w = gap * LNQ / m;
  float aa = uView.z / w;

  vec2 q = clamp(p, vec2(0.0), vec2(${REF_W}.0, ${REF_H}.0)) / 1000.0 - vec2(0.6, 1.0);
  float body = envelope(q, -3.7092, 2.4996, -4.3156, -4.975, -1.6414, 0.77581, 0.5);
  vec4 env = vec4(
    body,
    min(sqrt(body) * exp(-2.9914), 1.65),
    envelope(q, -9.7404, 26.18, -13.223, -19.901, -6.2186, 16.602, 1.0),
    envelope(q, -1.8032, -1.5862, -0.34234, -12.467, -1.9718, 7.467, 1.0) * uMotion.z
  );

  float kp = floor(K);
  float t = K - kp;
  vec3 col = band(kp, t, th, r, w, aa, env);
  if (t < aa * 0.5) col = mix(band(kp - 1.0, t + 1.0, th, r, w, aa, env), col, 0.5 + t / aa);
  else if (t > 1.0 - aa * 0.5) col = mix(band(kp + 1.0, t - 1.0, th, r, w, aa, env), col, 0.5 + (1.0 - t) / aa);

  col = encode(1.0 - exp(-col * 0.69504));
  col += (hash(fc + uSeed) - 0.5) * (3.0 / 255.0);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

  function compile(gl, type, src) {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.error('[ChromeArcs] shader compile:', gl.getShaderInfoLog(s));
      gl.deleteShader(s);
      return null;
    }
    return s;
  }

  function readColor(css, ctx) {
    const hex = String(css || '').trim().match(/^#([\da-f]{3}|[\da-f]{6})$/i);
    if (hex) {
      const h = hex[1].length === 3 ? hex[1].replace(/./g, '$&$&') : hex[1];
      return [
        parseInt(h.slice(0, 2), 16) / 255,
        parseInt(h.slice(2, 4), 16) / 255,
        parseInt(h.slice(4, 6), 16) / 255,
      ];
    }
    if (!ctx) return [0.5, 0.5, 0.5];
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = '#000';
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 1, 1);
    const p = ctx.getImageData(0, 0, 1, 1).data;
    return [p[0] / 255, p[1] / 255, p[2] / 255];
  }

  const linear = (v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));

  function tintMatrix(tint, ctx) {
    if (!Array.isArray(tint) || tint.length < 2) {
      return new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    }
    const warm = readColor(tint[0], ctx).map(linear);
    const cool = readColor(tint[1], ctx).map(linear);
    const peak = Math.max(...warm.map((v, i) => v + cool[i]), 1e-3);
    const s = Math.min(1, 1 / peak);
    const mid = warm.map((v, i) => Math.max(0, 1 - s * (v + cool[i])));
    return new Float32Array([...warm.map((v) => v * s), ...mid, ...cool.map((v) => v * s)]);
  }

  function stepSpring(s, target, dt, omega) {
    const f = 1 + 2 * dt * omega;
    const oo = omega * omega;
    const det = 1 / (f + dt * dt * oo);
    const x = (f * s.x + dt * s.v + dt * dt * oo * target) * det;
    s.v = (s.v + dt * oo * (target - s.x)) * det;
    s.x = x;
  }

  function viewScale(w, h) {
    const aspect = w / Math.max(h, 1);
    return aspect >= 1 ? (REF_W * Math.sqrt(aspect)) / w : REF_W / w;
  }

  function mountFallback(host) {
    host.innerHTML = '<div class="chrome-arcs-fallback" aria-hidden="true"></div>';
    return {
      mode: 'fallback',
      dispose() {
        host.innerHTML = '';
      },
    };
  }

  const active = new WeakMap();

  function dispose(host) {
    if (!host) return;
    const inst = active.get(host);
    if (inst) {
      active.delete(host);
      try { inst.dispose(); } catch {}
    } else {
      host.innerHTML = '';
    }
  }

  function mount(host, opts = {}) {
    if (!host) return null;
    dispose(host);

    const speed = opts.speed ?? 1;
    const rings = opts.rings ?? 1;
    const tint = opts.tint;
    const intensity = opts.intensity ?? 1;
    const interactive = opts.interactive !== false;
    const pointerTarget = opts.pointerTarget || host;

    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.className = 'chrome-arcs-canvas';
    host.innerHTML = '';
    host.appendChild(canvas);

    let gl = null;
    try {
      gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false });
    } catch {
      gl = null;
    }
    if (!gl) {
      const fb = mountFallback(host);
      active.set(host, fb);
      return fb;
    }

    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    const prog = vs && fs ? gl.createProgram() : null;
    if (!prog) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      const fb = mountFallback(host);
      active.set(host, fb);
      return fb;
    }

    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      const fb = mountFallback(host);
      active.set(host, fb);
      return fb;
    }
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const u = (n) => gl.getUniformLocation(prog, n);
    const uRes = u('uRes');
    const uView = u('uView');
    const uMotion = u('uMotion');
    const uTint = u('uTint');
    const uSeed = u('uSeed');

    const probe = document.createElement('canvas');
    probe.width = probe.height = 1;
    gl.uniformMatrix3fv(uTint, false, tintMatrix(tint, probe.getContext('2d', { willReadFrequently: true })));

    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const moving = !reduce && speed > 0;

    const pointer = { x: 0, on: 0 };
    const shift = { x: 0, v: 0 };
    const hover = { x: 0, v: 0 };
    let scale = 1;
    let cw = 0;
    let ch = 0;
    let ref = 1;
    let raf = 0;
    let visible = true;
    let last = -1;
    let clock = 0;
    let disposed = false;
    const start = performance.now();

    function kick() {
      if (!disposed && visible && !raf) raf = requestAnimationFrame(frame);
    }

    function resize() {
      if (disposed) return;
      const r = canvas.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_PIXELS / Math.max(r.width * r.height, 1)));
      cw = Math.max(1, Math.round(r.width * dpr));
      ch = Math.max(1, Math.round(r.height * dpr));
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      scale = viewScale(r.width, r.height);
      ref = (scale * r.width) / cw;
      gl.viewport(0, 0, cw, ch);
      kick();
    }

    function frame(now) {
      raf = 0;
      if (disposed) return;
      const dt = last < 0 ? 0 : Math.min(Math.max(now - last, 0) / 1000, 1 / 20);
      last = now;
      if (moving) clock = ((now - start) / 1000) * speed;
      const lap = (((clock / LOOP) % 1) + 1) % 1;

      const on = interactive ? pointer.on : 0;
      stepSpring(shift, on ? (pointer.x - 537) * PULL : 0, dt, 4);
      stepSpring(hover, on, dt, 5);
      const sway = moving ? SWAY * Math.sin(TAU * lap) : 0;

      gl.uniform2f(uRes, cw, ch);
      gl.uniform4f(uView, VIEW_X, VIEW_Y, ref, Math.max(rings, 0.1));
      gl.uniform3f(uMotion, lap, sway + shift.x, intensity * (1 + 0.08 * Math.max(hover.x, 0)));
      gl.uniform1f(uSeed, moving ? Math.floor(clock * 30) % 97 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      const settled = Math.abs(shift.v) + Math.abs(hover.v) + Math.abs(hover.x - on) < 1e-3;
      if (visible && (moving || !settled)) raf = requestAnimationFrame(frame);
    }

    const onPointerMove = (e) => {
      if (!interactive || disposed) return;
      const r = host.getBoundingClientRect();
      if (!r.width) return;
      pointer.x = VIEW_X + (e.clientX - r.left - r.width / 2) * scale;
      pointer.on = 1;
      kick();
    };
    const onPointerLeave = () => {
      pointer.on = 0;
      kick();
    };
    const onContextLost = (e) => {
      e.preventDefault();
      cleanup(true);
      const fb = mountFallback(host);
      active.set(host, fb);
    };

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    if (ro) ro.observe(canvas);
    const io = typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([entry]) => {
          visible = !entry || entry.isIntersecting;
          if (visible) kick();
        })
      : null;
    if (io) io.observe(canvas);

    pointerTarget.addEventListener('pointermove', onPointerMove);
    pointerTarget.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('webglcontextlost', onContextLost);

    resize();
    kick();

    function cleanup(keepFallback) {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(raf);
      raf = 0;
      if (ro) ro.disconnect();
      if (io) io.disconnect();
      pointerTarget.removeEventListener('pointermove', onPointerMove);
      pointerTarget.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      try {
        gl.deleteProgram(prog);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        gl.deleteBuffer(buf);
      } catch {}
      if (!keepFallback) host.innerHTML = '';
    }

    const inst = { mode: 'webgl', dispose: () => cleanup(false) };
    active.set(host, inst);
    return inst;
  }

  window.CrucibleChromeArcs = { mount, dispose };
})();
