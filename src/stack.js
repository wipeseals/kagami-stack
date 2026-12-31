// 積み上げの段。左右のタップで三方を動かし、落ちてくるおもちを受ける。
// 一度に何個も落ちてくるので、どれを取るかを選ぶ。おせちの具は積めて効き目もある。おもちゃは避ける。
// 速く動かすと塔が揺れ、強い揺れが続くと上の段が落ちる。長押しでためると速く動けるが、揺れも強い。
import * as THREE from 'three';
import { makeSanbo, makePiece, makeToy, makeDaidai, MOCHI_TYPES, ITEM_TYPES, TOY_TYPES } from './models.js';
import { EFFECTS, SIZES, SIZE_BONUS, YAKI_BONUS, pieceDims, pieceType } from './kinds.js';
import { Spring, clamp, makeRng } from './util.js';
import { audio, steadyBeat } from './audio.js';
import { voice } from './voice.js';
import { haptics } from './haptics.js';
import { hud } from './hud.js';
import { T, MOCHI_NAMES } from './text.js';

export const STACK_TIME = 40;
const STEP = 0.44; // 1 回押したときの移動 (少し大きめにして合わせやすく)
const BASE_LIM = 3.4;
const PLATE_R = 1.4;
const NEBA_TOL = [0.85, 1.0, 1.1, 1.2];
const SINK = 0.9; // 上の餅が下の餅に少し沈む
const DROP_H = 6.2; // 塔のてっぺんからどれだけ上で現れるか
const HOLD_START = 0.18; // これより長く押すとため始める
const HOLD_FULL = 0.6; // ためきるまでの秒数
const SWAY_WARN = 0.16;
const SUB_DT = 1 / 240;

