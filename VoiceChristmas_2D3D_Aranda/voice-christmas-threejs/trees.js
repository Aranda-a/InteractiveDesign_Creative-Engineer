import * as THREE from 'three';

// 1. 树身层叠裙摆彩色光纤 + 待机态明亮竖线（合并在同一个 InstancedMesh，性能极高）
const LINE_VERT = /* glsl */ `
  attribute vec4 aTreeMeta;   // x: treeX, y: scale, z: spawnDelay, w: growRamp
  attribute vec4 aLineParam;  // x: hFrac (0..1), y: angle, z: phase, w: depthAlpha
  attribute vec3 aColor;
  attribute float aIsAmbient;

  uniform float uTime;
  uniform float uGrowth;
  uniform float uSpeed;

  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vIsAmb;

  float easeOutCubic(float t) {
    float f = 1.0 - clamp(t, 0.0, 1.0);
    return 1.0 - f * f * f;
  }

  void main() {
    vUv = uv;
    vColor = aColor;
    vIsAmb = aIsAmbient;

    float treeX = aTreeMeta.x;
    float tScale = aTreeMeta.y;
    float delay = aTreeMeta.z;
    float ramp = aTreeMeta.w;

    float hFrac = aLineParam.x;
    float baseAngle = aLineParam.y;
    float phase = aLineParam.z;
    float depthAlpha = aLineParam.w;

    // 局部生长进度：小树 delay 极小、ramp 短 -> 小声说话就能长成完整小树；
    // 大树 delay 稍后、ramp 长 -> 小声时仅现雏形，大声时完整盛开并一起转圈
    float localG = clamp((uGrowth - delay) / max(0.2, ramp), 0.0, 1.45);
    float treeEase = easeOutCubic(clamp(localG, 0.0, 1.0));
    float riseEase = easeOutCubic(clamp((localG - hFrac * 0.28) / 0.68, 0.0, 1.0));

    // === 待机态细灯柱动效：参考 Rising Lines 丝滑匀速持续升腾（形态不变） ===
    if (aIsAmbient > 0.5) {
      float spd = (0.11 + 0.09 * fract(phase * 5.3)) * uSpeed;
      float cyc = fract(phase + uTime * spd);
      // 柔和缓加速向上滑行升空，不生硬卡停在半空
      float travel = mix(cyc, cyc * cyc, 0.25);
      float maxH = 0.34 + 0.22 * fract(phase * 13.7);
      float segLen = 0.08 + 0.07 * fract(phase * 9.1);
      float headY = travel * (maxH + segLen);
      float tailY = max(0.0, headY - segLen);
      float clampedHead = min(headY, maxH);

      float barW = 0.0075; // 保持当前细窄形态不变
      float px = treeX + position.x * barW;
      float py = mix(tailY, clampedHead, position.y);
      float lifeAlpha = smoothstep(0.0, 0.14, cyc) * (1.0 - smoothstep(0.62, 0.96, cyc));
      vAlpha = lifeAlpha * depthAlpha;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(px, py, 0.05, 1.0);
      return;
    }

    // === 树身层叠彩色线条（图1拔起态 + 图3盛开态丰盈裙摆） ===
    float fullH = 0.56 * tScale; // 主树(1.22) 满态约 0.68，轻触浅粉雾气层
    float curH = fullH * (0.18 + 0.82 * treeEase + max(0.0, localG - 1.0) * 0.16);

    // 6 层叠裙摆波浪外扩，底层更宽更密
    float tierWave = 1.0 + 0.24 * pow(1.0 - fract(hFrac * 6.0), 1.6);
    float coneEnvelope = pow(1.0 - hFrac, 1.08) + 0.14 * exp(-hFrac * 6.5);
    float baseR = 0.215 * tScale * coneEnvelope * tierWave;
    float curR = baseR * (0.32 + 0.68 * treeEase + max(0.0, localG - 1.0) * 0.1);

    // 整体持续旋转（大小树一起转圈）
    float spin = baseAngle + uTime * (0.42 + 0.24 * clamp(uGrowth, 0.0, 1.2)) * uSpeed;
    float cx = cos(spin);
    float zDepth = sin(spin);

    // 线条从上端(靠近树轴)略微向外下垂展开成裙摆（position.y: 0=底端裙边, 1=上端）
    float strokeH = (0.085 + 0.055 * (1.0 - hFrac)) * tScale * (0.55 + 0.45 * riseEase);
    // 稍微留出外侧微光晕边距，内部亮芯保持原有纤细形态
    float strokeW = (0.0046 + 0.0022 * tScale) * 1.65;

    float topX = treeX + cx * curR * 0.72;
    float botX = treeX + cx * curR * 1.12;
    float sway = sin(uTime * 1.5 + phase * 6.283 + hFrac * 4.0) * 0.006 * (1.0 - hFrac * 0.5);

    float px = mix(botX, topX, position.y) + sway + position.x * strokeW;
    float baseY = hFrac * curH;
    float py = max(0.0, baseY - (1.0 - position.y) * strokeH);

    // 未出现时贴地隐藏，启动后从地平线平滑长出
    float appear = smoothstep(0.02, 0.18, riseEase);
    float frontFade = mix(0.45, 1.0, smoothstep(-1.0, 0.75, zDepth));
    vAlpha = appear * frontFade * depthAlpha * 0.94;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(px, py * riseEase, zDepth * 0.12, 1.0);
  }
`;

