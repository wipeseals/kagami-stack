// 画面に重ねる文字と数字。動きは CSS の keyframes で付ける。
import * as THREE from 'three';
import { fmt } from './util.js';

const $ = (id) => document.getElementById(id);
const v3 = new THREE.Vector3();

export const hud = {
  $,
  // 決めの文字を叩きつけるように出す。x, y は画面に対する割合。
  pop(text, { cls = '', x = 0.5, y = 0.4, life = 900, sub = '' } = {}) {
    const layer = $('pops');
    if (!layer) return null;
    const d = document.createElement('div');
    d.className = `pop ${cls}`;
    d.style.left = `${x * 100}%`;
    d.style.top = `${y * 100}%`;
    d.style.setProperty('--tilt', `${(Math.random() - 0.5) * 10}deg`);
    const main = document.createElement('span');
    main.className = 'pop-main';
    main.textContent = text;
    d.appendChild(main);
    if (sub) {
      const s = document.createElement('span');
      s.className = 'pop-sub';
      s.textContent = sub;
      d.appendChild(s);
    }
    layer.appendChild(d);
    // 文字が画面の端で切れないよう、幅を測って中心をずらす
    const W = layer.clientWidth || innerWidth;
    // 出るときに一瞬 1.7 倍ほどまで膨らむので、その幅でも画面に収まる大きさにする
    const PEAK = 1.7;
    const fit = Math.min(1, (W - 16) / (d.offsetWidth * PEAK));
    if (fit < 1) d.style.transform = `scale(${fit.toFixed(3)})`;
    const half = Math.min(W / 2, d.offsetWidth * fit * PEAK / 2 + 8);
    const px = Math.min(W - half, Math.max(half, x * W));
    d.style.left = `${px}px`;
    setTimeout(() => d.remove(), life);
    return d;
  },
  // 3D の位置の上に出す
  popAt(text, pos, camera, opts = {}) {
    v3.copy(pos).project(camera);
    const x = Math.min(0.85, Math.max(0.15, v3.x * 0.5 + 0.5));
    // 判定の文字は手元の餅にかぶらないよう、その位置より少し上に出す
    const y = Math.min(0.85, Math.max(0.12, -v3.y * 0.5 + 0.5 - (opts.lift ?? 0.09)));
    return this.pop(text, { ...opts, x, y });
  },
  // 画面のふちを一瞬光らせる
  flash(color = 'rgba(255,240,200,0.55)', ms = 160) {
    const f = $('flash');
    if (!f) return;
    f.style.background = color;
    f.classList.remove('on');
    void f.offsetWidth;
    f.classList.add('on');
    f.style.animationDuration = `${ms}ms`;
  },
  bump(el) {
    if (!el) return;
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
  },
  setScore(n) {
    const el = $('score-num');
    if (!el) return;
    const s = fmt(n);
    if (el.textContent !== s) {
      el.textContent = s;
      this.bump($('score'));
    }
  },
  setTimer(left, total) {
    const el = $('timer-num');
    if (!el) return;
    const s = String(Math.max(0, Math.ceil(left)));
    if (el.textContent !== s) {
      el.textContent = s;
      if (left <= 10) this.bump($('timer'));
    }
    $('timer').classList.toggle('hurry', left <= 10);
    const ring = $('timer-ring');
    if (ring) ring.style.setProperty('--p', String(Math.max(0, left / total)));
  },
  // コンボの段階と倍率の札
  setStage(s, mul) {
    const el = $('stage-chip');
    if (!el) return;
    el.classList.toggle('show', s > 0);
    el.dataset.s = String(s);
    const n = $('stage-mul');
    if (n) n.textContent = `×${mul}`;
    if (s > 0) this.bump(el);
  },
  setCombo(n) {
    const el = $('combo');
    if (!el) return;
    if (n < 3) {
      el.classList.remove('show');
      return;
    }
    el.classList.add('show');
    $('combo-num').textContent = n;
    this.bump(el);
    el.classList.toggle('hot', n >= 10);
  },
  show(id, on = true) {
    const el = $(id);
    if (el) el.classList.toggle('show', on);
  },
  // 数字を数え上げる
  countUp(el, to, ms, onTick) {
    return new Promise((res) => {
      const t0 = performance.now();
      let last = -1;
      const step = () => {
        const t = Math.min(1, (performance.now() - t0) / ms);
        const e = 1 - (1 - t) ** 3;
        const v = Math.round(to * e);
        el.textContent = fmt(v);
        const q = Math.floor(t * 14);
        if (q !== last) {
          last = q;
          onTick?.(q);
        }
        if (t < 1) requestAnimationFrame(step);
        else res();
      };
      step();
    });
  },
};

// 杵と手のアイコン。絵文字はフォントや端末で見た目が変わるので使わない。
export const ICONS = {
  kine: `<svg viewBox="0 0 64 64" aria-hidden="true"><g transform="rotate(-35 32 32)"><rect x="29" y="22" width="6" height="38" rx="3" fill="#6b3b1f"/><rect x="14" y="8" width="36" height="18" rx="5" fill="#8a4a24"/><rect x="14" y="8" width="5" height="18" rx="2" fill="#e8c99a"/><rect x="45" y="8" width="5" height="18" rx="2" fill="#e8c99a"/></g></svg>`,
  hand: `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M20 54c-4-6-8-14-8-20 0-3 4-4 6-1l4 6V14c0-3 5-3 5 0v16-20c0-3 5-3 5 0v20-18c0-3 5-3 5 0v18-14c0-3 5-3 5 0v24c0 10-5 18-12 20z" fill="#f3c9a8" stroke="#7a3a22" stroke-width="2.5" stroke-linejoin="round"/></svg>`,
};
