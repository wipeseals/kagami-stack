// 積んだ鏡餅を 3D プリント用の STL (バイナリ) にする。three.js には頼らない。
//
// 形の決め方:
// - 三方は中の詰まった台にする。脚の箱、45° の斜面、折敷の板、ふちの 4 枚。
// - 段 (おもちとおせちの具) はゲームと同じ形の数字 (shapes.js) を使う。回した形の部品は、
//   下半分を一番太いところから下へたどって、斜面が寝てくるところ (45° より少し立った角度) から先だけを
//   円すいにする。円すいは下の段の中へ入り込み、外へ出たところも同じ角度なのでサポートなしで刷れる。
//   上から見て丸くない形 (角餅、かに、伊達巻、れんこん、かまぼこの板) は、半径を向きごとに縮めて作る。
//   縮めた向きは斜面が立つ向きなので、刷りやすさは丸のときより悪くならない。
// - 画面だけの飾りは刷る形に入れない: かにの足とはさみと目、えびの尾と頭 (中まで埋めた円盤にする)、
//   れんこんの穴、伊達巻の渦、納豆の豆。しいたけの軸とかさの裏は円すいになる。
// - 上の段は下の段に沈めて重ねる (ゲームと同じ沈み方)。一番下の段は折敷へ少し沈める。
// - 橙も同じく、下半分の寝てくるところから先を円すいにして、てっぺんの餅に沈める。
// - 部品ごとに閉じた立体を作り、重なりで一つの形になる。重なった立体はスライサーが一つにまとめる。
// 向きは Z が上、単位は mm。高さと横幅の大きいほうを size (既定 80 mm) に合わせる。
import { pieceType, pieceDims } from './kinds.js';
import { pieceParts, OUTLINES, loafHalfWidth } from './shapes.js';

const SINK = 0.9; // stack.js と同じ。上の段の高さのうち見えている割合
const SEG = 72; // まわりの分割数
const SANBO = { W: 3.4, legW: 2.64, legH: 1.25, tray: 0.1, rimH: 0.26, rimT: 0.07 };
const PLATE_SINK = 0.05; // 一番下の段を折敷へ沈める深さ
const DAIDAI = { r: 0.55, sy: 0.86, sink: 0.12 };
const MIN_WALL_MM = 1.2; // ふちの板はこれより薄くしない
// 下向きの斜面の立ち方 (水平 1 に対する高さ)。45° ちょうどだと刷る向きによっては垂れるので少し立てる。
// 三方の四隅は斜めに見ると √2 倍ゆるくなるので、そのぶん余計に立てる。
const CONE = 1.15;
const FLARE = 1.6;
const TIP_MM = 0.6; // 宙に出た尖りを落とすときの切り口の半径の上限
const APEX_MM = 1.0; // 斜めの円すいの先の下に要る支えの厚み

// 一番太いところから下へ並べた点 [半径, 高さ] を、斜面が CONE より寝るところで円すいに切り替える。
// 返すのは下の極 (円すいの先) から一番太いところまで、下から順に並べたもの。
function lowerHalf(down) {
  const out = [down[0]];
  for (let k = 1; k < down.length; k++) {
    const [x0, y0] = out[out.length - 1];
    const [x1, y1] = down[k];
    const dx = x0 - x1, dy = y0 - y1;
    if (dx <= 0 || dy / dx >= CONE) { out.push(down[k]); continue; }
    break;
  }
  const [xe, ye] = out[out.length - 1];
  out.push([0, ye - xe * CONE]);
  return out.reverse();
}

// 下の極から上の極までの輪郭を、刷れる形にする (一番太いところより下を lowerHalf で直す)
function printProfile(prof) {
  let eq = 0;
  for (let k = 1; k < prof.length; k++) if (prof[k][0] > prof[eq][0] + 1e-9) eq = k;
  const down = prof.slice(0, eq + 1).reverse().map((p) => [...p]);
  const up = prof.slice(eq + 1).map((p) => [...p]);
  up[up.length - 1][0] = 0;
  return [...lowerHalf(down), ...up];
}