const LINE_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vIsAmb;

  void main() {
    if (vAlpha < 0.01) discard;
    float xMask = exp(-pow((vUv.x - 0.5) * 2.3, 2.0));

    if (vIsAmb > 0.5) {
      // 更细窄锐利的光芯 + 发射拖尾渐变（顶部亮、尾部平滑渐隐）
      float dx = abs(vUv.x - 0.5) * 2.0;
      float core = exp(-dx * dx * 58.0);
      float aura = exp(-dx * dx * 9.0) * 0.28;
      float yTail = pow(clamp(vUv.y, 0.0, 1.0), 1.75) * smoothstep(1.0, 0.96, vUv.y);
      vec3 col = mix(vColor, vec3(1.0, 0.99, 0.95), core * 0.68);
      float a = clamp((core * 0.92 + aura) * yTail * vAlpha, 0.0, 0.95);
      if (a < 0.01) discard;
      gl_FragColor = vec4(col, a);
      return;
    }

    // 树身彩条：保留原本彩条轮廓，中心加丝滑高光脊 + 两侧柔和发光光晕
    float dx = abs(vUv.x - 0.5) * 2.0;
    float strandCore = exp(-dx * dx * 12.0);
    float specHighlight = exp(-dx * dx * 34.0) * 0.52;
    float outerGlow = exp(-dx * dx * 3.2) * 0.26;

    float yProfile = sin(clamp(vUv.y, 0.0, 1.0) * 3.14159);
    float bottomBright = exp(-pow(vUv.y * 3.8, 2.0)) * 0.45;
    float hi = clamp(specHighlight + bottomBright * 0.55 + yProfile * 0.16, 0.0, 0.85);
    vec3 col = mix(vColor, vec3(1.0, 0.99, 0.94), hi);
    float a = clamp((yProfile * (strandCore * 0.88 + outerGlow) + bottomBright * strandCore) * vAlpha, 0.0, 0.98);
    if (a < 0.01) discard;
    gl_FragColor = vec4(col, a);
  }
