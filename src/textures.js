// 質感用のテクスチャを canvas で作る。画像素材は持たない。
import * as THREE from 'three';
import { makeRng } from './util.js';
import { mochiProf } from './shapes.js';

const rng = makeRng(20270101);

// 周期的な value noise。旋盤形状の継ぎ目が出ないよう横方向に繰り返す。
function lattice(p, seed) {
  const r = makeRng(seed);
  const a = new Float32Array(p * p);
  for (let i = 0; i < a.length; i++) a[i] = r.next();
  return a;
}
const lattices = new Map();
function vnoise(x, y, p, seed) {
  const key = p * 1000 + seed;
  if (!lattices.has(key)) lattices.set(key, lattice(p, seed));
  const L = lattices.get(key);
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const m = (n) => ((n % p) + p) % p;
  const a = L[m(yi) * p + m(xi)], b = L[m(yi) * p + m(xi + 1)];
  const c = L[m(yi + 1) * p + m(xi)], d = L[m(yi + 1) * p + m(xi + 1)];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
// u,v は 0..1。base はいちばん粗い格子の数。
export function fbm(u, v, base = 4, oct = 4, seed = 1) {
  let s = 0, amp = 0.5, tot = 0, p = base;
  for (let i = 0; i < oct; i++) {
    s += amp * vnoise(u * p, v * p, p, seed + i * 17);
    tot += amp;
    amp *= 0.5;
    p *= 2;
  }
  return s / tot;
}

export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function tex(c, { srgb = true, repeat = false } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  else t.wrapS = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

// 高さ配列から法線マップを作る
export function normalCanvas(h, w, hh, strength) {
  const c = canvas(w, hh);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, hh);
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < w; x++) {
      const l = h[y * w + ((x - 1 + w) % w)], r = h[y * w + ((x + 1) % w)];
      const u = h[Math.max(0, y - 1) * w + x], d = h[Math.min(hh - 1, y + 1) * w + x];
      let nx = (l - r) * strength, ny = (u - d) * strength, nz = 1;
      const len = Math.hypot(nx, ny, nz);
      const i = (y * w + x) * 4;
      img.data[i] = ((nx / len) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((ny / len) * 0.5 + 0.5) * 255;
      img.data[i + 2] = ((nz / len) * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

export function hex(c) {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// おもち。打ち粉の粒、わずかなムラ、表面の細かい凹凸。
// ムラの元になる雑音は全部の種類で一度だけ作り、種類ごとに横へずらして使う (作る手間を減らすため)。
const MW = 512, MH = 256;
let mochiNoise = null;
function noiseField() {
  if (mochiNoise) return mochiNoise;
  const m = new Float32Array(MW * MH), fine = new Float32Array(MW * MH);
  for (let y = 0; y < MH; y++) {
    for (let x = 0; x < MW; x++) {
      const u = x / MW, v = y / MH;
      m[y * MW + x] = fbm(u, v, 6, 4, 3);
      fine[y * MW + x] = fbm(u, v, 64, 2, 43);
    }
  }
  mochiNoise = { m, fine };
  return mochiNoise;
}

const MOCHI_BASE = {
  shiro: '#f7f2e7', kaku: '#f6f1e4', dekai: '#f8f3e8', chibi: '#fbf6ec', yomogi: '#6d8c45', sakura: '#f4bfca',
  beni: '#e4566a', mame: '#f4efe3', kin: '#ffcc55', kinako: '#d6ad62', anko: '#f7f2e7', zunda: '#f7f2e7',
  natto: '#f7f2e7', koge: '#f1e3c6',
};
const SHIFT = { shiro: 0, kaku: 61, dekai: 133, chibi: 201, yomogi: 37, sakura: 89, beni: 157, mame: 223, kin: 17, kinako: 271, anko: 311, zunda: 347, natto: 389, koge: 431 };

// yaki は焼き餅の焼き色 (1 から 3)。黒くこがさず、きつね色の濃さで分ける

// 回した形の貼り絵は、u がまわり、v が下の極 (0) から上の極 (1) まで。上の極のまわりは細い行に
// 横長の絵がつぶれて集まり、放射状のすじに見える。そこで上の面の模様は、上から見た円の絵 (disc) に
// 描いてから、貼り絵の各点が上から見てどこに来るかを求めて写す。
// rho[v の行] はその行の上から見た半径 (いちばん外が 1)。
function rhoRows(H, N = 30) {
  const prof = mochiProf(1, 1, N);
  const out = new Float32Array(H);
  for (let y = 0; y < H; y++) {
    const j = (1 - (y + 0.5) / H) * N;
    const a = Math.floor(j), b = Math.min(N, a + 1), t = j - a;
    out[y] = prof[a][0] + (prof[b][0] - prof[a][0]) * t;
  }
  return out;
}
// 円の絵 dd (D×D の RGBA) の、向き u (0..1)、半径 rho での色
function discAt(dd, D, u, rho) {
  const a = 2 * Math.PI * u;
  const x = Math.min(D - 1, Math.max(0, Math.round((D / 2) * (1 + rho * Math.cos(a)))));
  const y = Math.min(D - 1, Math.max(0, Math.round((D / 2) * (1 + rho * Math.sin(a)))));
  return (y * D + x) * 4;
}

// 焼きもちの上の面: 焼き色のむら、網の跡、ふくらんで皮が割れた白いところ
function kogeDisc(toast, D = 256) {
  const c = canvas(D, D), g = c.getContext('2d');
  const img = g.createImageData(D, D);
  const [tr, tg, tb] = [201, 134, 54];
  for (let y = 0; y < D; y++) for (let x = 0; x < D; x++) {
    const dx = x / D - 0.5, dy = y / D - 0.5;
    const rho = Math.hypot(dx, dy) * 2;
    const n = fbm(x / D, y / D, 5, 4, 91);
    const a = Math.max(0, Math.min(1, toast * 0.4 * (0.3 + 0.7 * Math.max(0, 1 - rho) ** 0.5) * (0.4 + 1.2 * n)));
    const i = (y * D + x) * 4;
    img.data[i] = tr; img.data[i + 1] = tg; img.data[i + 2] = tb; img.data[i + 3] = a * 255;
  }
  g.putImageData(img, 0, 0);
  // 網の跡: 平行な茶のすじ。重ねて引いてぼかす
  g.save();
  g.translate(D / 2, D / 2);
  g.rotate(0.35);
  for (let k = -2; k <= 2; k++) {
    const x = (k * D) / 6;
    for (let w = 10; w >= 3; w -= 3.5) {
      g.strokeStyle = `rgba(120,64,22,${(0.05 + toast * 0.04)})`;
      g.lineWidth = w;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x, -D * 0.36);
      g.lineTo(x, D * 0.36);
      g.stroke();
    }
  }
  g.restore();
  // ふくらんで割れたところ
  for (let i = 0; i < Math.min(2, toast); i++) {
    const a = rng.next() * Math.PI * 2, rr = 0.05 + rng.next() * 0.2;
    const x = D * (0.5 + rr * Math.cos(a)), y = D * (0.5 + rr * Math.sin(a));
    const r = D * (0.05 + toast * 0.025 + rng.next() * 0.04);
    const gg = g.createRadialGradient(x, y, 1, x, y, r);
    gg.addColorStop(0, 'rgba(255,250,236,0.95)');
    gg.addColorStop(0.7, 'rgba(255,246,226,0.8)');
    gg.addColorStop(0.86, 'rgba(176,104,40,0.45)');
    gg.addColorStop(1, 'rgba(176,104,40,0)');
    g.fillStyle = gg;
    g.beginPath();
    g.ellipse(x, y, r * 1.3, r * 0.8, rng.next() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  return g.getImageData(0, 0, D, D).data;
}

export function mochiTextures(kind, yaki = 0) {
  const W = MW, H = MH;
  const { m: NM, fine: NF } = noiseField();
  const col = canvas(W, H), rough = canvas(W, H);
  const cc = col.getContext('2d'), rc = rough.getContext('2d');
  const ci = cc.createImageData(W, H), ri = rc.createImageData(W, H);
  const height = new Float32Array(W * H);
  const [br, bg, bb] = hex(MOCHI_BASE[kind] || MOCHI_BASE.shiro);
  const sh = SHIFT[kind] || 0;
  const toast = kind === 'koge' ? Math.max(1, Math.min(3, yaki || 1)) : 0;
  const [tr, tg, tb] = hex('#c98636');
  const D = 256;
  const disc = toast ? kogeDisc(toast, D) : null;
  const rho = disc ? rhoRows(H) : null;
  for (let y = 0; y < H; y++) {
    const v = 1 - y / H; // 0 が底、1 がてっぺん
    const pole = Math.abs(v - 0.5) * 2;
    for (let x = 0; x < W; x++) {
      const j = y * W + ((x + sh) % W);
      const m = NM[j], fine = NF[j];
      const k = 0.94 + (m - 0.5) * 0.12 + (fine - 0.5) * 0.05;
      let r = br * k, g = bg * k, b = bb * k;
      if (kind === 'yomogi') {
        const f = NF[y * W + ((x * 3 + 97) % W)];
        const fiber = f > 0.62 ? (f - 0.62) * 2.2 : 0;
        r -= fiber * 60; g -= fiber * 55; b -= fiber * 40;
      }
      if (toast) {
        if (v < 0.5) {
          // 下の面も網に当たったぶん焼ける
          const t = Math.min(1, toast * 0.3 * (0.3 + 0.7 * pole ** 1.5) * (0.55 + 0.9 * m));
          r += (tr - r) * t; g += (tg - g) * t; b += (tb - b) * t;
        } else {
          const q = discAt(disc, D, x / W, rho[y]);
          const a = disc[q + 3] / 255;
          r += (disc[q] - r) * a; g += (disc[q + 1] - g) * a; b += (disc[q + 2] - b) * a;
        }
      }
      height[y * W + x] = fine * 0.6 + m * 0.4;
      const i = (y * W + x) * 4;
      ci.data[i] = Math.min(255, r); ci.data[i + 1] = Math.min(255, g); ci.data[i + 2] = Math.min(255, b); ci.data[i + 3] = 255;
      const ro = kind === 'kin' ? 0.22 + fine * 0.12 : 0.55 + (m - 0.5) * 0.2 + fine * 0.1;
      ri.data[i] = ri.data[i + 1] = ri.data[i + 2] = ro * 255; ri.data[i + 3] = 255;
    }
  }
  cc.putImageData(ci, 0, 0);
  rc.putImageData(ri, 0, 0);
  if (kind === 'kinako') {
    // きな粉の粒
    for (let i = 0; i < 2600; i++) {
      const x = rng.next() * W, y = rng.next() * H;
      cc.fillStyle = rng.next() < 0.5 ? `rgba(170,120,52,${0.3 + rng.next() * 0.4})` : `rgba(240,212,150,${0.3 + rng.next() * 0.5})`;
      cc.fillRect(x, y, 1 + rng.next() * 1.6, 1 + rng.next() * 1.6);
    }
  } else if (kind !== 'kin') {
    // 打ち粉 (片栗粉) の白い粒
    const n = kind === 'yomogi' ? 900 : toast ? 160 : 500;
    for (let i = 0; i < n; i++) {
      const x = rng.next() * W, y = rng.next() * H * 0.9;
      cc.fillStyle = `rgba(255,255,255,${0.25 + rng.next() * 0.5})`;
      cc.beginPath();
      cc.arc(x, y, 0.5 + rng.next() * 1.6, 0, Math.PI * 2);
      cc.fill();
      rc.fillStyle = 'rgba(240,240,240,0.9)';
      rc.fillRect(x - 1, y - 1, 2, 2);
    }
  }
  if (kind === 'mame') {
    // 黒豆。少しふくらんだ楕円。
    for (let i = 0; i < 46; i++) {
      const x = rng.next() * W, y = 20 + rng.next() * (H - 60);
      const rx = 7 + rng.next() * 4, ry = 5 + rng.next() * 3, a = rng.next() * Math.PI;
      const g = cc.createRadialGradient(x - 2, y - 2, 1, x, y, rx);
      g.addColorStop(0, '#5a4636');
      g.addColorStop(0.5, '#2b1f18');
      g.addColorStop(1, '#1a120e');
      cc.fillStyle = g;
      cc.beginPath();
      cc.ellipse(x, y, rx, ry, a, 0, Math.PI * 2);
      cc.fill();
      for (let yy = -12; yy <= 12; yy++) for (let xx = -12; xx <= 12; xx++) {
        const px = Math.round(x + xx), py = Math.round(y + yy);
        if (py < 0 || py >= H) continue;
        const d = (xx * xx) / (rx * rx) + (yy * yy) / (ry * ry);
        if (d < 1.6) height[py * W + ((px % W) + W) % W] += (1.6 - d) * 0.9;
      }
      rc.fillStyle = 'rgba(70,70,70,1)';
      rc.beginPath();
      rc.ellipse(x, y, rx * 0.8, ry * 0.8, a, 0, Math.PI * 2);
      rc.fill();
    }
  }
  const nrm = normalCanvas(height, W, H, kind === 'kin' ? 6 : 3.2);
  return {
    map: tex(col),
    roughnessMap: tex(rough, { srgb: false }),
    normalMap: tex(nrm, { srgb: false }),
  };
}

// おもちの上にのせるもの (あんこ、ずんだ、なっとう)。粒の凹凸と色。
// 上から見た円の絵に粒を描いてから、回した形の貼り絵に写す (上の極に粒が放射状に集まらない)。
export function toppingTextures(kind) {
  const W = 256, H = 128, D = 256;
  const pal = {
    anko: { base: '#4a1c22', bean: '#6b2a2e', hi: '#8a4048', n: 110, br: 9 },
    zunda: { base: '#86b543', bean: '#a5cf5c', hi: '#c8e38a', n: 140, br: 8 },
    natto: { base: '#7a4e1c', bean: '#a26a2a', hi: '#c89448', n: 0, br: 0 },
  }[kind];
  const dc = canvas(D, D), g = dc.getContext('2d');
  g.fillStyle = pal.base;
  g.fillRect(0, 0, D, D);
  const dh = new Float32Array(D * D);
  for (let y = 0; y < D; y++) for (let x = 0; x < D; x++) dh[y * D + x] = fbm(x / D, y / D, 8, 2, 71) * 0.5;
  for (let i = 0; i < pal.n; i++) {
    const a = rng.next() * Math.PI * 2, rr = Math.sqrt(rng.next()) * 0.47;
    const x = D * (0.5 + rr * Math.cos(a)), y = D * (0.5 + rr * Math.sin(a));
    const r = pal.br * (0.6 + rng.next() * 0.6);
    const gg = g.createRadialGradient(x - r * 0.3, y - r * 0.3, 1, x, y, r);
    gg.addColorStop(0, pal.hi);
    gg.addColorStop(0.6, pal.bean);
    gg.addColorStop(1, pal.base);
    g.fillStyle = gg;
    g.beginPath();
    g.ellipse(x, y, r, r * 0.75, rng.next() * 3, 0, Math.PI * 2);
    g.fill();
    for (let yy = -12; yy <= 12; yy++) for (let xx = -12; xx <= 12; xx++) {
      const px = Math.round(x + xx), py = Math.round(y + yy);
      if (px < 0 || py < 0 || px >= D || py >= D) continue;
      const d = (xx * xx + yy * yy) / (r * r);
      if (d < 1) dh[py * D + px] += (1 - d) * 0.8;
    }
  }
  const dd = g.getImageData(0, 0, D, D).data;
  const col = canvas(W, H), cc = col.getContext('2d');
  const img = cc.createImageData(W, H);
  const height = new Float32Array(W * H);
  const rho = rhoRows(H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const q = discAt(dd, D, x / W, rho[y]);
    const i = (y * W + x) * 4;
    img.data[i] = dd[q]; img.data[i + 1] = dd[q + 1]; img.data[i + 2] = dd[q + 2]; img.data[i + 3] = 255;
    height[y * W + x] = dh[q / 4];
  }
  cc.putImageData(img, 0, 0);
  return { map: tex(col), normalMap: tex(normalCanvas(height, W, H, 4), { srgb: false }) };
}

// 木目。hinoki は三方の白木、keyaki は臼の赤みのある木。
export function woodTextures(kind = 'hinoki', W = 512, H = 512) {
  const col = canvas(W, H), cc = col.getContext('2d');
  const img = cc.createImageData(W, H);
  const height = new Float32Array(W * H);
  const pal = kind === 'hinoki'
    ? { a: [236, 206, 160], b: [214, 176, 124], ring: 26 }
    : { a: [140, 86, 48], b: [92, 52, 28], ring: 14 };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x / W, v = y / H;
      const warp = fbm(u, v, 2, 3, 31) * 1.3;
      const g = Math.sin((u * pal.ring + warp) * Math.PI * 2) * 0.5 + 0.5;
      const fine = fbm(u, v, 128, 1, 37);
      const t = g ** 3 * 0.75 + fine * 0.25;
      const i = (y * W + x) * 4;
      for (let k = 0; k < 3; k++) img.data[i + k] = pal.a[k] + (pal.b[k] - pal.a[k]) * t;
      img.data[i + 3] = 255;
      height[y * W + x] = t;
    }
  }
  cc.putImageData(img, 0, 0);
  return { map: tex(col, { repeat: true }), normalMap: tex(normalCanvas(height, W, H, 1.5), { srgb: false, repeat: true }) };
}

export function tatamiTextures() {
  const W = 512, H = 512;
  const col = canvas(W, H), cc = col.getContext('2d');
  const img = cc.createImageData(W, H);
  const height = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const u = x / W, v = y / H;
      const row = (Math.sin(v * 220 * Math.PI) * 0.5 + 0.5) ** 0.6;
      const n = fbm(u, v, 16, 3, 51);
      const t = row * 0.6 + n * 0.4;
      const i = (y * W + x) * 4;
      img.data[i] = 168 + t * 40;
      img.data[i + 1] = 156 + t * 38;
      img.data[i + 2] = 96 + t * 26;
      img.data[i + 3] = 255;
      height[y * W + x] = row;
    }
  }
  cc.putImageData(img, 0, 0);
  return { map: tex(col, { repeat: true }), normalMap: tex(normalCanvas(height, W, H, 2), { srgb: false, repeat: true }) };
}

// 緋毛氈。細かい毛羽のある赤。
export function feltTextures() {
  const W = 256, H = 256;
  const col = canvas(W, H), cc = col.getContext('2d');
  const img = cc.createImageData(W, H);
  const height = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const n = fbm(x / W, y / H, 32, 3, 61), m = fbm(x / W, y / H, 4, 2, 67);
    const i = (y * W + x) * 4;
    img.data[i] = 170 + n * 40 + m * 20; img.data[i + 1] = 18 + n * 12; img.data[i + 2] = 28 + n * 12; img.data[i + 3] = 255;
    height[y * W + x] = n;
  }
  cc.putImageData(img, 0, 0);
  return { map: tex(col, { repeat: true }), normalMap: tex(normalCanvas(height, W, H, 2.5), { srgb: false, repeat: true }) };
}

// 金屏風。金箔の升目、霞、朱の日の出、下に青海波。
export function byobuTextures() {
  const W = 2048, H = 768;
  const col = canvas(W, H), cc = col.getContext('2d');
  const met = canvas(W, H), mc = met.getContext('2d');
  const rou = canvas(W, H), rc = rou.getContext('2d');
  const leaf = 96;
  for (let y = 0; y < H; y += leaf) for (let x = 0; x < W; x += leaf) {
    const v = rng.next();
    cc.fillStyle = `rgb(${226 + v * 22},${176 + v * 26},${74 + v * 30})`;
    cc.fillRect(x, y, leaf, leaf);
    cc.strokeStyle = 'rgba(150,100,30,0.35)';
    cc.lineWidth = 2;
    cc.strokeRect(x + 1, y + 1, leaf - 2, leaf - 2);
    const r = 0.18 + rng.next() * 0.16;
    rc.fillStyle = `rgb(${r * 255},${r * 255},${r * 255})`;
    rc.fillRect(x, y, leaf, leaf);
  }
  mc.fillStyle = '#fff';
  mc.fillRect(0, 0, W, H);
  const paint = (fn) => { fn(cc, false); fn(mc, true); fn(rc, true); };
  // 霞 (すやり霞)
  const clouds = [[180, 120, 700], [1100, 210, 820], [500, 470, 900], [1500, 560, 600]];
  paint((c, mask) => {
    for (const [x, y, w] of clouds) {
      c.fillStyle = mask ? (c === mc ? '#000' : '#bbb') : 'rgba(255,248,226,0.82)';
      c.beginPath();
      c.roundRect(x, y, w, 70, 35);
      c.roundRect(x + 80, y - 40, w * 0.6, 60, 30);
      c.fill();
    }
  });
  // 青海波 (ここでは紅白に寄せて紅と白で描く)
  paint((c, mask) => {
    const r = 60;
    for (let row = 0; row < 3; row++) {
      const y = H - 20 - row * r * 0.5;
      for (let x = -r + (row % 2) * r; x < W + r; x += r * 2) {
        for (let k = 4; k >= 1; k--) {
          if (mask) c.fillStyle = c === mc ? '#000' : '#999';
          else c.fillStyle = k % 2 ? '#b8141f' : '#fbf3e4';
          c.beginPath();
          c.arc(x, y, (r * k) / 4, Math.PI, 0);
          c.fill();
        }
      }
    }
  });
  return {
    map: tex(col),
    metalnessMap: tex(met, { srgb: false }),
    roughnessMap: tex(rou, { srgb: false }),
  };
}

// 四方紅の紙。和紙の繊維と、ふちの紅。
export function paperTexture() {
  const W = 512, H = 512;
  const c = canvas(W, H), cc = c.getContext('2d');
  cc.fillStyle = '#fbf8f1';
  cc.fillRect(0, 0, W, H);
  for (let i = 0; i < 1400; i++) {
    cc.strokeStyle = `rgba(200,190,170,${0.08 + rng.next() * 0.15})`;
    cc.lineWidth = 0.6;
    const x = rng.next() * W, y = rng.next() * H, a = rng.next() * Math.PI;
    cc.beginPath();
    cc.moveTo(x, y);
    cc.quadraticCurveTo(x + Math.cos(a) * 9 + rng.next() * 6, y + Math.sin(a) * 9, x + Math.cos(a) * 18, y + Math.sin(a) * 18);
    cc.stroke();
  }
  cc.strokeStyle = '#c8161d';
  cc.lineWidth = 34;
  cc.strokeRect(17, 17, W - 34, H - 34);
  return tex(c);
}

export function daidaiTextures() {
  const W = 256, H = 128;
  const col = canvas(W, H), cc = col.getContext('2d');
  const img = cc.createImageData(W, H);
  const height = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = fbm(x / W, y / H, 48, 2, 71);
    const m = fbm(x / W, y / H, 4, 2, 73);
    const i = (y * W + x) * 4;
    img.data[i] = 240 + m * 15; img.data[i + 1] = 120 + m * 40 - p * 20; img.data[i + 2] = 18 + p * 10; img.data[i + 3] = 255;
    height[y * W + x] = p;
  }
  cc.putImageData(img, 0, 0);
  return { map: tex(col), normalMap: tex(normalCanvas(height, W, H, 4), { srgb: false }) };
}

