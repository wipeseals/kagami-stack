// 振動。対応していない端末や、埋め込み表示で止められている場合は何もしない。

const PATTERNS = {
  tap: 8,
  tick: 6,
  good: 22,
  perfect: [18, 30, 45],
  center: [30, 20, 30, 20, 80],
  stage: [40, 30, 40, 30, 40, 30, 160],
  charge: 5,
  dash: [25, 20, 50],
  sway: [20, 40, 20],
  topple: [100, 50, 160, 50, 260],
  item: [15, 25, 15, 25, 60],
  rain: 10,
  ink: [12, 30, 60],
  miss: [60, 40, 30],
  ouch: [90, 50, 90],
  land: 28,
  landPerfect: [20, 25, 60],
  gold: [40, 30, 40, 30, 140],
  milestone: [30, 40, 30, 40, 90],
  drop: [15, 60, 70],
  collapse: [120, 60, 220, 60, 360],
  count: 14,
  go: [40, 30, 120],
  stamp: 70,
  firework: [10, 40, 25],
};

export const haptics = {
  enabled: true,
  supported: typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function',
  last: null,
  buzz(name) {
    if (!this.enabled || !this.supported) return false;
    const p = PATTERNS[name];
    if (p === undefined) return false;
    this.last = name;
    try {
      return navigator.vibrate(p);
    } catch {
      return false;
    }
  },
};
