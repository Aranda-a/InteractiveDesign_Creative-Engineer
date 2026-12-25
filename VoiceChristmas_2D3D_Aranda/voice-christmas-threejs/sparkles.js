import * as THREE from 'three';

const SPARKLE_COUNT = 70; // 树群出现后常驻 45 颗，随音量最高活跃到 70 颗

const SPARKLE_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aRot;
  attribute vec3 aColor;

  uniform float uPixelRatio;

  varying float vAlpha;
  varying float vRot;
  varying vec3 vColor;

  void main() {
    vAlpha = aAlpha;
    vRot = aRot;
    vColor = aColor;
    gl_PointSize = aSize * uPixelRatio;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SPARKLE_FRAG = /* glsl */ `
  precision highp float;

  varying float vAlpha;
  varying float vRot;
  varying vec3 vColor;

  void main() {
    if (vAlpha < 0.01) discard;
    vec2 p = gl_PointCoord - 0.5;
    float c = cos(vRot), s = sin(vRot);
    p = mat2(c, -s, s, c) * p;
    vec2 a = abs(p);

    // 细腻针状四角十字星芒（核心保持奶油暖金/珊瑚粉，不画成实心大白球）
    float rayH = exp(-a.y * 42.0) * exp(-a.x * 5.2);
    float rayV = exp(-a.x * 42.0) * exp(-a.y * 5.2);
    float core = exp(-length(p) * 20.0) * 0.92;
    float halo = exp(-length(p) * 9.5) * 0.22;

    float intensity = clamp(rayH + rayV + core + halo, 0.0, 1.0);
    vec3 col = mix(vColor, vec3(1.0, 0.97, 0.91), core * 0.55);
    float alpha = intensity * vAlpha;
    if (alpha < 0.015) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export function createSparkles(preset, halfW) {
  let currentHalfW = halfW;
  let currentPreset = preset;

  const positions = new Float32Array(SPARKLE_COUNT * 3);
  const sizes = new Float32Array(SPARKLE_COUNT);
  const alphas = new Float32Array(SPARKLE_COUNT);
  const rots = new Float32Array(SPARKLE_COUNT);
  const colors = new Float32Array(SPARKLE_COUNT * 3);

  const items = [];
  const colA = new THREE.Color(preset.starPrimary);
  const colB = new THREE.Color(preset.starSecondary);

  function respawn(item, initial = false) {
    item.x = (Math.random() - 0.5) * currentHalfW * 1.78;
    // 分布在树群周围与上方空域（0.05 ~ 0.86）
    item.y = 0.05 + Math.pow(Math.random(), 0.85) * 0.8;
    item.vy = 0.008 + Math.random() * 0.018;
    item.life = initial ? Math.random() : 0;
    item.duration = 2.0 + Math.random() * 2.8;
    item.baseSize = 11 + Math.random() * 19;
    item.rot = (Math.random() - 0.5) * 0.35;
    item.rotSpeed = (Math.random() - 0.5) * 0.55;
    item.isPrimary = Math.random() > 0.36;
  }

  for (let i = 0; i < SPARKLE_COUNT; i++) {
    const item = {};
    respawn(item, true);
    items.push(item);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
  geo.setAttribute('aRot', new THREE.BufferAttribute(rots, 1));
  geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));

  const uniforms = {
    uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
  };

  const mat = new THREE.ShaderMaterial({
    vertexShader: SPARKLE_VERT,
    fragmentShader: SPARKLE_FRAG,
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: preset.isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 20;

  function applyColors() {
    colA.set(currentPreset.starPrimary);
    colB.set(currentPreset.starSecondary);
    for (let i = 0; i < SPARKLE_COUNT; i++) {
      const c = items[i].isPrimary ? colA : colB;
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geo.attributes.aColor.needsUpdate = true;
    mat.blending = currentPreset.isDark ? THREE.AdditiveBlending : THREE.NormalBlending;
    mat.needsUpdate = true;
  }
  applyColors();

  return {
    points,
    setHalfW(w) {
      currentHalfW = w;
    },
    setPreset(p) {
      currentPreset = p;
      applyColors();
    },
    setPixelRatio(dpr) {
      uniforms.uPixelRatio.value = dpr;
    },
    update(dt, growth, speed) {
      const g = Math.min(Math.max(growth, 0), 1.45);
      // 待机态只留约 12 颗极微弱彩星；发声后立刻激活 45 颗，峰值活跃到 70 颗
      const activeTarget = g < 0.04 ? 12 : Math.round(45 + Math.min(g / 1.25, 1) * 25);
      const speedMul = (0.7 + g * 0.95) * speed;

      for (let i = 0; i < SPARKLE_COUNT; i++) {
        const it = items[i];
        it.life += (dt / it.duration) * speedMul;
        it.y += it.vy * dt * (0.5 + g * 1.1);
        it.rot += it.rotSpeed * dt;

        if (it.life >= 1.0) {
          respawn(it, false);
        }

        // 淡入 -> 放大呼吸脉冲 -> 渐隐消散
        const env = Math.sin(it.life * Math.PI);
        const twinkle = 0.72 + 0.28 * Math.sin(it.life * Math.PI * 6.0);
        const active = i < activeTarget ? 1.0 : 0.0;
        const idleDim = g < 0.04 ? 0.32 : 0.65 + Math.min(g, 1.2) * 0.32;

        positions[i * 3] = it.x;
        positions[i * 3 + 1] = it.y;
        positions[i * 3 + 2] = 0.18;

        sizes[i] = it.baseSize * (0.65 + 0.55 * env) * (0.85 + g * 0.28) * active;
        alphas[i] = env * twinkle * idleDim * active;
        rots[i] = it.rot;
      }

      geo.attributes.position.needsUpdate = true;
      geo.attributes.aSize.needsUpdate = true;
      geo.attributes.aAlpha.needsUpdate = true;
      geo.attributes.aRot.needsUpdate = true;
    },
  };
}