`;

// 2. 密集螺旋彩色圆点灯带 (Garland)
const DOT_VERT = /* glsl */ `
  attribute vec4 aTreeMeta;
  attribute vec4 aDotParam; // x: hFrac, y: angle, z: phase, w: depthAlpha
  attribute vec3 aColor;

  uniform float uTime;
  uniform float uGrowth;
  uniform float uSpeed;
  uniform float uPixelRatio;

  varying vec3 vColor;
  varying float vAlpha;

  float easeOutCubic(float t) {
    float f = 1.0 - clamp(t, 0.0, 1.0);
    return 1.0 - f * f * f;
  }

  void main() {
    vColor = aColor;
    float treeX = aTreeMeta.x;
    float tScale = aTreeMeta.y;
    float delay = aTreeMeta.z;
    float ramp = aTreeMeta.w;

    float hFrac = aDotParam.x;
    float baseAngle = aDotParam.y;
    float phase = aDotParam.z;
    float depthAlpha = aDotParam.w;

    float localG = clamp((uGrowth - delay) / max(0.2, ramp), 0.0, 1.45);
    float treeEase = easeOutCubic(clamp(localG, 0.0, 1.0));
    float rise = easeOutCubic(clamp((localG - hFrac * 0.3) / 0.68, 0.0, 1.0));

    float fullH = 0.56 * tScale;
    float curH = fullH * (0.18 + 0.82 * treeEase + max(0.0, localG - 1.0) * 0.16);

    float tierWave = 1.0 + 0.18 * pow(1.0 - fract(hFrac * 6.0), 1.5);
    float coneEnv = pow(1.0 - hFrac, 1.06) + 0.14 * exp(-hFrac * 6.5);
    float curR = 0.228 * tScale * coneEnv * tierWave * (0.32 + 0.68 * treeEase + max(0.0, localG - 1.0) * 0.1);

    float spin = baseAngle + uTime * (0.42 + 0.24 * clamp(uGrowth, 0.0, 1.2)) * uSpeed;
    float zDepth = sin(spin);
    vec3 pos = vec3(treeX + cos(spin) * curR, hFrac * curH * rise, zDepth * 0.14);

    float twinkle = 0.72 + 0.28 * sin(uTime * 3.6 + phase * 18.0);
    float appear = smoothstep(0.14, 0.45, rise);
    vAlpha = appear * mix(0.28, 1.0, smoothstep(-0.9, 0.6, zDepth)) * depthAlpha * twinkle;

    gl_PointSize = (7.6 + 4.6 * tScale) * uPixelRatio * (0.85 + 0.25 * twinkle) * appear;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const DOT_FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uHorizonCore;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    if (vAlpha < 0.01) discard;
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    // 地平线同款淡奶油亮光核心 + 原本饱满彩色灯珠 + 柔和发光外晕
    float brightCore = exp(-d * d * 11.0);
    float colorBody = exp(-d * d * 3.6);
    float softHalo = exp(-d * d * 1.65) * 0.44;
    vec3 col = mix(vColor, uHorizonCore, clamp(brightCore * 0.95 + 0.12 * colorBody, 0.0, 1.0));
    float a = clamp((brightCore * 0.95 + colorBody * 0.72 + softHalo) * vAlpha, 0.0, 1.0);
    if (a < 0.01) discard;
    gl_FragColor = vec4(col, a);
  }
`;

// 3. 每棵树的树尖奶油暖金十字顶星
const TIP_VERT = /* glsl */ `
  attribute vec4 aTreeMeta; // x: treeX, y: scale, z: spawnDelay, w: growRamp
  attribute float aDepthAlpha;
  uniform float uTime;
  uniform float uGrowth;
  uniform float uPixelRatio;
  varying float vAlpha;
  varying float vRot;

  float easeOutCubic(float t) {
    float f = 1.0 - clamp(t, 0.0, 1.0);
    return 1.0 - f * f * f;
  }

  void main() {
    float treeX = aTreeMeta.x;
    float tScale = aTreeMeta.y;
    float delay = aTreeMeta.z;
    float ramp = aTreeMeta.w;

    float localG = clamp((uGrowth - delay) / max(0.2, ramp), 0.0, 1.45);
    float treeEase = easeOutCubic(clamp(localG, 0.0, 1.0));
    float fullH = 0.56 * tScale;
    float curH = fullH * (0.18 + 0.82 * treeEase + max(0.0, localG - 1.0) * 0.16);

    float appear = smoothstep(0.45, 0.88, localG);
    float pulse = 0.9 + 0.2 * sin(uTime * 3.4 + treeX * 4.0) + max(0.0, localG - 0.85) * 0.22;
    vAlpha = appear * aDepthAlpha;
    vRot = sin(uTime * 0.6 + treeX * 3.0) * 0.12;

    gl_PointSize = (34.0 + 22.0 * tScale) * pulse * uPixelRatio * appear;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(treeX, curH + 0.014, 0.18, 1.0);
  }
