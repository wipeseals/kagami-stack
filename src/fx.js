// 3D の演出: 粉や火花の粒、紙吹雪、衝撃の輪、花火。
import * as THREE from 'three';
import { softDot, petalTexture } from './textures.js';

const PALETTE = {
  red: new THREE.Color('#e3172b'),
  white: new THREE.Color('#fffaf0'),
  gold: new THREE.Color('#ffc53d'),
  pink: new THREE.Color('#ff8fb0'),
  green: new THREE.Color('#7bbf4a'),
  // 虹の段階で使う色
  orange: new THREE.Color('#ff8a1f'),
  yellow: new THREE.Color('#ffe14d'),
  leaf: new THREE.Color('#3fcf6f'),
  blue: new THREE.Color('#3f8cff'),
  purple: new THREE.Color('#b45bff'),
  ink: new THREE.Color('#1a0d08'),
};
export const RAINBOW = ['red', 'orange', 'yellow', 'leaf', 'blue', 'purple'];
const RAINBOW_HEX = ['#ff3b4a', '#ff9a2e', '#ffe14d', '#46d66f', '#4b93ff', '#b45bff'];

// 粒。位置・速さ・色・大きさ・寿命を配列で持ち、毎フレーム詰めて描く。
class Particles {
  constructor(scene, max, { additive = true } = {}) {
    this.max = max;
    this.n = 0;
    this.p = new Float32Array(max * 3);
    this.v = new Float32Array(max * 3);
    this.c = new Float32Array(max * 3);
    this.s = new Float32Array(max);
    this.life = new Float32Array(max);
    this.age = new Float32Array(max);
    this.g = new Float32Array(max);
    this.drag = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(new Float32Array(max * 3), 3);
    this.aCol = new THREE.BufferAttribute(new Float32Array(max * 3), 3);
    this.aSize = new THREE.BufferAttribute(new Float32Array(max), 1);
    this.aAlpha = new THREE.BufferAttribute(new Float32Array(max), 1);
    for (const a of [this.aPos, this.aCol, this.aSize, this.aAlpha]) a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aPos);
    geo.setAttribute('color', this.aCol);
    geo.setAttribute('size', this.aSize);
    geo.setAttribute('alpha', this.aAlpha);
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: softDot() }, scale: { value: 400 } },
      vertexShader: `
        attribute float size; attribute float alpha; attribute vec3 color;
        varying vec3 vC; varying float vA; uniform float scale;
        void main(){ vC = color; vA = alpha;
          vec4 mv = modelViewMatrix * vec4(position,1.0);
          gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `
        uniform sampler2D map; varying vec3 vC; varying float vA;
        void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vC * t.rgb, t.a * vA); }`,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }
  emit(x, y, z, vx, vy, vz, color, size, life, gravity = -9, drag = 1.5) {
    let i = this.n;
    if (i >= this.max) {
      i = Math.floor(Math.random() * this.max);
    } else this.n++;
    this.p.set([x, y, z], i * 3);
    this.v.set([vx, vy, vz], i * 3);
    this.c.set([color.r, color.g, color.b], i * 3);
    this.s[i] = size;
    this.life[i] = life;
    this.age[i] = 0;
    this.g[i] = gravity;
    this.drag[i] = drag;
  }
  update(dt) {
    let w = 0;
    for (let i = 0; i < this.n; i++) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) continue;
      if (w !== i) {
        this.p.copyWithin(w * 3, i * 3, i * 3 + 3);
        this.v.copyWithin(w * 3, i * 3, i * 3 + 3);
        this.c.copyWithin(w * 3, i * 3, i * 3 + 3);
        this.s[w] = this.s[i]; this.life[w] = this.life[i]; this.age[w] = this.age[i];
        this.g[w] = this.g[i]; this.drag[w] = this.drag[i];
      }
      const k = Math.exp(-this.drag[w] * dt);
      const j = w * 3;
      this.v[j] *= k; this.v[j + 1] = this.v[j + 1] * k + this.g[w] * dt; this.v[j + 2] *= k;
      this.p[j] += this.v[j] * dt; this.p[j + 1] += this.v[j + 1] * dt; this.p[j + 2] += this.v[j + 2] * dt;
      w++;
    }
    this.n = w;
    const P = this.aPos.array, C = this.aCol.array, S = this.aSize.array, A = this.aAlpha.array;
    for (let i = 0; i < w; i++) {
      const t = this.age[i] / this.life[i];
      P[i * 3] = this.p[i * 3]; P[i * 3 + 1] = this.p[i * 3 + 1]; P[i * 3 + 2] = this.p[i * 3 + 2];
      C[i * 3] = this.c[i * 3]; C[i * 3 + 1] = this.c[i * 3 + 1]; C[i * 3 + 2] = this.c[i * 3 + 2];
      S[i] = this.s[i] * (t < 0.1 ? t / 0.1 : 1 - (t - 0.1) * 0.5);
      A[i] = 1 - t * t;
    }
    this.points.geometry.setDrawRange(0, w);
    for (const a of [this.aPos, this.aCol, this.aSize, this.aAlpha]) a.needsUpdate = true;
  }
}

// 紙吹雪と花びら。板をひらひら回しながら落とす。
class Confetti {
  constructor(scene, max = 500) {
    this.max = max;
    this.items = [];
    const geo = new THREE.PlaneGeometry(0.16, 0.1);
    const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.5, metalness: 0.2 });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    const pgeo = new THREE.PlaneGeometry(0.2, 0.2);
    const pmat = new THREE.MeshStandardMaterial({ map: petalTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.7 });
    this.petals = new THREE.InstancedMesh(pgeo, pmat, 200);
    this.petals.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.petals.count = 0;
    this.petals.frustumCulled = false;
    scene.add(this.petals);
    this.petalItems = [];
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.e = new THREE.Euler();
    this.sc = new THREE.Vector3(1, 1, 1);
    this.pos = new THREE.Vector3();
  }
  burst(x, y, z, n, power = 6, kinds = ['red', 'white', 'gold']) {
    for (let i = 0; i < n; i++) {
      if (this.items.length >= this.max) this.items.shift();
      const a = Math.random() * Math.PI * 2;
      const up = 0.4 + Math.random() * 0.9;
      const sp = power * (0.4 + Math.random() * 0.6);
      this.items.push({
        p: [x, y, z],
        v: [Math.cos(a) * sp * 0.7, up * sp, Math.sin(a) * sp * 0.5],
        r: [Math.random() * 6, Math.random() * 6, Math.random() * 6],
        w: [(Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14],
        c: PALETTE[kinds[i % kinds.length]] || PALETTE.gold,
        age: 0, life: 3 + Math.random() * 2,
      });
    }
  }
  petalRain(x, y, z, n, spread = 4) {
    for (let i = 0; i < n; i++) {
      if (this.petalItems.length >= 200) this.petalItems.shift();
      this.petalItems.push({
        p: [x + (Math.random() - 0.5) * spread * 2, y + Math.random() * 3, z + (Math.random() - 0.5) * spread],
        v: [0, -0.6 - Math.random() * 0.6, 0],
        r: [Math.random() * 6, Math.random() * 6, Math.random() * 6],
        w: [(Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4],
        c: Math.random() < 0.5 ? PALETTE.pink : PALETTE.white,
        age: 0, life: 5 + Math.random() * 2, petal: true,
      });
    }
  }
  _step(list, mesh, dt, t) {
    let k = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      const it = list[i];
      it.age += dt;
      if (it.age > it.life) {
        list.splice(i, 1);
        continue;
      }
      const drag = it.petal ? 1.2 : 2.6;
      const f = Math.exp(-drag * dt);
      it.v[0] = it.v[0] * f + Math.sin(t * 3 + i) * 0.6 * dt;
      it.v[1] = it.v[1] * f - (it.petal ? 0.8 : 6) * dt;
      it.v[2] *= f;
      if (!it.petal) it.v[1] = Math.max(it.v[1], -2.2);
      for (let j = 0; j < 3; j++) {
        it.p[j] += it.v[j] * dt;
        it.r[j] += it.w[j] * dt;
      }
    }
    for (const it of list) {
      this.pos.set(it.p[0], it.p[1], it.p[2]);
      this.e.set(it.r[0], it.r[1], it.r[2]);
      this.q.setFromEuler(this.e);
      const fade = Math.min(1, (it.life - it.age) * 2);
      this.sc.setScalar(fade);
      this.m.compose(this.pos, this.q, this.sc);
      mesh.setMatrixAt(k, this.m);
      mesh.setColorAt(k, it.c);
      k++;
    }
    mesh.count = k;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
  update(dt, t) {
    this._step(this.items, this.mesh, dt, t);
    this._step(this.petalItems, this.petals, dt, t);
  }
}

// 衝撃の輪。地面と平行に広がって消える。
class Rings {
  constructor(scene, n = 12) {
    this.pool = [];
    const geo = new THREE.RingGeometry(0.85, 1, 64);
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
        color: '#fff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      }));
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      scene.add(m);
      this.pool.push({ m, age: 0, life: 0, r0: 1, r1: 1 });
    }
  }
  spawn(x, y, z, color = '#fff', r0 = 0.6, r1 = 3.5, life = 0.45, vertical = false) {
    const it = this.pool.find((p) => p.age >= p.life) || this.pool[0];
    it.m.position.set(x, y, z);
    it.m.material.color.set(color);
    it.m.rotation.set(vertical ? 0 : -Math.PI / 2, 0, 0);
    it.age = 0;
    it.life = life;
    it.r0 = r0;
    it.r1 = r1;
    it.m.visible = true;
  }
  update(dt) {
    for (const it of this.pool) {
      if (it.age >= it.life) {
        it.m.visible = false;
        continue;
      }
      it.age += dt;
      const t = Math.min(1, it.age / it.life);
      const e = 1 - (1 - t) ** 3;
      it.m.scale.setScalar(it.r0 + (it.r1 - it.r0) * e);
      it.m.material.opacity = (1 - t) * 0.6;
    }
  }
}

export function createFx(scene) {
  const glow = new Particles(scene, 1500, { additive: true });
  const dust = new Particles(scene, 800, { additive: false });
  const confetti = new Confetti(scene, 900);
  const rings = new Rings(scene);
  let t = 0;
  const rockets = [];

  const fx = {
    // 打ち粉がふわっと舞う
    powder(x, y, z, n = 40, power = 3) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = power * (0.3 + Math.random());
        dust.emit(x, y, z, Math.cos(a) * sp, Math.random() * power * 0.8, Math.sin(a) * sp * 0.6,
          PALETTE.white, 0.25 + Math.random() * 0.35, 0.6 + Math.random() * 0.6, -1.5, 3);
      }
    },
    sparks(x, y, z, n = 40, color = 'gold', power = 7) {
      const c = PALETTE[color] || PALETTE.gold;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const el = Math.random() * Math.PI * 0.5;
        const sp = power * (0.4 + Math.random() * 0.8);
        glow.emit(x, y, z, Math.cos(a) * Math.cos(el) * sp, Math.sin(el) * sp + 2, Math.sin(a) * Math.cos(el) * sp,
          c, 0.12 + Math.random() * 0.12, 0.4 + Math.random() * 0.5, -10, 2.2);
      }
    },
    ring(x, y, z, color, r1, life) {
      rings.spawn(x, y, z, color, 0.5, r1, life);
    },
    // 色をずらして重ねる虹の輪
    rainbowRings(x, y, z, r1 = 4, life = 0.6) {
      RAINBOW_HEX.forEach((c, i) => rings.spawn(x, y + i * 0.02, z, c, 0.4 + i * 0.12, r1 + i * 0.35, life + i * 0.05));
    },
    rainbowSparks(x, y, z, n = 90, power = 8) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const el = Math.random() * Math.PI * 0.5;
        const sp = power * (0.4 + Math.random() * 0.8);
        glow.emit(x, y, z, Math.cos(a) * Math.cos(el) * sp, Math.sin(el) * sp + 2, Math.sin(a) * Math.cos(el) * sp,
          PALETTE[RAINBOW[i % RAINBOW.length]], 0.14 + Math.random() * 0.12, 0.5 + Math.random() * 0.6, -9, 2);
      }
    },
    confetti(x, y, z, n = 80, power = 7, kinds) {
      confetti.burst(x, y, z, n, power, kinds);
    },
    petals(x, y, z, n = 40, spread = 4) {
      confetti.petalRain(x, y, z, n, spread);
    },
    // 打ち上げ花火。上がってから開く。
    firework(x, y, z, color, onBurst) {
      rockets.push({ p: [x, 0.5, z], v: [(Math.random() - 0.5) * 1.5, 13 + Math.random() * 3, 0], ty: y, color, onBurst });
    },
    burstAt(x, y, z, color = 'gold', n = 160) {
      const cols = color === 'mix' ? ['red', 'white', 'gold'] : [color];
      for (let i = 0; i < n; i++) {
        const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(1 - u * u);
        const sp = 6 + Math.random() * 1.2;
        glow.emit(x, y, z, r * Math.cos(a) * sp, u * sp, r * Math.sin(a) * sp, PALETTE[cols[i % cols.length]],
          0.2, 1.3 + Math.random() * 0.5, -3, 1.4);
      }
      rings.spawn(x, y, z, '#ffe8a8', 0.3, 4, 0.5, true);
    },
    update(dt) {
      t += dt;
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.v[1] -= 9 * dt;
        for (let j = 0; j < 3; j++) r.p[j] += r.v[j] * dt;
        glow.emit(r.p[0], r.p[1], r.p[2], (Math.random() - 0.5), -1, 0, PALETTE.gold, 0.12, 0.4, -2, 2);
        if (r.p[1] >= r.ty || r.v[1] < 1) {
          fx.burstAt(r.p[0], r.p[1], r.p[2], r.color);
          r.onBurst?.();
          rockets.splice(i, 1);
        }
      }
      glow.update(dt);
      dust.update(dt);
      confetti.update(dt, t);
      rings.update(dt);
    },
    clear() {
      glow.n = 0;
      dust.n = 0;
      confetti.items.length = 0;
      confetti.petalItems.length = 0;
      rockets.length = 0;
    },
    counts: () => ({ glow: glow.n, dust: dust.n, confetti: confetti.items.length, petals: confetti.petalItems.length }),
  };
  return fx;
}
