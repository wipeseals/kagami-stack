// 結果。点数の内訳、段位のはんこ、SNS 用の画像と文。
import * as THREE from 'three';
import { T, WORDS } from './text.js';
import { fmt } from './util.js';

export function rankOf(total) {
  let r = T.ranks[0][1];
  for (const [th, name] of T.ranks) if (total >= th) r = name;
  return r;
}

// 結果のひとこと。res は合計の結果、pr は餅つき、sr は積み上げの結果。
// 当てはまる候補を重みつきで集め、最後にくじで選ぶので、同じ結果でも毎回ちがうことがある。
export function pickWord(res, pr = {}, sr = {}, rankMul = 1, rand = Math.random) {
  const cand = [];
  const add = (list, w) => { for (const x of list || []) cand.push([x, w]); };
  let tier = 0;
  for (let i = 0; i < T.ranks.length; i++) if (res.total / rankMul >= T.ranks[i][0]) tier = i;
  add(WORDS.tier[tier], 2);
  const dan = res.dan || 0;
  if (dan >= 25) add(WORDS.tall, 3);
  else if (dan >= 15) add(WORDS.high, 2);
  else if (dan <= 3) add(WORDS.short, 3);
  // 点の伸び方: 最後の 4 分の 1 で積み上げの点の 4 割以上を取った、途中で大きく崩れた、どちらかに偏った
  if (sr.lateShare >= 0.4 && sr.score > 0) add(WORDS.late, 3);
  if ((res.lostDan || 0) >= 5) add(WORDS.crash, 3);
  if (res.pound > res.stack * 1.5) add(WORDS.poundTop, 2);
  else if (res.stack > res.pound * 2) add(WORDS.stackTop, 2);
  if ((pr.maxCombo || 0) >= 40) add(WORDS.combo, 3);
  if (pr.notes && (pr.perfect || 0) / pr.notes >= 0.7) add(WORDS.exact, 3);
  if ((pr.ouch || 0) >= 3) add(WORDS.ouch, 2);
  if (pr.neba === 3) add(WORDS.melt, 2);
  if ((sr.gold || 0) > 0) add(WORDS.gold, 3);
  if ((sr.toys || 0) >= 3) add(WORDS.toys, 2);
  // 積んだもの: いちばん多い種類 (3 個以上) と、おせちの具の数、種類の多さ
  const count = {};
  for (const k of sr.kinds || []) count[k] = (count[k] || 0) + 1;
  const top = Object.entries(count).filter(([k]) => k !== 'shiro').sort((a, b) => b[1] - a[1])[0];
  if (top && top[1] >= 3 && WORDS.kind[top[0]]) add(WORDS.kind[top[0]], 3);
  if ((sr.items || 0) >= 3) add(WORDS.osechi, 2);
  if (Object.keys(count).length >= 7) add(WORDS.many, 2);
  add(WORDS.luck, 1);
  let sum = 0;
  for (const [, w] of cand) sum += w;
  let r = rand() * sum;
  for (const [x, w] of cand) {
    r -= w;
    if (r < 0) return x;
  }
  return cand[cand.length - 1][0];
}

// 共有する文に入れるこのページの URL。GitHub Pages のサブパス (/リポジトリ名/) でも、そのページの場所から作る。
// 埋め込み表示 (別のページの中) のときは、外から開ける URL ではないので入れない。
export function gameUrl(loc = globalThis.location, framed = isFramed()) {
  if (!loc || framed || !/^https?:$/.test(loc.protocol)) return '';
  let path = loc.pathname || '/';
  const lastSeg = path.slice(path.lastIndexOf('/') + 1);
  if (/\.[a-z0-9]+$/i.test(lastSeg)) path = path.slice(0, path.length - lastSeg.length);
  else if (!path.endsWith('/')) path += '/';
  return loc.origin + path;
}

function isFramed() {
  try {
    return globalThis.top !== globalThis.self;
  } catch {
    return true;
  }
}

