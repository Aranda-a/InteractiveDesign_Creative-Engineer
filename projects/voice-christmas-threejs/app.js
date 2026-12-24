import * as THREE from 'three';
import { PRESETS, DEFAULT_CONFIG } from './presets.js';
import { createBackground, HORIZON_UV } from './bg.js';
import { createForest } from './trees.js';
import { createSparkles } from './sparkles.js';

const config = { ...DEFAULT_CONFIG };
let currentPreset = PRESETS[config.preset];

// 相机坐标系：y = 0 严格对齐 bg.js 的地平线 (HORIZON_UV = 0.26)
const CAM_TOP = 1.0;
const CAM_BOTTOM = -HORIZON_UV / (1.0 - HORIZON_UV);
const getHalfW = (w, h) => (CAM_TOP - CAM_BOTTOM) * (w / h) * 0.5;

const wrap = document.getElementById('canvas-wrap');
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
wrap.appendChild(renderer.domElement);

const halfWInit = getHalfW(window.innerWidth, window.innerHeight);
const camera = new THREE.OrthographicCamera(-halfWInit, halfWInit, CAM_TOP, CAM_BOTTOM, -10, 10);
camera.position.z = 2;

// 主场景 + 独立离屏倒影场景（低分辨率降采样，让冰面倒影柔和虚化、不过分清晰）
const mainScene = new THREE.Scene();
const forestScene = new THREE.Scene();

const bg = createBackground(currentPreset);
mainScene.add(bg.mesh);

const forest = createForest(currentPreset, config);
forestScene.add(forest.group);

const sparkles = createSparkles(currentPreset, halfWInit);
mainScene.add(sparkles.points);

// 低分辨率倒影 RenderTarget（约 1/6 分辨率 + 线性过滤 + 着色器柔化）
let reflRT = new THREE.WebGLRenderTarget(
  Math.max(96, Math.floor(window.innerWidth / 6)),
  Math.max(64, Math.floor(window.innerHeight / 6)),
  { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }
);

const reflCam = new THREE.OrthographicCamera(-halfWInit, halfWInit, CAM_TOP, 0, -10, 10);
reflCam.position.z = 2;

const reflUniforms = {
  uMap: { value: reflRT.texture },
  uTime: { value: 0 },
  uOpacity: { value: currentPreset.reflectionOpacity },
};