// 粒子用の丸いぼかし
export function softDot() {
  const c = canvas(64, 64), cc = c.getContext('2d');
  const g = cc.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.8)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  cc.fillStyle = g;
  cc.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// 梅の花びら
export function petalTexture() {
  const c = canvas(64, 64), cc = c.getContext('2d');
  cc.fillStyle = '#fff';
  cc.beginPath();
  cc.moveTo(32, 60);
  cc.bezierCurveTo(4, 40, 6, 8, 32, 6);
  cc.bezierCurveTo(58, 8, 60, 40, 32, 60);
  cc.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// 紅白幕。縦じまにひだの陰をつけ、上に金の帯を通す。
export function makuTexture() {
  const W = 1024, H = 512;
  const c = canvas(W, H);
  const ctx = c.getContext('2d');
  const n = 16;
  const sw = W / n;
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = i % 2 ? '#f4ece0' : '#b8101c';
    ctx.fillRect(i * sw, 0, sw + 1, H);
  }
  // ひだの陰
  for (let x = 0; x < W; x++) {
    const f = 0.5 + 0.5 * Math.sin((x / sw) * Math.PI * 2);
    ctx.fillStyle = `rgba(30,0,0,${0.28 * f})`;
    ctx.fillRect(x, 0, 1, H);
  }
  const band = ctx.createLinearGradient(0, 0, 0, 40);
  band.addColorStop(0, '#7a4f12');
  band.addColorStop(0.5, '#e7bf5a');
  band.addColorStop(1, '#7a4f12');
  ctx.fillStyle = band;
  ctx.fillRect(0, 0, W, 40);
  const t = tex(c, { repeat: true });
  return t;
}

// 道具のコインの面。紅白の地に金の縁、まん中に一文字。
export function itemTexture(ch, color) {
  const S = 256;
  const c = canvas(S, S), x = c.getContext('2d');
  const g = x.createRadialGradient(S * 0.4, S * 0.35, 10, S / 2, S / 2, S / 2);
  g.addColorStop(0, '#fff6dc');
  g.addColorStop(1, color);
  x.fillStyle = '#d6a23c';
  x.beginPath();
  x.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = g;
  x.beginPath();
  x.arc(S / 2, S / 2, S * 0.42, 0, Math.PI * 2);
  x.fill();
  x.strokeStyle = '#fff3c4';
  x.lineWidth = 6;
  x.beginPath();
  x.arc(S / 2, S / 2, S * 0.36, 0, Math.PI * 2);
  x.stroke();
  x.fillStyle = '#ffffff';
  x.font = `${S * 0.46}px "Dela Gothic One", sans-serif`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.lineWidth = 14;
  x.strokeStyle = 'rgba(90,10,10,0.9)';
  x.strokeText(ch, S / 2, S / 2 + 6);
  x.fillText(ch, S / 2, S / 2 + 6);
  return tex(c);
}
