// 塔に積むもの (おもちとおせちの具) と、落ちてくる減点のおもちゃの見た目。
// 段の形の数字は shapes.js と同じものを使い、3D プリント用の書き出しと形がずれないようにする。
import * as THREE from 'three';
import * as TX from './textures.js';
import { pieceParts, OUTLINES } from './shapes.js';
import { MOCHI_TYPES, ITEM_TYPES, TOY_TYPES, pieceDims } from './kinds.js';

// ---- 形 ----

// 輪郭を回し、上から見た形 (outline) に合わせて横にのばす。継ぎ目の法線はそろえる。
const latheCache = new Map();
function latheGeometry(prof, outline = 'round', seg = 72) {
  const key = `${outline}:${prof.map((p) => p[0].toFixed(4) + ',' + p[1].toFixed(4)).join(';')}`;
  if (latheCache.has(key)) return latheCache.get(key);
  const pts = prof.map(([r, y]) => new THREE.Vector2(Math.max(1e-4, r), y));
  const g = new THREE.LatheGeometry(pts, seg);
  if (outline !== 'round') {
    const f = OUTLINES[outline];
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      const s = f(Math.atan2(z, x));
      p.setX(i, x * s);
      p.setZ(i, z * s);
    }
    g.computeVertexNormals();
    const n = g.attributes.normal, np = pts.length;
    for (let j = 0; j < np; j++) {
      const a = j, b = seg * np + j;
      const v = new THREE.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
      n.setXYZ(a, v.x, v.y, v.z);
      n.setXYZ(b, v.x, v.y, v.z);
    }
  }
  latheCache.set(key, g);
  return g;
}

// かまぼこの身。半だ円の断面を x の向きに押し出す
function loafGeometry(L, W, h) {
  const s = new THREE.Shape();
  const N = 24;
  s.moveTo(-W, 0);
  for (let i = 1; i <= N; i++) {
    const a = Math.PI - (Math.PI * i) / N;
    s.lineTo(W * Math.cos(a), h * Math.sin(a));
  }
  s.lineTo(-W, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 2 * L, bevelEnabled: false, curveSegments: 4 });
  g.translate(0, 0, -L);
  g.rotateY(Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

// ---- 材質 ----

const matCache = new Map();
const cached = (k, make) => {
  if (!matCache.has(k)) matCache.set(k, make());
  return matCache.get(k);
};

// 白いおもちは同じ模様を使い回す
const TEX_OF = { dekai: 'shiro', chibi: 'shiro', kaku: 'shiro', anko: 'shiro', zunda: 'shiro', natto: 'shiro' };

export function mochiMaterial(kind, yaki = 0) {
  const tk = TEX_OF[kind] || kind;
  const y = tk === 'koge' ? Math.max(1, Math.min(3, yaki || 1)) : 0;
  return cached(`mochi:${tk}:${y}`, () => {
    const t = TX.mochiTextures(tk, y);
    let m;
    if (tk === 'kin') {
      m = new THREE.MeshPhysicalMaterial({
        map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap,
        metalness: 1, roughness: 1, clearcoat: 0.6, clearcoatRoughness: 0.15,
        emissive: new THREE.Color('#ffb020'), emissiveIntensity: 0.12,
      });
      m.normalScale.set(0.5, 0.5);
    } else if (tk === 'koge') {
      m = new THREE.MeshPhysicalMaterial({
        map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, roughness: 1,
        sheen: 0.4, sheenColor: new THREE.Color('#ffe2b0'), clearcoat: 0.12, clearcoatRoughness: 0.5,
      });
      m.normalScale.set(0.7, 0.7);
    } else {
      m = new THREE.MeshPhysicalMaterial({
        map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, roughness: 1,
        sheen: tk === 'kinako' ? 0.3 : 0.7, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.7,
        clearcoat: 0.08, clearcoatRoughness: 0.6,
      });
      m.normalScale.set(0.45, 0.45);
    }
    return m;
  });
}

function toppingMaterial(kind) {
  return cached(`top:${kind}`, () => {
    const t = TX.toppingTextures(kind);
    const m = new THREE.MeshPhysicalMaterial({
      map: t.map, normalMap: t.normalMap,
      roughness: kind === 'zunda' ? 0.55 : 0.32, clearcoat: kind === 'zunda' ? 0.2 : 0.7, clearcoatRoughness: 0.25,
    });
    m.normalScale.set(0.9, 0.9);
    return m;
  });
}

function plain(key, color, o = {}) {
  return cached(key, () => new THREE.MeshPhysicalMaterial({ color, roughness: 0.5, ...o }));
}

function canvasMat(key, w, h, draw, o = {}) {
  return cached(key, () => {
    const c = TX.canvas(w, h);
    draw(c.getContext('2d'), w, h);
    return new THREE.MeshPhysicalMaterial({ map: TX.tex(c), roughness: 0.5, ...o });
  });
}

// かにの甲羅。赤いつぶつぶと、ふちの白っぽい色
function kaniMat() {
  return canvasMat('kani', 256, 128, (x, W, H) => {
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#d8341f');
    g.addColorStop(0.55, '#e8502c');
    g.addColorStop(0.75, '#f3c9a8');
    g.addColorStop(1, '#f6e2cc');
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);
    for (let i = 0; i < 260; i++) {
      const px = Math.random() * W, py = Math.random() * H * 0.6;
      x.fillStyle = `rgba(${150 + Math.random() * 60},${20 + Math.random() * 30},20,0.6)`;
      x.beginPath();
      x.arc(px, py, 1 + Math.random() * 3, 0, Math.PI * 2);
      x.fill();
    }
  }, { roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.3 });
}