// 輪郭の点は [半径, 高さ] か [半径, 高さ, 軸のずれ]。ずれは輪の中心を横 (x) へずらす量で、
// 斜めの円すい (obliqueCone) で使う。
// 輪郭 prof の高さ y での半径 (輪郭の外なら -1)。
function radiusAt(prof, y) {
  if (y < prof[0][1] || y > prof[prof.length - 1][1]) return -1;
  for (let k = 0; k + 1 < prof.length; k++) {
    const [x0, y0] = prof[k], [x1, y1] = prof[k + 1];
    if (y >= y0 && y <= y1) return y1 > y0 ? x0 + ((x1 - x0) * (y - y0)) / (y1 - y0) : Math.max(x0, x1);
  }
  return -1;
}

// 高さ y での輪の中心のずれ
function shiftAt(prof, y) {
  for (let k = 0; k + 1 < prof.length; k++) {
    const [, y0, d0 = 0] = prof[k], [, y1, d1 = 0] = prof[k + 1];
    if (y >= y0 && y <= y1) return y1 > y0 ? d0 + ((d1 - d0) * (y - y0)) / (y1 - y0) : d1;
  }
  return 0;
}

// 円すいの先を横へ d ずらした斜めの円すいに直す。先の高さは、いちばん寝る側 (ずらした向きと逆) でも
// 斜面が CONE で立つように下げる。prof[1] が円すいの始まり (lowerHalf の形)。
function obliqueCone(prof, d) {
  const [xe, ye] = prof[1];
  return [[0, ye - CONE * (xe + Math.abs(d)), d], ...prof.slice(1)];
}

// 円すいの先が下の段や三方から外へ突き出ると、そこは宙に浮いた先端になって刷れない。
// そこで円すいを、切り口の円がまるごと下の部品の中に入るいちばん高いところで切って平らな底にする。
// inside(x, z, y, grow) は点が下の部品のどれかの中にあるか。grow は部品をふくらませて見る量
// (負なら内側に入っていることを求める)。
// 下の段の円すいと平行に並んでどこで切っても少しはみ出すときは、はみ出しが grow (ノズル 1 本ぶんほど)
// 以内に収まるところで切る。その幅の平らな張り出しは橋渡しで刷れる。
function cutInside(prof, cx, inside, grows, tipMax, f = () => 1, depth = 0) {
  const eq = prof.reduce((b, p, k) => (p[0] > prof[b][0] ? k : b), 0);
  const yTop = prof[eq][1];
  for (const grow of grows) {
    for (let y = yTop; y > prof[0][1]; y -= 0.004) {
      const rc = radiusAt(prof, y);
      if (rc < 0) continue;
      let ok = inside(cx, 0, y, grow);
      for (let a = 0; ok && a < 24; a++) {
        const t = (2 * Math.PI * a) / 24;
        ok = inside(cx + rc * f(t) * Math.cos(t), rc * f(t) * Math.sin(t), y, grow);
      }
      if (!ok) continue;
      let k = 0;
      while (k + 1 < prof.length && prof[k + 1][1] <= y) k++;
      return [[0, y], [rc, y], ...prof.slice(k + 1)];
    }
  }
  // どの高さでも切り口がはみ出す (大きい餅が小さい餅にずれて乗っている) ときは、円すいの斜面は
  // 自分で支えられるので残し、軸が下の部品から外へ抜けた先の尖りだけを、軸が部品に戻る高さで落とす。
  // 切り口の下にも支えが要るので、軸が支えに depth だけ入ったところで切る。
  for (let y = prof[0][1]; y < yTop; y += 0.004) {
    if (!inside(cx, 0, y, grows[0]) || !inside(cx, 0, y - depth, grows[0])) continue;
    if (y === prof[0][1]) return prof;
    const rc = radiusAt(prof, y);
    if (rc > tipMax) break; // 落とす尖りが大きいなら切らない (平らな張り出しのほうが悪い)
    let k = 0;
    while (k + 1 < prof.length && prof[k + 1][1] <= y) k++;
    return [[0, y], [rc, y], ...prof.slice(k + 1)];
  }
  // 円すいの先が宙に出るときは、先を下の部品の中へ横にずらした斜めの円すいにする。
  // どの向きの斜面も CONE より立つので、先が支えにのっていれば全体がサポートなしで刷れる。
  // 先は支えの中で、さらに depth だけ下にも支えがあるところに置く (支えの丸い頂の薄いところに
  // かすっただけだと、先の下が空になる)。
  for (let step = 1; step <= 80; step++) {
    for (const sg of [1, -1]) {
      const d = sg * step * 0.02;
      const ob = obliqueCone(prof, d);
      if (inside(cx + d, 0, ob[0][1], grows[0]) && inside(cx + d, 0, ob[0][1] - depth, grows[0])) return ob;
    }
  }
  return prof;
}

