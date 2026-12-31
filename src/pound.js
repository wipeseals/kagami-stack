// 餅つきの段。餅の中央へ縮んでくる輪に合わせてタップし、手が出ているときは我慢する。
// 譜面はその場で少し先まで作る。コンボの段階が上がるほど密に、失敗が続くと少しやさしくなる。
import * as THREE from 'three';
import { makeUsu, makeKine, makeHand, mochiMaterial } from './models.js';
import { Spring, clamp, smooth, makeRng } from './util.js';
import { audio, rampBeat } from './audio.js';
import { voice } from './voice.js';
import { haptics } from './haptics.js';
import { hud } from './hud.js';
import { RAINBOW } from './fx.js';
import { T } from './text.js';

// 段階が上がるコンボ数と、その段階の点数の倍率
export const STAGE_AT = [5, 10, 15, 20, 25, 30];
export const STAGE_MUL = [1, 1.2, 1.5, 1.8, 2.2, 2.6, 3];
export const SLOW_LEFT = 5; // 残りこの秒数から少しゆっくりにする
export const SLOW_RATE = 0.8;
export const PRACTICE_N = 5; // 練習で打つ回数
export const CALIB_MAX = 0.15; // 合わせられるずれの上限 (秒)
const A_UP = 0.85;
const A_HIT = 0.0;
const KINE_SCALE = 1.5;
const CENTER = new THREE.Vector3(0, 1.95, 0.4);
const RAINBOW_CSS = 'linear-gradient(90deg, rgba(255,59,74,.5), rgba(255,154,46,.5), rgba(255,225,77,.5), rgba(70,214,111,.5), rgba(75,147,255,.5), rgba(180,91,255,.5))';

const LEVELS = {
  easy: { bpm: [100, 150], win: { center: 0.02, perfect: 0.05, good: 0.1, okay: 0.135, miss: 0.17, hand: 0.12 }, look: 1.15 },
  hard: { bpm: [112, 172], win: { center: 0.018, perfect: 0.042, good: 0.085, okay: 0.115, miss: 0.15, hand: 0.11 }, look: 1.0 },
};

export class Pound {
  constructor(g) {
    this.g = g;
    this.calib = 0; // 練習で合わせたずれ (秒)。tap の時刻から引く
    this.group = new THREE.Group();
    this.usu = makeUsu();
    this.usu.position.set(0, 0.06, 0.4);
    this.group.add(this.usu);
    // 臼の餅は積み上げ用と材質を分けて、つくほどなめらかにする
    const blob = this.usu.userData.blobMesh;
    blob.material = mochiMaterial('shiro').clone();
    this.blobMat = blob.material;
    this.blobGeo = blob.geometry;
    const pos = this.blobGeo.attributes.position;
    this.basePos = Float32Array.from(pos.array);
    const r = makeRng(77);
    this.grain = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) this.grain[i] = r.next() * 2 - 1;
    this.blobSquash = new Spring(1, 520, 9);
    this.blobTwist = new Spring(0, 90, 6);
    // コンボが進むほど餅が跳ねて暴れる
    this.blobHop = new Spring(0, 140, 7);
    this.blobTilt = new Spring(0, 160, 5);
    this.blobGlow = new THREE.Color();

    // 杵は 1.5 倍にし、打つ面の高さが変わらないよう支点をずらす
    this.kine = makeKine();
    const reach = this.kine.userData.reach;
    this.kine.scale.setScalar(KINE_SCALE);
    this.kine.position.set(-reach * KINE_SCALE, 2.4 + 0.36 * (KINE_SCALE - 1), 0.4);
    this.kine.rotation.z = A_UP;
    const holder = makeHand();
    holder.rotation.y = Math.PI;
    holder.position.set(0.05, 0, 0);
    holder.scale.setScalar(1 / KINE_SCALE);
    this.kine.add(holder);
    this.group.add(this.kine);
    this.kineA = new Spring(A_UP, 260, 12);
    this.kineState = 'up';
    this.kineT = 0;

    this.hand = makeHand();
    this.handRest = new THREE.Vector3(3.4, 3.0, 0.6);
    this.handIn = new THREE.Vector3(0.55, 2.0, 0.5);
    this.hand.position.copy(this.handRest);
    this.hand.rotation.z = -0.5;
    this.group.add(this.hand);
    this.handSpin = new Spring(0, 200, 8);
    this.handFly = 0;
    this.handK = 0;
    this.group.visible = false;
    g.world.scene.add(this.group);

