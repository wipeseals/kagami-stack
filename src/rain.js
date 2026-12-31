// タイトルの隠し遊び。画面を続けて叩くと、上からおもちが降ってくる。
import * as THREE from 'three';
import { makeMochi, MOCHI_TYPES } from './models.js';
import { audio } from './audio.js';
import { haptics } from './haptics.js';
import { hud } from './hud.js';
import { T } from './text.js';
import { clamp } from './util.js';

const KINDS = ['shiro', 'shiro', 'yomogi', 'sakura', 'beni', 'mame', 'kaku', 'koge', 'kinako', 'anko', 'zunda', 'natto', 'chibi', 'dekai', 'kin'];
const MAX = 40;
const WAKE_TAPS = 4; // この回数を
const WAKE_SEC = 1.2; // この秒数のうちに叩くと降り出す

export class Rain {
  constructor(g) {
    this.g = g;
    this.items = [];
    this.taps = [];
    this.on = false;
    this.total = 0;
    this.said = new Set();
  }

  reset() {
    for (const m of this.items) this.g.world.scene.remove(m.obj);
    this.items = [];
    this.taps = [];
    this.on = false;
    this.total = 0;
    this.said.clear();
  }

  // 叩いた時刻 (秒) と画面上の横位置 (0..1)
  tap(now, fx01 = 0.5) {
    this.taps.push(now);
    this.taps = this.taps.filter((t) => now - t <= WAKE_SEC);
    if (!this.on && this.taps.length >= WAKE_TAPS) {
      this.on = true;
      this.total = 0;
    }
    if (!this.on) return false;
    const fast = this.taps.length;
    const n = fast >= 10 ? 3 : fast >= 6 ? 2 : 1;
    for (let i = 0; i < n; i++) this.spawn(fx01);
    audio.play('rain', { i: this.total });
    haptics.buzz('rain');
    if (this.total >= 12 && !this.said.has(12)) {
      this.said.add(12);
      hud.pop(T.rainMore, { cls: 'p-dan', x: 0.5, y: 0.45, life: 1100 });
    }
    if (this.total >= MAX && !this.said.has(MAX)) {
      this.said.add(MAX);
      hud.pop(T.rainMax, { cls: 'p-gold', x: 0.5, y: 0.45, life: 1500 });
      this.g.fx.confetti(0, 7, 0, 160, 9);
      audio.play('fanfare');
    }
    return true;
  }

  spawn(fx01) {
    const g = this.g;
    if (this.items.length >= MAX) {
      const old = this.items.shift();
      g.world.scene.remove(old.obj);
    }
    const kind = KINDS[Math.floor(Math.random() * KINDS.length)];
    const ty = MOCHI_TYPES[kind];
    const obj = makeMochi(kind, { yaki: 1 + Math.floor(Math.random() * 3) });
    // 叩いた横位置のあたりに、カメラの見ている範囲で出す
    const x = clamp((fx01 - 0.5) * 8 + (Math.random() - 0.5) * 1.6, -4.5, 4.5);
    const z = (Math.random() - 0.5) * 3 - 0.4;
    obj.position.set(x, 9 + Math.random() * 3, z);
    obj.rotation.set(Math.random() - 0.5, Math.random() * 6, Math.random() - 0.5);
    g.world.scene.add(obj);
    this.items.push({ obj, r: ty.r, h: ty.h, v: new THREE.Vector3((Math.random() - 0.5) * 1.5, -2, 0), w: (Math.random() - 0.5) * 4, rest: false, kind });
    this.total++;
  }

  // towerX, towerTop: 飾りの鏡餅に当たったら弾く
  update(dt, towerX = 0, towerTop = 0, towerR = 1.4) {
    if (!this.items.length || dt <= 0) return;
    const it = this.items;
    for (const m of it) {
      const p = m.obj.position;
      m.v.y -= 20 * dt;
      p.addScaledVector(m.v, dt);
      m.obj.rotation.y += m.w * dt;
      const half = m.h * 0.5;
      // 床
      if (p.y < half) {
        p.y = half;
        if (m.v.y < -3) {
          this.g.fx.powder(p.x, 0.1, p.z, 6, 1.2);
          if (!m.landed) audio.play('land', { heavy: m.r * 0.6 });
          m.landed = true;
        }
        m.v.y = -m.v.y * 0.32;
        m.v.x *= 0.7;
        m.v.z *= 0.7;
        m.w *= 0.6;
        m.obj.rotation.x *= 0.8;
        m.obj.rotation.z *= 0.8;
      }
      // 飾りの鏡餅の柱
      const dx = p.x - towerX;
      if (p.y - half < towerTop && Math.abs(dx) < towerR + m.r * 0.8 && Math.abs(p.z) < towerR) {
        const s = Math.sign(dx) || 1;
        if (p.y - half > towerTop - 0.4 && m.v.y < 0) {
          p.y = towerTop + half;
          m.v.y = -m.v.y * 0.4;
          m.v.x += s * 1.6;
        } else {
          p.x = towerX + s * (towerR + m.r * 0.8);
          m.v.x = Math.abs(m.v.x) * s * 0.5;
        }
      }
    }
    // おもち同士。押し合って積み重なる
    for (let i = 0; i < it.length; i++) {
      for (let j = i + 1; j < it.length; j++) {
        const a = it[i].obj.position, b = it[j].obj.position;
        const rr = (it[i].r + it[j].r) * 0.72;
        const dx = b.x - a.x, dy = (b.y - a.y) * 1.6, dz = b.z - a.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= rr * rr || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const push = (rr - d) / d * 0.5;
        a.x -= dx * push;
        a.y -= (dy / 1.6) * push;
        a.z -= dz * push;
        b.x += dx * push;
        b.y += (dy / 1.6) * push;
        b.z += dz * push;
        const va = it[i].v, vb = it[j].v;
        const avgY = (va.y + vb.y) * 0.5;
        va.y = vb.y = avgY * 0.6;
      }
    }
  }
}