// えびの殻。節ごとに赤と白の帯
function ebiMat() {
  return canvasMat('ebi', 256, 64, (x, W, H) => {
    for (let i = 0; i < 10; i++) {
      const g = x.createLinearGradient((i * W) / 10, 0, ((i + 1) * W) / 10, 0);
      g.addColorStop(0, '#f7ece0');
      g.addColorStop(0.25, '#f06a3c');
      g.addColorStop(0.8, '#d8321e');
      g.addColorStop(1, '#f2a07a');
      x.fillStyle = g;
      x.fillRect((i * W) / 10, 0, W / 10 + 1, H);
    }
  }, { roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.2 });
}

// 伊達巻の上の渦
function datemakiTopMat() {
  return canvasMat('datemakiTop', 256, 256, (x, W) => {
    const c = W / 2;
    x.fillStyle = '#f5d27a';
    x.fillRect(0, 0, W, W);
    x.strokeStyle = '#b8792a';
    x.lineWidth = 7;
    x.beginPath();
    for (let a = 0; a < Math.PI * 9; a += 0.05) {
      const r = (a / (Math.PI * 9)) * c * 0.95;
      const px = c + Math.cos(a) * r, py = c + Math.sin(a) * r;
      if (a === 0) x.moveTo(px, py);
      else x.lineTo(px, py);
    }
    x.stroke();
  }, { roughness: 0.55 });
}

// れんこんの切り口。真ん中とまわりに穴
function renkonTopMat() {
  return canvasMat('renkonTop', 256, 256, (x, W) => {
    const c = W / 2;
    x.fillStyle = '#f4ead4';
    x.fillRect(0, 0, W, W);
    const hole = (hx, hy, r) => {
      const g = x.createRadialGradient(hx, hy, r * 0.2, hx, hy, r);
      g.addColorStop(0, '#4a3f33');
      g.addColorStop(0.8, '#6e604e');
      g.addColorStop(1, '#d9ccb0');
      x.fillStyle = g;
      x.beginPath();
      x.arc(hx, hy, r, 0, Math.PI * 2);
      x.fill();
    };
    hole(c, c, W * 0.07);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      hole(c + Math.cos(a) * W * 0.27, c + Math.sin(a) * W * 0.27, W * (0.075 + (i % 2) * 0.015));
    }
  }, { roughness: 0.6 });
}

