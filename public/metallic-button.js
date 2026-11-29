// Crucible · MetallicButton (WebGL2 Liquid Metal Shader + 3D Pill Shell)
// Port fiel e sem dependências externas para botões-chave da landing page e do app.
(function () {
  const VERTEX_SHADER = `#version 300 es
precision mediump float;

layout(location = 0) in vec4 a_position;

uniform vec2 u_resolution;
uniform float u_pixelRatio;
uniform float u_originX;
uniform float u_originY;
uniform float u_worldWidth;
uniform float u_worldHeight;
uniform float u_fit;
uniform float u_scale;
uniform float u_rotation;
uniform float u_offsetX;
uniform float u_offsetY;

out vec2 v_objectUV;
out vec2 v_responsiveUV;
out vec2 v_responsiveBoxGivenSize;

vec3 getBoxSize(float boxRatio, vec2 givenBoxSize) {
  vec2 box = vec2(0.);
  box.x = boxRatio * min(givenBoxSize.x / boxRatio, givenBoxSize.y);
  float noFitBoxWidth = box.x;
  if (u_fit == 1.) {
    box.x = boxRatio * min(u_resolution.x / boxRatio, u_resolution.y);
  } else if (u_fit == 2.) {
    box.x = boxRatio * max(u_resolution.x / boxRatio, u_resolution.y);
  }
  box.y = box.x / boxRatio;
  return vec3(box, noFitBoxWidth);
}

void main() {
  gl_Position = a_position;

  vec2 uv = gl_Position.xy * .5;
  vec2 boxOrigin = vec2(.5 - u_originX, u_originY - .5);
  vec2 givenBoxSize = vec2(u_worldWidth, u_worldHeight);
  givenBoxSize = max(givenBoxSize, vec2(1.)) * u_pixelRatio;
  float r = u_rotation * 3.14159265358979323846 / 180.;
  mat2 graphicRotation = mat2(cos(r), sin(r), -sin(r), cos(r));
  vec2 graphicOffset = vec2(-u_offsetX, u_offsetY);

  float fixedRatio = 1.;
  vec2 fixedRatioBoxGivenSize = vec2(
    (u_worldWidth == 0.) ? u_resolution.x : givenBoxSize.x,
    (u_worldHeight == 0.) ? u_resolution.y : givenBoxSize.y
  );

  vec2 objectBoxSize = getBoxSize(fixedRatio, fixedRatioBoxGivenSize).xy;
  vec2 objectWorldScale = u_resolution.xy / objectBoxSize;

  v_objectUV = uv;
  v_objectUV *= objectWorldScale;
  v_objectUV += boxOrigin * (objectWorldScale - 1.);
  v_objectUV += graphicOffset;
  v_objectUV /= u_scale;
  v_objectUV = graphicRotation * v_objectUV;

  v_responsiveBoxGivenSize = vec2(
    (u_worldWidth == 0.) ? u_resolution.x : givenBoxSize.x,
    (u_worldHeight == 0.) ? u_resolution.y : givenBoxSize.y
  );
  float responsiveRatio = v_responsiveBoxGivenSize.x / v_responsiveBoxGivenSize.y;
  vec2 responsiveBoxSize = getBoxSize(responsiveRatio, v_responsiveBoxGivenSize).xy;
  vec2 responsiveBoxScale = u_resolution.xy / responsiveBoxSize;

  v_responsiveUV = uv;
  v_responsiveUV *= responsiveBoxScale;
  v_responsiveUV += boxOrigin * (responsiveBoxScale - 1.);
  v_responsiveUV += graphicOffset;
  v_responsiveUV /= u_scale;
  v_responsiveUV.x *= responsiveRatio;
  v_responsiveUV = graphicRotation * v_responsiveUV;
  v_responsiveUV.x /= responsiveRatio;
}`;

  const FRAGMENT_SHADER = `#version 300 es
precision mediump float;

uniform vec2 u_resolution;
uniform float u_time;

uniform vec4 u_colorBack;
uniform vec4 u_colorTint;

uniform float u_softness;
uniform float u_repetition;
uniform float u_shiftRed;
uniform float u_shiftBlue;
uniform float u_distortion;
uniform float u_contour;
uniform float u_angle;
uniform float u_useMask;
uniform sampler2D u_mask;

in vec2 v_objectUV;
in vec2 v_responsiveUV;
in vec2 v_responsiveBoxGivenSize;

out vec4 fragColor;

#define TWO_PI 6.28318530718
#define PI 3.14159265358979323846

vec2 rotate(vec2 uv, float th) {
  return mat2(cos(th), sin(th), -sin(th), cos(th)) * uv;
}

vec3 permute(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439,
    -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1;
  i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod(i, 289.0);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0))
    + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy),
      dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

float getColorChanges(float c1, float c2, float stripe_p, vec3 w, float blur, float bump, float tint) {
  float ch = mix(c2, c1, smoothstep(.0, 2. * blur, stripe_p));

  float border = w[0];
  ch = mix(ch, c2, smoothstep(border, border + 2. * blur, stripe_p));

  border = w[0] + .4 * (1. - bump) * w[1];
  ch = mix(ch, c1, smoothstep(border, border + 2. * blur, stripe_p));

  border = w[0] + .5 * (1. - bump) * w[1];
  ch = mix(ch, c2, smoothstep(border, border + 2. * blur, stripe_p));

  border = w[0] + w[1];
  ch = mix(ch, c1, smoothstep(border, border + 2. * blur, stripe_p));

  float gradient_t = (stripe_p - w[0] - w[1]) / w[2];
  float gradient = mix(c1, c2, smoothstep(0., 1., gradient_t));
  ch = mix(ch, gradient, smoothstep(border, border + .5 * blur, stripe_p));

  ch = mix(ch, 1. - min(1., (1. - ch) / max(tint, 0.0001)), u_colorTint.a);
  return ch;
}

void main() {
  const float firstFrameOffset = 2.8;
  float t = .3 * (u_time + firstFrameOffset);

  vec2 uv = v_objectUV + .5;
  uv.y = 1. - uv.y;

  float cycleWidth = u_repetition;
  float edge = 0.;

  vec2 rotatedUV = uv - vec2(.5);
  float angle = (-u_angle + 70.) * PI / 180.;
  float cosA = cos(angle);
  float sinA = sin(angle);
  rotatedUV = vec2(
    rotatedUV.x * cosA - rotatedUV.y * sinA,
    rotatedUV.x * sinA + rotatedUV.y * cosA
  ) + vec2(.5);

  vec2 shapeUV = uv - .5;
  shapeUV *= .67;
  edge = pow(clamp(3. * length(shapeUV), 0., 1.), 18.);

  edge = mix(smoothstep(.9 - 2. * fwidth(edge), .9, edge), edge, smoothstep(0.0, 0.4, u_contour));

  float opacity = 1. - smoothstep(.9 - 2. * fwidth(edge), .9, edge);
  edge = 1.2 * edge;

  float diagBLtoTR = rotatedUV.x - rotatedUV.y;
  float diagTLtoBR = rotatedUV.x + rotatedUV.y;

  vec3 color = vec3(0.);
  vec3 color1 = vec3(.98, 0.98, 1.);
  vec3 color2 = vec3(.1, .1, .1 + .1 * smoothstep(.7, 1.3, diagTLtoBR));

  vec2 grad_uv = uv - .5;

  float dist = length(grad_uv + vec2(0., .2 * diagBLtoTR));
  grad_uv = rotate(grad_uv, (.25 - .2 * diagBLtoTR) * PI);
  float direction = grad_uv.x;

  float bump = pow(1.8 * dist, 1.2);
  bump = 1. - bump;
  bump *= pow(uv.y, .3);

  float thin_strip_1_ratio = .12 / cycleWidth * (1. - .4 * bump);
  float thin_strip_2_ratio = .07 / cycleWidth * (1. + .4 * bump);
  float wide_strip_ratio = (1. - thin_strip_1_ratio - thin_strip_2_ratio);

  float thin_strip_1_width = cycleWidth * thin_strip_1_ratio;
  float thin_strip_2_width = cycleWidth * thin_strip_2_ratio;

  float noise = snoise(uv - t);

  edge += (1. - edge) * u_distortion * noise;

  direction += diagBLtoTR;
  float contour = 0.;
  direction -= 2. * noise * diagBLtoTR * (smoothstep(0., 1., edge) * (1.0 - smoothstep(0., 1., edge)));
  direction *= mix(1., 1. - edge, smoothstep(.5, 1., u_contour));
  direction -= 1.7 * edge * smoothstep(.5, 1., u_contour);
  direction += .2 * pow(u_contour, 4.) * (1.0 - smoothstep(0., 1., edge));

  bump *= clamp(pow(uv.y, .1), .3, 1.);
  direction *= (.1 + (1.1 - edge) * bump);

  direction *= (.4 + .6 * (1.0 - smoothstep(.5, 1., edge)));
  direction += .18 * (smoothstep(.1, .2, uv.y) * (1.0 - smoothstep(.2, .4, uv.y)));
  direction += .03 * (smoothstep(.1, .2, 1. - uv.y) * (1.0 - smoothstep(.2, .4, 1. - uv.y)));

  direction *= (.5 + .5 * pow(uv.y, 2.));
  direction *= cycleWidth;
  direction -= t;

  float colorDispersion = (1. - bump);
  colorDispersion = clamp(colorDispersion, 0., 1.);
  float dispersionRed = colorDispersion;
  dispersionRed += .03 * bump * noise;
  dispersionRed += 5. * (smoothstep(-.1, .2, uv.y) * (1.0 - smoothstep(.1, .5, uv.y))) * (smoothstep(.4, .6, bump) * (1.0 - smoothstep(.4, 1., bump)));
  dispersionRed -= diagBLtoTR;

  float dispersionBlue = colorDispersion;
  dispersionBlue *= 1.3;
  dispersionBlue += (smoothstep(0., .4, uv.y) * (1.0 - smoothstep(.1, .8, uv.y))) * (smoothstep(.4, .6, bump) * (1.0 - smoothstep(.4, .8, bump)));
  dispersionBlue -= .2 * edge;

  dispersionRed *= (u_shiftRed / 20.);
  dispersionBlue *= (u_shiftBlue / 20.);

  float blur = u_softness / 15. + .3 * contour;

  vec3 w = vec3(thin_strip_1_width, thin_strip_2_width, wide_strip_ratio);
  w[1] -= .02 * smoothstep(.0, 1., edge + bump);
  float stripe_r = fract(direction + dispersionRed);
  float r = getColorChanges(color1.r, color2.r, stripe_r, w, blur + fwidth(stripe_r), bump, u_colorTint.r);
  float stripe_g = fract(direction);
  float g = getColorChanges(color1.g, color2.g, stripe_g, w, blur + fwidth(stripe_g), bump, u_colorTint.g);
  float stripe_b = fract(direction - dispersionBlue);
  float b = getColorChanges(color1.b, color2.b, stripe_b, w, blur + fwidth(stripe_b), bump, u_colorTint.b);

  color = vec3(r, g, b);
  color *= opacity;

  vec3 bgColor = u_colorBack.rgb * u_colorBack.a;
  color = color + bgColor * (1. - opacity);
  opacity = opacity + u_colorBack.a * (1. - opacity);

  color += 1. / 256. * (fract(sin(dot(.014 * gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453123) - .5);

  if (u_useMask > 0.5) {
    vec2 maskUV = vec2(gl_FragCoord.x / u_resolution.x, 1.0 - gl_FragCoord.y / u_resolution.y);
    float maskAlpha = texture(u_mask, maskUV).a;
    vec3 textColor = mix(vec3(0.32, 0.33, 0.37), color, 0.84);
    fragColor = vec4(textColor * maskAlpha, maskAlpha);
    return;
  }

  fragColor = vec4(color, opacity);
}`;

  const DEFAULT_MIN_PIXEL_RATIO = 2;
  const DEFAULT_MAX_PIXEL_COUNT = 1920 * 1080 * 4;
  const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

  const DEFAULTS = {
    baseColor: '#000000',
    sheenColor: '#ffffff',
    bandCount: 4,
    edgeBlur: 0.5,
    flowAngle: 45,
    zoom: 8,
    warp: 0,
    redFringe: 0.3,
    blueFringe: 0.3,
    idleSpeed: 0.6,
    hoverSpeed: 1,
    clickSpeed: 2.4,
  };

  function parseColor(value) {
    const fallback = [1, 1, 1, 1];
    if (typeof value !== 'string') return fallback;
    let hex = value.trim().replace('#', '');
    if (hex.length === 3) {
      hex = hex.split('').map((ch) => ch + ch).join('');
    }
    if (hex.length === 6) hex += 'ff';
    if (hex.length !== 8) return fallback;
    const int = Number.parseInt(hex, 16);
    if (Number.isNaN(int)) return fallback;
    return [
      ((int >> 24) & 255) / 255,
      ((int >> 16) & 255) / 255,
      ((int >> 8) & 255) / 255,
      (int & 255) / 255,
    ];
  }

  function createShader(gl, type, source) {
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

  function prefersReducedMotion() {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return !!window.matchMedia(REDUCED_MOTION_QUERY).matches;
  }

  class MetallicShaderMount {
    constructor(parent, uniforms, speed, textSource = null) {
      this.parent = parent;
      this.uniforms = { ...uniforms };
      this.speed = speed;
      this.textSource = textSource;
      this.gl = null;
      this.program = null;
      this.buffer = null;
      this.maskTexture = null;
      this.maskCanvas = null;
      this.locations = {};
      this.rafId = null;
      this.lastRenderTime = 0;
      this.currentFrame = 0;
      this.renderScale = 1;
      this.resolutionChanged = true;
      this.resizeObserver = null;
      this.intersectionObserver = null;
      this.canvas = null;
      this.contextFailed = false;
      this.isInViewport = false;
      this.isTabVisible = typeof document === 'undefined' ? true : !document.hidden;
      this.disposed = false;

      this.handleResize = this.handleResize.bind(this);
      this.renderFrame = this.renderFrame.bind(this);
      this.onVisibilityChange = this.onVisibilityChange.bind(this);
      this.onContextLost = this.onContextLost.bind(this);
      this.onContextRestored = this.onContextRestored.bind(this);

      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', this.onVisibilityChange);
      }

      this.setupObservers();
      if (typeof IntersectionObserver === 'undefined') {
        this.isInViewport = true;
        requestAnimationFrame(() => this.ensureInitialized());
      }
    }

    ensureInitialized() {
      if (this.disposed || this.contextFailed || this.gl) return !!this.gl;
      if (!this.isInViewport || !this.isTabVisible) return false;
      const width = this.parent.clientWidth;
      const height = this.parent.clientHeight;
      if (width === 0 || height === 0) return false;

      if (!this.canvas) {
        this.canvas = document.createElement('canvas');
        this.canvas.setAttribute('aria-hidden', 'true');
        this.canvas.addEventListener('webglcontextlost', this.onContextLost);
        this.canvas.addEventListener('webglcontextrestored', this.onContextRestored);
        this.parent.prepend(this.canvas);
      }

      if (!this.initContext()) {
        this.contextFailed = true;
        this.canvas.remove();
        this.canvas = null;
        return false;
      }

      if (this.textSource) {
        this.textSource.classList.add('is-metallic-text-gl');
        if (document.fonts && document.fonts.ready) {
          document.fonts.ready.then(() => {
            if (!this.disposed && this.gl) {
              this.updateTextMask();
              if (this.rafId === null) this.renderFrame(performance.now());
            }
          });
        }
      }

      this.handleResize();
      this.renderFrame(performance.now());
      if (this.shouldAnimate()) this.requestRender();
      return true;
    }

    initContext() {
      let gl = null;
      try {
        gl = this.canvas.getContext('webgl2', {
          antialias: true,
          premultipliedAlpha: true,
          alpha: true,
        });
      } catch {
        return false;
      }
      if (!gl) return false;

      const vertex = createShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
      const fragment = createShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
      if (!vertex || !fragment) return false;

      const program = gl.createProgram();
      if (!program) return false;
      gl.attachShader(program, vertex);
      gl.attachShader(program, fragment);
      gl.linkProgram(program);
      gl.deleteShader(vertex);
      gl.deleteShader(fragment);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl.deleteProgram(program);
        return false;
      }

      this.gl = gl;
      this.program = program;

      const buffer = gl.createBuffer();
      this.buffer = buffer;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
        gl.STATIC_DRAW
      );
      const position = gl.getAttribLocation(program, 'a_position');
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      if (this.textSource) {
        const tex = gl.createTexture();
        this.maskTexture = tex;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      }

      this.cacheLocations();
      this.resolutionChanged = true;
      return true;
    }

    updateTextMask() {
      const gl = this.gl;
      if (!gl || !this.textSource || !this.maskTexture || !this.canvas || this.disposed) return;
      const cw = this.canvas.width;
      const ch = this.canvas.height;
      if (cw === 0 || ch === 0) return;

      if (!this.maskCanvas) this.maskCanvas = document.createElement('canvas');
      if (this.maskCanvas.width !== cw || this.maskCanvas.height !== ch) {
        this.maskCanvas.width = cw;
        this.maskCanvas.height = ch;
      }
      const ctx = this.maskCanvas.getContext('2d');
      if (!ctx) return;

      const cs = getComputedStyle(this.textSource);
      const cssH = ch / Math.max(1, this.renderScale);
      const text = this.textSource.textContent || '';

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      ctx.scale(this.renderScale, this.renderScale);
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      if ('letterSpacing' in ctx && cs.letterSpacing && cs.letterSpacing !== 'normal') {
        ctx.letterSpacing = cs.letterSpacing;
      }
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(text, 0, cssH / 2 + 0.5);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.maskTexture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.maskCanvas);
    }

    cacheLocations() {
      const gl = this.gl;
      const program = this.program;
      if (!gl || !program) return;
      const names = [
        'u_time', 'u_resolution', 'u_pixelRatio', 'u_colorBack', 'u_colorTint',
        'u_softness', 'u_repetition', 'u_shiftRed', 'u_shiftBlue', 'u_distortion',
        'u_contour', 'u_angle', 'u_originX', 'u_originY', 'u_worldWidth',
        'u_worldHeight', 'u_fit', 'u_scale', 'u_rotation', 'u_offsetX', 'u_offsetY',
        'u_useMask', 'u_mask',
      ];
      for (const name of names) {
        this.locations[name] = gl.getUniformLocation(program, name);
      }
    }

    setupObservers() {
      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => {
          if (!this.gl) {
            this.ensureInitialized();
            return;
          }
          this.handleResize();
        });
        this.resizeObserver.observe(this.parent);
      }
      if (typeof IntersectionObserver !== 'undefined') {
        this.intersectionObserver = new IntersectionObserver(
          ([entry]) => {
            this.isInViewport = entry ? entry.isIntersecting : true;
            if (this.isInViewport && !this.gl) {
              requestAnimationFrame(() => this.ensureInitialized());
              return;
            }
            if (this.shouldAnimate() && this.rafId === null) {
              this.lastRenderTime = performance.now();
              this.requestRender();
            }
          },
          { rootMargin: '300px 0px' }
        );
        this.intersectionObserver.observe(this.parent);
      }
    }

    shouldAnimate() {
      return !this.disposed && !!this.gl && !!this.canvas && this.speed !== 0 && this.isInViewport && this.isTabVisible && this.canvas.width > 0 && this.canvas.height > 0;
    }

    onVisibilityChange() {
      this.isTabVisible = !document.hidden;
      if (this.isTabVisible && this.isInViewport && !this.gl) {
        requestAnimationFrame(() => this.ensureInitialized());
        return;
      }
      if (this.shouldAnimate() && this.rafId === null) {
        this.lastRenderTime = performance.now();
        this.requestRender();
      } else if (!this.isTabVisible && this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }

    onContextLost(e) {
      e.preventDefault();
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }

    onContextRestored() {
      if (this.disposed) return;
      if (this.initContext()) {
        this.handleResize();
        this.renderFrame(performance.now());
        if (this.shouldAnimate()) this.requestRender();
      }
    }

    handleResize() {
      const gl = this.gl;
      if (!gl || !this.canvas || this.disposed) return;
      const width = this.parent.clientWidth;
      const height = this.parent.clientHeight;
      if (width === 0 || height === 0) return;

      const dpr = Math.max(1, window.devicePixelRatio || 1);
      const targetRenderScale = Math.max(dpr, DEFAULT_MIN_PIXEL_RATIO);
      const targetPixelWidth = Math.round(width) * targetRenderScale;
      const targetPixelHeight = Math.round(height) * targetRenderScale;

      const headroom = Math.sqrt(DEFAULT_MAX_PIXEL_COUNT) / Math.sqrt(targetPixelWidth * targetPixelHeight);
      const clamp = Math.min(1, headroom);
      const newWidth = Math.max(1, Math.round(targetPixelWidth * clamp));
      const newHeight = Math.max(1, Math.round(targetPixelHeight * clamp));

      if (this.canvas.width === newWidth && this.canvas.height === newHeight) return;

      this.canvas.width = newWidth;
      this.canvas.height = newHeight;
      this.renderScale = newWidth / Math.max(1, Math.round(width));
      this.resolutionChanged = true;
      gl.viewport(0, 0, newWidth, newHeight);
      if (this.textSource) this.updateTextMask();
      this.renderFrame(performance.now());
      if (this.shouldAnimate() && this.rafId === null) {
        this.lastRenderTime = performance.now();
        this.requestRender();
      }
    }

    pushUniforms() {
      const gl = this.gl;
      if (!gl) return;
      const u = this.uniforms;
      const aspect = this.canvas.height > 0 ? this.canvas.width / this.canvas.height : 3;
      const safeScale = Math.max(u.scale, aspect * 1.55);

      gl.uniform4fv(this.locations.u_colorBack ?? null, parseColor(u.colorBack));
      gl.uniform4fv(this.locations.u_colorTint ?? null, parseColor(u.colorTint));
      gl.uniform1f(this.locations.u_repetition ?? null, u.repetition);
      gl.uniform1f(this.locations.u_softness ?? null, u.softness);
      gl.uniform1f(this.locations.u_angle ?? null, u.angle);
      gl.uniform1f(this.locations.u_distortion ?? null, u.distortion);
      gl.uniform1f(this.locations.u_shiftRed ?? null, u.shiftRed);
      gl.uniform1f(this.locations.u_shiftBlue ?? null, u.shiftBlue);
      gl.uniform1f(this.locations.u_contour ?? null, 0);

      gl.uniform1f(this.locations.u_scale ?? null, safeScale);
      gl.uniform1f(this.locations.u_fit ?? null, 1);
      gl.uniform1f(this.locations.u_rotation ?? null, 0);
      gl.uniform1f(this.locations.u_offsetX ?? null, 0.1);
      gl.uniform1f(this.locations.u_offsetY ?? null, -0.1);
      gl.uniform1f(this.locations.u_originX ?? null, 0.5);
      gl.uniform1f(this.locations.u_originY ?? null, 0.5);
      gl.uniform1f(this.locations.u_worldWidth ?? null, 0);
      gl.uniform1f(this.locations.u_worldHeight ?? null, 0);
      gl.uniform1f(this.locations.u_useMask ?? null, this.textSource ? 1 : 0);
      if (this.textSource && this.maskTexture) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.maskTexture);
        gl.uniform1i(this.locations.u_mask ?? null, 0);
      }
    }

    renderFrame(currentTime) {
      const gl = this.gl;
      if (!gl || !this.program || !this.canvas || this.disposed || this.canvas.width === 0 || this.canvas.height === 0) return;

      const dt = this.lastRenderTime > 0 ? Math.min(100, Math.max(0, currentTime - this.lastRenderTime)) : 0;
      this.lastRenderTime = currentTime;
      if (this.speed !== 0 && this.isInViewport && this.isTabVisible) {
        this.currentFrame += dt * this.speed;
      }

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(this.program);

      gl.uniform1f(this.locations.u_time ?? null, this.currentFrame * 1e-3);
      if (this.resolutionChanged) {
        gl.uniform2f(this.locations.u_resolution ?? null, this.canvas.width, this.canvas.height);
        gl.uniform1f(this.locations.u_pixelRatio ?? null, this.renderScale);
        this.resolutionChanged = false;
      }
      this.pushUniforms();
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      if (this.shouldAnimate()) {
        this.requestRender();
      } else {
        this.rafId = null;
      }
    }

    requestRender() {
      if (this.rafId !== null) cancelAnimationFrame(this.rafId);
      this.rafId = requestAnimationFrame(this.renderFrame);
    }

    setSpeed(speed) {
      this.speed = speed;
      if (speed === 0) {
        if (this.rafId !== null) cancelAnimationFrame(this.rafId);
        this.rafId = null;
        this.renderFrame(performance.now());
        return;
      }
      if (this.shouldAnimate() && this.rafId === null) {
        this.lastRenderTime = performance.now();
        this.requestRender();
      }
    }

    setUniforms(uniforms) {
      this.uniforms = { ...this.uniforms, ...uniforms };
      if (this.rafId === null) this.renderFrame(performance.now());
    }

    dispose() {
      this.disposed = true;
      if (this.rafId !== null) cancelAnimationFrame(this.rafId);
      this.rafId = null;
      this.resizeObserver?.disconnect();
      this.resizeObserver = null;
      this.intersectionObserver?.disconnect();
      this.intersectionObserver = null;
      if (this.canvas) {
        this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
        this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', this.onVisibilityChange);
      }
      if (this.gl) {
        if (this.maskTexture) this.gl.deleteTexture(this.maskTexture);
        if (this.buffer) this.gl.deleteBuffer(this.buffer);
        if (this.program) this.gl.deleteProgram(this.program);
        // Libera o contexto WebGL na hora, em vez de esperar o GC (o navegador limita contextos ativos).
        try { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch {}
      }
      if (this.textSource) {
        this.textSource.classList.remove('is-metallic-text-gl');
      }
      this.gl = null;
      this.program = null;
      this.buffer = null;
      this.maskTexture = null;
      this.maskCanvas = null;
      this.canvas?.remove();
      this.canvas = null;
    }
  }

  function numAttr(el, name, fallback) {
    const raw = el.getAttribute(name);
    if (raw === null || raw === '') return fallback;
    const n = Number(raw);
    return Number.isFinite(n) ? n : fallback;
  }

  function enhance(el, options = {}) {
    if (!el || el._metallic) return el?._metallic || null;
    const parent = el.parentNode;
    if (!parent) return null;

    const cfg = {
      ...DEFAULTS,
      baseColor: el.getAttribute('data-metallic-base') || DEFAULTS.baseColor,
      sheenColor: el.getAttribute('data-metallic-sheen') || DEFAULTS.sheenColor,
      bandCount: numAttr(el, 'data-metallic-bands', DEFAULTS.bandCount),
      edgeBlur: numAttr(el, 'data-metallic-blur', DEFAULTS.edgeBlur),
      flowAngle: numAttr(el, 'data-metallic-angle', DEFAULTS.flowAngle),
      zoom: numAttr(el, 'data-metallic-zoom', DEFAULTS.zoom),
      warp: numAttr(el, 'data-metallic-warp', DEFAULTS.warp),
      redFringe: numAttr(el, 'data-metallic-red', DEFAULTS.redFringe),
      blueFringe: numAttr(el, 'data-metallic-blue', DEFAULTS.blueFringe),
      idleSpeed: numAttr(el, 'data-metallic-idle-speed', DEFAULTS.idleSpeed),
      hoverSpeed: numAttr(el, 'data-metallic-hover-speed', DEFAULTS.hoverSpeed),
      clickSpeed: numAttr(el, 'data-metallic-click-speed', DEFAULTS.clickSpeed),
      ...options,
    };

    const hadMetallicClass = el.classList.contains('btn-metallic');
    const variant = options.variant || el.getAttribute('data-metallic');
    const isText = variant === 'text' || variant === 'status';

    if (isText) {
      el.classList.add('metallic-text', 'is-metallic');
      let reducedMotion = prefersReducedMotion();
      const mount = new MetallicShaderMount(
        el,
        {
          colorBack: cfg.baseColor,
          colorTint: cfg.sheenColor,
          repetition: cfg.bandCount,
          softness: cfg.edgeBlur,
          angle: cfg.flowAngle,
          scale: cfg.zoom,
          distortion: cfg.warp,
          shiftRed: cfg.redFringe,
          shiftBlue: cfg.blueFringe,
        },
        reducedMotion ? 0 : cfg.idleSpeed,
        el
      );

      let mql = null;
      const onMotionChange = () => {
        reducedMotion = prefersReducedMotion();
        mount.setSpeed(reducedMotion ? 0 : cfg.idleSpeed);
      };
      if (window.matchMedia) {
        mql = window.matchMedia(REDUCED_MOTION_QUERY);
        if (typeof mql.addEventListener === 'function') {
          mql.addEventListener('change', onMotionChange);
        }
      }

      const api = {
        mount,
        wrap: el,
        setUniforms(u) { mount.setUniforms(u); },
        dispose() {
          if (mql && typeof mql.removeEventListener === 'function') {
            mql.removeEventListener('change', onMotionChange);
          }
          mount.dispose();
          delete el._metallic;
        },
        destroy() {
          if (el._metallic !== api) return;
          api.dispose();
          el.classList.remove('metallic-text', 'is-metallic', 'is-metallic-text-gl');
        },
      };
      el._metallic = api;
      return api;
    }

    const wrap = document.createElement('span');
    wrap.className = 'metallic-btn';

    const stage = document.createElement('span');
    stage.className = 'metallic-stage';

    const rimLayer = document.createElement('span');
    rimLayer.className = 'metallic-rim-layer';
    rimLayer.setAttribute('aria-hidden', 'true');

    const rim = document.createElement('span');
    rim.className = 'metallic-rim';

    const canvasHost = document.createElement('span');
    canvasHost.className = 'metallic-canvas-host';
    rim.appendChild(canvasHost);
    rimLayer.appendChild(rim);

    const faceLayer = document.createElement('span');
    faceLayer.className = 'metallic-face-layer';
    faceLayer.setAttribute('aria-hidden', 'true');
    const face = document.createElement('span');
    face.className = 'metallic-face';
    faceLayer.appendChild(face);

    const rippleLayer = document.createElement('span');
    rippleLayer.className = 'metallic-ripple-layer';
    rippleLayer.setAttribute('aria-hidden', 'true');

    parent.insertBefore(wrap, el);
    stage.appendChild(rimLayer);
    stage.appendChild(faceLayer);
    stage.appendChild(rippleLayer);
    stage.appendChild(el);
    wrap.appendChild(stage);

    el.classList.add('btn-metallic', 'is-metallic');

    let isHovered = false;
    let isPressed = false;
    let clickBoostTimer = null;
    let reducedMotion = prefersReducedMotion();

    const isDisabled = () => !!el.disabled || el.getAttribute('aria-disabled') === 'true';

    const mount = new MetallicShaderMount(
      canvasHost,
      {
        colorBack: cfg.baseColor,
        colorTint: cfg.sheenColor,
        repetition: cfg.bandCount,
        softness: cfg.edgeBlur,
        angle: cfg.flowAngle,
        scale: cfg.zoom,
        distortion: cfg.warp,
        shiftRed: cfg.redFringe,
        shiftBlue: cfg.blueFringe,
      },
      reducedMotion || isDisabled() ? 0 : cfg.idleSpeed
    );

    const syncDisabled = () => {
      const dis = isDisabled();
      wrap.classList.toggle('is-disabled', dis);
      if (dis) {
        isPressed = false;
        wrap.classList.remove('is-pressed', 'is-hovered');
        mount.setSpeed(0);
      } else {
        mount.setSpeed(reducedMotion ? 0 : (isHovered ? cfg.hoverSpeed : cfg.idleSpeed));
      }
    };
    syncDisabled();

    const onEnter = () => {
      if (isDisabled()) return;
      isHovered = true;
      wrap.classList.add('is-hovered');
      if (!reducedMotion) mount.setSpeed(cfg.hoverSpeed);
    };

    const onLeave = () => {
      isHovered = false;
      isPressed = false;
      wrap.classList.remove('is-hovered', 'is-pressed');
      if (!reducedMotion && !isDisabled()) mount.setSpeed(cfg.idleSpeed);
    };

    const onDown = (e) => {
      if (isDisabled() || (e.button !== undefined && e.button !== 0)) return;
      isPressed = true;
      wrap.classList.add('is-pressed');
    };

    const onUp = () => {
      if (!isPressed) return;
      isPressed = false;
      wrap.classList.remove('is-pressed');
    };

    const onClick = (e) => {
      if (isDisabled() || reducedMotion) return;

      clearTimeout(clickBoostTimer);
      mount.setSpeed(cfg.clickSpeed);
      clickBoostTimer = setTimeout(() => {
        if (!isDisabled() && !reducedMotion) {
          mount.setSpeed(isHovered ? cfg.hoverSpeed : cfg.idleSpeed);
        }
      }, 300);

      const rect = rippleLayer.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const hasCoords = e.clientX !== 0 || e.clientY !== 0;
        const x = hasCoords ? e.clientX - rect.left : rect.width / 2;
        const y = hasCoords ? e.clientY - rect.top : rect.height / 2;
        const dot = document.createElement('span');
        dot.className = 'metallic-ripple';
        dot.style.left = `${x}px`;
        dot.style.top = `${y}px`;
        rippleLayer.appendChild(dot);
        setTimeout(() => dot.remove(), 620);
      }
    };

    el.addEventListener('pointerenter', onEnter);
    el.addEventListener('pointerleave', onLeave);
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('blur', onUp);
    el.addEventListener('click', onClick);

    const mo = new MutationObserver(syncDisabled);
    mo.observe(el, { attributes: true, attributeFilter: ['disabled', 'aria-disabled'] });

    let mql = null;
    const onMotionChange = () => {
      reducedMotion = prefersReducedMotion();
      if (reducedMotion || isDisabled()) {
        mount.setSpeed(0);
      } else {
        mount.setSpeed(isHovered ? cfg.hoverSpeed : cfg.idleSpeed);
      }
    };
    if (window.matchMedia) {
      mql = window.matchMedia(REDUCED_MOTION_QUERY);
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', onMotionChange);
      }
    }

    const api = {
      mount,
      wrap,
      setUniforms(u) { mount.setUniforms(u); },
      dispose() {
        clearTimeout(clickBoostTimer);
        mo.disconnect();
        if (mql && typeof mql.removeEventListener === 'function') {
          mql.removeEventListener('change', onMotionChange);
        }
        el.removeEventListener('pointerenter', onEnter);
        el.removeEventListener('pointerleave', onLeave);
        el.removeEventListener('pointerdown', onDown);
        el.removeEventListener('pointerup', onUp);
        el.removeEventListener('pointercancel', onUp);
        el.removeEventListener('blur', onUp);
        el.removeEventListener('click', onClick);
        mount.dispose();
        delete el._metallic;
      },
      // dispose() + devolve o controle ao lugar original no DOM e remove as camadas.
      // Depois disso, enhance(el) pode ser chamado de novo.
      destroy() {
        if (el._metallic !== api) return;
        api.dispose();
        if (wrap.parentNode) wrap.parentNode.insertBefore(el, wrap);
        wrap.remove();
        el.classList.remove('is-metallic');
        if (!hadMetallicClass) el.classList.remove('btn-metallic');
      },
    };

    el._metallic = api;
    return api;
  }

  function enhanceAll(root = document) {
    const nodes = root.querySelectorAll('[data-metallic]');
    const list = [];
    for (const el of nodes) {
      const inst = enhance(el);
      if (inst) list.push(inst);
    }
    return list;
  }

  function disposeAll(root = document) {
    if (!root) return;
    const nodes = root.querySelectorAll('[data-metallic]');
    for (const el of nodes) {
      if (el._metallic) el._metallic.dispose();
    }
  }

  window.CrucibleMetallic = { enhance, enhanceAll, disposeAll, parseColor };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => enhanceAll(document), { once: true });
  } else {
    enhanceAll(document);
  }
})();
