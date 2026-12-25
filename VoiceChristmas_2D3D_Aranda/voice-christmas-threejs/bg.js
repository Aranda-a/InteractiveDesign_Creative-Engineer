import * as THREE from 'three';

// 地平线在屏幕自下而上的比例（0.26 = 距顶部 74%，与关键帧一致）
export const HORIZON_UV = 0.26;

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.9999, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  precision highp float;

  varying vec2 vUv;

  uniform vec3 uSkyTop;
  uniform vec3 uSkyPink;
  uniform vec3 uSkyMid;
  uniform vec3 uSkyCobalt;
  uniform vec3 uSkyBottom;
  uniform vec3 uHorizonCore;
  uniform vec3 uHorizonCyan;
  uniform float uHorizonStrength;
  uniform float uGrain;
  uniform float uGrowth;
  uniform float uTime;
  uniform vec2 uResolution;
  uniform sampler2D uBrandMap;
  uniform sampler2D uGreetingMap;
  uniform float uGreetingAlpha;

  // 轻量级静态/微颗粒噪点（Risograph / 胶片颗粒质感）
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec2 uv = vUv;
    float h = ${HORIZON_UV.toFixed(2)};

    // 1. 蓝粉冬日渐变背景（上层浅粉米白雾气 -> 钴蓝/蔚蓝）
    vec3 col;
    if (uv.y >= h) {
      float t = clamp((uv.y - h) / (1.0 - h), 0.0, 1.0);
      // 0.0~0.42: 钴蓝 -> 蔚蓝
      vec3 c1 = mix(uSkyCobalt, uSkyMid, smoothstep(0.0, 0.44, t));
      // 0.42~0.76: 蔚蓝 -> 浅粉雾气（主树树尖约在 t=0.63~0.68 轻触此处）
      vec3 c2 = mix(c1, uSkyPink, smoothstep(0.42, 0.76, t));
      // 0.76~1.0: 浅粉 -> 浅粉米白顶雾
      col = mix(c2, uSkyTop, smoothstep(0.72, 1.0, t));
    } else {
      float b = clamp((h - uv.y) / h, 0.0, 1.0);
      col = mix(uSkyCobalt * 0.96, uSkyBottom, smoothstep(0.0, 0.85, b));
    }

    // 2. 中下方淡奶油青色发光水平冰面 / 地平线光晕（向两侧自然衰减）
    float dx = (uv.x - 0.5) * 2.0;
    float horizFade = exp(-dx * dx * 1.45);
    float distY = uv.y - h;

    // 冰面柔光带（上方略收、下方延展成淡青冰面）
    float bandAbove = exp(-max(distY, 0.0) * 24.0) * step(0.0, distY);
    float bandBelow = exp(-max(-distY, 0.0) * 11.5) * step(distY, 0.0);
    float coreLine = exp(-abs(distY) * 95.0);

    float boost = 1.0 + clamp(uGrowth, 0.0, 1.45) * 0.28;
    float cyanGlow = (bandAbove * 0.45 + bandBelow * 0.72) * horizFade * uHorizonStrength * boost;
    float creamGlow = coreLine * (0.68 + 0.32 * horizFade) * uHorizonStrength * boost;

    col = mix(col, uHorizonCyan, clamp(cyanGlow * 0.78, 0.0, 0.82));
    col = mix(col, uHorizonCore, clamp(creamGlow * 0.88, 0.0, 0.92));

    // 2.5 冰面下方自然融入的 "Aranda" 标识（位于颗粒噪点层之下，带轻微水平柔化与随声音透亮边缘）
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    float brandH = 0.056;
    float brandW = (brandH * 4.0) / max(aspect, 0.4);
    vec2 bUv = vec2(
      (uv.x - 0.5) / brandW + 0.5,
      (uv.y - (h - 0.058)) / brandH + 0.5
    );
    if (bUv.x > 0.0 && bUv.x < 1.0 && bUv.y > 0.0 && bUv.y < 1.0) {
      // 轻微水平模糊采样，模拟刻在冰面下的柔和印记
      float c0 = texture2D(uBrandMap, bUv).a;
      float cL = texture2D(uBrandMap, bUv - vec2(0.006, 0.0)).a;
      float cR = texture2D(uBrandMap, bUv + vec2(0.006, 0.0)).a;
      float cL2 = texture2D(uBrandMap, bUv - vec2(0.014, 0.0)).a;
      float cR2 = texture2D(uBrandMap, bUv + vec2(0.014, 0.0)).a;
      float softMask = c0 * 0.42 + (cL + cR) * 0.21 + (cL2 + cR2) * 0.08;
      // 声音增大时字体边缘微微透出地平线暖光
      float edgeGlow = clamp((cL + cR + cL2 + cR2) * 0.35 - c0 * 0.45, 0.0, 1.0);
      float gNorm = clamp(uGrowth / 1.25, 0.0, 1.0);
      float brandAlpha = mix(0.25, 0.54, gNorm);
      vec3 brandCol = mix(uHorizonCyan * 0.88 + vec3(0.14), uHorizonCore, 0.45 + 0.55 * gNorm);
      col = mix(col, brandCol, clamp(softMask * brandAlpha, 0.0, 0.65));
      col += uHorizonCore * edgeGlow * gNorm * 0.24;
    }

    // 2.6 上方浅粉雾气与两棵主树顶星之间的祝福语（位于颗粒噪点层之下，融入胶片颗粒材质）
    if (uGreetingAlpha > 0.002) {
      float gAspect = uResolution.x / max(uResolution.y, 1.0);
      float greetH = 0.24;
      float greetW = (greetH * 2.65) / max(gAspect, 0.45);
      // 淡入时伴随极轻微向上漂浮感，常驻与淡出时稳定不动
      vec2 gUv = vec2(
        (uv.x - 0.5) / greetW + 0.5,
        (uv.y - 0.755) / greetH + 0.5
      );
      if (gUv.x > 0.0 && gUv.x < 1.0 && gUv.y > 0.0 && gUv.y < 1.0) {
        vec4 gTex = texture2D(uGreetingMap, gUv);
        // 轻微柔和呼吸，但不受实时音量抖动
        float softBreath = 0.94 + 0.06 * sin(uTime * 1.4);
        float ga = gTex.a * uGreetingAlpha * softBreath;
        // 与背景柔和融合，避免像生硬贴纸
        col = mix(col, gTex.rgb, clamp(ga * 0.92, 0.0, 0.94));
      }
    }

    // 3. 细腻颗粒噪点叠加（不每帧剧烈闪烁，保留纸感颗粒）
    vec2 grainCoord = floor(gl_FragCoord.xy * 0.85);
    float n1 = hash12(grainCoord);
    float n2 = hash12(grainCoord + 19.37);
    float grain = (n1 + n2 - 1.0) * uGrain;
    col += vec3(grain * 0.95, grain * 0.92, grain * 1.02);

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;

function createBrandTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // 优雅细衬线斜体（系统自带字体，零外部依赖）
  ctx.font = 'italic 300 62px "Baskerville", "Palatino Linotype", "Book Antiqua", Georgia, serif';
  ctx.fillStyle = '#ffffff';
  const text = 'Aranda';
  // 适度拉开字距，更有轻盈印记感
  const spacing = 10;
  const chars = text.split('');
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const totalW = widths.reduce((a, b) => a + b, 0) + spacing * (chars.length - 1);
  let x = (c.width - totalW) * 0.5;
  chars.forEach((ch, i) => {
    ctx.fillText(ch, x + widths[i] * 0.5, c.height * 0.52);
    x += widths[i] + spacing;
  });

  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function drawMiniCrossStar(ctx, x, y, r, alpha, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = alpha;
  // 极柔和暖金外晕
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 1.15);
  g.addColorStop(0, '#fffaf0');
  g.addColorStop(0.35, color);
  g.addColorStop(1, 'rgba(255, 224, 160, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.15, 0, Math.PI * 2);
  ctx.fill();

  // 细针状四角十字星芒
  ctx.fillStyle = '#fff9eb';
  for (let i = 0; i < 2; i++) {
    ctx.beginPath();
    ctx.ellipse(0, 0, i === 0 ? r : r * 0.14, i === 0 ? r * 0.14 : r, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function createGreetingTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 384;
  const ctx = c.getContext('2d');

  function renderText() {
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 少量精致细十字星芒与暖金星尘点缀
    const stars = [
      [182, 132, 10, 0.85, '#ffe09e'],
      [338, 198, 9, 0.8, '#ffe6b0'],
      [518, 92, 11, 0.9, '#ffdf96'],
      [786, 128, 10, 0.85, '#ffd898'],
      [682, 246, 12, 0.9, '#ffe2a4'],
      [304, 250, 10, 0.88, '#ffe2a4'],
    ];
    stars.forEach(([x, y, r, a, col]) => drawMiniCrossStar(ctx, x, y, r, a, col));

    // 极细微星尘颗粒点缀
    const specks = [
      [215, 172, 2.2], [250, 196, 1.8], [395, 205, 1.8], [585, 108, 2.0],
      [650, 198, 2.2], [728, 212, 2.5], [760, 192, 2.0], [798, 174, 1.8],
      [818, 195, 2.2], [430, 105, 1.8], [352, 268, 1.6], [646, 265, 1.8],
    ];
    ctx.fillStyle = 'rgba(255, 238, 196, 0.72)';
    specks.forEach(([x, y, r]) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    });

    // 主标题 "Merry Christmas"：暖奶油金色 + 柔和暖金微光，在浅粉雾气下通透不发白
    ctx.save();
    ctx.font = '400 116px "Great Vibes", "Snell Roundhand", "Brush Script MT", "Palatino Linotype", Georgia, serif';
    ctx.shadowColor = 'rgba(218, 152, 92, 0.52)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 2;
    const grad = ctx.createLinearGradient(0, 110, 0, 210);
    grad.addColorStop(0, '#fff7dc');
    grad.addColorStop(0.55, '#ffe8b6');
    grad.addColorStop(1, '#f7d694');
    ctx.fillStyle = grad;
    ctx.fillText('Merry Christmas', c.width * 0.5, 158);
    ctx.restore();

    // 副标题 "with love, Aranda"：优雅斜体衬线
    ctx.save();
    ctx.font = 'italic 400 40px "Cormorant Garamond", "Baskerville", "Palatino Linotype", Georgia, serif';
    ctx.shadowColor = 'rgba(65, 92, 148, 0.45)';
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#fff5df';
    ctx.fillText('with love, Aranda', c.width * 0.5, 250);
    ctx.restore();
  }

  renderText();
  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;

  // 若外部手写/衬线字体稍后加载完成，自动重绘一次保持优雅字形
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      renderText();
      tex.needsUpdate = true;
    });
  }
  return tex;
}

