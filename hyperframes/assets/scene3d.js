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

export function initScene3D(canvas) {
  const width = 1080;
  const height = 1920;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x08080a);
  scene.fog = new THREE.FogExp2(0x08080a, 0.062);

  const envTex = buildStudioEnvironment(renderer);
  scene.environment = envTex;

  const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 80);
  camera.position.set(0, 0.6, 7.8);

  // Studio lights (warm key + cool rim + subtle accent)
  const keyLight = new THREE.DirectionalLight(0xfff6eb, 2.8);
  keyLight.position.set(-4.5, 6.2, 6.0);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xdcebff, 2.6);
  rimLight.position.set(5.5, 2.5, -4.5);
  scene.add(rimLight);

  const sweepLight = new THREE.PointLight(0xffffff, 8.5, 16, 1.6);
  sweepLight.position.set(-3, 2.2, 3.2);
  scene.add(sweepLight);

  const accentLight = new THREE.PointLight(0x3dd68c, 0, 14, 1.5);
  accentLight.position.set(2.4, -0.4, 2.6);
  scene.add(accentLight);

  // Architectural 3D studio floor & ceiling precision grids
  const gridGroup = new THREE.Group();
  scene.add(gridGroup);

  const floorGrid = new THREE.GridHelper(32, 32, 0x2a2a2e, 0x16161a);
  floorGrid.position.set(0, -3.2, -3.0);
  floorGrid.material.transparent = true;
  floorGrid.material.opacity = 0.55;
  gridGroup.add(floorGrid);

  const ceilGrid = new THREE.GridHelper(32, 32, 0x202024, 0x121215);
  ceilGrid.position.set(0, 5.0, -3.0);
  ceilGrid.material.transparent = true;
  ceilGrid.material.opacity = 0.28;
  gridGroup.add(ceilGrid);

  // Precision calibration frames floating in Z depth
  const ringsGroup = new THREE.Group();
  scene.add(ringsGroup);
  const frameLineMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.08,
  });
  const framePlanes = [];
  for (let i = 0; i < 6; i++) {
    const w = 3.8 + i * 0.45;
    const h = 6.2 + i * 0.55;
    const g = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, 0.01));
    const line = new THREE.LineSegments(g, frameLineMat.clone());
    line.position.set(0, 0.3, -2.5 - i * 2.2);
    ringsGroup.add(line);
    framePlanes.push(line);
  }

  // Deterministic architectural micro-dust (thin vertical hairline ticks in 3D space)
  const rand = mulberry32(4317);
  const tickCount = 64;
  const tickGeo = new THREE.BoxGeometry(0.014, 0.16, 0.014);
  const tickMat = new THREE.MeshBasicMaterial({
    color: 0x8a8a93,
    transparent: true,
    opacity: 0.24,
  });
  const tickMesh = new THREE.InstancedMesh(tickGeo, tickMat, tickCount);
  const tickSeeds = [];
  for (let i = 0; i < tickCount; i++) {
    tickSeeds.push({
      x: (rand() - 0.5) * 9.5,
      y: (rand() - 0.5) * 11.0,
      z: -1.5 - rand() * 14.0,
      speed: 0.18 + rand() * 0.35,
      phase: rand() * Math.PI * 2,
      scaleY: 0.5 + rand() * 1.6,
    });
  }
  scene.add(tickMesh);
  const dummy = new THREE.Object3D();

  // Hero 3D Object: The 3 pieces of "01 Monolith Columns"
  const monolithGroup = new THREE.Group();
  scene.add(monolithGroup);

  const monolithMat = new THREE.MeshStandardMaterial({
    color: 0xd4d4d8,
    metalness: 0.88,
    roughness: 0.36,
    envMapIntensity: 1.15,
  });

  const monolithDarkMat = new THREE.MeshStandardMaterial({
    color: 0x222226,
    metalness: 0.84,
    roughness: 0.42,
    envMapIntensity: 0.95,
  });

  const edgeMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.22,
  });

  const colDefs = [
    // Col 1 (left): M4 5 L10 11 V27 H4 Z
    [[4, 5], [10, 11], [10, 27], [4, 27]],
    // Col 2 (center): M13 14 L16 17 L19 14 V27 H13 Z
    [[13, 14], [16, 17], [19, 14], [19, 27], [13, 27]],
    // Col 3 (right): M22 11 L28 5 V27 H22 Z
    [[22, 11], [28, 5], [28, 27], [22, 27]],
  ];

  const columns = colDefs.map((pts, idx) => {
    const shape = makePolyShape(pts);
    const geo = new THREE.ExtrudeGeometry(shape, EXTRUDE_OPTS);
    // Center depth around z = 0
    geo.translate(0, 0, -EXTRUDE_OPTS.depth * 0.5);
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, monolithMat.clone());
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 22), edgeMat.clone());
    const holder = new THREE.Group();
    holder.add(mesh);
    holder.add(edges);
    monolithGroup.add(holder);
    return { holder, mesh, edges, idx };
  });

  // Subtle architectural pedestal plane beneath monolith for Scene 1 & Scene 5 contact depth
  const plinthGeo = new THREE.BoxGeometry(3.4, 0.04, 1.3);
  const plinthMat = new THREE.MeshStandardMaterial({
    color: 0x161619,
    metalness: 0.7,
    roughness: 0.55,
    transparent: true,
    opacity: 0.9,
  });
  const plinth = new THREE.Mesh(plinthGeo, plinthMat);
  plinth.position.set(0, -1.24, 0);
  const plinthEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(plinthGeo),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14 }),
  );
  plinth.add(plinthEdges);
  monolithGroup.add(plinth);

  let lastRenderedT = -1;

  function renderAt(rawT) {
    const t = Math.max(0, Math.min(20, Number(rawT) || 0));
    if (Math.abs(t - lastRenderedT) < 1e-5) return;
    lastRenderedT = t;

    // Continuous slow studio grid drift
    floorGrid.position.z = -3.0 + ((t * 0.45) % 1.0);
    ceilGrid.position.z = -3.0 + ((t * 0.45) % 1.0);

    // Update floating calibration ticks
    for (let i = 0; i < tickCount; i++) {
      const s = tickSeeds[i];
      const zTravel = ((s.z + t * s.speed * 1.4 + 16) % 15) - 15;
      dummy.position.set(s.x, s.y + Math.sin(t * 0.7 + s.phase) * 0.12, zTravel);
      dummy.scale.set(1, s.scaleY, 1);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      tickMesh.setMatrixAt(i, dummy.matrix);
    }
    tickMesh.instanceMatrix.needsUpdate = true;

    // Update depth frames
    framePlanes.forEach((fp, i) => {
      const baseZ = -2.2 - i * 2.1;
      const diveShift = smoothstep(2.3, 3.2, t) * 2.2 + smoothstep(16.0, 17.2, t) * -2.2;
      fp.position.z = baseZ + diveShift + Math.sin(t * 0.4 + i) * 0.1;
      fp.rotation.z = Math.sin(t * 0.18 + i * 0.35) * 0.03;
      const focusFade = (t > 3.1 && t < 16.2) ? 0.055 : 0.095;
      fp.material.opacity = focusFade * (1 - i * 0.12);
    });

    // Default monolith & camera state, blended smoothly across the 5 scenes
    let camX = 0;
    let camY = 0.0;
    let camZ = 7.4;
    let lookX = 0;
    let lookY = 0.0;
    let lookZ = 0;

    let monoX = 0;
    let monoY = 1.05;
    let monoZ = 0;
    let monoRotX = 0.08;
    let monoRotY = -0.34;
    let monoRotZ = 0;
    let monoScale = 0.88;
    let materialBright = 1.0; // 1 = bright brushed aluminum hero, 0 = dark obsidian background
    let plinthVis = 1.0;

    // Per-column offsets
    const colOff = [
      { x: 0, y: 0, z: 0, ry: 0, sy: 1 },
      { x: 0, y: 0, z: 0, ry: 0, sy: 1 },
      { x: 0, y: 0, z: 0, ry: 0, sy: 1 },
    ];

    if (t < 3.0) {
      // SCENE 1 (0.0s .. 3.0s): Hero Monolith framed cleanly in upper third above headline, then dives
      const u = t / 3.0;
      const dive = easeInOutCubic(smoothstep(2.15, 3.0, t));
      monoX = -0.18;
      monoY = lerp(1.86, 0.35, dive);
      monoZ = lerp(-0.5, 1.8, dive);
      monoRotY = lerp(-0.32, 0.22, easeOutCubic(u)) + dive * 0.32;
      monoRotX = lerp(0.14, 0.04, u);
      monoScale = lerp(0.56, 1.32, dive);
      materialBright = lerp(0.95, 0.16, dive);
      plinthVis = 1 - dive;

      // Subtle architectural breathing on the 3 columns at start
      colOff[0].y = Math.sin(t * 1.4) * 0.03;
      colOff[1].y = Math.sin(t * 1.4 + 0.9) * 0.03;
      colOff[2].y = Math.sin(t * 1.4 + 1.8) * 0.03;
      // Columns part as camera dives through
      colOff[0].x = -dive * 1.35;
      colOff[2].x = dive * 1.35;
      colOff[1].z = -dive * 1.6;

      camX = lerp(-0.18, 0.0, u);
      camY = lerp(0.22, 0.0, u);
      camZ = lerp(8.2, 5.2, dive);
      lookY = lerp(0.28, 0.0, dive);

      // Specular sweep across the 45-degree bevels right from Frame 0
      sweepLight.position.set(lerp(-2.4, 2.6, u), 2.5, 3.2);
      sweepLight.intensity = 11.5;
    } else if (t < 7.5) {
      // SCENE 2 (3.0s .. 7.5s): Parallel Dispatch — 3 dark architectural pillars rise behind UI as each model fires
      const enter = easeOutCubic(smoothstep(3.0, 3.6, t));
      const exit = smoothstep(7.0, 7.5, t);
      monoY = lerp(-0.35, -0.55, (t - 3.0) / 4.5);
      monoZ = -2.2;
      monoRotY = lerp(0.28, -0.22, (t - 3.0) / 4.5);
      monoRotX = 0.16;
      monoScale = 1.42;
      materialBright = 0.16;
      plinthVis = 0;

      // Staggered launch thrusts at 4.05s, 4.35s, 4.65s
      const p0 = easeOutQuart(smoothstep(4.0, 4.7, t));
      const p1 = easeOutQuart(smoothstep(4.3, 5.0, t));
      const p2 = easeOutQuart(smoothstep(4.6, 5.3, t));

      colOff[0].x = lerp(-1.1, -0.55, enter);
      colOff[2].x = lerp(1.1, 0.55, enter);
      colOff[0].y = lerp(-0.6, 0.25, p0) - exit * 0.2;
      colOff[1].y = lerp(-0.6, 0.35, p1) - exit * 0.2;
      colOff[2].y = lerp(-0.6, 0.25, p2) - exit * 0.2;
      colOff[0].z = p0 * 0.6;
      colOff[1].z = p1 * 0.85;
      colOff[2].z = p2 * 0.6;

      camX = lerp(0.25, -0.25, (t - 3.0) / 4.5);
      camY = 0.15;
      camZ = 7.6;
      sweepLight.position.set(lerp(-3.5, 3.5, (t - 3.0) / 4.5), 1.6, 1.5);
      sweepLight.intensity = 6.5;
    } else if (t < 12.5) {
      // SCENE 3 (7.5s .. 12.5s): Blind Evaluation — 3 columns shuffle & rotate at 9.30s when blind mode flips
      const u = (t - 7.5) / 5.0;
      const shuffle = easeInOutCubic(smoothstep(9.25, 10.15, t));

      monoY = -0.35;
      monoZ = -2.0;
      monoRotY = lerp(-0.22, 0.26, u) + shuffle * Math.PI; // Clean 180-deg blind flip in background!
      monoRotX = 0.14;
      monoScale = 1.36;
      materialBright = 0.20 + Math.sin(shuffle * Math.PI) * 0.22;
      plinthVis = 0;

      // Subtle lateral orbit during shuffle
      const arc = Math.sin(shuffle * Math.PI);
      colOff[0].x = -0.35 - arc * 0.55;
      colOff[2].x = 0.35 + arc * 0.55;
      colOff[1].z = arc * 0.9;
      colOff[0].z = -arc * 0.45;
      colOff[2].z = -arc * 0.45;

      camX = Math.sin(u * Math.PI) * 0.35;
      camY = lerp(0.15, -0.1, u);
      camZ = 7.7 - arc * 0.45;
      sweepLight.position.set(Math.cos(t * 1.1) * 3.2, 1.8, 1.8);
      sweepLight.intensity = 7.5;
    } else if (t < 16.5) {
      // SCENE 4 (12.5s .. 16.5s): Metrics & Verification — calm elevated grid, subtle green rim glint at 14.65s
      const u = (t - 12.5) / 4.0;
      const checkPop = easeOutQuart(smoothstep(14.60, 15.20, t));
      const prepOutro = easeInOutCubic(smoothstep(15.75, 16.5, t));

      monoY = lerp(-0.55, 0.95, prepOutro);
      monoZ = lerp(-2.6, -0.4, prepOutro);
      monoRotY = lerp(0.32, -0.42, u);
      monoRotX = lerp(0.22, 0.12, prepOutro);
      monoScale = lerp(1.25, 0.95, prepOutro);
      materialBright = lerp(0.16, 0.72, prepOutro);
      plinthVis = prepOutro;

      colOff[0].x = lerp(-0.45, 0, prepOutro);
      colOff[2].x = lerp(0.45, 0, prepOutro);
      colOff[1].y = checkPop * 0.12 * (1 - prepOutro);

      camX = lerp(0.3, -0.15, u);
      camY = lerp(0.4, 0.25, u);
      camZ = lerp(8.0, 7.0, prepOutro);
      lookY = lerp(-0.1, 0.35, prepOutro);

      // Subtle emerald glint on 12/12 verification pass (fades before outro)
      accentLight.intensity = checkPop * (1 - prepOutro) * 7.5;
      sweepLight.position.set(lerp(-2.5, 2.5, u), 2.4, 2.2);
      sweepLight.intensity = 7.0;
    } else {
      // SCENE 5 (16.5s .. 20.0s): End Card 3D Hero Monolith framed cleanly in upper third above wordmark
      const u = (t - 16.5) / 3.5;
      const land = easeOutQuart(smoothstep(16.5, 17.55, t));

      monoX = -0.14;
      monoY = lerp(1.78, 1.62, land);
      monoZ = lerp(-1.1, -0.35, land);
      monoRotY = lerp(-0.52, 0.22, easeOutCubic(u));
      monoRotX = lerp(0.24, 0.12, land);
      monoScale = lerp(0.56, 0.64, land);
      materialBright = 1.0;
      plinthVis = land;

      // The 3 columns lock into exact Monolith alignment from slight vertical cascade
      colOff[0].y = lerp(0.65, 0, easeOutQuart(smoothstep(16.5, 17.15, t)));
      colOff[1].y = lerp(-0.55, 0, easeOutQuart(smoothstep(16.62, 17.28, t)));
      colOff[2].y = lerp(0.65, 0, easeOutQuart(smoothstep(16.74, 17.40, t)));

      camX = lerp(-0.16, 0.1, u);
      camY = lerp(0.22, 0.14, u);
      camZ = lerp(8.4, 7.6, easeOutCubic(u));
      lookY = 0.24;

      // Dramatic silver specular light sweep across the 45-degree cuts
      sweepLight.position.set(lerp(-3.6, 3.8, easeInOutCubic(smoothstep(16.6, 19.6, t))), 2.8, 3.4);
      sweepLight.intensity = 14.5;
      accentLight.intensity = 0;
    }

    // Apply monolith transforms & material blending
    monolithGroup.position.set(monoX, monoY, monoZ);
    monolithGroup.rotation.set(monoRotX, monoRotY, monoRotZ);
    monolithGroup.scale.setScalar(monoScale);

    const baseLum = lerp(0x1e, 0xe4, materialBright) / 255;
    columns.forEach((col, i) => {
      const o = colOff[i];
      col.holder.position.set(o.x, o.y, o.z);
      col.holder.rotation.y = o.ry;
      col.holder.scale.y = o.sy;
      col.mesh.material.color.setRGB(baseLum, baseLum, baseLum * 1.015);
      col.mesh.material.roughness = lerp(0.48, 0.28, materialBright);
      col.mesh.material.metalness = lerp(0.75, 0.9, materialBright);
      col.edges.material.opacity = lerp(0.11, 0.28, materialBright);
    });

    plinth.visible = plinthVis > 0.01;
    plinthMat.opacity = plinthVis * 0.9;
    plinthEdges.material.opacity = plinthVis * 0.18;

    camera.position.set(camX, camY, camZ);
    camera.lookAt(lookX, lookY, lookZ);

    renderer.render(scene, camera);
  }

  // Register deterministic seek hooks
  window.__render3DAt = renderAt;
  window.addEventListener('hf-seek', (e) => {
    const time = e?.detail?.time ?? 0;
    renderAt(time);
  });

  // Render initial Frame 0 immediately so thumbnail & first frame are live
  renderAt(0);
  return { renderAt };
}