    this.canvas = document.getElementById('rings');
    this.ctx2 = this.canvas ? this.canvas.getContext('2d') : null;
    this.bursts = [];
    this.handPath = new Path2D('M20 54c-4-6-8-14-8-20 0-3 4-4 6-1l4 6V14c0-3 5-3 5 0v16-20c0-3 5-3 5 0v20-18c0-3 5-3 5 0v18-14c0-3 5-3 5 0v24c0 10-5 18-12 20z');
  }

  // 計測と表示を初期状態に戻す。mode は { pound: 秒, hard: 真偽 }
  reset(seed, mode = { pound: 30, hard: false }) {
    this.mode = mode;
    this.T = mode.pound;
    this.lv = LEVELS[mode.hard ? 'hard' : 'easy'];
    this.win = this.lv.win;
    this.rng = makeRng(seed);
    // 練習は同じ速さの杵の輪だけを PRACTICE_N 回。ずれを測って本番の判定に足す
    this.practice = !!mode.practice;
    this.offs = [];
    if (this.practice) {
      const b0 = this.lv.bpm[0];
      this.bt = rampBeat(b0, b0, 1);
      this.beatAt = (t) => (b0 * t) / 60;
      this.T = this.bt(2 + PRACTICE_N - 1) + 1.1;
      this.slowAt = Infinity;
    } else {
      this.bt = rampBeat(this.lv.bpm[0], this.lv.bpm[1], this.T);
      // bt の逆: 時刻 t までに進んだ拍数
      const b0 = this.lv.bpm[0], k = (this.lv.bpm[1] - b0) / this.T;
      this.beatAt = (t) => (b0 * t + (k * t * t) / 2) / 60;
      this.slowAt = this.T - SLOW_LEFT;
    }
    this.notes = [];
    this.genBeat = 2;
    this.lastHandB = -9;
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.stage = 0;
    this.maxStage = 0;
    this.ease = 0;
    this.missStreak = 0;
    this.streakOk = 0;
    this.stat = { perfect: 0, good: 0, okay: 0, center: 0, miss: 0, ouch: 0, kaeshi: 0 };
    this.hits = 0;
    this.started = false;
    this.ended = false;
    this.slowSaid = false;
    this.t0 = 0;
    this.p0 = 0;
    this.time = -1;
    this.musicLevel = 0;
    this.kineA.set(A_UP);
    this.kineState = 'up';
    this.hand.position.copy(this.handRest);
    this.handFly = 0;
    this.handK = 0;
    this.blobSquash.set(1);
    this.blobHop.set(0);
    this.blobTilt.set(0);
    this.smoothness = 0;
    this.bursts = [];
    this.impact = null;
    this.updateBlob();
    this.generate(this.lv.look + 1.5);
    hud.setStage(0, STAGE_MUL[0]);
  }

  // ゲーム内の時刻と音の時刻。残り 5 秒からは音の時計より遅く進む。
  toAudio(g) {
    return g < this.slowAt ? g : this.slowAt + (g - this.slowAt) / SLOW_RATE;
  }
  fromAudio(a) {
    return a < this.slowAt ? a : this.slowAt + (a - this.slowAt) * SLOW_RATE;
  }
  get slow() {
    return this.started && !this.ended && this.time >= this.slowAt;
  }

  // 少し先までの譜面を足す
  generate(upTo) {
    if (this.practice) {
      while (this.notes.length < PRACTICE_N) this.notes.push(this.note(this.bt(this.genBeat++), 'kine'));
      return;
    }
    const hard = this.mode.hard;
    const rng = this.rng;
    for (;;) {
      const b = this.genBeat;
      const t = this.bt(b);
      if (t > upTo || t > this.T - 0.5) break;
      this.genBeat += 1;
      const s = this.stage;
      const e = this.ease;
      const n = this.notes.length;
      const beatLen = this.bt(b + 1) - t;
      // 失敗が続いたときは休みを入れる
      if (e > 0 && n > 2 && rng.next() < 0.18 * e) continue;
      let handP = (hard ? 0.2 + 0.015 * s : 0.16 + 0.01 * s) * (1 - 0.3 * e);
      if (n < 6 || b - this.lastHandB < 2) handP = 0;
      if (rng.next() < handP) {
        this.lastHandB = b;
        const r = rng.next();
        // むずかしいでは、杵に見せかけて手に変わる輪と、直前まで見えない手を混ぜる
        if (hard && r < 0.35) this.notes.push(this.note(t, 'feint', { flip: 0.42 }));
        else if (hard && r < 0.65) this.notes.push(this.note(t, 'hand', { lead: 0.55 }));
        else this.notes.push(this.note(t, 'hand'));
        continue;
      }
      this.notes.push(this.note(t, 'kine'));
      // 二度打ち (むずかしいだけ)
      if (hard && t > 3 && rng.next() < (0.05 + 0.03 * s) * (1 - 0.4 * e)) {
        const gap = Math.max(0.14, beatLen / 3);
        this.notes.push(this.note(t + gap, 'kine', { pair: true }));
        continue;
      }
      // 裏拍
      const halfP = t > 3 ? (hard ? 0.1 + 0.07 * s : 0.04 + 0.06 * s) * (1 - 0.5 * e) : 0;
      if (rng.next() < halfP && b + 1 - this.lastHandB > 1) {
        const th = this.bt(b + 0.5);
        if (th < this.T - 0.5) this.notes.push(this.note(th, 'kine', { half: true }));
      }
    }
    this.notes.sort((a, b) => a.t - b.t);
  }

  note(t, type, extra = {}) {
    return { t, type, done: false, res: null, lead: this.lv.look, ...extra };
  }

  enter() {
    this.group.visible = true;
    // 縦長の画面では臼と大きな杵の振りが収まるよう引いて撮る
    const portrait = innerWidth / innerHeight < 0.8;
    const fov = portrait ? 50 : 40;
    const d = portrait ? 14.8 : 11.6;
    const y = portrait ? 3.6 : 3.2;
    this.g.world.aim(0, y, 0.4, d + 1.2, { yaw: 0, pitch: 0.62, fov, snap: true });
    this.g.world.aim(0, y, 0.4, d, { yaw: 0.0, pitch: 0.5 });
    document.body.dataset.stage = '0';
  }

  exit() {
    this.group.visible = false;
    if (this.ctx2) this.ctx2.clearRect(0, 0, this.canvas.width, this.canvas.height);
    document.body.dataset.stage = '';
    document.body.classList.remove('slowmo');
  }

  // 音の時計で進める。音が使えない端末では performance の時計を使う。
  latency() {
    const c = audio.ctx;
    return c ? (c.outputLatency || 0) + (c.baseLatency || 0) : 0;
  }
  clock() {
    if (audio.ok && this.t0) return this.fromAudio(audio.now - this.t0 - this.latency());
    return this.fromAudio(performance.now() / 1000 - this.p0);
  }

  start() {
    this.started = true;
    this.t0 = 0;
    if (audio.ok) {
      const st = audio.startMusic('pound', (b) => this.toAudio(this.bt(b)), { delay: 0.1 });
      this.t0 = st ? st.t0 : audio.now + 0.1;
    }
    this.p0 = performance.now() / 1000 + 0.1;
  }

  // 輪が手を示しているか (見せかけの輪は途中で手に変わる)
  isHand(n, t) {
    if (n.type === 'hand') return true;
    if (n.type === 'feint') return t >= n.t - n.flip;
    return false;
  }

  tap(timeStamp) {
    if (!this.started || this.ended) return;
    const lag = timeStamp ? Math.max(0, (performance.now() - timeStamp) / 1000) : 0;
    // 練習のあいだは合わせ (calib) を使わずに測る
    const t = this.clock() - lag - (this.practice ? 0 : this.calib);
    let best = null, bd = 9;
    for (const n of this.notes) {
      if (n.done) continue;
      const d = Math.abs(n.t - t);
      if (d < bd) {
        bd = d;
        best = n;
      }
      if (n.t > t + 0.3) break;
    }
    this.swingKine();
    if (best && best.type !== 'kine' && bd <= this.win.hand) {
      this.judge(best, 'ouch', t - best.t);
      return;
    }
    if (best && best.type === 'kine' && bd <= this.win.miss) {
      const w = this.win;
      // おしい: 点は少ないがコンボは続く
      const res = bd <= w.perfect ? 'perfect' : bd <= w.good ? 'good' : bd <= w.okay ? 'okay' : 'miss';
      this.judge(best, res, t - best.t);
    }
  }

  swingKine() {
    this.kineState = 'down';
    this.kineT = 0;
    this.kineFrom = this.kineA.x;
    this.kineStop = A_HIT;
    audio.play('kineWhoosh');
  }

  // 練習で出す「はやめ / おそめ」
  lean(offset) {
    const ms = Math.round(offset * 1000);
    if (Math.abs(ms) <= 15) return T.calibJust;
    return ms < 0 ? T.calibEarly(-ms) : T.calibLate(ms);
  }

  // 練習で測ったずれ (秒)。外れ値に引っぱられないよう真ん中の値を使う
  calibResult() {
    const a = this.offs.slice().sort((x, y) => x - y);
    if (a.length < 3) return null;
    const mid = a.length % 2 ? a[(a.length - 1) / 2] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2;
    return clamp(mid, -CALIB_MAX, CALIB_MAX);
  }

  judge(n, res, offset) {
    n.done = true;
    if (this.practice && res !== 'ouch') this.offs.push(offset);
    n.res = res;
    n.offset = offset;
    const g = this.g;
    const top = new THREE.Vector3(0, 2.6, 0.4);
    const off = Math.abs(offset);
    if (res === 'perfect' || res === 'good' || res === 'okay') {
      const center = res === 'perfect' && off <= this.win.center;
      this.combo++;
      this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.stat[res]++;
      if (center) this.stat.center++;
      this.hits++;
      this.missStreak = 0;
      if (++this.streakOk >= 6 && this.ease > 0) {
        this.ease--;
        this.streakOk = 0;
      }
      const base = center ? 400 : res === 'perfect' ? 300 : res === 'good' ? 120 : 50;
      const pts = Math.round(base * STAGE_MUL[this.stage] * (1 + Math.min(this.combo, 50) * 0.01));
      this.score += pts;
      // ぴったりに近いほど強く
      const q = clamp(1 - off / this.win.good, 0, 1);
      this.impact = { power: res === 'perfect' ? 1 : res === 'good' ? 0.7 : 0.5, q, center };
      if (center) {
        audio.play('centerHit', { combo: this.combo });
        haptics.buzz('center');
      } else {
        audio.play(res === 'perfect' ? 'perfectHit' : 'goodHit', { combo: this.combo, soft: res === 'okay' });
        haptics.buzz(res === 'perfect' ? 'perfect' : 'good');
      }
      const label = center ? T.center : res === 'perfect' ? T.perfect : res === 'good' ? T.good : T.okay;
      const cls = center ? 'p-center' : res === 'perfect' ? 'p-perfect' : res === 'good' ? 'p-good' : 'p-okay';
      hud.popAt(label, top, g.world.camera, { cls, sub: this.practice ? this.lean(offset) : `+${pts}`, life: 650 });
      this.burst(center ? 'center' : res);
      if (this.stage < STAGE_AT.length && this.combo >= STAGE_AT[this.stage]) this.stageUp();
      else if (this.stage === STAGE_AT.length && this.combo % 10 === 0) {
        hud.pop(T.yoisho[(this.combo / 10) % T.yoisho.length], { cls: 'p-shout', x: 0.5, y: 0.22, life: 1000 });
        voice.shout('yoisho');
      }
    } else {
      if (res === 'miss') {
        this.stat.miss++;
        audio.play('missHit');
        haptics.buzz('miss');
        this.impact = { power: 0.35, q: 0 };
        hud.popAt(T.miss, top, g.world.camera, { cls: 'p-miss', sub: this.practice ? this.lean(offset) : undefined, life: 600 });
        this.burst('miss');
      } else if (res === 'ouch') {
        this.stat.ouch++;
        this.score = Math.max(0, this.score - 200);
        audio.play('ouch');
        voice.shout(Math.random() < 0.55 ? 'kya' : 'itaQ');
        haptics.buzz('ouch');
        g.world.shake(0.75);
        hud.flash('rgba(227,23,43,0.5)', 240);
        hud.popAt(T.ouch, top, g.world.camera, { cls: 'p-ouch', life: 900 });
        this.handFly = 1;
        this.handSpin.kick(30);
        this.kineStop = A_HIT + 0.12;
        g.fx.sparks(0.6, 2.2, 0.5, 40, 'red', 7);
        this.burst('ouch');
      }
      this.failed();
    }
    hud.setCombo(this.combo);
    hud.setScore(this.score);
  }

  failed() {
    if (this.combo >= 10) hud.pop(`${this.combo} ${T.combo}`, { cls: 'p-break', x: 0.5, y: 0.3, life: 700 });
    this.combo = 0;
    this.streakOk = 0;
    this.missStreak++;
    // 続けて失敗したら段階を一つ下げる。段階がなければ譜面をやさしくする
    if (this.missStreak >= 2) {
      this.missStreak = 0;
      if (this.stage > 0) this.stageDown();
      else if (this.ease < 2) this.ease++;
    }
    hud.setCombo(0);
  }

  stageUp() {
    const g = this.g;
    this.stage++;
    this.maxStage = Math.max(this.maxStage, this.stage);
    const s = this.stage;
    const rainbow = s >= 4;
    hud.setStage(s, STAGE_MUL[s]);
    hud.pop(T.stages[s], { cls: `p-stage ${rainbow ? 'rainbow' : 'gold'}`, x: 0.5, y: 0.2, life: 1400, sub: `${T.mul}×${STAGE_MUL[s]}` });
    audio.play('stageUp', { s });
    voice.shout(s % 2 ? 'yoQ' : 'sore');
    haptics.buzz(rainbow ? 'gold' : 'milestone');
    const c = CENTER;
    g.fx.confetti(c.x, c.y + 0.8, c.z, 70 + s * 20, 7 + s * 0.4, rainbow ? RAINBOW : ['gold', 'gold', 'white', 'red']);
    if (rainbow) {
      g.fx.rainbowRings(c.x, c.y, c.z, 5, 0.7);
      g.fx.rainbowSparks(c.x, c.y + 0.2, c.z, 120, 9);
      hud.flash(RAINBOW_CSS, 420);
    } else {
      g.fx.sparks(c.x, c.y + 0.2, c.z, 90, 'gold', 9);
      g.fx.ring(c.x, c.y, c.z, '#ffd54a', 5, 0.6);
      hud.flash('rgba(255,214,90,0.45)', 260);
    }
    g.fx.petals(c.x, c.y + 5, 0, 20 + s * 8, 5);
    g.world.shake(0.45);
    g.hitStop(0.08);
    document.body.dataset.stage = String(s);
    this.musicLevel = Math.min(3, Math.ceil(s / 2));
    audio.setMusicLevel(this.musicLevel);
  }

  stageDown() {
    this.stage--;
    hud.setStage(this.stage, STAGE_MUL[this.stage]);
    hud.pop(T.stageDown, { cls: 'p-break', x: 0.5, y: 0.24, life: 900 });
    audio.play('stageDown');
    document.body.dataset.stage = String(this.stage);
    this.musicLevel = Math.min(3, Math.ceil(this.stage / 2));
    audio.setMusicLevel(this.musicLevel);
  }

  // 判定の輪がはじける表示
  burst(kind) {
    this.bursts.push({ kind, age: 0 });
    if (this.bursts.length > 8) this.bursts.shift();
  }

  // 臼の中の餅の形。つき始めは米粒が残ってでこぼこ、つくほどなめらかに。
  updateBlob() {
    const pos = this.blobGeo.attributes.position;
    const amp = 0.09 * (1 - this.smoothness) + 0.008;
    const a = pos.array, b = this.basePos;
    for (let i = 0; i < pos.count; i++) {
      const k = 1 + this.grain[i] * amp;
      a[i * 3] = b[i * 3] * k;
      a[i * 3 + 1] = b[i * 3 + 1] * k;
      a[i * 3 + 2] = b[i * 3 + 2] * k;
    }
    pos.needsUpdate = true;
    this.blobGeo.computeVertexNormals();
    this.blobMat.normalScale.setScalar(1.1 - this.smoothness * 0.8);
    this.blobMat.clearcoat = 0.05 + this.smoothness * 0.35;
    this.blobMat.sheen = 0.3 + this.smoothness * 0.6;
  }

  update(dt) {
    const g = this.g;
    if (this.started && !this.ended) this.time = this.clock();
    const t = this.time;
    if (this.started && !this.ended) this.generate(t + this.lv.look + 0.6);

    // 残り 5 秒
    if (this.slow && !this.slowSaid) {
      this.slowSaid = true;
      hud.pop(T.last5, { cls: 'p-hurry', x: 0.5, y: 0.16, life: 1200 });
      audio.play('hurry');
      audio.setMuffle(true);
      haptics.buzz('count');
      document.body.classList.add('slowmo');
    }

    // 通り過ぎたノート
    for (const n of this.notes) {
      if (n.done) continue;
      if (n.t > t - this.win.miss) break;
      n.done = true;
      if (n.type === 'kine') {
        n.res = 'late';
        this.stat.miss++;
        hud.popAt(T.miss, new THREE.Vector3(0, 2.6, 0.4), g.world.camera, { cls: 'p-miss', life: 500 });
        this.burst('miss');
        this.failed();
        hud.setCombo(this.combo);
      } else {
        n.res = 'kaeshi';
        this.stat.kaeshi++;
        const pts = Math.round(80 * STAGE_MUL[this.stage]);
        this.score += pts;
        hud.setScore(this.score);
        hud.popAt(T.nice, new THREE.Vector3(1.2, 2.9, 0.4), g.world.camera, { cls: 'p-kaeshi', sub: `+${pts}`, life: 600 });
        audio.play('pop');
        voice.shout(Math.random() < 0.6 ? 'hai' : 'ei');
        this.burst('skip');
      }
    }

    // 杵: 次の杵の輪が近づくほど高く振りかぶる
    let next = null;
    for (const n of this.notes) if (!n.done && n.type === 'kine') { next = n; break; }
    const windUp = next && this.started ? smooth(clamp(1 - (next.t - t) / 0.5, 0, 1)) : 0;
    if (this.kineState === 'down') {
      this.kineT += dt;
      const k = clamp(this.kineT / 0.035, 0, 1);
      this.kineA.x = this.kineFrom + (this.kineStop - this.kineFrom) * (k * k);
      if (k >= 1) {
        this.kineA.x = this.kineStop;
        this.kineState = 'stick';
        this.kineT = 0;
        this.onImpact();
      }
    } else if (this.kineState === 'stick') {
      this.kineT += dt;
      if (this.kineT > 0.06) {
        this.kineState = 'up';
        this.kineA.v = 9;
        audio.play('kineUp');
      }
    } else {
      this.kineA.target = A_UP + windUp * 0.3;
      this.kineA.step(dt);
    }
    this.kine.rotation.z = this.kineA.x;

    // 返し手。直前まで見えない手と、見せかけの輪の手は遅れて出てくる
    let handTarget = 0;
    for (const n of this.notes) {
      if (n.type === 'kine') continue;
      const d = n.t - t;
      if (d > 0.5) break;
      const win = n.type === 'feint' ? n.flip : n.lead < 0.6 ? 0.35 : 0.5;
      if (d > win) continue;
      if (d > -0.35) handTarget = Math.max(handTarget, d > 0 ? smooth(1 - d / win) : smooth(1 + d / 0.35));
    }
    if (this.handFly > 0) {
      this.handFly = Math.max(0, this.handFly - dt * 1.8);
      handTarget = 0;
    }
    this.handK += (handTarget - this.handK) * Math.min(1, dt * 22);
    this.hand.position.lerpVectors(this.handRest, this.handIn, this.handK);
    this.hand.position.y += this.handFly * 1.5;
    this.handSpin.step(dt);
    this.hand.rotation.set(0, 0, -0.5 + this.handK * 0.3 + this.handSpin.x * 0.1);

    // 餅の弾み
    this.blobSquash.step(dt);
    this.blobTwist.step(dt);
    const sq = this.blobSquash.x;
    const bl = this.usu.userData.blob;
    this.blobHop.step(dt);
    this.blobTilt.step(dt);
    if (bl.userData.baseY === undefined) bl.userData.baseY = bl.position.y;
    // コンボ中は拍に合わせて弾むように息をする。段階が上がるほど大きく
    const heat = Math.min(1, this.combo / 30) * 0.6 + (this.stage / STAGE_AT.length) * 0.4;
    const beatPh = this.started && !this.ended ? this.beatAt(Math.max(0, t)) % 1 : 0;
    const breathe = heat > 0.05 ? Math.sin(beatPh * Math.PI * 2) * 0.05 * heat : 0;
    const sq2 = sq * (1 + breathe);
    bl.scale.set(1 / Math.sqrt(Math.max(0.3, sq2)), sq2, 1 / Math.sqrt(Math.max(0.3, sq2)));
    bl.rotation.y = this.blobTwist.x;
    bl.rotation.z = this.blobTilt.x;
    bl.rotation.x = this.blobTilt.x * 0.6;
    bl.position.y = bl.userData.baseY + Math.max(0, this.blobHop.x);
    // 段階 2 から金色に光り、5 からは虹色に色が回る
    const st = this.stage;
    if (st >= 4) this.blobGlow.setHSL((t * 0.35) % 1, 0.9, 0.55);
    else if (st >= 1) this.blobGlow.set('#ffb020');
    if (st >= 1) {
      this.blobMat.emissive.copy(this.blobGlow);
      this.blobMat.emissiveIntensity = (st >= 4 ? 0.22 : 0.06 * st) * (0.7 + 0.3 * Math.sin(beatPh * Math.PI * 2));
    } else this.blobMat.emissiveIntensity = 0;

    this.drawRings(t, dt);

    hud.setTimer(this.started ? this.T - Math.max(0, t) : this.T, this.T);
    if (this.started && !this.ended && t >= this.T) {
      this.ended = true;
      audio.setMuffle(false);
      document.body.classList.remove('slowmo');
      return 'end';
    }
    return null;
  }

  // 餅の中央へ縮む輪。2D の重ね絵に描く。
  drawRings(t, dt) {
    const cv = this.canvas, ctx = this.ctx2;
    if (!cv || !ctx) return;
    const W = cv.clientWidth, H = cv.clientHeight;
    const dpr = Math.min(this.g.world.quality === 'low' ? 1 : 1.5, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!this.group.visible || !this.started) return;
    const cam = this.g.world.camera;
    const p = CENTER.clone().project(cam);
    const q = new THREE.Vector3(CENTER.x + 0.95, CENTER.y, CENTER.z).project(cam);
    const cx = (p.x * 0.5 + 0.5) * W, cy = (-p.y * 0.5 + 0.5) * H;
    const R = clamp(Math.abs((q.x - p.x) * 0.5 * W), 34, 92);
    const Rmax = R + Math.min(W, H) * 0.42;
    this.ringCenter = [cx, cy, R];
    const s = this.stage;
    const time = performance.now() / 1000;

    // 判定の輪。段階が上がると金、虹になる
    ctx.save();
    ctx.translate(cx, cy);
    ctx.lineWidth = 5;
    if (s >= 4) {
      const grad = ctx.createConicGradient(time * 2, 0, 0);
      ['#ff3b4a', '#ff9a2e', '#ffe14d', '#46d66f', '#4b93ff', '#b45bff', '#ff3b4a'].forEach((c, i) => grad.addColorStop(i / 6, c));
      ctx.strokeStyle = grad;
    } else ctx.strokeStyle = s >= 1 ? '#ffd54a' : '#fffaf0';
    // 光のにじみは shadowBlur を使わず、太い半透明の線を下に重ねて描く (端末で重いため)
    const ss = ctx.strokeStyle;
    ctx.strokeStyle = s >= 1 ? 'rgba(255,210,80,0.28)' : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 14 + s * 3;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = ss;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(0, 0, R, 0, Math.PI * 2);
    ctx.stroke();
    // 回る目盛り
    ctx.rotate(time * (0.6 + s * 0.25));
    ctx.fillStyle = s >= 1 ? '#ffd54a' : 'rgba(255,250,240,0.8)';
    for (let i = 0; i < 8; i++) {
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(R + 6, -2, 8, 4);
    }
    ctx.restore();

    // 近づいてくる輪。遠いものから描く
    const items = [];
    for (const n of this.notes) {
      const d = n.t - t;
      if (d > n.lead && d > this.lv.look) break;
      if (d > n.lead) continue;
      if (n.done || d < -0.12) continue;
      items.push(n);
    }
    for (let i = items.length - 1; i >= 0; i--) {
      const n = items[i];
      const d = n.t - t;
      const k = clamp(d / this.lv.look, -0.2, 1);
      const r = R + (Rmax - R) * k;
      const fadeIn = clamp((n.lead - d) / 0.15, 0, 1);
      const hand = this.isHand(n, t);
      ctx.save();
      ctx.globalAlpha = fadeIn * (d < 0 ? clamp(1 + d / 0.12, 0, 1) : 1);
      if (hand) {
        ctx.setLineDash([10, 8]);
        ctx.lineWidth = 6;
        ctx.strokeStyle = '#fffaf0';
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        // 見せかけの輪が手に変わった瞬間、赤くはじけさせる
        if (n.type === 'feint' && d > n.flip - 0.14) {
          ctx.strokeStyle = '#ff3048';
          ctx.lineWidth = 10;
          ctx.globalAlpha = clamp(1 - (n.flip - d) / 0.14, 0, 1);
          ctx.beginPath();
          ctx.arc(cx, cy, r + 10, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = fadeIn;
        }
        // 輪の上に手の印
        const sz = 34;
        ctx.translate(cx - sz / 2, cy - r - sz / 2);
        ctx.fillStyle = '#fffaf0';
        ctx.beginPath();
        ctx.arc(sz / 2, sz / 2, sz * 0.66, 0, Math.PI * 2);
        ctx.fill();
        ctx.scale(sz / 64, sz / 64);
        ctx.fillStyle = '#f3c9a8';
        ctx.strokeStyle = '#d5121e';
        ctx.lineWidth = 5;
        ctx.fill(this.handPath);
        ctx.stroke(this.handPath);
      } else {
        const pair = n.pair;
        ctx.lineWidth = pair ? 7 : n.half ? 5 : 8;
        ctx.strokeStyle = pair ? '#ffd54a' : '#e3172b';
        const sc = ctx.strokeStyle, lw = ctx.lineWidth;
        ctx.strokeStyle = 'rgba(0,0,0,0.28)';
        ctx.lineWidth = lw + 6;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = sc;
        ctx.lineWidth = lw;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#fffaf0';
        ctx.beginPath();
        ctx.arc(cx, cy, r + 6, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // はじける輪
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.age += dt;
      const life = b.kind === 'center' ? 0.5 : 0.35;
      if (b.age > life) {
        this.bursts.splice(i, 1);
        continue;
      }
      const k = b.age / life;
      const e = 1 - (1 - k) ** 3;
      ctx.save();
      ctx.globalAlpha = 1 - k;
      const col = { center: '#fff3b0', perfect: '#ffd54a', good: '#fffaf0', okay: '#d8cbb8', miss: '#8a7a70', ouch: '#ff3048', skip: '#9be7a8' }[b.kind];
      ctx.strokeStyle = col;
      ctx.lineWidth = b.kind === 'center' ? 14 * (1 - k) + 2 : 8 * (1 - k) + 2;
      const grow = b.kind === 'center' ? 2.2 : b.kind === 'miss' ? 0.5 : 1.2;
      ctx.beginPath();
      ctx.arc(cx, cy, R * (1 + e * grow), 0, Math.PI * 2);
      ctx.stroke();
      if (b.kind === 'center' && s >= 4) {
        ctx.strokeStyle = '#4b93ff';
        ctx.beginPath();
        ctx.arc(cx, cy, R * (1 + e * 1.6), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  onImpact() {
    const g = this.g;
    const imp = this.impact;
    this.impact = null;
    audio.play('pettan', { power: imp ? imp.power : 0.4 });
    const c = CENTER;
    if (!imp) {
      // 空振り
      this.blobSquash.kick(-2);
      g.fx.powder(c.x, 1.9, c.z, 8, 1.5);
      g.world.shake(0.14);
      return;
    }
    const p = imp.power;
    const q = imp.q ?? 0;
    const s = this.stage;
    // 段階とコンボで潰れ方、跳ね方、ねじれを大きくする
    const wild = Math.min(1, s / 6 + this.combo / 60);
    this.blobSquash.x = 1 - (0.45 + 0.15 * wild) * p;
    this.blobSquash.v = -2 - 3 * wild;
    this.blobTwist.kick((Math.random() - 0.5) * (3 + 9 * wild));
    if (wild > 0.1) {
      this.blobHop.kick(1.2 * wild * p);
      this.blobTilt.kick((Math.random() - 0.5) * 2.2 * wild);
    }
    g.fx.powder(c.x, 1.85, c.z, Math.round(26 * p), 1.8 * p + 0.6);
    if (imp.center) {
      // ど真ん中: いちばん派手に
      g.fx.sparks(c.x, 1.95, c.z, 90, 'gold', 10);
      if (s >= 4) g.fx.rainbowSparks(c.x, 2, c.z, 60, 9);
      g.fx.confetti(c.x, 2.4, c.z, 40 + s * 6, 8, s >= 4 ? RAINBOW : ['gold', 'red', 'white']);
      g.fx.ring(c.x, 1.9, c.z, '#fff3b0', 4.6, 0.4);
      g.fx.ring(c.x, 1.92, c.z, '#ffd54a', 3.2, 0.3);
      g.world.shake(0.62);
      g.world.punch(7);
      g.hitStop(0.07);
      hud.flash('rgba(255,240,190,0.5)', 160);
    } else if (p >= 1) {
      g.fx.sparks(c.x, 1.95, c.z, Math.round(30 + 30 * q), 'gold', 7 + q * 2);
      g.fx.confetti(c.x, 2.4, c.z, Math.round(10 + 20 * q), 6, ['gold', 'red', 'white']);
      g.fx.ring(c.x, 1.9, c.z, '#ffe2a0', 3.4, 0.34);
      g.world.shake(0.4 + 0.12 * q);
      g.world.punch(5);
      g.hitStop(0.05);
      if (this.combo % 5 === 0) hud.flash('rgba(255,236,190,0.35)', 120);
    } else if (p >= 0.6) {
      g.fx.ring(c.x, 1.9, c.z, '#ffffff', 2.6, 0.3);
      g.fx.sparks(c.x, 1.95, c.z, Math.round(10 + 14 * q), 'white', 5);
      g.world.shake(0.26 + 0.08 * q);
      g.world.punch(3);
    } else {
      g.world.shake(0.14);
    }
    if (p >= 0.6) {
      this.smoothness = Math.min(1, this.hits / (this.T * 1.3));
      this.updateBlob();
    }
  }

  results() {
    const kineNotes = this.notes.filter((n) => n.type === 'kine' && n.t <= this.T).length;
    const acc = kineNotes ? (this.stat.perfect + this.stat.good * 0.6 + this.stat.okay * 0.3) / kineNotes : 0;
    const neba = acc >= 0.92 ? 3 : acc >= 0.75 ? 2 : acc >= 0.5 ? 1 : 0;
    return {
      score: this.score,
      ...this.stat,
      maxCombo: this.maxCombo,
      maxStage: this.maxStage,
      notes: kineNotes,
      acc,
      neba,
      hard: !!this.mode.hard,
      goldChance: Math.min(0.12, 0.03 + this.maxCombo * 0.002 * (30 / this.T)),
    };
  }
}