// しいたけ。茶色いかさに、上から見て星の形の切り込み。下の軸と裏は白っぽい
function shiitakeMat() {
  return canvasMat('shiitake', 256, 128, (x, W, H) => {
    x.fillStyle = '#6b4024';
    x.fillRect(0, 0, W, H);
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(60,32,16,0.5)');
    g.addColorStop(0.7, 'rgba(120,80,48,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);
    for (let i = 0; i < 300; i++) {
      x.fillStyle = `rgba(${170 + Math.random() * 50},${130 + Math.random() * 40},90,0.35)`;
      x.fillRect(Math.random() * W, Math.random() * H * 0.75, 2, 2);
    }
    // 軸とかさの裏 (下から 2 割ほど)
    x.fillStyle = '#e9dcc2';
    x.fillRect(0, H * 0.79, W, H * 0.21);
    // 飾り切り
    x.fillStyle = '#f3e7cf';
    for (let k = 0; k < 6; k++) x.fillRect((k * W) / 6 - 4, 0, 8, H * 0.2);
  }, { roughness: 0.6, clearcoat: 0.2 });
}

// ---- 段 ----

// 塔に積むもの 1 個。底を原点にして、つぶす・のばす動きは親の scale で表す。
// sz は大きさのばらつき、yaki は焼き餅の焼き色。
export function makePiece(kind, { sz = 1, yaki = 0 } = {}) {
  const d = pieceDims(kind, sz);
  const g = new THREE.Group();
  const add = (geo, mat, cb) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (cb) cb(mesh);
    g.add(mesh);
    return mesh;
  };
  const parts = pieceParts(kind, sz);
  let main = null;
  if (MOCHI_TYPES[kind]) {
    for (const p of parts) {
      const mat = p.topping ? toppingMaterial(p.topping) : mochiMaterial(kind, yaki);
      const mesh = add(latheGeometry(p.prof, p.outline), mat, (m) => (m.position.y = p.y0));
      if (!main) main = mesh;
    }
    if (kind === 'natto') nattoBeans(g, d);
  } else {
    main = makeItemBody(kind, parts, add, d);
  }
  g.userData = { kind, r: d.r, h: d.h, mesh: main, sz, yaki };
  return g;
}

function nattoBeans(g, d) {
  const geo = new THREE.SphereGeometry(0.075, 12, 8);
  geo.scale(1, 0.75, 1.25);
  const mat = plain('nattoBean', '#9a6426', { roughness: 0.22, clearcoat: 0.9, clearcoatRoughness: 0.15 });
  const n = 14;
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996, rr = Math.sqrt((i + 0.5) / n) * d.r * 0.5;
    const b = new THREE.Mesh(geo, mat);
    b.position.set(Math.cos(a) * rr, d.h - 0.035 - (rr / d.r) * 0.05, Math.sin(a) * rr);
    b.rotation.set(Math.random(), Math.random() * 6, Math.random());
    g.add(b);
  }
}