`;

const TIP_FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uTipCore;
  uniform vec3 uTipRay;
  varying float vAlpha;
  varying float vRot;

  void main() {
    if (vAlpha < 0.01) discard;
    vec2 p = gl_PointCoord - 0.5;
    float c = cos(vRot), s = sin(vRot);
    p = mat2(c, -s, s, c) * p;
    vec2 a = abs(p);

    float rayH = exp(-a.y * 36.0) * exp(-a.x * 4.2);
    float rayV = exp(-a.x * 36.0) * exp(-a.y * 4.2);
    float diag = exp(-abs(a.x - a.y) * 28.0) * exp(-length(p) * 10.0) * 0.42;
    float core = exp(-length(p) * 16.0) * 1.0;

    float intensity = clamp(rayH + rayV + diag + core, 0.0, 1.0);
    vec3 col = mix(uTipRay, uTipCore, clamp(core * 1.15, 0.0, 1.0));
    float alpha = intensity * vAlpha;
    if (alpha < 0.015) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

// 4. 待机态灯柱顶部正圆发光球头 + 地平线附近漂浮彩色柔光点
const AMB_ORB_VERT = /* glsl */ `
  attribute vec4 aOrbParam; // x: xPos, y: phase, z: size, w: isPinHead (1=灯柱圆头, 0=散落彩点)
  attribute vec3 aColor;

  uniform float uTime;
  uniform float uSpeed;
  uniform float uPixelRatio;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vIsHead;

  void main() {
    vColor = aColor;
    vIsHead = aOrbParam.w;
    float xPos = aOrbParam.x;
    float phase = aOrbParam.y;
    float sz = aOrbParam.z;

    if (vIsHead > 0.5) {
      // 与 Rising Lines 升腾动效完全同步的正圆小亮头（形态不变）
      float spd = (0.11 + 0.09 * fract(phase * 5.3)) * uSpeed;
      float cyc = fract(phase + uTime * spd);
      float travel = mix(cyc, cyc * cyc, 0.25);
      float maxH = 0.34 + 0.22 * fract(phase * 13.7);
      float segLen = 0.08 + 0.07 * fract(phase * 9.1);
      float headY = min(travel * (maxH + segLen), maxH);
      float lifeAlpha = smoothstep(0.0, 0.14, cyc) * (1.0 - smoothstep(0.62, 0.96, cyc));
      vAlpha = lifeAlpha * 0.96;
      gl_PointSize = sz * uPixelRatio * (0.75 + 0.25 * lifeAlpha);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(xPos, headY, 0.07, 1.0);
    } else {
      // 地平线上方轻柔漂浮的彩色圆点微尘
      float bob = sin(uTime * (0.6 + fract(phase * 7.0) * 0.6) * uSpeed + phase * 6.283) * 0.008;
      float py = 0.015 + pow(fract(phase * 19.3), 1.35) * 0.145 + bob;
      float tw = 0.55 + 0.45 * sin(uTime * 1.8 + phase * 23.0);
      vAlpha = tw * 0.78;
      gl_PointSize = sz * uPixelRatio;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(xPos, py, 0.04, 1.0);
    }
  }
`;

const AMB_ORB_FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vIsHead;

  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    if (vIsHead > 0.5) {
      // 正圆亮白核心 + 饱和彩色柔光光晕（不拉扁、像发光灯珠）
      float core = exp(-d * d * 9.5);
      float halo = exp(-d * d * 2.4) * 0.68;
      vec3 col = mix(vColor, vec3(1.0, 0.99, 0.95), clamp(core * 1.1, 0.0, 1.0));
      float a = clamp((core + halo) * vAlpha, 0.0, 1.0);
      if (a < 0.01) discard;
      gl_FragColor = vec4(col, a);
    } else {
      float dotGlow = exp(-d * d * 3.8);
      vec3 col = mix(vColor, vec3(1.0, 0.98, 0.93), dotGlow * 0.42);
      gl_FragColor = vec4(col, dotGlow * vAlpha);
    }
  }
`;

function pickColor(hexList, idx) {
  return new THREE.Color(hexList[idx % hexList.length]);
}