const reflMat = new THREE.ShaderMaterial({
  uniforms: reflUniforms,
  transparent: true,
  depthWrite: false,
  blending: currentPreset.isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D uMap;
    uniform float uTime;
    uniform float uOpacity;
    void main() {
      // 垂直翻转采样树群上半区 + 轻微水波横向错位 + 5点柔化模糊
      float wave = sin(vUv.y * 42.0 + uTime * 1.5) * 0.005 * (1.0 - vUv.y);
      vec2 uv = vec2(clamp(vUv.x + wave, 0.0, 1.0), 1.0 - vUv.y);
      vec2 off = vec2(0.0085, 0.012);
      vec4 c = texture2D(uMap, uv) * 0.36;
      c += texture2D(uMap, uv + vec2(off.x, 0.0)) * 0.16;
      c += texture2D(uMap, uv - vec2(off.x, 0.0)) * 0.16;
      c += texture2D(uMap, uv + vec2(0.0, off.y)) * 0.16;
      c += texture2D(uMap, uv - vec2(0.0, off.y)) * 0.16;
      // 越远离地平线越快柔和淡出（vUv.y = 1 在地平线，0 在画底）
      float fade = pow(clamp(vUv.y, 0.0, 1.0), 1.85);
      float a = c.a * fade * uOpacity;
      if (a < 0.006) discard;
      gl_FragColor = vec4(c.rgb, a);
    }
  `,
});

const reflQuad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), reflMat);
reflQuad.renderOrder = -10;
mainScene.add(reflQuad);

function syncReflQuad(halfW) {
  const h = Math.abs(CAM_BOTTOM);
  reflQuad.scale.set(halfW * 2, h, 1);
  reflQuad.position.set(0, -h * 0.5, 0);
}
syncReflQuad(halfWInit);
forest.rebuild(config.treeCount, config.density, halfWInit, false);

// 窗口尺寸与高分屏 DPR 适配
let currentHalfW = halfWInit;
window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h);

  currentHalfW = getHalfW(w, h);
  camera.left = -currentHalfW;
  camera.right = currentHalfW;
  camera.updateProjectionMatrix();

  reflCam.left = -currentHalfW;
  reflCam.right = currentHalfW;
  reflCam.updateProjectionMatrix();

  reflRT.setSize(Math.max(96, Math.floor(w / 6)), Math.max(64, Math.floor(h / 6)));
  syncReflQuad(currentHalfW);

  bg.resize(w, h);
  forest.setPixelRatio(dpr);
  sparkles.setPixelRatio(dpr);
  sparkles.setHalfW(currentHalfW);
  forest.rebuild(config.treeCount, config.density, currentHalfW, true);
});

// ================= 提示条 =================
const toastEl = document.getElementById('status-toast');
let toastTimer = null;
function showToast(msg, ms = 3200) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), ms);
}

// ================= Web Audio 麦克风 & 上传音频驱动 =================
let audioCtx = null;
let analyser = null;
let micStream = null;
let micSource = null;
let timeData = null;
let micActive = false;

let audioEl = null;
let mediaSource = null;
let audioObjectUrl = null;
let audioMode = false;

const micBtn = document.getElementById('mic-btn');
const micLabel = document.getElementById('mic-label');
const uploadBtn = document.getElementById('upload-btn');
const audioFileInput = document.getElementById('audio-file-input');
const audioBar = document.getElementById('audio-bar');
const audioPlayBtn = document.getElementById('audio-play-btn');
const audioNameEl = document.getElementById('audio-name');
const audioLoopBtn = document.getElementById('audio-loop-btn');
const audioCloseBtn = document.getElementById('audio-close-btn');

function ensureAudioAnalyser() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  if (!analyser) {
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 1024;
    timeData = new Float32Array(analyser.fftSize);
  }
}

function stopMic(silent = false) {
  if (!micActive) return;
  micActive = false;
  if (micSource) {
    try { micSource.disconnect(); } catch {}
    micSource = null;
  }
  if (micStream) {
    micStream.getTracks().forEach((t) => t.stop());
    micStream = null;
  }
  micBtn.classList.remove('active');
  micBtn.setAttribute('aria-pressed', 'false');
  micLabel.textContent = '开启麦克风';
  if (!silent) {
    showToast('已关闭麦克风，可通过右上角「演示脉冲」或上传音频预览');
  }
}

function pauseAudioIfPlaying() {
  if (audioEl && !audioEl.paused) {
    audioEl.pause();
    audioPlayBtn.textContent = '▶';
  }
  audioMode = false;
  uploadBtn.classList.remove('active');
}

async function toggleMic() {
  if (micActive) {
    stopMic(false);
    return;
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showToast('当前环境不支持麦克风（请用 localhost 或 https:// 打开，或上传音频）', 4500);
    return;
  }

  try {
    pauseAudioIfPlaying();
    micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    ensureAudioAnalyser();
    micSource = audioCtx.createMediaStreamSource(micStream);
    micSource.connect(analyser);

    micActive = true;
    growthLocked = false;
    unlockGrowthBtn.classList.add('hidden');
    micBtn.classList.add('active');
    micBtn.setAttribute('aria-pressed', 'true');
    micLabel.textContent = '正在聆听声音...';
    showToast('麦克风已开启，说话或播放音乐即可唤醒树群');
  } catch {
    showToast('未获得麦克风权限，可点击「上传音频」或右上角「演示脉冲」体验', 4200);
  }
}
micBtn.addEventListener('click', toggleMic);

uploadBtn.addEventListener('click', () => audioFileInput.click());

audioFileInput.addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  audioFileInput.value = '';

  stopMic(true);
  ensureAudioAnalyser();

  if (audioObjectUrl) URL.revokeObjectURL(audioObjectUrl);
  audioObjectUrl = URL.createObjectURL(file);

  if (!audioEl) {
    audioEl = new Audio();
    audioEl.crossOrigin = 'anonymous';
    audioEl.loop = true;
    mediaSource = audioCtx.createMediaElementSource(audioEl);
    mediaSource.connect(analyser);
    mediaSource.connect(audioCtx.destination);

    audioEl.addEventListener('ended', () => {
      if (!audioEl.loop) {
        audioPlayBtn.textContent = '▶';
        uploadBtn.classList.remove('active');
      }
    });
  }

  audioEl.src = audioObjectUrl;
  audioNameEl.textContent = file.name;
  audioBar.classList.remove('hidden');
  audioMode = true;
  growthLocked = false;
  demoTime = -1;
  unlockGrowthBtn.classList.add('hidden');

  try {
    await audioEl.play();
    audioPlayBtn.textContent = '⏸';
    uploadBtn.classList.add('active');
    showToast(`正在播放：${file.name}`);
  } catch {
    audioPlayBtn.textContent = '▶';
    showToast('音频已加载，点击 ▶ 开始播放');
  }
});

audioPlayBtn.addEventListener('click', async () => {
  if (!audioEl) return;
  if (audioEl.paused) {
    stopMic(true);
    ensureAudioAnalyser();
    audioMode = true;
    growthLocked = false;
    demoTime = -1;
    unlockGrowthBtn.classList.add('hidden');
    try {
      await audioEl.play();
      audioPlayBtn.textContent = '⏸';
      uploadBtn.classList.add('active');
    } catch {}
  } else {
    audioEl.pause();
    audioPlayBtn.textContent = '▶';
    uploadBtn.classList.remove('active');
  }
});

audioLoopBtn.addEventListener('click', () => {
  if (!audioEl) return;
  audioEl.loop = !audioEl.loop;
  audioLoopBtn.classList.toggle('active', audioEl.loop);
  audioLoopBtn.setAttribute('aria-pressed', String(audioEl.loop));
});

audioCloseBtn.addEventListener('click', () => {
  if (audioEl) {
    audioEl.pause();
    audioEl.removeAttribute('src');
    audioEl.load();
  }
  if (audioObjectUrl) {
    URL.revokeObjectURL(audioObjectUrl);
    audioObjectUrl = null;
  }
  audioMode = false;
  audioBar.classList.add('hidden');
  audioPlayBtn.textContent = '▶';
  uploadBtn.classList.remove('active');
  showToast('已关闭本地音频');
});

function readAudioTarget() {
  const isAudioPlaying = audioMode && audioEl && !audioEl.paused;
  if ((!micActive && !isAudioPlaying) || !analyser) return 0;
  analyser.getFloatTimeDomainData(timeData);
  let sum = 0;
  for (let i = 0; i < timeData.length; i++) sum += timeData[i] * timeData[i];
  const rms = Math.sqrt(sum / timeData.length);
  const net = Math.max(0, rms - config.threshold);
  return Math.min(1.45, net * 11.5 * config.sensitivity);
}

// ================= 右上角调参面板联动 =================
const panel = document.getElementById('control-panel');
const panelToggle = document.getElementById('panel-toggle');
const panelClose = document.getElementById('panel-close');
const growthSlider = document.getElementById('growth-slider');
const growthVal = document.getElementById('growth-val');
const unlockGrowthBtn = document.getElementById('unlock-growth-btn');

let growth = 0;
let growthLocked = false;
let hasBloomed = false;
let demoTime = -1; // >= 0 表示正在播放演示脉冲

// ================= 祝福语“开场即显 + 锁定”独立状态机 =================
// state: 'idle' | 'fade_in' | 'hold' | 'fade_out' | 'locked'
const greeting = {
  state: 'fade_in', // 一进入页面即平滑淡入展示祝福语
  charge: 0,        // 蓄能值 0..1
  timer: 0,         // 当前阶段已持续秒数
  quietTimer: 0,    // locked 状态下持续安静待机的秒数
  alpha: 0,         // 当前渲染透明度（脱离实时音量，绝不闪烁）
};

function triggerGreeting(manual = false) {
  greeting.state = 'fade_in';
  greeting.timer = 0;
  greeting.charge = 0;
  greeting.quietTimer = 0;
  if (manual) showToast('正在预览祝福语（淡入 1.5s → 常驻 7s → 淡出 3s）');
}

function resetGreetingLock() {
  if (greeting.state === 'locked') {
    greeting.state = 'idle';
    greeting.charge = 0;
    greeting.quietTimer = 0;
  }
}

function updateGreetingState(dt, currentGrowth) {
  const ease = (t) => {
    const x = Math.min(Math.max(t, 0), 1);
    return x * x * (3 - 2 * x);
  };

  if (greeting.state === 'idle') {
    if (currentGrowth > 1.05) {
      greeting.charge = Math.min(1, greeting.charge + dt / 2.5);
      if (greeting.charge >= 1) {
        triggerGreeting(false);
      }
    } else {
      // 音量回落时缓慢衰减，不瞬间归零
      greeting.charge = Math.max(0, greeting.charge - dt * 0.25);
    }
    greeting.alpha = 0;
  } else if (greeting.state === 'fade_in') {
    greeting.timer += dt;
    greeting.alpha = ease(greeting.timer / 1.5);
    if (greeting.timer >= 1.5) {
      greeting.state = 'hold';
      greeting.timer = 0;
      greeting.alpha = 1;
    }
  } else if (greeting.state === 'hold') {
    greeting.timer += dt;
    greeting.alpha = 1; // 稳定常驻 7 秒，完全不受实时音量波动影响
    if (greeting.timer >= 7.0) {
      greeting.state = 'fade_out';
      greeting.timer = 0;
    }
  } else if (greeting.state === 'fade_out') {
    greeting.timer += dt;
    greeting.alpha = 1 - ease(greeting.timer / 3.0);
    if (greeting.timer >= 3.0) {
      greeting.state = 'locked';
      greeting.timer = 0;
      greeting.quietTimer = 0;
      greeting.alpha = 0;
    }
  } else if (greeting.state === 'locked') {
    greeting.alpha = 0;
    // 回到完全安静待机态持续 2.2 秒后，解锁下一次触发
    if (currentGrowth < 0.04) {
      greeting.quietTimer += dt;
      if (greeting.quietTimer >= 2.2) {
        greeting.state = 'idle';
        greeting.charge = 0;
        greeting.quietTimer = 0;
      }
    } else {
      greeting.quietTimer = 0;
    }
  }
}

const setPanelOpen = (open) => {
  panel.classList.toggle('collapsed', !open);
  panelToggle.setAttribute('aria-expanded', String(open));
};
panelToggle.addEventListener('click', () => setPanelOpen(panel.classList.contains('collapsed')));
panelClose.addEventListener('click', () => setPanelOpen(false));

document.getElementById('preset-select').addEventListener('change', (e) => {
  config.preset = e.target.value;
  currentPreset = PRESETS[config.preset];
  bg.setPreset(currentPreset);
  forest.setPreset(currentPreset, config.treeCount, config.density, currentHalfW);
  sparkles.setPreset(currentPreset);
  reflUniforms.uOpacity.value = currentPreset.reflectionOpacity;
  reflMat.blending = currentPreset.isDark ? THREE.AdditiveBlending : THREE.NormalBlending;
  reflMat.needsUpdate = true;
});

document.getElementById('demo-pulse-btn').addEventListener('click', () => {
  growthLocked = false;
  unlockGrowthBtn.classList.add('hidden');
  resetGreetingLock();
  demoTime = 0;
  showToast('正在播放演示脉冲：待机 → 错落拔起 → 盛开 → 缓落');
});

document.getElementById('randomize-btn').addEventListener('click', () => {
  resetGreetingLock();
  forest.rebuild(config.treeCount, config.density, currentHalfW, false);
  showToast('已重新随机树群位置与高低层次');
});

document.getElementById('preview-greeting-btn').addEventListener('click', () => {
  triggerGreeting(true);
});

growthSlider.addEventListener('input', (e) => {
  growthLocked = true;
  demoTime = -1;
  growth = parseFloat(e.target.value);
  growthVal.textContent = growth.toFixed(2);
  unlockGrowthBtn.classList.remove('hidden');
});

unlockGrowthBtn.addEventListener('click', () => {
  growthLocked = false;
  unlockGrowthBtn.classList.add('hidden');
});

function bindRange(id, valId, key, digits = 2, onChange) {
  const el = document.getElementById(id);
  const out = document.getElementById(valId);
  el.addEventListener('input', () => {
    const v = parseFloat(el.value);
    config[key] = v;
    out.textContent = digits === 0 ? String(Math.round(v)) : v.toFixed(digits);
    if (onChange) onChange(v);
  });
}

bindRange('threshold-slider', 'threshold-val', 'threshold', 3);
bindRange('sensitivity-slider', 'sensitivity-val', 'sensitivity', 2);
bindRange('tree-count-slider', 'tree-count-val', 'treeCount', 0, () => {
  forest.rebuild(config.treeCount, config.density, currentHalfW, false);
});
bindRange('density-slider', 'density-val', 'density', 2, () => {
  forest.rebuild(config.treeCount, config.density, currentHalfW, true);
});
bindRange('speed-slider', 'speed-val', 'speed', 2);
bindRange('grain-slider', 'grain-val', 'grain', 2, (v) => bg.setGrain(v));

// ================= 主动画循环 =================
const clock = new THREE.Clock();
let frameCount = 0;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;

  if (!growthLocked) {
    let target = 0;
    if (demoTime >= 0) {
      demoTime += dt;
      // 9.5 秒演示曲线：0~2.8s 拔起，2.8~5.6s 盛开峰值，5.6~9.5s 缓落回待机
      if (demoTime < 2.8) target = (demoTime / 2.8) * 1.35;
      else if (demoTime < 5.6) target = 1.25 + 0.16 * Math.sin((demoTime - 2.8) * 2.4);
      else if (demoTime < 9.5) target = 1.25 * (1 - (demoTime - 5.6) / 3.9);
      else {
        demoTime = -1;
        target = 0;
      }
    } else if (micActive || (audioMode && audioEl && !audioEl.paused)) {
      target = readAudioTarget();
    } else {
      // 未开麦且未播音频时的极低幅度平地呼吸
      target = 0.008 + 0.008 * Math.sin(elapsed * 0.9);
    }

    // 非对称平滑阻尼：音频模式下回落加快到 0.07 以跟上音乐节奏，麦克风模式保持 0.03
    const releaseCoeff = audioMode && audioEl && !audioEl.paused ? 0.07 : config.releaseDamping;
    const coeff = target > growth ? config.attackDamping : releaseCoeff;
    growth += (target - growth) * Math.min(1, coeff * dt * 60);

    if (growth > 0.28) hasBloomed = true;
    if (hasBloomed && growth < 0.022) {
      hasBloomed = false;
      forest.rebuild(config.treeCount, config.density, currentHalfW, false);
    }

    if (++frameCount % 4 === 0) {
      growthSlider.value = growth.toFixed(2);
      growthVal.textContent = growth.toFixed(2);
    }
  }

  updateGreetingState(dt, growth);
  bg.update(elapsed, growth, greeting.alpha);
  forest.update(elapsed, growth, config.speed);
  sparkles.update(dt, growth, config.speed);
  reflUniforms.uTime.value = elapsed;

  // Pass 1: 树群渲染到低分辨率离屏纹理（供柔和虚化倒影采样）
  renderer.setRenderTarget(reflRT);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(forestScene, reflCam);

  // Pass 2: 合成主画面（背景 + 柔和倒影 + 星芒 + 前景树群）
  renderer.setRenderTarget(null);
  renderer.autoClear = true;
  renderer.render(mainScene, camera);
  renderer.autoClear = false;
  renderer.clearDepth();
  renderer.render(forestScene, camera);
  renderer.autoClear = true;
}

animate();