function makeItemBody(kind, parts, add, d) {
  switch (kind) {
    case 'kani': {
      const p = parts[0];
      const shell = add(latheGeometry(p.prof, p.outline), kaniMat());
      const leg = plain('kaniLeg', '#d63b22', { roughness: 0.35, clearcoat: 0.5 });
      const legGeo = new THREE.CylinderGeometry(0.045, 0.06, 0.62, 8);
      for (const s of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const z = -0.45 + i * 0.27;
          add(legGeo, leg, (m) => {
            m.position.set(s * 0.98, 0.16, z);
            m.rotation.set(0, 0, s * 1.05);
          });
        }
        // はさみ
        add(new THREE.SphereGeometry(0.2, 16, 10), leg, (m) => {
          m.scale.set(0.8, 0.6, 1.3);
          m.position.set(s * 0.42, 0.18, 0.95);
        });
        // 目
        add(new THREE.SphereGeometry(0.05, 10, 8), plain('kaniEye', '#1a0d08', { roughness: 0.2 }), (m) => m.position.set(s * 0.18, d.h * 0.9, 0.72));
      }
      return shell;
    }
    case 'ebi': {
      const tube = d.h / 2;
      const body = add(new THREE.TorusGeometry(0.52, tube, 14, 44, Math.PI * 1.55), ebiMat(), (m) => {
        m.rotation.x = Math.PI / 2;
        m.position.y = tube;
      });
      const red = plain('ebiTail', '#e04a2a', { roughness: 0.35, clearcoat: 0.5 });
      // 尾 (輪の終わり) と頭 (始まり)
      const endA = Math.PI * 1.55;
      add(new THREE.ConeGeometry(0.2, 0.36, 3), red, (m) => {
        m.position.set(Math.cos(endA) * 0.52, tube, Math.sin(endA) * 0.52);
        m.scale.set(1.4, 0.4, 1);
        m.rotation.set(0, -endA, Math.PI / 2);
      });
      add(new THREE.SphereGeometry(tube * 1.15, 16, 12), red, (m) => m.position.set(0.52, tube, 0));
      return body;
    }
    case 'kamaboko': {
      const [board, loaf] = parts;
      const wood = cached('kamabokoBoard', () => {
        const t = TX.woodTextures('hinoki', 256, 256);
        return new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, roughness: 0.62 });
      });
      add(latheGeometry(board.prof, board.outline), wood);
      // 外の皮は紅、切り口は白
      const pink = plain('kamabokoPink', '#ec6f86', { roughness: 0.4, clearcoat: 0.3, sheen: 0.4 });
      const white = plain('kamabokoWhite', '#fbf6ee', { roughness: 0.5, sheen: 0.6 });
      const skin = add(loafGeometry(loaf.L, loaf.W, loaf.h), pink, (m) => (m.position.y = loaf.y0));
      add(loafGeometry(loaf.L + 0.006, loaf.W - 0.05, loaf.h - 0.05), white, (m) => (m.position.y = loaf.y0));
      return skin;
    }
    case 'datemaki': {
      const p = parts[0];
      const side = plain('datemakiSide', '#e2a84a', { roughness: 0.55, sheen: 0.3 });
      const body = add(latheGeometry(p.prof, p.outline), side);
      add(new THREE.CircleGeometry(d.r * 0.88, 48), datemakiTopMat(), (m) => {
        m.rotation.x = -Math.PI / 2;
        m.position.y = d.h + 0.003;
      });
      return body;
    }
    case 'renkon': {
      const p = parts[0];
      const skin = plain('renkonSkin', '#d9c39a', { roughness: 0.65 });
      const body = add(latheGeometry(p.prof, p.outline), skin);
      add(new THREE.CircleGeometry(d.r * 0.86, 48), renkonTopMat(), (m) => {
        m.rotation.x = -Math.PI / 2;
        m.position.y = d.h + 0.003;
      });
      return body;
    }
    case 'shiitake': {
      const p = parts[0];
      return add(latheGeometry(p.prof, p.outline), shiitakeMat());
    }
    default:
      return add(latheGeometry(parts[0].prof, parts[0].outline), mochiMaterial('shiro'));
  }
}

// ---- 減点のおもちゃ ----

function hagoitaFaceMat() {
  return canvasMat('hagoitaFace', 128, 160, (x, W, H) => {
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#c8102e');
    g.addColorStop(1, '#7a0a1c');
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);
    // 金の雲と、白い丸
    x.strokeStyle = '#f2c14e';
    x.lineWidth = 6;
    for (let i = 0; i < 4; i++) {
      x.beginPath();
      x.arc(20 + i * 30, H * 0.78, 16, Math.PI, 0);
      x.stroke();
    }
    x.fillStyle = '#fff6e8';
    x.beginPath();
    x.arc(W / 2, H * 0.36, W * 0.24, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = '#f2c14e';
    x.beginPath();
    x.arc(W / 2, H * 0.36, W * 0.12, 0, Math.PI * 2);
    x.fill();
  }, { roughness: 0.3, clearcoat: 0.7, side: THREE.DoubleSide });
}

function takoMat() {
  return canvasMat('tako', 128, 160, (x, W, H) => {
    x.fillStyle = '#fbf4e6';
    x.fillRect(0, 0, W, H);
    x.fillStyle = '#d7192f';
    x.beginPath();
    x.arc(W / 2, H * 0.45, W * 0.3, 0, Math.PI * 2);
    x.fill();
    x.strokeStyle = '#1b1b1b';
    x.lineWidth = 5;
    x.strokeRect(3, 3, W - 6, H - 6);
    x.beginPath();
    x.moveTo(3, 3);
    x.lineTo(W - 3, H - 3);
    x.moveTo(W - 3, 3);
    x.lineTo(3, H - 3);
    x.globalAlpha = 0.25;
    x.stroke();
  }, { roughness: 0.8, side: THREE.DoubleSide });
}