export function createForest(preset, config) {
  const group = new THREE.Group();
  let currentPreset = preset;
  let treeConfigs = [];
  let lineMesh = null;
  let dotPoints = null;
  let tipPoints = null;
  let ambOrbPoints = null;

  const sharedUniforms = {
    uTime: { value: 0 },
    uGrowth: { value: 0 },
    uSpeed: { value: config.speed },
    uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    uTipCore: { value: new THREE.Color(preset.tipStarCore) },
    uTipRay: { value: new THREE.Color(preset.tipStarRay) },
    uHorizonCore: { value: new THREE.Color(preset.horizonCore) },
  };

  function generateTreeConfigs(count, halfW) {
    const list = [];
    const usableW = halfW * 1.56;
    const step = usableW / count;

    // 选出 2 棵偏左/偏右主树，其余为中/小树
    const mainA = Math.floor(count * 0.25);
    const mainB = Math.min(count - 1, Math.max(mainA + 1, Math.floor(count * 0.72)));

    let smallIdx = 0;
    for (let i = 0; i < count; i++) {
      const jitter = (Math.random() - 0.5) * step * 0.36;
      const x = -usableW * 0.5 + step * (i + 0.5) + jitter;
      const isMain = i === mainA || i === mainB;

      // 关键分级逻辑：
      // 小树：极低启动阈值 + 短生长期 -> 小声说话就已完整成形并旋转
      // 大树：稍后启动 + 长生长期 -> 小声说话只露雏形，大声说话完全盛开并一起转圈
      const scale = isMain ? 1.14 + Math.random() * 0.12 : 0.48 + Math.random() * 0.32;
      const depthAlpha = isMain ? 1.0 : 0.78 + scale * 0.22;
      const spawnDelay = isMain
        ? 0.16 + Math.random() * 0.12
        : smallIdx === 0
          ? 0.015
          : 0.04 + Math.random() * 0.14;
      const growRamp = isMain ? 0.82 : 0.34;
      if (!isMain) smallIdx++;

      list.push({ x, scale, depthAlpha, spawnDelay, growRamp });
    }
    return list;
  }

  function disposeCurrent() {
    [lineMesh, dotPoints, tipPoints, ambOrbPoints].forEach((obj) => {
      if (obj) {
        group.remove(obj);
        obj.geometry.dispose();
        obj.material.dispose();
      }
    });
    lineMesh = dotPoints = tipPoints = ambOrbPoints = null;
  }

  function rebuild(count, density, halfW, keepLayout = false) {
    disposeCurrent();
    if (!keepLayout || treeConfigs.length !== count) {
      treeConfigs = generateTreeConfigs(count, halfW);
    }

    const blending = currentPreset.isDark ? THREE.AdditiveBlending : THREE.NormalBlending;

    // 1. 树身密集层叠光纤 + 待机态精致细直灯柱
    const ambientCount = 14;
    const perTreeLines = treeConfigs.map((t) => Math.max(75, Math.round(t.scale * 190 * density)));
    const totalLines = ambientCount + perTreeLines.reduce((a, b) => a + b, 0);

    // 基准矩形 y 从 0 到 1（方便底部精准贴地）
    const baseQuad = new THREE.PlaneGeometry(1, 1);
    baseQuad.translate(0, 0.5, 0);
    const instGeo = new THREE.InstancedBufferGeometry();
    instGeo.index = baseQuad.index;
    instGeo.attributes.position = baseQuad.attributes.position;
    instGeo.attributes.uv = baseQuad.attributes.uv;

    const treeMeta = new Float32Array(totalLines * 4);
    const lineParam = new Float32Array(totalLines * 4);
    const colors = new Float32Array(totalLines * 3);
    const isAmb = new Float32Array(totalLines);

    // 保存待机灯柱坐标与颜色，给正圆亮头同步使用
    const ambPins = [];
    let idx = 0;
    const ambSpan = halfW * 1.72;
    for (let i = 0; i < ambientCount; i++) {
      const ax = -ambSpan * 0.5 + (i + 0.2 + Math.random() * 0.6) * (ambSpan / ambientCount);
      const ph = Math.random();
      const c = pickColor(currentPreset.lineColors, i);
      ambPins.push({ ax, ph, c });
      treeMeta[idx * 4] = ax;
      treeMeta[idx * 4 + 1] = 1;
      treeMeta[idx * 4 + 2] = 0;
      treeMeta[idx * 4 + 3] = 1;
      lineParam[idx * 4] = 0;
      lineParam[idx * 4 + 1] = 0;
      lineParam[idx * 4 + 2] = ph;
      lineParam[idx * 4 + 3] = 0.95;
      colors[idx * 3] = c.r;
      colors[idx * 3 + 1] = c.g;
      colors[idx * 3 + 2] = c.b;
      isAmb[idx] = 1;
      idx++;
    }

    treeConfigs.forEach((t, ti) => {
      const n = perTreeLines[ti];
      const turns = 6.0;
      for (let j = 0; j < n; j++) {
        // 底层更密、逐层向上分布
        const u = j / n;
        const hFrac = Math.pow(u, 1.32);
        const angle = hFrac * turns * Math.PI * 2 + (j % 7) * 0.89 + (Math.random() - 0.5) * 0.25;
        treeMeta[idx * 4] = t.x;
        treeMeta[idx * 4 + 1] = t.scale;
        treeMeta[idx * 4 + 2] = t.spawnDelay;
        treeMeta[idx * 4 + 3] = t.growRamp;
        lineParam[idx * 4] = hFrac;
        lineParam[idx * 4 + 1] = angle;
        lineParam[idx * 4 + 2] = Math.random();
        lineParam[idx * 4 + 3] = t.depthAlpha;
        const c = pickColor(currentPreset.lineColors, j + ti * 2);
        colors[idx * 3] = c.r;
        colors[idx * 3 + 1] = c.g;
        colors[idx * 3 + 2] = c.b;
        isAmb[idx] = 0;
        idx++;
      }
    });

    instGeo.setAttribute('aTreeMeta', new THREE.InstancedBufferAttribute(treeMeta, 4));
    instGeo.setAttribute('aLineParam', new THREE.InstancedBufferAttribute(lineParam, 4));
    instGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(colors, 3));
    instGeo.setAttribute('aIsAmbient', new THREE.InstancedBufferAttribute(isAmb, 1));

    lineMesh = new THREE.Mesh(
      instGeo,
      new THREE.ShaderMaterial({
        vertexShader: LINE_VERT,
        fragmentShader: LINE_FRAG,
        uniforms: sharedUniforms,
        transparent: true,
        depthWrite: false,
        blending,
      })
    );
    lineMesh.frustumCulled = false;
    group.add(lineMesh);

    // 2. 密集连续的螺旋彩色圆点灯带 (5.5 圈)
    const perTreeDots = treeConfigs.map((t) => Math.max(85, Math.round(t.scale * 155 * density)));
    const totalDots = perTreeDots.reduce((a, b) => a + b, 0);
    const dotGeo = new THREE.BufferGeometry();
    const dotPos = new Float32Array(totalDots * 3);
    const dotMeta = new Float32Array(totalDots * 4);
    const dotParam = new Float32Array(totalDots * 4);
    const dotCols = new Float32Array(totalDots * 3);

    let di = 0;
    treeConfigs.forEach((t, ti) => {
      const n = perTreeDots[ti];
      const turns = 5.5;
      for (let j = 0; j < n; j++) {
        const hFrac = Math.pow(j / n, 1.12);
        const angle = hFrac * turns * Math.PI * 2 + ti * 1.1;
        dotMeta[di * 4] = t.x;
        dotMeta[di * 4 + 1] = t.scale;
        dotMeta[di * 4 + 2] = t.spawnDelay;
        dotMeta[di * 4 + 3] = t.growRamp;
        dotParam[di * 4] = hFrac;
        dotParam[di * 4 + 1] = angle;
        dotParam[di * 4 + 2] = Math.random();
        dotParam[di * 4 + 3] = t.depthAlpha;
        const c = pickColor(currentPreset.garlandColors, j + ti);
        dotCols[di * 3] = c.r;
        dotCols[di * 3 + 1] = c.g;
        dotCols[di * 3 + 2] = c.b;
        di++;
      }
    });
    dotGeo.setAttribute('position', new THREE.BufferAttribute(dotPos, 3));
    dotGeo.setAttribute('aTreeMeta', new THREE.BufferAttribute(dotMeta, 4));
    dotGeo.setAttribute('aDotParam', new THREE.BufferAttribute(dotParam, 4));
    dotGeo.setAttribute('aColor', new THREE.BufferAttribute(dotCols, 3));

    dotPoints = new THREE.Points(
      dotGeo,
      new THREE.ShaderMaterial({
        vertexShader: DOT_VERT,
        fragmentShader: DOT_FRAG,
        uniforms: sharedUniforms,
        transparent: true,
        depthWrite: false,
        blending,
      })
    );
    dotPoints.frustumCulled = false;
    group.add(dotPoints);

    // 3. 每棵树的树尖奶油暖金细十字星芒
    const tipGeo = new THREE.BufferGeometry();
    const tipPos = new Float32Array(treeConfigs.length * 3);
    const tipMeta = new Float32Array(treeConfigs.length * 4);
    const tipDepth = new Float32Array(treeConfigs.length);
    treeConfigs.forEach((t, i) => {
      tipMeta[i * 4] = t.x;
      tipMeta[i * 4 + 1] = t.scale;
      tipMeta[i * 4 + 2] = t.spawnDelay;
      tipMeta[i * 4 + 3] = t.growRamp;
      tipDepth[i] = t.depthAlpha;
    });
    tipGeo.setAttribute('position', new THREE.BufferAttribute(tipPos, 3));
    tipGeo.setAttribute('aTreeMeta', new THREE.BufferAttribute(tipMeta, 4));
    tipGeo.setAttribute('aDepthAlpha', new THREE.BufferAttribute(tipDepth, 1));

    tipPoints = new THREE.Points(
      tipGeo,
      new THREE.ShaderMaterial({
        vertexShader: TIP_VERT,
        fragmentShader: TIP_FRAG,
        uniforms: sharedUniforms,
        transparent: true,
        depthWrite: false,
        blending,
      })
    );
    tipPoints.frustumCulled = false;
    group.add(tipPoints);

    // 4. 待机态灯柱顶部正圆发光球头 + 地平线附近彩色微尘光点
    const dustCount = 42;
    const totalOrbs = ambPins.length + dustCount;
    const orbGeo = new THREE.BufferGeometry();
    const orbPos = new Float32Array(totalOrbs * 3);
    const orbParam = new Float32Array(totalOrbs * 4);
    const orbCols = new Float32Array(totalOrbs * 3);

    let oi = 0;
    ambPins.forEach((p) => {
      orbParam[oi * 4] = p.ax;
      orbParam[oi * 4 + 1] = p.ph;
      orbParam[oi * 4 + 2] = 11 + Math.random() * 4; // 更精致纤巧的正圆小亮头
      orbParam[oi * 4 + 3] = 1;
      orbCols[oi * 3] = p.c.r;
      orbCols[oi * 3 + 1] = p.c.g;
      orbCols[oi * 3 + 2] = p.c.b;
      oi++;
    });
    for (let i = 0; i < dustCount; i++) {
      const c = pickColor(currentPreset.garlandColors, i);
      orbParam[oi * 4] = (Math.random() - 0.5) * halfW * 1.85;
      orbParam[oi * 4 + 1] = Math.random();
      orbParam[oi * 4 + 2] = 3.5 + Math.random() * 6.5;
      orbParam[oi * 4 + 3] = 0;
      orbCols[oi * 3] = c.r;
      orbCols[oi * 3 + 1] = c.g;
      orbCols[oi * 3 + 2] = c.b;
      oi++;
    }
    orbGeo.setAttribute('position', new THREE.BufferAttribute(orbPos, 3));
    orbGeo.setAttribute('aOrbParam', new THREE.BufferAttribute(orbParam, 4));
    orbGeo.setAttribute('aColor', new THREE.BufferAttribute(orbCols, 3));

    ambOrbPoints = new THREE.Points(
      orbGeo,
      new THREE.ShaderMaterial({
        vertexShader: AMB_ORB_VERT,
        fragmentShader: AMB_ORB_FRAG,
        uniforms: sharedUniforms,
        transparent: true,
        depthWrite: false,
        blending,
      })
    );
    ambOrbPoints.frustumCulled = false;
    group.add(ambOrbPoints);
  }

  return {
    group,
    rebuild,
    setPreset(p, count, density, halfW) {
      currentPreset = p;
      sharedUniforms.uTipCore.value.set(p.tipStarCore);
      sharedUniforms.uTipRay.value.set(p.tipStarRay);
      sharedUniforms.uHorizonCore.value.set(p.horizonCore);
      rebuild(count, density, halfW, true);
    },
    setPixelRatio(dpr) {
      sharedUniforms.uPixelRatio.value = dpr;
    },
    update(time, growth, speed) {
      sharedUniforms.uTime.value = time;
      sharedUniforms.uGrowth.value = growth;
      sharedUniforms.uSpeed.value = speed;
    },
  };
}