// 橙 (つぶした球) の輪郭。cy は中心の高さ。
function daidaiProfile(cy) {
  const { r, sy } = DAIDAI;
  const N = 32;
  const at = (th) => [r * Math.cos(th), cy + r * sy * Math.sin(th)];
  const down = [];
  for (let i = 0; i <= N; i++) down.push(at((-Math.PI / 2) * (i / N)));
  const up = [];
  for (let i = 1; i <= N / 2; i++) up.push(at((Math.PI / 2) * (i / (N / 2))));
  up[up.length - 1][0] = 0;
  return [...lowerHalf(down), ...up];
}

// 輪郭 [半径, 高さ] を下の極から上の極まで並べたものを回して閉じた立体にする。
// 両端の半径は 0 (極) にする。f は上から見た形 (向き a での半径の倍率)。
// 向き a の点はゲームの座標で (cx + R cos a, y, R sin a)。画面の形 (pieces.js) と同じ向き。
function lathe(profile, cx, f, out) {
  const n = profile.length;
  const fs = [];
  for (let j = 0; j <= SEG; j++) fs.push(f((2 * Math.PI * j) / SEG));
  const ring = (i, j) => {
    const a = (2 * Math.PI * j) / SEG;
    const [r, y, dx = 0] = profile[i];
    const R = r * fs[j];
    return [cx + dx + R * Math.cos(a), y, R * Math.sin(a)];
  };
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < SEG; j++) {
      const a = ring(i, j), b = ring(i, j + 1), c = ring(i + 1, j + 1), d = ring(i + 1, j);
      if (i === 0) out.push([a, d, c]);
      else if (i === n - 2) out.push([a, d, b]);
      else { out.push([a, d, b]); out.push([b, d, c]); }
    }
  }
}

// かまぼこの身。断面 (半だ円) を x の向きに押し出した閉じた立体
function loaf(p, cx, y0, out) {
  const N = 24;
  const sec = [];
  for (let i = 0; i <= N; i++) {
    const t = (Math.PI * i) / N; // 0 が +z の底の角、π が -z の底の角
    sec.push([p.W * Math.cos(t), y0 + p.h * Math.sin(t)]);
  }
  const x0 = cx - p.L, x1 = cx + p.L;
  const P = (x, [z, y]) => [x, y, z];
  // 側面 (まるい面と底)
  const ring = [...sec, sec[0]];
  for (let i = 0; i + 1 < ring.length; i++) {
    const a = P(x0, ring[i]), b = P(x0, ring[i + 1]), c = P(x1, ring[i + 1]), d = P(x1, ring[i]);
    out.push([a, c, b]);
    out.push([a, d, c]);
  }
  // 両端のふた (扇に分ける)
  const mid = [0, y0 + p.h * 0.4];
  for (let i = 0; i + 1 < ring.length; i++) {
    out.push([P(x0, mid), P(x0, ring[i]), P(x0, ring[i + 1])]);
    out.push([P(x1, mid), P(x1, ring[i + 1]), P(x1, ring[i])]);
  }
}

