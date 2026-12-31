// 塔に積むもの (おもちとおせちの具) の形。画面の形 (models.js) と 3D プリント用の書き出し (stl.js) の
// 両方がここの数字を使う。three.js には頼らない。
//
// 形は部品 (part) の集まりで表す。
// - lathe: 横から見た輪郭 prof ([半径, 高さ] を下の極から上の極まで) を縦の軸のまわりに回したもの。
//   outline は上から見た形で、向き a での半径の倍率 (いちばん外が 1)。丸なら常に 1。
//   y0 は部品の底の高さ (積んだ段の底から)。base が true の部品が段の土台で、3D プリントではこの部品の
//   下側を円すいにして下の段へ沈める。
// - loaf: かまぼこの身。断面 (半だ円) を x の向きにのばした形。L は長さの半分、W は幅の半分、h は高さ。
import { pieceDims, ITEM_TYPES, MOCHI_TYPES } from './kinds.js';

// 上から見た形。どれも向き a (ラジアン) で 0 から 1 を返す
const superellipse = (ax, az, p) => {
  const raw = (a) => 1 / ((Math.abs(Math.cos(a)) / ax) ** p + (Math.abs(Math.sin(a)) / az) ** p) ** (1 / p);
  let m = 0;
  for (let i = 0; i <= 90; i++) m = Math.max(m, raw((i * Math.PI) / 180));
  return (a) => raw(a) / m;
};
export const OUTLINES = {
  round: () => 1,
  square: superellipse(1, 1, 4),
  oval: superellipse(1, 0.78, 2),
  board: superellipse(1.08, 0.5, 8),
  ridge: (a) => 1 - 0.05 * (0.5 + 0.5 * Math.cos(12 * a)),
  scallop: (a) => 1 - 0.08 * (0.5 - 0.5 * Math.cos(9 * a)),
  // あんこなどをのせたときの、ふちのたれ
  splash: (a) => 1 - 0.07 * (0.5 + 0.5 * Math.sin(5 * a + 0.7)) - 0.04 * (0.5 + 0.5 * Math.sin(9 * a + 2.1)),
};

// おもちの輪郭。底は平たく、上はふっくら (下半分は指数 5、上半分は 2.3 の超楕円)
export function mochiProf(r, h, N = 30) {
  const pts = [];
  const yc = h * 0.24;
  for (let i = 0; i <= N; i++) {
    const th = -Math.PI / 2 + (Math.PI * i) / N;
    const c = Math.cos(th), s = Math.sin(th);
    const n = s < 0 ? 5 : 2.3;
    pts.push([r * Math.abs(c) ** (2 / n), yc + (s < 0 ? yc : h - yc) * Math.sign(s) * Math.abs(s) ** (2 / n)]);
  }
  pts[0][0] = 0;
  pts[N][0] = 0;
  return pts;
}

// 角の丸い円盤 (伊達巻やれんこんの輪切り)
export function slabProf(r, h, n = 6, N = 30) {
  const pts = [];
  for (let i = 0; i <= N; i++) {
    const th = -Math.PI / 2 + (Math.PI * i) / N;
    const c = Math.cos(th), s = Math.sin(th);
    pts.push([r * Math.abs(c) ** (2 / n), h / 2 + (h / 2) * Math.sign(s) * Math.abs(s) ** (2 / n)]);
  }
  pts[0][0] = 0;
  pts[N][0] = 0;
  return pts;
}

// しいたけ。短い軸の上に、裏がほぼ平らなかさ。
export function shiitakeProf(r, h) {
  const stemR = r * 0.3, capY = h * 0.34;
  const pts = [[0, 0], [stemR, 0], [stemR * 0.9, capY * 0.8], [r * 0.6, capY], [r, capY + h * 0.08]];
  const N = 16;
  for (let i = 1; i <= N; i++) {
    const th = (Math.PI / 2) * (i / N);
    pts.push([r * Math.cos(th), capY + h * 0.08 + (h - capY - h * 0.08) * Math.sin(th) ** 0.8]);
  }
  pts[pts.length - 1][0] = 0;
  return pts;
}

// 段の部品。kind は積めるものの名前、sz はおもちの大きさのばらつき。
export function pieceParts(kind, sz = 1) {
  const d = pieceDims(kind, sz);
  if (!d) return [];
  if (MOCHI_TYPES[kind]) {
    const ty = MOCHI_TYPES[kind];
    const hb = d.h - d.top;
    const parts = [{ type: 'lathe', prof: mochiProf(d.r, hb), outline: ty.shape === 'square' ? 'square' : 'round', y0: 0, base: true }];
    // あんこ・ずんだ・なっとうは、上に平たくのせる
    if (d.top > 0) {
      // 底はおもちの肩より少し下に沈め、ふちが浮かないようにする
      const y0 = hb * 0.8;
      parts.push({ type: 'lathe', prof: mochiProf(d.r * 0.72, d.h - y0), outline: 'splash', y0, topping: kind });
    }
    return parts;
  }
  const s = ITEM_TYPES[kind] ? 1 : sz;
  switch (kind) {
    case 'kani':
      // 甲羅。足とはさみは画面だけの飾り
      return [{ type: 'lathe', prof: mochiProf(1.05, d.h), outline: 'oval', y0: 0, base: true }];
    case 'ebi':
      // 丸まったえびの形を、中まで埋めた円盤として扱う
      return [{ type: 'lathe', prof: mochiProf(d.r * 0.92, d.h), outline: 'round', y0: 0, base: true }];
    case 'kamaboko':
      return [
        { type: 'lathe', prof: slabProf(1.18, 0.09, 10), outline: 'board', y0: 0, base: true },
        { type: 'loaf', L: 0.95, W: 0.42, h: d.h - 0.08, y0: 0.08 },
      ];
    case 'datemaki':
      return [{ type: 'lathe', prof: slabProf(d.r, d.h, 6), outline: 'ridge', y0: 0, base: true }];
    case 'renkon':
      return [{ type: 'lathe', prof: slabProf(d.r, d.h, 5), outline: 'scallop', y0: 0, base: true }];
    case 'shiitake':
      return [{ type: 'lathe', prof: shiitakeProf(d.r * s, d.h), outline: 'round', y0: 0, base: true }];
    default:
      return [{ type: 'lathe', prof: mochiProf(d.r, d.h), outline: 'round', y0: 0, base: true }];
  }
}

// かまぼこの身の断面の半幅 (高さ y、身の底から)
export function loafHalfWidth(p, y) {
  if (y < 0 || y > p.h) return -1;
  return p.W * Math.sqrt(Math.max(0, 1 - (y / p.h) ** 2));
}
