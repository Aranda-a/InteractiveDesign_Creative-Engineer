// 4 套配色预设与全局默认参数
export const PRESETS = {
  bluePink: {
    name: '蓝粉颗粒彩灯',
    isDark: false,
    // 背景从上到下：浅粉米白雾气 -> 柔粉过渡 -> 浅蔚蓝 -> 高饱和钴蓝 -> 深蔚蓝冰下
    skyTop: '#fbf2e6',
    skyPink: '#f3d4d3',
    skyMid: '#4c94cf',
    skyCobalt: '#1c65b4',
    skyBottom: '#134d96',
    // 中下方淡奶油青色发光水平冰面
    horizonCore: '#f6fce9',
    horizonCyan: '#8be0e8',
    horizonGlowStrength: 0.92,
    // 彩色线条与彩点（高饱和通透，不洗白）
    lineColors: [
      '#ff6661', // 珊瑚红
      '#ffb948', // 暖万寿菊金
      '#5ee6b7', // 薄荷绿
      '#6ad4f2', // 青蓝
      '#ff8db8', // 玫瑰粉
      '#fff4df', // 奶白
      '#ff8e6e', // 暖珊瑚橘
    ],
    garlandColors: [
      '#ff5c5c',
      '#ffc954',
      '#6ef0c2',
      '#7ee0ff',
      '#ff94bf',
      '#fff7e4',
    ],
    // 星芒与顶星核心（奶油暖金 / 珊瑚粉）
    starPrimary: '#ffe3a8',
    starSecondary: '#ff9ca6',
    tipStarCore: '#fff3cf',
    tipStarRay: '#ffd98e',
    reflectionOpacity: 0.34,
    grainTint: 0.12,
  },

  warmGold: {
    name: '暖金圣诞',
    isDark: false,
    skyTop: '#2a2238',
    skyPink: '#493142',
    skyMid: '#243052',
    skyCobalt: '#16203d',
    skyBottom: '#0d1429',
    horizonCore: '#fff0cc',
    horizonCyan: '#d9a466',
    horizonGlowStrength: 0.85,
    lineColors: [
      '#ffd37a',
      '#ffaa52',
      '#fff1cf',
      '#f27c63',
      '#e8b96a',
      '#ffe5a8',
    ],
    garlandColors: ['#ffe49e', '#ff9b54', '#fff5dc', '#ff7066', '#ffd275'],
    starPrimary: '#ffe6ad',
    starSecondary: '#ffb07c',
    tipStarCore: '#fff8e2',
    tipStarRay: '#ffd478',
    reflectionOpacity: 0.32,
    grainTint: 0.11,
  },

  iceAurora: {
    name: '冰蓝极光',
    isDark: false,
    skyTop: '#dcebf8',
    skyPink: '#b9c9f0',
    skyMid: '#4f73c7',
    skyCobalt: '#244799',
    skyBottom: '#142d6e',
    horizonCore: '#e8ffff',
    horizonCyan: '#7ef0ea',
    horizonGlowStrength: 0.9,
    lineColors: [
      '#84f5e8',
      '#a8d6ff',
      '#d9b8ff',
      '#ffffff',
      '#6de0ff',
      '#b8ffe6',
    ],
    garlandColors: ['#96fff2', '#c8e4ff', '#e5c4ff', '#ffffff', '#7ce8ff'],
    starPrimary: '#e3fbff',
    starSecondary: '#c7b8ff',
    tipStarCore: '#ffffff',
    tipStarRay: '#a8f2ff',
    reflectionOpacity: 0.34,
    grainTint: 0.1,
  },

  darkPinkMint: {
    name: '暗夜粉绿',
    isDark: true,
    skyTop: '#0a0a0d',
    skyPink: '#0d0c12',
    skyMid: '#0a0a0c',
    skyCobalt: '#09090b',
    skyBottom: '#060708',
    horizonCore: '#9affd6',
    horizonCyan: '#19f59d',
    horizonGlowStrength: 0.88,
    lineColors: [
      '#ffa6c0',
      '#ff6b9d',
      '#19f59d',
      '#ff8db5',
      '#ffe4b5',
      '#68f7be',
    ],
    garlandColors: ['#ff6b9d', '#ffa6c0', '#19f59d', '#ffe4b5'],
    starPrimary: '#ffe4b5',
    starSecondary: '#ffa6c0',
    tipStarCore: '#fff5dc',
    tipStarRay: '#ffe4b5',
    reflectionOpacity: 0.3,
    grainTint: 0.08,
  },
};

export const DEFAULT_CONFIG = {
  preset: 'bluePink',
  threshold: 0.025,
  sensitivity: 1.6,
  treeCount: 5,       // 修改为默认 5 棵树，减少性能消耗
  density: 1.0,
  speed: 1.0,
  grain: 0.12,
  attackDamping: 0.22,
  releaseDamping: 0.03,
};