export class Stack {
  constructor(g) {
    this.g = g;
    this.root = new THREE.Group();
    this.sanbo = makeSanbo();
    this.root.add(this.sanbo);
    this.plateY = this.sanbo.userData.topY;
    // 台はきびきび。少し行き過ぎて戻る
    this.baseX = new Spring(0, 900, 40);
    this.baseSq = new Spring(1, 600, 12);
    this.baseTilt = new Spring(0, 300, 9);
    this.tower = [];
    this.debris = [];
    this.fallers = [];
    this.ripples = [];

    // 落下位置の目印。落ちてくる数だけ使う
    this.guides = [];
    for (let i = 0; i < 3; i++) {
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.03, 0.03, 1, 8, 1, true),
        new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      const mark = new THREE.Mesh(
        new THREE.RingGeometry(0.22, 0.3, 40),
        new THREE.MeshBasicMaterial({ color: '#ff3b3b', transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }),
      );
      mark.rotation.x = -Math.PI / 2;
      for (const m of [beam, mark]) {
        m.renderOrder = 5;
        m.visible = false;
        g.world.scene.add(m);
      }
      this.guides.push({ beam, mark });
    }
    this.center = new THREE.Mesh(
      new THREE.CircleGeometry(0.1, 24),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false }),
    );
    this.center.rotation.x = -Math.PI / 2;
    this.center.renderOrder = 5;
    this.center.visible = false;
    g.world.scene.add(this.center);
    this.root.visible = false;
    g.world.scene.add(this.root);
  }

  clearScene() {
    for (const m of this.tower) this.root.remove(m.obj);
    for (const d of this.debris) this.g.world.scene.remove(d.obj);
    for (const f of this.fallers) this.g.world.scene.remove(f.obj);
    if (this.crown) this.root.remove(this.crown.obj);
    this.tower = [];
    this.debris = [];
    this.fallers = [];
    this.crown = null;
    this.ripples = [];
  }

  reset(seed, pound, mode = { stack: STACK_TIME }) {
    this.clearScene();
    this.mode = mode;
    this.T = mode.stack || STACK_TIME;
    this.rng = makeRng(seed);
    this.pound = pound || { neba: 1, goldChance: 0.03 };
    const neba = this.pound.neba ?? 1;
    this.nebaTol = NEBA_TOL[neba] ?? 1;
    this.nebaMul = 1 + neba * 0.1;
    // ねばりが強いほど揺れても戻りやすく、倒れにくい
    this.swayK = 30 + neba * 8;
    this.swayC = 2.2 + neba * 0.5;
    this.swayCrit = 0.38 * (1 + neba * 0.08);
    this.baseX.set(0);
    this.prevV = 0;
    this.theta = 0;
    this.omega = 0;
    this.strain = 0;
    this.grace = 0;
    this.time = 0;
    this.started = false;
    this.ended = false;
    this.state = 'idle';
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.stat = { perfect: 0, nice: 0, edge: 0, drop: 0, pass: 0, gold: 0, taps: 0, dash: 0, topple: 0, toppleSway: 0, lostDan: 0, toys: 0, items: 0, maxDan: 0 };
    this.lateScore = 0;
    this.collapsed = false;
    this.endT = 0;
    this.spawnWait = 0;
    this.lean = 0;
    this.leanDir = 0;
    this.musicLevel = 0;
    this.lastCount = 99;
    this.warnAt = -9;
    this.hold = null;
    this.buffs = { haya: 0, shizume: 0, bai: 0 };
    this.wave = 0;
    this.crownBonus = 0;
    this.updateTower(0);
    this.updateBuffHud();
  }

  enter() {
    this.root.visible = true;
    this.g.world.aim(0, 3, 0, 12, { yaw: 0, pitch: 0.18, snap: true });
  }

  exit() {
    this.root.visible = false;
    for (const gd of this.guides) gd.beam.visible = gd.mark.visible = false;
    this.center.visible = false;
    for (const d of this.debris) this.g.world.scene.remove(d.obj);
    this.debris = [];
    this.hold = null;
    this.setCharge(0);
  }

  // タイトル画面の飾り。前に積んだ鏡餅があればそれを、なければ大小の餅と橙を置く。
  showcase(on, saved) {
    this.reset(1);
    this.root.visible = on;
    if (!on) return 0;
    const list = saved && saved.tower && saved.tower.length ? saved.tower : [{ kind: 'dekai', lx: 0 }, { kind: 'shiro', lx: 0 }];
    for (const m of list.slice(0, 80)) {
      if (!pieceType(m.kind)) continue;
      this.addToTower(m.kind, clamp(+m.lx || 0, -1.4, 1.4), 'perfect', true, 0, { sz: +m.sz || 1, yaki: +m.yaki || 0 });
    }
    if (!saved || saved.crown !== false) {
      const c = makeDaidai();
      this.root.add(c);
      this.crown = { obj: c, sq: new Spring(1, 400, 9) };
    }
    return this.updateTower(0);
  }

  start() {
    this.started = true;
    this.state = 'play';
    this.spawnWait = 0.2;
    audio.startMusic('stack', steadyBeat(132), { delay: 0.05 });
  }

  topLx() {
    return this.tower.length ? this.tower[this.tower.length - 1].lx : 0;
  }
  topY() {
    let y = this.plateY;
    for (const m of this.tower) y += m.h * SINK * m.sq.x;
    return y;
  }
  get speedMul() {
    return this.buffs.haya > 0 ? 1.6 : 1;
  }
  get calm() {
    return this.buffs.shizume > 0;
  }

  // 左右の入力。押した瞬間に一歩動き、押し続けるとためる。
  press(dir) {
    if (this.state !== 'play') return;
    this.stat.taps++;
    this.step(dir, STEP * this.speedMul);
    this.hold = { dir, t: 0, charge: 0, tick: 0 };
  }

  release(dir) {
    const h = this.hold;
    if (!h || (dir && h.dir !== dir)) return;
    this.hold = null;
    this.setCharge(0);
    if (this.state !== 'play' || h.charge <= 0.05) return;
    // ダッシュ: ためた分だけ遠くへ。そのぶん塔へ強い勢いがかかる
    const c = h.charge;
    this.stat.dash++;
    const dist = (1.0 + 2.0 * c) * this.speedMul;
    this.baseX.target = clamp(this.baseX.target + h.dir * dist, -BASE_LIM, BASE_LIM);
    this.baseX.kick(h.dir * (6 + 10 * c));
    this.baseSq.kick(-2);
    this.baseTilt.kick(h.dir * 6);
    const kick = (0.6 + 1.6 * c) * (this.calm ? 0.4 : 1);
    this.omega += -h.dir * kick;
    audio.play('dash', { k: c });
    haptics.buzz('dash');
    hud.pop(T.dash, { cls: 'p-dash', x: h.dir < 0 ? 0.3 : 0.7, y: 0.7, life: 500 });
    this.g.world.shake(0.12 + 0.2 * c);
    this.g.fx.powder(this.baseX.x, 0.3, 0.6, 14, 2 + 2 * c);
  }

  // 一歩だけ動かす (テストと古い呼び出し用)
  input(dir) {
    this.press(dir);
    this.release(dir);
  }

  step(dir, dist) {
    this.baseX.target = clamp(this.baseX.target + dir * dist, -BASE_LIM, BASE_LIM);
    this.baseX.kick(dir * 2.6);
    this.baseSq.kick(-1.2);
    this.baseTilt.kick(dir * 2.5);
    audio.play('tick', { side: dir });
    haptics.buzz('tick');
    hud.bump(hud.$(dir < 0 ? 'tap-l' : 'tap-r'));
  }

  setCharge(k) {
    for (const id of ['tap-l', 'tap-r']) {
      const el = hud.$(id);
      if (!el) continue;
      const on = !!this.hold && k > 0 && (this.hold.dir < 0) === (id === 'tap-l');
      el.style.setProperty('--charge', on ? k.toFixed(3) : '0');
      el.classList.toggle('charging', on);
      el.classList.toggle('full', on && k >= 1);
    }
  }

  // 次に落とすおもち。大きさと焼き色もここで決める
  pickMochi() {
    if (this.tower.length === 0) return { type: 'mochi', kind: 'dekai', si: 1, yaki: 0 };
    let kind;
    if (this.rng.next() < this.pound.goldChance) kind = 'kin';
    else kind = this.rng.weighted(Object.entries(MOCHI_TYPES).filter(([, v]) => v.w > 0).map(([k, v]) => [k, v.w]));
    const fixed = kind === 'dekai' || kind === 'chibi' || kind === 'kin';
    const si = fixed ? 1 : this.rng.weighted([[0, 1], [1, 2], [2, 1]]);
    const yaki = MOCHI_TYPES[kind].yaki ? 1 + Math.floor(this.rng.next() * 3) : 0;
    return { type: 'mochi', kind, si, yaki };
  }

  // 一度に落とす組を作る。2、3 個まとめて来ることが多い。
  // 1 個目はおもちかおせちの具、2 個目からはおもち・具・おもちゃが混ざる
  spawnWave() {
    const lvl = this.tower.length;
    const e = this.time / (this.T / 40);
    let n = 1;
    if (lvl >= 1) {
      const r = this.rng.next();
      const p3 = Math.min(0.42, 0.12 + lvl * 0.018 + e * 0.003);
      const p2 = Math.min(0.6, 0.4 + lvl * 0.02 + e * 0.004);
      n = r < p3 ? 3 : r < p3 + p2 ? 2 : 1;
    }
    this.wave++;
    const reach = [-BASE_LIM + this.topLx(), BASE_LIM + this.topLx()];
    const here = this.baseX.target + this.topLx();
    const xs = [];
    const minOff = Math.min(1.2, 0.35 + lvl * 0.05);
    const maxOff = Math.min(2.8, 0.9 + lvl * 0.12 + e * 0.01);
    for (let i = 0; i < n; i++) {
      let x = 0;
      for (let tries = 0; tries < 12; tries++) {
        const sign = this.rng.next() < 0.5 ? -1 : 1;
        x = clamp(here + sign * this.rng.range(minOff, maxOff + i * 0.8), reach[0], reach[1]);
        if (xs.every((q) => Math.abs(q - x) >= 1.6)) break;
      }
      xs.push(x);
    }
    const group = { id: this.wave, left: n, caught: false, settled: false };
    const item = () => ({ type: 'item', kind: this.rng.weighted(Object.entries(ITEM_TYPES).map(([k, v]) => [k, v.w])), si: 1, yaki: 0 });
    const toy = () => ({ type: 'toy', kind: this.rng.weighted(Object.entries(TOY_TYPES).map(([k, v]) => [k, v.w])), si: 1, yaki: 0 });
    xs.forEach((x, i) => {
      let spec = this.pickMochi();
      if (i === 0) {
        if (lvl >= 2 && this.rng.next() < 0.12) spec = item();
      } else {
        const r = this.rng.next();
        if (r < 0.18) spec = toy();
        else if (r < 0.5) spec = item();
      }
      this.spawnOne(x, spec, i * this.rng.range(0.15, 0.45), group);
    });
  }

  spawnOne(x, spec, delay, group) {
    const lvl = this.tower.length;
    const e = this.time / (this.T / 40);
    const { type, kind, si = 1, yaki = 0 } = spec;
    const sz = SIZES[si];
    const obj = type === 'toy' ? makeToy(kind) : makePiece(kind, { sz, yaki });
    const y0 = this.topY() + DROP_H;
    obj.position.set(x, y0, 0);
    obj.scale.setScalar(0.01);
    obj.visible = delay < 0.01;
    this.g.world.scene.add(obj);
    let dims, pts;
    if (type === 'toy') {
      dims = { ...TOY_TYPES[kind], mass: 1 };
      pts = 0;
    } else {
      dims = pieceDims(kind, sz);
      pts = type === 'item' ? ITEM_TYPES[kind].pts : Math.round(MOCHI_TYPES[kind].pts * SIZE_BONUS[si] * YAKI_BONUS[yaki]);
    }
    const f = {
      obj, kind, type, group, r: dims.r, h: dims.h, pts, mass: dims.mass || 1, sz, yaki,
      x0: x, x, y: y0, y0, t: -delay, v: 0,
      hang: Math.max(0.22, 0.5 - lvl * 0.02 - e * 0.004),
      fallT: Math.max(0.85, 1.6 - lvl * 0.035 - e * 0.008),
      drift: lvl >= 7 ? Math.min(0.8, (lvl - 6) * 0.1) : 0,
      driftPh: this.rng.range(0, 6.28),
      pop: new Spring(0, 500, 14),
      passing: false,
      done: false,
    };
    f.pop.kick(14);
    this.fallers.push(f);
    if (delay < 0.01) audio.play('whoosh');
  }

  // 塔に足す。lx は三方の中心からの横ずれ。
  addToTower(kind, lx, res, quiet = false, pts = 0, { sz = 1, yaki = 0 } = {}) {
    const d = pieceDims(kind, sz);
    const obj = makePiece(kind, { sz, yaki });
    this.root.add(obj);
    const m = { obj, kind, r: d.r, h: d.h, mass: d.mass, sz, yaki, lx, res, pts, sq: new Spring(1, 420, 7) };
    this.tower.push(m);
    this.stat.maxDan = Math.max(this.stat.maxDan, this.tower.length);
    if (!quiet) {
      m.sq.x = 0.55;
      m.sq.v = 0;
      // 下の餅へ順に揺れを伝える
      const n = this.tower.length;
      for (let i = n - 2; i >= 0; i--) this.ripples.push({ at: this.time + (n - 1 - i) * 0.04, i, amt: -3.5 * 0.8 ** (n - 1 - i) });
      this.baseSq.kick(-2);
    }
    return m;
  }

  // 重心の確認。各段について、それより上の重心が下の支えからどれだけ外れているか。
  stability() {
    let worst = 0, at = -1, dir = 0;
    for (let i = 0; i < this.tower.length; i++) {
      let mx = 0, mm = 0;
      for (let j = i; j < this.tower.length; j++) {
        const t = this.tower[j];
        const w = t.r * t.r * t.h;
        mx += t.lx * w;
        mm += w;
      }
      const com = mx / mm;
      const sx = i === 0 ? 0 : this.tower[i - 1].lx;
      const sr = i === 0 ? PLATE_R : this.tower[i - 1].r * 0.85;
      const ratio = Math.abs(com - sx) / sr;
      if (ratio > worst) {
        worst = ratio;
        at = i;
        dir = Math.sign(com - sx);
      }
    }
    return { worst, at, dir };
  }

  // 塔のてっぺんの、いま画面に見えている横位置 (揺れでずれた分も入れる)
  topWorldX() {
    const top = this.tower[this.tower.length - 1];
    return this.baseX.x + (top ? this.towerTopX ?? top.lx : 0);
  }

  // 乗る判定の幅。高さでは変えない。横に広いおせちの具はさらに少し広い
  landTol(f) {
    const top = this.tower[this.tower.length - 1];
    const base = top ? 0.62 * Math.min(top.r, f.r) + 0.18 : 1.15;
    return (base + (f.type === 'item' ? 0.12 : 0)) * this.nebaTol;
  }

  // 落ちてきたものが塔のてっぺんの高さに来た。受けたら true
  arrive(f) {
    const top = this.tower[this.tower.length - 1];
    const d = f.x - this.topWorldX();
    const sr = top ? top.r : PLATE_R;
    const tol = this.landTol(f);
    // 当たらずに横を落ちていく
    const touch = Math.max(tol + 0.05, sr * 0.95 + f.r * 0.7);
    if (Math.abs(d) > touch) {
      f.passing = true;
      return false;
    }
    if (f.type === 'toy') {
      this.hitToy(f, d);
      return true;
    }
    if (Math.abs(d) > tol) {
      this.dropOff(f, d);
      return true;
    }
    this.land(f, d, tol);
    return true;
  }

  land(f, d, tol) {
    const g = this.g;
    const top = this.tower[this.tower.length - 1];
    const ptol = 0.16 * this.nebaTol;
    g.world.scene.remove(f.obj);
    const where = new THREE.Vector3(f.x, this.topY() + 0.4, 0);
    let res = 'nice';
    let lx = (top ? top.lx : 0) + d;
    if (Math.abs(d) <= ptol) {
      res = 'perfect';
      lx = top ? top.lx : 0;
    } else if (Math.abs(d) > tol * 0.75) res = 'edge';
    this.stat[res]++;
    f.group.caught = true;
    this.combo++;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    const dan = this.tower.length + 1;
    const jm = res === 'perfect' ? 2 : res === 'edge' ? 1.5 : 1;
    const cm = 1 + Math.min(this.combo, 20) * 0.1;
    const bai = this.buffs.bai > 0 ? 2 : 1;
    const pts = Math.round((f.pts * jm * cm + 30 * dan) * this.nebaMul * bai);
    this.score += pts;
    if (this.time > (this.T * 2) / 3) this.lateScore += pts;
    this.addToTower(f.kind, lx, res, false, pts, { sz: f.sz, yaki: f.yaki });
    if (f.type === 'item') this.applyEffect(f, where);
    hud.setScore(this.g.totalBase + this.score);
    hud.setCombo(this.combo);
    // ずれて載せたり、重いおもちを載せたりすると塔が揺れる
    this.omega += -(Math.sign(d) || 0) * Math.min(1, Math.abs(d) * 2) * 0.6 * f.mass * (this.calm ? 0.4 : 1);
    if (f.mass > 1.5) this.omega += (this.rng.next() - 0.5) * 1.4;

    const label = res === 'perfect' ? T.perfect : res === 'edge' ? T.edge : T.nice;
    hud.popAt(label, where, g.world.camera, { cls: `p-${res}`, sub: `+${pts}`, life: 800 });
    if (res === 'perfect') {
      audio.play('landPerfect', { combo: this.combo });
      haptics.buzz('landPerfect');
      g.fx.sparks(f.x, where.y - 0.3, 0, 40, 'gold', 7);
      g.fx.ring(f.x, where.y - 0.35, 0, '#ffe2a0', 3.6, 0.45);
      g.world.shake(0.3);
      g.world.punch(4);
      g.hitStop(0.06);
      hud.flash('rgba(255,236,190,0.3)', 120);
    } else {
      audio.play('land', { combo: this.combo, heavy: f.r });
      haptics.buzz('land');
      g.fx.ring(f.x, where.y - 0.35, 0, res === 'edge' ? '#ffd23f' : '#ffffff', 2.8, 0.38);
      g.world.shake(res === 'edge' ? 0.32 : 0.18);
      g.world.punch(2.5);
      if (res === 'edge') audio.play('pop');
    }
    g.fx.powder(f.x, where.y - 0.4, 0, 20, 1.6);
    if (f.kind === 'kin') {
      this.stat.gold++;
      audio.play('gold');
      haptics.buzz('gold');
      hud.pop(T.goldGet, { cls: 'p-gold', x: 0.5, y: 0.3, life: 1300 });
      g.fx.sparks(f.x, where.y, 0, 120, 'gold', 10);
      g.fx.confetti(f.x, where.y + 0.5, 0, 90, 8, ['gold', 'gold', 'white']);
      g.hitStop(0.14);
      hud.flash('rgba(255,200,60,0.5)', 260);
    }
    if (dan % 5 === 0) {
      hud.pop(T.danUp(dan), { cls: 'p-dan', x: 0.5, y: 0.2, life: 1300 });
      audio.play('milestone', { n: dan });
      haptics.buzz('milestone');
      g.fx.confetti(this.baseX.x, where.y + 1, 0, 120, 9);
      g.fx.petals(this.baseX.x, where.y + 3, 0, 40, 4);
      this.musicLevel = Math.min(3, Math.floor(dan / 5));
      audio.setMusicLevel(this.musicLevel);
    }
    this.checkLean();
  }

  // ずれて積んだときの重心。外れすぎたら、その上だけ落ちる
  checkLean() {
    const st = this.stability();
    this.lean = st.worst;
    this.leanDir = st.dir;
    if (st.worst > 1) {
      const h = this.tower.length;
      const from = Math.max(st.at, h - 4, 0);
      this.loseTop(h - from, st.dir || 1, T.crash);
      // 残った段は支えの上へずり戻す
      for (let i = 1; i < this.tower.length; i++) {
        const lo = this.tower[i - 1], m = this.tower[i];
        const lim = lo.r * 0.5;
        m.lx = clamp(m.lx, lo.lx - lim, lo.lx + lim);
      }
      if (this.tower.length) this.tower[0].lx = clamp(this.tower[0].lx, -PLATE_R * 0.6, PLATE_R * 0.6);
      const s2 = this.stability();
      this.lean = s2.worst;
      this.leanDir = s2.dir;
    } else if (st.worst > 0.7) {
      hud.pop(T.lean, { cls: 'p-lean', x: 0.5, y: 0.62, life: 800 });
      this.omega += st.dir * 1.5;
    }
  }

  // おせちの具を積んだときの効き目
  applyEffect(f, where) {
    const g = this.g;
    const eff = ITEM_TYPES[f.kind].eff;
    const ef = EFFECTS[eff];
    this.buffs[eff] = ef.dur;
    this.stat.items++;
    const msg = { haya: T.hayaOn, shizume: T.shizumeOn, bai: T.baiOn }[eff];
    hud.pop(msg, { cls: `p-item i-${eff}`, x: 0.5, y: 0.34, life: 1100, sub: MOCHI_NAMES[f.kind] });
    audio.play('item');
    haptics.buzz('item');
    g.fx.sparks(f.x, where.y, 0, 50, 'gold', 7);
    g.fx.ring(f.x, where.y - 0.2, 0, ef.color, 3, 0.4);
    if (eff === 'shizume') {
      this.omega *= 0.3;
      this.strain = 0;
    }
    this.updateBuffHud();
  }

  // おもちゃに当たった。減点して、はじき飛ばす
  hitToy(f, d) {
    const g = this.g;
    this.stat.toys++;
    const bai = this.buffs.bai > 0 ? 2 : 1;
    const pen = Math.min(this.score, TOY_TYPES[f.kind].pen * bai);
    this.score -= pen;
    hud.setScore(this.g.totalBase + this.score);
    hud.popAt(T.toyHit(MOCHI_NAMES[f.kind]), new THREE.Vector3(f.x, this.topY() + 0.6, 0), g.world.camera, { cls: 'p-koge', sub: `-${pen}`, life: 900 });
    audio.play('koge');
    haptics.buzz('miss');
    g.world.shake(0.3);
    g.fx.powder(f.x, this.topY(), 0, 24, 1.8);
    const s = Math.sign(d) || (this.rng.next() < 0.5 ? -1 : 1);
    this.omega += -s * (this.calm ? 0.8 : 2.2);
    f.obj.scale.setScalar(1);
    this.debris.push({ obj: f.obj, v: [s * 3.4, 4, 0.8], w: [0, 0, -s * 8], r: f.r, h: f.h, born: this.time });
    this.trimDebris();
  }

  // 外れたおもちは跳ねて落ちる
  dropOff(f, d) {
    const g = this.g;
    this.stat.drop++;
    this.breakCombo();
    f.obj.scale.setScalar(1);
    f.obj.position.y = this.topY();
    const s = Math.sign(d) || 1;
    this.debris.push({ obj: f.obj, v: [s * 2.8, 2.6, 0.6], w: [0, 0, -s * 7], r: f.r, h: f.h, born: this.time });
    audio.play('drop');
    haptics.buzz('drop');
    g.world.shake(0.15);
    hud.popAt(T.drop, new THREE.Vector3(f.x, this.topY() + 0.5, 0), g.world.camera, { cls: 'p-drop', life: 900 });
    this.trimDebris();
  }

  breakCombo() {
    if (this.combo >= 5) hud.pop(`${this.combo} ${T.combo}`, { cls: 'p-break', x: 0.5, y: 0.3, life: 700 });
    this.combo = 0;
    hud.setCombo(0);
  }

  // 上の n 段を落とす。点はその段の分だけ引く
  loseTop(n, dir, label) {
    const g = this.g;
    n = Math.min(n, this.tower.length);
    if (n <= 0) return;
    const fallen = this.tower.splice(this.tower.length - n);
    let lost = 0;
    fallen.forEach((m, k) => {
      lost += m.pts || 0;
      const wp = new THREE.Vector3();
      m.obj.getWorldPosition(wp);
      this.root.remove(m.obj);
      m.obj.position.copy(wp);
      m.obj.rotation.set(0, 0, 0);
      m.obj.scale.setScalar(1);
      g.world.scene.add(m.obj);
      this.debris.push({
        obj: m.obj, v: [dir * (2 + k * 0.6), 1.5 + k * 0.4, (Math.random() - 0.5) * 2], w: [Math.random() - 0.5, 0, -dir * (3 + k)],
        r: m.r, h: m.h, born: this.time,
      });
    });
    lost = Math.min(lost, this.score);
    this.score -= lost;
    this.stat.topple++;
    this.stat.lostDan += n;
    this.collapsed = true;
    this.breakCombo();
    hud.setScore(this.g.totalBase + this.score);
    audio.play('collapse');
    voice.shout('wa');
    haptics.buzz('topple');
    g.world.shake(0.85);
    hud.flash('rgba(227,23,43,0.45)', 380);
    hud.pop(label, { cls: 'p-crash', x: 0.5, y: 0.3, life: 1600, sub: `${T.lost(n)} -${lost}` });
    this.theta *= 0.2;
    this.omega *= 0.2;
    this.strain = 0;
    this.grace = 1.2;
    this.trimDebris();
  }

  trimDebris() {
    while (this.debris.length > 18) {
      const d = this.debris.shift();
      this.g.world.scene.remove(d.obj);
    }
  }

  timeUp() {
    const g = this.g;
    this.state = 'finale';
    this.endT = this.time + 4.2;
    for (const f of this.fallers) {
      g.fx.powder(f.x, f.y, 0, 20, 2);
      g.world.scene.remove(f.obj);
    }
    this.fallers = [];
    this.hold = null;
    this.setCharge(0);
    audio.play('gong');
    haptics.buzz('stamp');
    voice.say('そこまで', 'sokomade', { rate: 1.1, pitch: 1.2 });
    hud.pop(T.sokomade, { cls: 'p-brush', x: 0.5, y: 0.28, life: 1600 });
    if (g.slowmo) g.slowmo(0.3, 1.1);
    audio.stopMusic(0.4);
    // 橙を真上から落とす
    const c = makeDaidai();
    this.root.add(c);
    this.crown = { obj: c, y: this.topY() + 4, v: 0, landed: false, sq: new Spring(1, 400, 8), at: this.time + 1.2 };
    c.position.set(this.topLx(), this.crown.y, 0);
    c.visible = false;
  }

  // 塔の揺れ。三方の加速度で振られ、ねばりで戻る。
  updateSway(dt) {
    if (dt <= 0) return;
    const h = this.tower.length;
    const acc = (this.baseX.v - this.prevV) / dt;
    this.prevV = this.baseX.v;
    const calm = this.calm ? 2 : 1;
    const gain = (0.0034 * (1 + 0.08 * h)) / (this.calm ? 2.5 : 1);
    const K = (this.swayK * calm) / (1 + 0.06 * h);
    const C = this.swayC * calm;
    const bias = this.leanDir * Math.max(0, this.lean - 0.4) * 0.25;
    // 大きく傾くほど戻す力が弱まる
    const soft = 1 - Math.min(0.5, Math.abs(this.theta) * 1.2);
    const a = -K * soft * (this.theta - bias) - C * this.omega - acc * gain;
    this.omega += a * dt;
    this.theta = clamp(this.theta + this.omega * dt, -0.8, 0.8);
    if (h < 2 || this.state !== 'play') {
      this.strain = Math.max(0, this.strain - dt);
      return;
    }
    this.grace = Math.max(0, this.grace - dt);
    const at = Math.abs(this.theta);
    if (at > SWAY_WARN) {
      // 大きく揺れている時間が長いほどたまり、1 を超えると倒れる
      this.strain += ((at - SWAY_WARN) / (this.swayCrit - SWAY_WARN)) * dt * 1.6;
      if (this.time - this.warnAt > 1.4) {
        this.warnAt = this.time;
        hud.pop(T.lean, { cls: 'p-lean', x: 0.5, y: 0.62, life: 800 });
        audio.play('sway');
        haptics.buzz('sway');
        if (at > (SWAY_WARN + this.swayCrit) / 2) voice.say('あぶない', 'abunai', { rate: 1.4, pitch: 1.4 });
      }
    } else {
      this.strain = Math.max(0, this.strain - dt * 0.6);
    }
    if (this.grace <= 0 && (this.strain > 1 || at > this.swayCrit * 1.6)) {
      const n = clamp(Math.ceil(h * 0.3), 1, 4);
      this.stat.toppleSway++;
      this.loseTop(n, Math.sign(this.theta) || 1, T.topple);
    }
  }

  updateTower(dt) {
    const t = this.time;
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      if (t >= r.at) {
        this.tower[r.i]?.sq.kick(r.amt);
        this.ripples.splice(i, 1);
      }
    }
    // 台のばねと塔の揺れは細かく刻んで進める。描画の間隔が粗い端末でも同じ揺れ方になるように
    const n = Math.max(1, Math.ceil(dt / SUB_DT));
    for (let i = 0; i < n; i++) {
      this.baseX.step(dt / n);
      this.baseSq.step(dt / n);
      this.baseTilt.step(dt / n);
      this.updateSway(dt / n);
    }
    this.root.position.x = this.baseX.x;
    const bs = this.baseSq.x;
    this.sanbo.scale.set(1 / Math.sqrt(bs), bs, 1 / Math.sqrt(bs));
    this.sanbo.rotation.z = -this.baseTilt.x * 0.03;
    // 塔は三方の板を支点に傾く。上ほど大きくずれ、少し弓なりに曲がる
    const th = this.theta;
    let y = this.plateY * bs;
    const H0 = this.plateY;
    for (let i = 0; i < this.tower.length; i++) {
      const m = this.tower[i];
      m.sq.step(dt);
      const s = clamp(m.sq.x, 0.4, 1.6);
      const rel = y - H0 + m.h * 0.5;
      const a = th * (1 + rel * 0.06);
      m.obj.position.set(m.lx + Math.sin(a) * rel, y - (1 - Math.cos(a)) * rel, 0);
      m.obj.rotation.z = -a;
      m.obj.scale.set(1 / Math.sqrt(s), s, 1 / Math.sqrt(s));
      y += m.h * SINK * s;
    }
    const relTop = y - H0;
    const aTop = th * (1 + relTop * 0.06);
    this.towerTopX = this.topLx() + Math.sin(aTop) * relTop;
    if (this.crown) {
      const c = this.crown;
      if (c.y !== undefined && !c.landed) {
        if (t >= c.at) {
          c.obj.visible = true;
          c.v -= 26 * dt;
          c.y += c.v * dt;
          if (c.y <= y) {
            c.y = y;
            c.landed = true;
            c.sq.x = 0.5;
            this.onCrown();
          }
        }
        c.obj.position.set(this.towerTopX, c.y, 0);
      } else {
        c.sq.step(dt);
        const s = c.sq.x;
        c.obj.position.set(this.towerTopX, y, 0);
        c.obj.rotation.z = -aTop;
        c.obj.scale.set(1 / Math.sqrt(s), s, 1 / Math.sqrt(s));
      }
    }
    return y;
  }

  onCrown() {
    const g = this.g;
    const dan = this.tower.length;
    const bonus = dan > 0 ? Math.round((1000 + dan * 100) * this.nebaMul) : 0;
    this.crownBonus = bonus;
    this.score += bonus;
    hud.setScore(this.g.totalBase + this.score);
    audio.play('fanfare');
    haptics.buzz('firework');
    hud.pop(T.done, { cls: 'p-done', x: 0.5, y: 0.26, life: 2400, sub: bonus ? `${T.daidai} +${bonus}` : '' });
    const y = this.topY();
    g.fx.sparks(this.baseX.x, y + 0.6, 0, 80, 'gold', 8);
    g.fx.confetti(this.baseX.x, y + 1.5, 0, 200, 10);
    g.fx.petals(this.baseX.x, y + 4, 0, 60, 5);
    g.world.shake(0.4);
    g.hitStop(0.1);
    const cols = ['red', 'gold', 'white', 'mix'];
    for (let i = 0; i < 4; i++) {
      setTimeout(() => {
        g.fx.firework(this.baseX.x + (i - 1.5) * 2.4, y + 3 + (i % 2) * 1.5, -2, cols[i], () => {
          audio.play('firework');
          haptics.buzz('firework');
        });
      }, 250 + i * 320);
    }
  }

  updateDebris(dt) {
    for (const d of this.debris) {
      d.v[1] -= 18 * dt;
      d.obj.position.x += d.v[0] * dt;
      d.obj.position.y += d.v[1] * dt;
      d.obj.position.z += d.v[2] * dt;
      d.obj.rotation.x += d.w[0] * dt;
      d.obj.rotation.z += d.w[2] * dt;
      const floor = 0.06;
      if (d.obj.position.y < floor) {
        d.obj.position.y = floor;
        if (d.v[1] < -2) {
          this.g.fx.powder(d.obj.position.x, floor + 0.1, d.obj.position.z, 10, 1.5);
          if (!d.bounced) audio.play('land', { heavy: 0.7 });
          d.bounced = true;
        }
        d.v[1] = -d.v[1] * 0.28;
        d.v[0] *= 0.6;
        d.v[2] *= 0.6;
        d.w[0] *= 0.5;
        d.w[2] *= 0.5;
        // 寝かせる
        d.obj.rotation.z += (Math.round(d.obj.rotation.z / Math.PI) * Math.PI - d.obj.rotation.z) * Math.min(1, dt * 8);
        d.obj.rotation.x += (Math.round(d.obj.rotation.x / Math.PI) * Math.PI - d.obj.rotation.x) * Math.min(1, dt * 8);
      }
    }
  }

  updateBuffHud() {
    const el = hud.$('buffs');
    if (!el) return;
    for (const k of Object.keys(this.buffs)) {
      const b = el.querySelector(`[data-b="${k}"]`);
      if (!b) continue;
      const left = this.buffs[k];
      b.classList.toggle('show', left > 0);
      b.style.setProperty('--p', String(clamp(left / EFFECTS[k].dur, 0, 1)));
    }
  }

  // 一組が全部片付いたとき、何も取れていなければ見逃し
  settleWave(f) {
    const gr = f.group;
    if (f.counted || gr.settled) return;
    f.counted = true;
    gr.left--;
    if (gr.left > 0) return;
    gr.settled = true;
    if (!gr.caught && this.state === 'play') {
      hud.pop(T.pass, { cls: 'p-drop', x: 0.5, y: 0.5, life: 700 });
      audio.play('pass');
      this.breakCombo();
    }
  }

  update(dt, realDt = dt) {
    const g = this.g;
    if (this.started) this.time += realDt;
    const left = this.T - this.time;
    if (this.state === 'play') {
      // 残り 10 秒から数える
      const n = Math.ceil(left);
      if (left <= 10 && n !== this.lastCount && n >= 1) {
        this.lastCount = n;
        hud.pop(String(n), { cls: `p-count${n <= 3 ? ' hot' : ''}`, x: 0.5, y: 0.42, life: 800 });
        voice.count(n);
        audio.play('clack', { hi: n <= 3 });
        haptics.buzz('count');
        document.body.classList.add('hurry');
        if (n === 10) audio.play('hurry');
      }
      if (left <= 0) {
        document.body.classList.remove('hurry');
        this.timeUp();
      }
    }
    for (const k of Object.keys(this.buffs)) {
      if (this.buffs[k] > 0) this.buffs[k] = Math.max(0, this.buffs[k] - realDt);
    }
    this.updateBuffHud();

    // ため
    if (this.hold && this.state === 'play') {
      const h = this.hold;
      h.t += realDt;
      if (h.t > HOLD_START) {
        const k = clamp((h.t - HOLD_START) / HOLD_FULL, 0, 1);
        if (Math.floor(k * 6) !== h.tick) {
          h.tick = Math.floor(k * 6);
          audio.play('charge', { k });
          haptics.buzz('charge');
        }
        h.charge = k;
        this.setCharge(k);
      }
    }

    const topY = this.updateTower(dt);

    // 次の組は、いまの組が全部片付いてから
    if (this.state === 'play' && this.fallers.every((f) => f.passing)) {
      this.spawnWait -= dt;
      if (this.spawnWait <= 0) {
        this.spawnWave();
        this.spawnWait = 0.3;
      }
    }
    for (const f of this.fallers) {
      f.t += dt;
      if (f.t < 0) continue;
      if (!f.obj.visible) {
        f.obj.visible = true;
        audio.play('whoosh');
      }
      f.pop.step(dt);
      let stretch = 1;
      if (f.t < f.hang) {
        f.y = f.y0 + Math.sin(f.t * 18) * 0.04;
      } else {
        const tt = f.t - f.hang;
        const H = f.y0 - topY;
        const gacc = (2 * Math.max(0.5, H)) / (f.fallT * f.fallT);
        f.v = gacc * tt;
        f.y = f.y0 - 0.5 * gacc * tt * tt;
        stretch = 1 + Math.min(0.28, f.v * 0.025);
        if (f.drift) f.x = f.x0 + Math.sin(tt * 3 + f.driftPh) * f.drift;
      }
      f.obj.position.set(f.x, f.y, 0);
      const appear = clamp(f.pop.x + 1, 0, 1.4);
      const sc = Math.min(1, f.t / 0.12) * (1 + (appear - 1) * 0.3);
      if (f.type === 'toy') {
        f.obj.scale.setScalar(sc);
        f.obj.rotation.y = Math.sin(f.t * 2.2) * 0.6;
        f.obj.rotation.z = Math.sin(f.t * 3.1 + 1) * 0.25;
      } else {
        f.obj.scale.set(sc / Math.sqrt(stretch), sc * stretch, sc / Math.sqrt(stretch));
        f.obj.rotation.y += dt * 1.5;
      }
      if (!f.passing && f.t >= f.hang && f.y <= topY) {
        f.y = topY;
        if (this.arrive(f)) {
          f.done = true;
          this.settleWave(f);
        }
      }
      if (f.passing) {
        if (!f.counted && f.y < topY - 0.6) this.settleWave(f);
        if (f.y < -0.6) {
          f.done = true;
          g.world.scene.remove(f.obj);
          if (f.type === 'mochi') this.stat.pass++;
        }
      }
    }
    this.fallers = this.fallers.filter((f) => !f.done);

    // 目印
    const live = this.state === 'play' ? this.fallers.filter((f) => f.t >= 0 && !f.passing) : [];
    const tx = this.topWorldX();
    this.center.visible = live.length > 0;
    this.center.position.set(tx, topY + 0.015, 0);
    this.guides.forEach((gd, i) => {
      const ff = live[i];
      gd.beam.visible = gd.mark.visible = !!ff;
      if (!ff) return;
      const d = ff.x - tx;
      const tol = this.landTol(ff);
      const ok = Math.abs(d) <= tol;
      const perfect = Math.abs(d) <= 0.16 * this.nebaTol;
      const hgt = Math.max(0.01, ff.y - topY);
      gd.beam.scale.y = hgt;
      gd.beam.position.set(ff.x, topY + hgt / 2, 0);
      gd.mark.position.set(ff.x, topY + 0.02, 0);
      let col = perfect ? '#ffd54a' : ok ? '#ffffff' : '#ff3048';
      if (ff.type === 'toy') col = '#7b4fb8';
      else if (ff.type === 'item' && ok && !perfect) col = EFFECTS[ITEM_TYPES[ff.kind].eff].color;
      gd.mark.material.color.set(col);
      gd.beam.material.color.set(col);
      gd.mark.scale.setScalar(perfect && ff.type !== 'toy' ? 1.3 + Math.sin(this.time * 30) * 0.1 : 1);
    });
    hud.$('stack-hint')?.classList.toggle('ok', live.length > 0);

    this.updateDebris(dt);

    // カメラ: 塔の上と落ちてくるものが全部入るように
    // 画面に入る高さの段は、揺れや傾きでずれた位置ごと入れる (端で切れないように)
    const spanBot = Math.max(0, topY - 3.2);
    let lo = Infinity, hi = -Infinity, fTop = topY;
    if (this.plateY >= spanBot || !this.tower.length) {
      lo = hi = this.baseX.x;
    }
    for (const m of this.tower) {
      if (m.obj.position.y < spanBot - 0.6) continue;
      const x = this.baseX.x + m.obj.position.x;
      lo = Math.min(lo, x);
      hi = Math.max(hi, x);
    }
    if (!isFinite(lo)) lo = hi = this.baseX.x + (this.towerTopX ?? this.topLx());
    for (const f of live) {
      lo = Math.min(lo, f.x);
      hi = Math.max(hi, f.x);
      fTop = Math.max(fTop, f.y + 1);
    }
    const midX = (lo + hi) / 2;
    const needW = (hi - lo) / 2 + 2.4;
    const cam = g.world.camera;
    const tanV = Math.tan((g.world.cam.fov.x * Math.PI) / 360);
    const distW = needW / (tanV * cam.aspect);
    const spanTop = this.state === 'play' ? Math.max(topY + DROP_H + 1, fTop) : topY + 2.5;
    const distV = (spanTop - spanBot) / 2 / tanV;
    const dist = Math.max(8, distW, distV) * 1.05;
    g.world.aim(midX, (spanTop + spanBot) / 2, 0, dist, { pitch: 0.16, yaw: 0 });

    // 揺れの表示: 重心のずれ、塔の揺れ、揺れのたまり具合の大きいほう
    const sway = Math.max(this.lean, Math.abs(this.theta) / this.swayCrit, this.strain);
    this.swayLevel = sway;
    const meter = hud.$('lean-fill');
    if (meter) {
      meter.style.setProperty('--v', String(clamp(sway, 0, 1)));
      hud.$('lean').classList.toggle('danger', sway > 0.7);
    }
    hud.setTimer(clamp(left, 0, this.T), this.T);

    if (this.state === 'finale' && this.time >= this.endT) {
      this.state = 'done';
      document.body.classList.remove('hurry');
      return 'end';
    }
    return null;
  }

  results() {
    return {
      score: this.score,
      dan: this.tower.length,
      maxCombo: this.maxCombo,
      collapsed: this.collapsed,
      crownBonus: this.crownBonus || 0,
      ...this.stat,
      kinds: this.tower.map((m) => m.kind),
      names: this.tower.map((m) => MOCHI_NAMES[m.kind]),
      lateShare: this.score > 0 ? this.lateScore / this.score : 0,
      tower: this.towerData(),
    };
  }

  // 塔の並び。保存と 3D プリント用の書き出しに使う
  towerData() {
    return this.tower.map((m) => {
      const o = { kind: m.kind, lx: +m.lx.toFixed(3) };
      if (m.sz && m.sz !== 1) o.sz = m.sz;
      if (m.yaki) o.yaki = m.yaki;
      return o;
    });
  }
}