// 底面と天面が水平な四角い錐台 (箱を含む)。w0/w1 は下と上の幅、d0/d1 は奥行き。
function frustum(x, z, y0, y1, w0, d0, w1, d1, out) {
  const q = (y, w, d) => [[x - w / 2, y, z - d / 2], [x + w / 2, y, z - d / 2], [x + w / 2, y, z + d / 2], [x - w / 2, y, z + d / 2]];
  const lo = q(y0, w0, d0), hi = q(y1, w1, d1);
  const quad = (a, b, c, d) => { out.push([a, b, c]); out.push([a, c, d]); };
  quad(lo[0], lo[1], lo[2], lo[3]); // 底
  quad(hi[3], hi[2], hi[1], hi[0]); // 天
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    quad(lo[j], lo[i], hi[i], hi[j]);
  }
}

// tower は [{kind, lx, sz}] (下から)。crown は橙をのせるか。
// 返すのは部品ごとの三角形の配列 (ゲームの座標、Y が上) と、mm への倍率。
export function buildModel(tower, crown = true, size = 80) {
  const list = (tower || []).filter((m) => pieceType(m.kind));
  const S = SANBO;
  // 高さを先に出して、倍率を決める
  const plateTop = S.legH + S.tray;
  let y = plateTop - PLATE_SINK;
  const tiers = [];
  for (const m of list) {
    const d = pieceDims(m.kind, +m.sz || 1);
    const parts = pieceParts(m.kind, +m.sz || 1);
    // 横の広がり (飾りを除いた刷る形で)
    let hx = 0, hz = 0;
    for (const p of parts) {
      if (p.type === 'loaf') { hx = Math.max(hx, p.L); hz = Math.max(hz, p.W); continue; }
      const rm = Math.max(...p.prof.map((q) => q[0]));
      const f = OUTLINES[p.outline];
      for (let k = 0; k < 90; k++) {
        const a = (2 * Math.PI * k) / 90, R = rm * f(a);
        hx = Math.max(hx, Math.abs(R * Math.cos(a)));
        hz = Math.max(hz, Math.abs(R * Math.sin(a)));
      }
    }
    tiers.push({ r: d.r, h: d.h, y, lx: +m.lx || 0, parts, hx, hz });
    y += d.h * SINK;
  }
  const last = tiers[tiers.length - 1];
  let top = last ? last.y + last.h : plateTop + S.rimH;
  let dai = null;
  if (crown && last) {
    const cy = last.y + last.h - DAIDAI.sink + DAIDAI.r * DAIDAI.sy;
    dai = { x: last.lx, cy };
    top = Math.max(top, cy + DAIDAI.r * DAIDAI.sy);
  }
  top = Math.max(top, plateTop + S.rimH);
  let x0 = -S.W / 2, x1 = S.W / 2, depth = S.W;
  for (const m of tiers) { x0 = Math.min(x0, m.lx - m.hx); x1 = Math.max(x1, m.lx + m.hx); depth = Math.max(depth, 2 * m.hz); }
  const scale = size / Math.max(top, x1 - x0, depth);

  const shells = [];
  const add = (fn) => { const t = []; fn(t); shells.push(t); };
  // 三方: 脚の箱、45° の斜面で折敷の幅へ広げる、折敷の板、ふち
  const flare = ((S.W - S.legW) / 2) * FLARE;
  add((t) => frustum(0, 0, 0, S.legH - flare, S.legW, S.legW, S.legW, S.legW, t));
  add((t) => frustum(0, 0, S.legH - flare - 0.01, S.legH + 0.01, S.legW, S.legW, S.W, S.W, t));
  add((t) => frustum(0, 0, S.legH, plateTop, S.W, S.W, S.W, S.W, t));
  const rt = Math.max(S.rimT, MIN_WALL_MM / scale);
  const ry0 = plateTop - 0.02, ry1 = plateTop + S.rimH;
  add((t) => frustum(0, S.W / 2 - rt / 2, ry0, ry1, S.W, rt, S.W, rt, t));
  add((t) => frustum(0, -S.W / 2 + rt / 2, ry0, ry1, S.W, rt, S.W, rt, t));
  add((t) => frustum(S.W / 2 - rt / 2, 0, ry0, ry1, rt, S.W - 2 * rt + 0.02, rt, S.W - 2 * rt + 0.02, t));
  add((t) => frustum(-S.W / 2 + rt / 2, 0, ry0, ry1, rt, S.W - 2 * rt + 0.02, rt, S.W - 2 * rt + 0.02, t));
  // 餅。下から順に、円すいを下の部品の中で切る (造形台より下へも、横の宙へも先を出さない)
  const sanboHalf = (y) => (y <= S.legH - flare ? S.legW / 2 : y >= S.legH ? S.W / 2 : S.legW / 2 + (y - (S.legH - flare)) / FLARE);
  const placed = []; // 置いた部品。中にあるかを調べるのに使う
  const cuts = []; // 段ごとの切り口の高さ (切らなかった段は null)
  const M = 0.03; // ふつうは切り口を下の部品の表面からこれだけ内側に入れる
  const GROWS = [-M];
  const inside = (x, z, y, g) => {
    if (y > -g && y < plateTop + g && Math.abs(x) < sanboHalf(y) + g && Math.abs(z) < sanboHalf(y) + g) return true;
    for (const q of placed) {
      if (q.loaf) {
        const w = loafHalfWidth(q.loaf, y - q.y0);
        if (w >= 0 && Math.abs(x - q.cx) < q.loaf.L + g && Math.abs(z) < w + g) return true;
        continue;
      }
      const r = radiusAt(q.prof, y);
      if (r <= 0) continue;
      const c = q.cx + shiftAt(q.prof, y);
      if (Math.hypot(x - c, z) < r * q.f(Math.atan2(z, x - c)) + g) return true;
    }
    return false;
  };
  for (const m of tiers) {
    let cut = null;
    for (const p of m.parts) {
      const py0 = m.y + p.y0;
      if (p.type === 'loaf') {
        placed.push({ loaf: p, cx: m.lx, y0: py0 });
        add((t) => loaf(p, m.lx, py0, t));
        continue;
      }
      const f = OUTLINES[p.outline];
      const full = printProfile(p.prof).map(([r, py]) => [r, py0 + py]);
      const prof = cutInside(full, m.lx, inside, GROWS, TIP_MM / scale, f, APEX_MM / scale);
      if (p.base) cut = prof === full ? null : prof[0][1];
      placed.push({ prof, cx: m.lx, f });
      add((t) => lathe(prof, m.lx, f, t));
    }
    cuts.push(cut);
  }
  // 橙
  if (dai) {
    const prof = cutInside(daidaiProfile(dai.cy), dai.x, inside, GROWS, TIP_MM / scale, () => 1, APEX_MM / scale);
    add((t) => lathe(prof, dai.x, () => 1, t));
  }
  return { shells, scale, cuts, inside, height: top * scale, width: (x1 - x0) * scale };
}

// ゲームの座標 (Y が上) を mm の Z が上に直す。X 軸まわりに 90° 回すので向きは変わらない。
const toPrint = (p, s) => [p[0] * s, -p[2] * s, p[1] * s];

export function toSTL(model) {
  const tris = model.shells.flat();
  const buf = new ArrayBuffer(84 + tris.length * 50);
  const dv = new DataView(buf);
  const head = 'kagamimochi';
  for (let i = 0; i < head.length; i++) dv.setUint8(i, head.charCodeAt(i));
  dv.setUint32(80, tris.length, true);
  let o = 84;
  for (const t of tris) {
    const [a, b, c] = t.map((p) => toPrint(p, model.scale));
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    for (const x of [n[0] / l, n[1] / l, n[2] / l, ...a, ...b, ...c]) { dv.setFloat32(o, x, true); o += 4; }
    dv.setUint16(o, 0, true);
    o += 2;
  }
  return buf;
}
