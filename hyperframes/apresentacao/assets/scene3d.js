import * as THREE from './vendor/three.module.min.js';

// Deterministic PRNG (mulberry32)
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const lerp = (a, b, u) => a + (b - a) * u;
const smoothstep = (e0, e1, x) => {
  const u = clamp01((x - e0) / (e1 - e0));
  return u * u * (3 - 2 * u);
};
const easeOutCubic = (x) => 1 - Math.pow(1 - clamp01(x), 3);
const easeOutQuart = (x) => 1 - Math.pow(1 - clamp01(x), 4);
const easeInOutCubic = (x) => {
  const u = clamp01(x);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
};

// Build the exact "01 Monolith Columns" 3-piece geometry from SVG grid 32x32
// Center at (16, 16), scale 1/10 so width=2.4, height=2.2
function svgPt(x, y) {
  return [(x - 16) / 10, (16 - y) / 10];
}

function makePolyShape(pts) {
  const shape = new THREE.Shape();
  pts.forEach(([x, y], idx) => {
    const [sx, sy] = svgPt(x, y);
    if (idx === 0) shape.moveTo(sx, sy);
    else shape.lineTo(sx, sy);
  });
  shape.closePath();
  return shape;
}

const EXTRUDE_OPTS = {
  depth: 0.42,
  bevelEnabled: true,
  bevelThickness: 0.036,
  bevelSize: 0.028,
  bevelSegments: 4,
  curveSegments: 1,
};

// Procedural studio softbox environment (dark charcoal with 3 soft light strips)
function buildStudioEnvironment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x09090b);

  const stripGeo = new THREE.PlaneGeometry(1, 1);
  const addStrip = (w, h, pos, rot, colorHex, intensity) => {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(stripGeo, mat);
    m.scale.set(w, h, 1);
    m.position.set(...pos);
    m.rotation.set(...rot);
    envScene.add(m);
  };

  // Warm key softbox (top-left front)
  addStrip(9, 2.2, [-4.5, 5.5, 5.0], [0.5, 0.45, -0.25], 0xfff5e8, 2.4);
  // Crisp cool rim softbox (right back-edge)
  addStrip(2.6, 10.5, [6.5, 1.5, -2.5], [0, -1.2, 0.12], 0xdbeafe, 2.8);
  // Subtle overhead architectural bar
  addStrip(11, 1.1, [0, 7.5, -1.5], [Math.PI / 2, 0, 0.2], 0xf4f4f5, 1.8);
  // Soft low bounce strip (prevents crushed blacks on undersides)
  addStrip(8, 2.5, [0, -6.5, 3.0], [-Math.PI / 2.6, 0, 0], 0x52525b, 0.85);

  const envRT = pmrem.fromScene(envScene, 0.03);
  pmrem.dispose();
  return envRT.texture;
}


// Câmera ao longo dos 30 s (interpolação suave entre vizinhos). O logo agora é 2D, no DOM; aqui fica só o ambiente.
// [t, camX, camY, camZ, lookY]
const KEYS = [
  [0.0, 0.25, 0.3, 9.0, 0.2],
  [3.2, -0.1, 0.2, 8.2, 0.2],
  [3.95, 0, 0.1, 4.6, 0.1],
  [4.7, 0, 0.1, 8.4, 0],
  [9.4, 0.3, 0.15, 8.4, 0],
  [15.3, -0.3, 0.1, 8.4, 0],
  [16.1, 0, 0.3, 8.6, 0.1],
  [20.9, 0.25, 0.25, 8.6, 0.1],
  [25.5, -0.25, 0.2, 8.6, 0.1],
  [26.6, -0.2, 0.3, 9.2, 0.2],
  [30.0, 0.15, 0.25, 8.4, 0.2],
];

function sampleKeys(t) {
  let i = 0;
  while (i < KEYS.length - 2 && t > KEYS[i + 1][0]) i++;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  const u = easeInOutCubic((t - a[0]) / (b[0] - a[0]));
  return a.map((v, k) => (k === 0 ? t : lerp(v, b[k], u)));
}

