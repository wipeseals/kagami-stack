// 小さな共通部品。ばね、乱数、補間など。

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => t * t * (3 - 2 * t);

// 減衰を弱めた二次系のばね。わざと行き過ぎて戻る動きを出すために使う。
export class Spring {
  constructor(value = 0, stiffness = 320, damping = 14) {
    this.x = value;
    this.v = 0;
    this.target = value;
    this.k = stiffness;
    this.c = damping;
  }
  kick(velocity) {
    this.v += velocity;
  }
  set(value) {
    this.x = value;
    this.v = 0;
    this.target = value;
  }
  step(dt) {
    // dt が大きい端末でも発散しないよう細かく刻む
    let rest = Math.min(dt, 0.1);
    while (rest > 0) {
      const h = Math.min(rest, 1 / 240);
      const a = -this.k * (this.x - this.target) - this.c * this.v;
      this.v += a * h;
      this.x += this.v * h;
      rest -= h;
    }
    return this.x;
  }
}

// 再現できる乱数。テストで同じ展開を作れるようにする。
export function makeRng(seed = 1) {
  let s = seed >>> 0 || 1;
  const next = () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
  return {
    next,
    range: (a, b) => a + (b - a) * next(),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    weighted(entries) {
      const total = entries.reduce((n, e) => n + e[1], 0);
      let r = next() * total;
      for (const [v, w] of entries) {
        r -= w;
        if (r <= 0) return v;
      }
      return entries[entries.length - 1][0];
    },
  };
}

export const fmt = (n) => Math.round(n).toLocaleString('ja-JP');

export function storeGet(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}

export function storeSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 保存できない環境でも遊べるようにする
  }
}