// 塔の写真。いつもの描画先を一時的に正方形にして撮る。
export function capturePhoto(world, stack, w = 960, h = 900) {
  const { renderer, composer, scene } = world;
  const pass = composer.passes[0];
  const size = renderer.getSize(new THREE.Vector2());
  const dpr = renderer.getPixelRatio();
  const cam = new THREE.PerspectiveCamera(34, w / h, 0.1, 120);
  const top = stack.topY() + (stack.crown ? 0.95 : 0);
  const cx = stack.baseX.x + stack.topLx() * 0.4;
  const spanH = top + 0.6;
  const dist = Math.max(7, (spanH / 2 + 0.6) / Math.tan((34 * Math.PI) / 360));
  const cy = spanH / 2;
  cam.position.set(cx + dist * 0.18, cy + dist * 0.16, dist);
  cam.lookAt(cx, cy, 0);
  const prevCam = pass.camera;
  pass.camera = cam;
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  composer.setPixelRatio(1);
  composer.setSize(w, h);
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  try {
    if (world.bloom.enabled) composer.render();
    else renderer.render(scene, cam);
    out.getContext('2d').drawImage(renderer.domElement, 0, 0, w, h);
  } finally {
    pass.camera = prevCam;
    renderer.setPixelRatio(dpr);
    renderer.setSize(size.x, size.y, false);
    composer.setPixelRatio(dpr);
    composer.setSize(size.x, size.y);
    world.resize();
  }
  return out;
}