// 落ちてくるおもちゃ 1 個。正面 (+z) を向き、底を原点にする。
export function makeToy(kind) {
  const ty = TOY_TYPES[kind];
  const g = new THREE.Group();
  const add = (geo, mat, cb) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    if (cb) cb(m);
    g.add(m);
    return m;
  };
  const wood = plain('toyWood', '#d9b27c', { roughness: 0.5, clearcoat: 0.3 });
  if (kind === 'kendama') {
    add(new THREE.CylinderGeometry(0.06, 0.07, 0.42, 12), wood, (m) => (m.position.y = 0.21));
    add(new THREE.CylinderGeometry(0.12, 0.1, 0.5, 16), wood, (m) => {
      m.rotation.z = Math.PI / 2;
      m.position.y = 0.42;
    });
    add(new THREE.CylinderGeometry(0.02, 0.05, 0.16, 10), wood, (m) => (m.position.y = 0.52));
    add(new THREE.SphereGeometry(0.26, 28, 20), plain('kendamaBall', '#d0142c', { roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08 }), (m) => (m.position.y = 0.64));
  } else if (kind === 'hagoita') {
    add(new THREE.BoxGeometry(0.62, 0.7, 0.05), wood, (m) => (m.position.y = 0.6));
    add(new THREE.PlaneGeometry(0.58, 0.66), hagoitaFaceMat(), (m) => m.position.set(0, 0.6, 0.027));
    add(new THREE.CylinderGeometry(0.05, 0.06, 0.3, 10), wood, (m) => (m.position.y = 0.12));
    // 羽根
    add(new THREE.SphereGeometry(0.07, 12, 10), plain('haneBead', '#111111', { roughness: 0.2, clearcoat: 1 }), (m) => m.position.set(0.32, 0.96, 0.08));
    for (const [c, a] of [['#e8314a', -0.5], ['#2fa36b', 0], ['#f2c14e', 0.5]]) {
      add(new THREE.PlaneGeometry(0.07, 0.2), plain(`hane${c}`, c, { side: THREE.DoubleSide, roughness: 0.7 }), (m) => {
        m.position.set(0.32 + Math.sin(a) * 0.06, 1.06, 0.08);
        m.rotation.z = a;
      });
    }
  } else {
    add(new THREE.PlaneGeometry(0.95, 1.0), takoMat(), (m) => (m.position.y = 0.72));
    const tail = plain('takoTail', '#e8314a', { side: THREE.DoubleSide, roughness: 0.7 });
    for (const s of [-1, 1]) add(new THREE.PlaneGeometry(0.06, 0.6), tail, (m) => {
      m.position.set(s * 0.12, 0.3, 0);
      m.rotation.z = s * 0.15;
    });
  }
  g.userData = { kind, toy: true, r: ty.r, h: ty.h };
  return g;
}

// 初めて出たときに模様を作る手間で止まらないよう、先に一通り作っておく。
// prewarmPiecesIdle は手の空いたときに 1 つずつ、prewarmPieces は残りを今すぐ作る。
function warmJobs() {
  const jobs = [];
  for (const k of Object.keys(MOCHI_TYPES)) {
    if (k === 'koge') for (let y = 1; y <= 3; y++) jobs.push(() => mochiMaterial(k, y));
    else jobs.push(() => mochiMaterial(k));
  }
  for (const k of ['anko', 'zunda', 'natto']) jobs.push(() => toppingMaterial(k));
  for (const k of Object.keys(ITEM_TYPES)) jobs.push(() => makePiece(k));
  for (const k of Object.keys(TOY_TYPES)) jobs.push(() => makeToy(k));
  return jobs;
}
let pending = null;
// ok() が false のあいだは作らない (餅つきの最中にひっかからないように)
export function prewarmPiecesIdle(ok = () => true) {
  if (pending) return;
  pending = warmJobs();
  const idle = window.requestIdleCallback || ((cb) => setTimeout(() => cb({ timeRemaining: () => 8 }), 60));
  const step = (dl) => {
    while (pending.length && ok() && dl.timeRemaining() > 4) pending.shift()();
    if (pending.length) setTimeout(() => idle(step), ok() ? 0 : 500);
  };
  idle(step);
}
export function prewarmPieces() {
  if (!pending) pending = warmJobs();
  while (pending.length) pending.shift()();
}
