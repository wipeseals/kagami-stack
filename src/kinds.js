// 積むものの種類。形の数字は models.js (画面の形) と stl.js (3D プリント用の書き出し) の両方で使う。
// r は横の半径 (次の段を受ける広さ)、h は高さ (上にのせたもの、あんこなどの分も含む)。
// pts は基本点、w は出やすさ、mass は揺れやすさ (重いほど上に載せたとき揺れる)。

// おもち。shape は上から見た形 (省くと丸、square は角餅)、top は上にのせたものの高さ。
export const MOCHI_TYPES = {
  shiro: { r: 1.0, h: 0.56, pts: 100, w: 30, mass: 1 },
  yomogi: { r: 0.95, h: 0.53, pts: 150, w: 10, mass: 1 },
  sakura: { r: 0.95, h: 0.53, pts: 180, w: 8, mass: 1 },
  beni: { r: 0.95, h: 0.53, pts: 200, w: 7, mass: 1 },
  mame: { r: 0.9, h: 0.5, pts: 220, w: 7, mass: 1 },
  kaku: { r: 0.92, h: 0.5, pts: 200, w: 8, mass: 1, shape: 'square' },
  koge: { r: 0.95, h: 0.55, pts: 160, w: 8, mass: 1, yaki: true },
  kinako: { r: 0.95, h: 0.53, pts: 220, w: 6, mass: 1 },
  anko: { r: 0.95, h: 0.68, pts: 260, w: 6, mass: 1.1, top: 0.15 },
  zunda: { r: 0.95, h: 0.67, pts: 260, w: 5, mass: 1.1, top: 0.14 },
  natto: { r: 0.95, h: 0.66, pts: 300, w: 4, mass: 1.1, top: 0.13 },
  dekai: { r: 1.25, h: 0.62, pts: 300, w: 7, mass: 1.8 },
  chibi: { r: 0.7, h: 0.42, pts: 400, w: 6, mass: 0.5 },
  kin: { r: 1.0, h: 0.56, pts: 1000, w: 0, mass: 1.2 },
};

// 大きさのばらつき。小さいほど狙いにくく、大きいほど見栄えがするので、どちらも点を上乗せする。
export const SIZES = [0.86, 1, 1.15];
export const SIZE_BONUS = [1.3, 1, 1.2];
// 焼き餅の焼き色 (1 から 3、濃いほど点が多い)
export const YAKI_BONUS = [1, 1, 1.25, 1.5];

// 取ると少しのあいだ効く力
export const EFFECTS = {
  haya: { ch: '速', color: '#e3172b', dur: 8 },
  shizume: { ch: '静', color: '#2f7a4a', dur: 10 },
  bai: { ch: '倍', color: '#d48a00', dur: 8 },
};

// おせちの具。取ると効き目があり、塔にも積める。横に広いものほど次をのせやすい。
export const ITEM_TYPES = {
  kani: { r: 1.25, h: 0.42, pts: 150, w: 3, mass: 1.2, eff: 'bai' },
  datemaki: { r: 0.85, h: 0.44, pts: 150, w: 3, mass: 1, eff: 'bai' },
  ebi: { r: 0.95, h: 0.4, pts: 150, w: 3, mass: 0.8, eff: 'haya' },
  renkon: { r: 0.85, h: 0.26, pts: 150, w: 3, mass: 0.7, eff: 'haya' },
  kamaboko: { r: 1.05, h: 0.5, pts: 150, w: 3, mass: 1, eff: 'shizume' },
  shiitake: { r: 0.85, h: 0.48, pts: 150, w: 3, mass: 0.8, eff: 'shizume' },
};

// 食べものではないお正月のおもちゃ。取ると減点で、塔には積まずにはじかれる。
export const TOY_TYPES = {
  kendama: { r: 0.6, h: 0.9, pen: 200, w: 1 },
  hagoita: { r: 0.6, h: 1.0, pen: 200, w: 1 },
  tako: { r: 0.75, h: 0.9, pen: 200, w: 1 },
};

// 塔に積めるもの (おもちとおせちの具) の形を名前から引く
export function pieceType(kind) {
  return MOCHI_TYPES[kind] || ITEM_TYPES[kind] || null;
}

// 塔の 1 段の大きさ。sz は大きさのばらつき (SIZES の値)。おせちの具は大きさを変えない。
export function pieceDims(kind, sz = 1) {
  const ty = pieceType(kind);
  if (!ty) return null;
  const s = ITEM_TYPES[kind] ? 1 : sz || 1;
  return { r: ty.r * s, h: ty.h * s, top: (ty.top || 0) * s, mass: (ty.mass || 1) * s * s };
}