function seigaiha(ctx, W, H, r, stroke) {
  ctx.save();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 3;
  for (let row = -1, y = 0; y < H + r * 2; row++, y = row * r * 0.5) {
    const off = row % 2 ? r : 0;
    for (let x = -r * 2 + off; x < W + r * 2; x += r * 2) {
      for (let k = 1; k >= 0.25; k -= 0.25) {
        ctx.beginPath();
        ctx.arc(x, y + r, r * k, Math.PI, 0);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// 縦書きのはんこ
function stamp(ctx, text, cx, cy, size) {
  const chars = [...text];
  const n = chars.length;
  const cols = n > 6 ? 2 : 1;
  const per = Math.ceil(n / cols);
  const cw = size * 0.92, ch = size * 0.95;
  const w = cols * cw + size * 0.5, h = per * ch + size * 0.5;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.12);
  ctx.globalAlpha = 0.95;
  ctx.fillStyle = '#d5121e';
  roundRect(ctx, -w / 2, -h / 2, w, h, size * 0.18);
  ctx.fill();
  ctx.strokeStyle = '#fff6e6';
  ctx.lineWidth = size * 0.08;
  roundRect(ctx, -w / 2 + size * 0.14, -h / 2 + size * 0.14, w - size * 0.28, h - size * 0.28, size * 0.1);
  ctx.stroke();
  ctx.fillStyle = '#fff6e6';
  ctx.font = `${size}px "Dela Gothic One", "Zen Maru Gothic", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < n; i++) {
    const col = Math.floor(i / per), row = i % per;
    // 右の列から読む
    const x = (cols - 1 - col - (cols - 1) / 2) * cw;
    const y = (row - (per - 1) / 2) * ch;
    const c = chars[i];
    ctx.save();
    ctx.translate(x, y);
    if (c === 'ー' || c === '〜') ctx.rotate(Math.PI / 2);
    ctx.fillText(c, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

function outlined(ctx, text, x, y, fill, stroke, lw) {
  ctx.lineJoin = 'round';
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lw;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

// SNS 向けの画像 (1080x1350、縦長の投稿でそのまま見える比率)
export async function drawCard(res, photo) {
  try {
    await Promise.all([
      document.fonts.load('80px "Dela Gothic One"'),
      document.fonts.load('900 40px "Zen Maru Gothic"'),
      document.fonts.load('700 40px "Zen Maru Gothic"'),
    ]);
  } catch {
    // 読めなくても代わりの字形で描く
  }
  const W = 1080, H = 1350;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#d8141f');
  bg.addColorStop(1, '#a50c16');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  seigaiha(ctx, W, H, 46, 'rgba(255,255,255,0.07)');

  // 金の枠
  ctx.strokeStyle = '#f1c453';
  ctx.lineWidth = 10;
  roundRect(ctx, 26, 26, W - 52, H - 52, 30);
  ctx.stroke();
  ctx.lineWidth = 3;
  roundRect(ctx, 44, 44, W - 88, H - 88, 22);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = '700 34px "Zen Maru Gothic", sans-serif';
  ctx.fillStyle = '#ffe9b0';
  ctx.fillText(res.mode ? `${T.year}・${res.mode}` : T.year, W / 2, 112);
  ctx.font = '76px "Dela Gothic One", sans-serif';
  outlined(ctx, T.title, W / 2, 200, '#fffaf0', '#6d0710', 14);

  // 写真
  const px = 90, py = 236, pw = W - 180, ph = 690;
  ctx.save();
  roundRect(ctx, px, py, pw, ph, 36);
  ctx.clip();
  ctx.fillStyle = '#2a0907';
  ctx.fillRect(px, py, pw, ph);
  if (photo) {
    const s = Math.max(pw / photo.width, ph / photo.height);
    const dw = photo.width * s, dh = photo.height * s;
    ctx.drawImage(photo, px + (pw - dw) / 2, py + (ph - dh) / 2, dw, dh);
  }
  ctx.restore();
  ctx.strokeStyle = '#fffaf0';
  ctx.lineWidth = 8;
  roundRect(ctx, px, py, pw, ph, 36);
  ctx.stroke();

  // 段数の札
  ctx.save();
  ctx.translate(px + 40, py + 40);
  ctx.fillStyle = '#fffaf0';
  roundRect(ctx, 0, 0, 230, 120, 26);
  ctx.fill();
  ctx.fillStyle = '#c3121f';
  ctx.textAlign = 'center';
  ctx.font = '84px "Dela Gothic One", sans-serif';
  ctx.fillText(String(res.dan), 92, 92);
  ctx.font = '900 46px "Zen Maru Gothic", sans-serif';
  ctx.fillText(T.dan, 182, 90);
  ctx.restore();

  stamp(ctx, res.rank, px + pw - 96, py + 150, 52);

  // 点数
  ctx.textAlign = 'center';
  ctx.font = '900 40px "Zen Maru Gothic", sans-serif';
  ctx.fillStyle = '#ffe9b0';
  ctx.fillText(T.total, W / 2, 1000);
  ctx.font = '150px "Dela Gothic One", sans-serif';
  const num = fmt(res.total);
  const nw = ctx.measureText(num).width;
  ctx.font = '900 56px "Zen Maru Gothic", sans-serif';
  const uw = ctx.measureText(T.pt).width;
  const x0 = W / 2 - (nw + uw + 12) / 2;
  ctx.textAlign = 'left';
  ctx.font = '150px "Dela Gothic One", sans-serif';
  const gold = ctx.createLinearGradient(0, 1020, 0, 1150);
  gold.addColorStop(0, '#fff3c4');
  gold.addColorStop(0.5, '#f6c445');
  gold.addColorStop(1, '#d8901e');
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#5c0610';
  ctx.lineWidth = 18;
  ctx.strokeText(num, x0, 1150);
  ctx.fillStyle = gold;
  ctx.fillText(num, x0, 1150);
  ctx.font = '900 56px "Zen Maru Gothic", sans-serif';
  outlined(ctx, T.pt, x0 + nw + 12, 1146, '#fffaf0', '#5c0610', 10);

  // 小さな内訳
  ctx.textAlign = 'center';
  ctx.font = '700 36px "Zen Maru Gothic", sans-serif';
  ctx.fillStyle = '#fffaf0';
  const line = `${T.neba} ${res.neba}　${T.statCombo} ${res.maxCombo}`;
  ctx.fillText(line, W / 2, 1222);
  ctx.font = '700 32px "Zen Maru Gothic", sans-serif';
  ctx.fillStyle = '#ffe9b0';
  ctx.fillText(T.tag, W / 2, 1282);
  return c;
}

export function shareText(res, url = gameUrl()) {
  return [T.shareText({ ...res, total: fmt(res.total) }), url, T.tag].filter(Boolean).join('\n');
}

export function intentLinks(res) {
  const text = shareText(res);
  return {
    x: `https://x.com/intent/post?text=${encodeURIComponent(text)}`,
    bsky: `https://bsky.app/intent/compose?text=${encodeURIComponent(text)}`,
  };
}