export function initSceneWide(canvas) {
  const width = 1080;
  const height = 1920;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x08080a);
  scene.fog = new THREE.FogExp2(0x08080a, 0.05);
  scene.environment = buildStudioEnvironment(renderer);

  const camera = new THREE.PerspectiveCamera(46, width / height, 0.1, 80);

  const keyLight = new THREE.DirectionalLight(0xfff6eb, 2.8);
  keyLight.position.set(-4.5, 6.2, 6.0);
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0xdcebff, 2.6);
  rimLight.position.set(5.5, 2.5, -4.5);
  scene.add(rimLight);
  const sweepLight = new THREE.PointLight(0xffffff, 8.5, 16, 1.6);
  scene.add(sweepLight);

  // Grids do piso e do teto
  const floorGrid = new THREE.GridHelper(40, 40, 0x2a2a2e, 0x16161a);
  floorGrid.position.set(0, -4.2, -3.0);
  floorGrid.material.transparent = true;
  floorGrid.material.opacity = 0.55;
  scene.add(floorGrid);
  const ceilGrid = new THREE.GridHelper(40, 40, 0x202024, 0x121215);
  ceilGrid.position.set(0, 4.6, -3.0);
  ceilGrid.material.transparent = true;
  ceilGrid.material.opacity = 0.22;
  scene.add(ceilGrid);

  // Molduras em profundidade (formato 9:16)
  const framePlanes = [];
  for (let i = 0; i < 6; i++) {
    const line = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(4.0 + i * 0.5, 7.1 + i * 0.9, 0.01)),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.07 }),
    );
    scene.add(line);
    framePlanes.push(line);
  }

  // Poeira: traços verticais finos
  const rand = mulberry32(4317);
  const tickCount = 90;
  const tickMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.014, 0.16, 0.014),
    new THREE.MeshBasicMaterial({ color: 0x8a8a93, transparent: true, opacity: 0.24 }),
    tickCount,
  );
  const tickSeeds = [];
  for (let i = 0; i < tickCount; i++) {
    tickSeeds.push({ x: (rand() - 0.5) * 9, y: (rand() - 0.5) * 13, z: -1.5 - rand() * 14, speed: 0.18 + rand() * 0.35, phase: rand() * Math.PI * 2, scaleY: 0.5 + rand() * 1.6 });
  }
  scene.add(tickMesh);
  const dummy = new THREE.Object3D();

  // Quatro placas (as instâncias) que atravessam a câmera
  const slabGeo = new THREE.BoxGeometry(1.6, 1.0, 0.035);
  const barGeo = new THREE.BoxGeometry(1.6, 0.08, 0.04);
  const slabs = [0, 1, 2, 3].map((i) => {
    const mesh = new THREE.Mesh(slabGeo, new THREE.MeshStandardMaterial({ color: 0x1a1a1d, metalness: 0.8, roughness: 0.32, transparent: true, opacity: 0.95 }));
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(slabGeo), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 }));
    const bar = new THREE.Mesh(barGeo, new THREE.MeshBasicMaterial({ color: 0x3a3a3f, transparent: true }));
    bar.position.y = 0.46;
    const g = new THREE.Group();
    g.add(mesh);
    g.add(edges);
    g.add(bar);
    scene.add(g);
    return { g, mesh, edges, bar, ang: (i / 4) * Math.PI * 2 + 0.6 };
  });

  let lastT = -1;
  function renderAt(rawT) {
    const t = Math.max(0, Math.min(30, Number(rawT) || 0));
    if (Math.abs(t - lastT) < 1e-5) return;
    lastT = t;

    floorGrid.position.z = -3.0 + ((t * 0.45) % 1.0);
    ceilGrid.position.z = -3.0 + ((t * 0.45) % 1.0);

    for (let i = 0; i < tickCount; i++) {
      const s = tickSeeds[i];
      const z = ((s.z + t * s.speed * 1.4 + 16) % 15) - 15;
      dummy.position.set(s.x, s.y + Math.sin(t * 0.7 + s.phase) * 0.12, z);
      dummy.scale.set(1, s.scaleY, 1);
      dummy.updateMatrix();
      tickMesh.setMatrixAt(i, dummy.matrix);
    }
    tickMesh.instanceMatrix.needsUpdate = true;

    // Mergulho (3,25 a 4,7 s): as molduras correm para a câmera
    const dive = smoothstep(3.25, 3.95, t) * (1 - smoothstep(3.95, 4.7, t));
    // Pulsos nas viradas de cena e quando o sorteio acontece
    const pulse = [6.6, 8.8, 11.8, 16.2, 18.6, 21.4, 23.7, 26.0].reduce((m, c) => Math.max(m, Math.exp(-Math.pow((t - c) / 0.25, 2))), 0);
    framePlanes.forEach((fp, i) => {
      fp.position.set(0, 0.2, -2.6 - i * 2.2 + dive * 2.6 + pulse * 0.5 + Math.sin(t * 0.4 + i) * 0.1);
      fp.rotation.z = Math.sin(t * 0.18 + i * 0.35) * 0.02 + (t > 18.6 && t < 22 ? easeInOutCubic(smoothstep(19.8, 20.6, t)) * 0.06 * (i % 2 ? 1 : -1) : 0);
      const focus = t > 4.2 && t < 25.8 ? 0.05 : 0.09;
      fp.material.opacity = (focus + pulse * 0.06) * (1 - i * 0.12);
    });

    // Placas: atravessam a câmera no mergulho (3,45 s) e no disparo das instâncias (11,9 s)
    slabs.forEach((s, i) => {
      const w1 = clamp01((t - 3.45 - i * 0.07) / 0.9);
      const w2 = clamp01((t - 11.9 - i * 0.1) / 1.0);
      const second = w2 > 0 && w2 < 1;
      const w = w1 > 0 && w1 < 1 ? w1 : second ? w2 : -1;
      if (w < 0) { s.g.visible = false; return; }
      s.g.visible = true;
      const e = easeInOutCubic(w);
      const r = lerp(0.4, 2.6, e);
      s.g.position.set(Math.cos(s.ang) * r * 0.75, Math.sin(s.ang) * r * 1.5, lerp(-7, 7.5, e));
      s.g.rotation.set(Math.sin(s.ang) * 0.4 * e, -Math.cos(s.ang) * 0.6 * e, 0);
      const fade = Math.sin(Math.PI * w);
      s.mesh.material.opacity = 0.95 * fade;
      s.edges.material.opacity = 0.4 * fade;
      s.bar.material.opacity = fade;
    });

    sweepLight.position.set(Math.sin(t * 0.55) * 3.0, 2.5, 2.5);
    sweepLight.intensity = 9;

    const [, cx, cy, cz, ly] = sampleKeys(t);
    camera.position.set(cx, cy, cz);
    camera.lookAt(0, ly, 0);
    renderer.render(scene, camera);
  }

  window.__render3DAt = renderAt;
  window.addEventListener('hf-seek', (e) => renderAt(e?.detail?.time ?? 0));
  renderAt(0);
  return { renderAt };
}