export function createBackground(preset) {
  const brandTex = createBrandTexture();
  const greetingTex = createGreetingTexture();
  const uniforms = {
    uSkyTop: { value: new THREE.Color(preset.skyTop) },
    uSkyPink: { value: new THREE.Color(preset.skyPink) },
    uSkyMid: { value: new THREE.Color(preset.skyMid) },
    uSkyCobalt: { value: new THREE.Color(preset.skyCobalt) },
    uSkyBottom: { value: new THREE.Color(preset.skyBottom) },
    uHorizonCore: { value: new THREE.Color(preset.horizonCore) },
    uHorizonCyan: { value: new THREE.Color(preset.horizonCyan) },
    uHorizonStrength: { value: preset.horizonGlowStrength },
    uGrain: { value: preset.grainTint },
    uGrowth: { value: 0 },
    uTime: { value: 0 },
    uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
    uBrandMap: { value: brandTex },
    uGreetingMap: { value: greetingTex },
    uGreetingAlpha: { value: 0 },
  };

  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
  });

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;

  return {
    mesh,
    uniforms,
    setPreset(p) {
      uniforms.uSkyTop.value.set(p.skyTop);
      uniforms.uSkyPink.value.set(p.skyPink);
      uniforms.uSkyMid.value.set(p.skyMid);
      uniforms.uSkyCobalt.value.set(p.skyCobalt);
      uniforms.uSkyBottom.value.set(p.skyBottom);
      uniforms.uHorizonCore.value.set(p.horizonCore);
      uniforms.uHorizonCyan.value.set(p.horizonCyan);
      uniforms.uHorizonStrength.value = p.horizonGlowStrength;
    },
    setGrain(val) {
      uniforms.uGrain.value = val;
    },
    resize(w, h) {
      uniforms.uResolution.value.set(w, h);
    },
    update(time, growth, greetingAlpha = 0) {
      uniforms.uTime.value = time;
      uniforms.uGrowth.value = growth;
      uniforms.uGreetingAlpha.value = greetingAlpha;
    },
  };
}
