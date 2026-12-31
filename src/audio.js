// 効果音と BGM はすべて Web Audio でその場で合成する。音源ファイルは使わない。

// 陽音階 (レ ミ ソ ラ シ) を基準にした周波数表。正月らしい明るい五音。
const YO = [293.66, 329.63, 392.0, 440.0, 493.88];
export function yo(step) {
  const oct = Math.floor(step / 5);
  const i = ((step % 5) + 5) % 5;
  return YO[i] * 2 ** oct;
}

class Audio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.musicOn = null;
    this.plucks = new Map();
  }

  // 最初のタップで呼ぶ。ブラウザは操作なしに音を出させない。
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch {
      return;
    }
    const c = this.ctx;
    this.out = c.createDynamicsCompressor();
    this.out.threshold.value = -14;
    this.out.ratio.value = 4;
    this.out.connect(c.destination);
    this.master = c.createGain();
    this.master.gain.value = this.enabled ? 0.9 : 0;
    this.master.connect(this.out);
    this.sfx = c.createGain();
    this.sfx.gain.value = 1;
    this.sfx.connect(this.master);
    this.bgm = c.createGain();
    this.bgm.gain.value = 0.42;
    // 終わり際にこもらせるための低域通過
    this.bgmLp = c.createBiquadFilter();
    this.bgmLp.type = 'lowpass';
    this.bgmLp.frequency.value = 18000;
    this.bgm.connect(this.bgmLp).connect(this.master);
    // 広がりを出す簡単な残響。畳の部屋くらいの短いもの。
    this.verb = c.createConvolver();
    this.verb.buffer = this.makeImpulse(1.4, 2.6);
    this.verbIn = c.createGain();
    this.verbIn.gain.value = 0.28;
    this.verbIn.connect(this.verb);
    this.verb.connect(this.master);
    this.noise = this.makeNoise();
    if (c.state === 'suspended') c.resume().catch(() => {});
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.master) this.master.gain.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, 0.02);
  }

  get now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  get ok() {
    return !!this.ctx;
  }

  makeNoise() {
    const c = this.ctx;
    const b = c.createBuffer(1, c.sampleRate * 1.5, c.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  makeImpulse(sec, decay) {
    const c = this.ctx;
    const len = Math.floor(c.sampleRate * sec);
    const b = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** decay;
    }
    return b;
  }

  env(g, t, a, peak, d, sustain = 0.0001) {
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(sustain, t + a + d);
  }

  dest(bus, wet) {
    if (wet && this.verbIn) {
      const g = this.ctx.createGain();
      g.gain.value = 1;
      g.connect(bus);
      const w = this.ctx.createGain();
      w.gain.value = wet;
      g.connect(w);
      w.connect(this.verbIn);
      return g;
    }
    return bus;
  }

  // 音程が下がるサイン波。太鼓や「ぺったん」の胴鳴り。
  thump(t, f0, f1, dur, gain, bus = this.sfx, wet = 0.15) {
    const c = this.ctx;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    this.env(g, t, 0.004, gain, dur);
    o.connect(g).connect(this.dest(bus, wet));
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  hiss(t, type, freq, q, dur, gain, bus = this.sfx, sweepTo = 0, wet = 0.1) {
    const c = this.ctx;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    f.Q.value = q;
    const g = c.createGain();
    this.env(g, t, 0.003, gain, dur);
    s.connect(f).connect(g).connect(this.dest(bus, wet));
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.05);
  }

  // 撥弦 (Karplus-Strong) を前もってバッファに作る。箏や三味線の代わり。
  pluckBuffer(freq, bright = 0.5) {
    const key = `${freq.toFixed(1)}:${bright}`;
    if (this.plucks.has(key)) return this.plucks.get(key);
    const c = this.ctx;
    const sr = c.sampleRate;
    const len = Math.floor(sr * 1.6);
    const b = c.createBuffer(1, len, sr);
    const d = b.getChannelData(0);
    const n = Math.max(2, Math.round(sr / freq));
    const ring = new Float32Array(n);
    for (let i = 0; i < n; i++) ring[i] = Math.random() * 2 - 1;
    let idx = 0;
    const decay = 0.994 + bright * 0.004;
    for (let i = 0; i < len; i++) {
      const nx = (idx + 1) % n;
      const v = ring[idx];
      ring[idx] = decay * (bright * v + (1 - bright) * 0.5 * (v + ring[nx]));
      d[i] = v;
      idx = nx;
    }
    this.plucks.set(key, b);
    return b;
  }

  pluck(t, freq, gain, bus = this.sfx, bright = 0.35, wet = 0.35) {
    const c = this.ctx;
    const s = c.createBufferSource();
    s.buffer = this.pluckBuffer(freq, bright);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
    s.connect(g).connect(this.dest(bus, wet));
    s.start(t);
    s.stop(t + 1.6);
  }

  // 鉦や鈴。倍音をわざとずらして金属らしくする。
  bell(t, freq, gain, dur = 1.2, bus = this.sfx, wet = 0.4) {
    const c = this.ctx;
    const parts = [1, 2.76, 5.4, 8.93];
    const gains = [1, 0.5, 0.25, 0.12];
    parts.forEach((p, i) => {
      // 聞こえる上限を超える倍音は作らない
      if (freq * p > c.sampleRate * 0.45) return;
      const o = c.createOscillator();
      const g = c.createGain();
      o.frequency.value = freq * p;
      this.env(g, t, 0.002, gain * gains[i], dur / (1 + i * 0.6));
      o.connect(g).connect(this.dest(bus, wet));
      o.start(t);
      o.stop(t + dur + 0.1);
    });
  }

  suzu(t, gain = 0.12, n = 7, bus = this.sfx) {
    for (let i = 0; i < n; i++) {
      const tt = t + i * 0.018 + Math.random() * 0.012;
      this.bell(tt, 2600 + Math.random() * 1800, gain * (1 - i / (n + 2)), 0.35, bus, 0.25);
    }
  }

  // 篠笛ふうの音。三角波にゆれと息の音を足す。
  fue(t, freq, dur, gain, bus = this.bgm) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(freq * 0.97, t);
    o.frequency.exponentialRampToValueAtTime(freq, t + 0.05);
    const lfo = c.createOscillator();
    lfo.frequency.value = 5.5;
    const lg = c.createGain();
    lg.gain.setValueAtTime(0, t);
    lg.gain.linearRampToValueAtTime(freq * 0.012, t + dur * 0.6);
    lfo.connect(lg).connect(o.frequency);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.04);
    g.gain.setValueAtTime(gain, t + dur * 0.75);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = freq * 4;
    o.connect(f).connect(g).connect(this.dest(bus, 0.45));
    o.start(t);
    lfo.start(t);
    o.stop(t + dur + 0.05);
    lfo.stop(t + dur + 0.05);
    this.hiss(t, 'bandpass', freq * 2, 2, Math.min(0.12, dur), gain * 0.25, bus);
  }

  // ---- 効果音 ----
  play(name, opt = {}) {
    if (!this.ctx || !this.enabled) return;
    const t = this.now + 0.005;
    const fn = this.fx[name];
    if (fn) fn.call(this, t, opt);
  }

  fx = {
    ui(t) {
      this.thump(t, 900, 500, 0.06, 0.25);
      this.hiss(t, 'highpass', 3000, 1, 0.03, 0.15);
    },
    pop(t) {
      this.thump(t, 300, 900, 0.09, 0.3);
    },
    // 杵が当たる「ぺったん」。胴鳴り、餅のつぶれる音、湿った響き。
    // 大きな杵なので、胴鳴りを低く長くし、床まで響く低音を足す
    pettan(t, { power = 1 } = {}) {
      this.thump(t, 120, 36, 0.42, 1.0 * power, this.sfx, 0.22);
      this.thump(t, 62, 30, 0.6, 0.7 * power, this.sfx, 0.05);
      this.hiss(t, 'lowpass', 800, 0.7, 0.2, 0.7 * power, this.sfx, 140);
      this.hiss(t + 0.01, 'bandpass', 1200, 3, 0.14, 0.38 * power, this.sfx, 320);
    },
    // 杵を振り上げる。木のきしみと、上がっていく風の音。
    kineUp(t) {
      this.hiss(t, 'bandpass', 380, 1.6, 0.32, 0.16, this.sfx, 1300, 0.1);
      this.thump(t, 240, 300, 0.05, 0.06);
      this.hiss(t + 0.02, 'bandpass', 900, 18, 0.05, 0.08, this.sfx, 0, 0);
    },
    // 振り下ろす風切り音
    kineWhoosh(t) {
      this.hiss(t, 'bandpass', 2200, 1.4, 0.09, 0.32, this.sfx, 420, 0.05);
      this.hiss(t, 'lowpass', 700, 0.8, 0.07, 0.2, this.sfx, 200, 0);
    },
    centerHit(t, { combo = 0 } = {}) {
      this.fx.pettan.call(this, t, { power: 1.25 });
      this.bell(t + 0.01, yo(12 + (combo % 5)), 0.2, 1.1);
      this.bell(t + 0.06, yo(15 + (combo % 5)), 0.14, 1.1);
      this.suzu(t + 0.02, 0.1, 9);
      this.hiss(t, 'highpass', 5000, 0.7, 0.5, 0.08, this.sfx, 10000, 0.3);
    },
    stageUp(t, { s = 1 } = {}) {
      this.thump(t, 100, 40, 0.6, 1);
      const run = s >= 4 ? [0, 2, 4, 5, 7, 9, 10, 12, 14] : [0, 2, 4, 5, 7];
      run.forEach((k, i) => this.bell(t + i * 0.045, yo(8 + k + s), 0.13, 1.2));
      this.suzu(t + 0.15, 0.12, 12 + s * 2);
      if (s >= 4) this.hiss(t, 'highpass', 3000, 0.6, 1.2, 0.1, this.sfx, 12000, 0.5);
    },
    stageDown(t) {
      [4, 2, 0].forEach((k, i) => this.pluck(t + i * 0.08, yo(5 + k), 0.18, this.sfx, 0.3));
    },
    hurry(t) {
      this.thump(t, 70, 40, 0.3, 0.6);
      this.thump(t + 0.18, 70, 40, 0.3, 0.45);
    },
    // ためて動かす音。たまるほど高くなる。
    charge(t, { k = 0 } = {}) {
      this.thump(t, 300 + k * 600, 320 + k * 700, 0.05, 0.12);
    },
    dash(t, { k = 0.5 } = {}) {
      this.hiss(t, 'bandpass', 500, 1.2, 0.3, 0.3 + k * 0.2, this.sfx, 4000, 0.15);
      this.thump(t, 200, 80, 0.15, 0.4);
    },
    sway(t) {
      this.thump(t, 90, 70, 0.25, 0.35);
      this.hiss(t, 'bandpass', 300, 4, 0.2, 0.1);
    },
    item(t) {
      [0, 4, 7, 12].forEach((k, i) => this.bell(t + i * 0.05, yo(10 + k), 0.14, 0.9));
      this.suzu(t + 0.1, 0.1, 8);
    },
    koge(t) {
      this.thump(t, 300, 80, 0.3, 0.5);
      this.hiss(t, 'lowpass', 500, 1, 0.3, 0.5, this.sfx, 120);
    },
    pass(t) {
      this.hiss(t, 'bandpass', 900, 1.5, 0.25, 0.12, this.sfx, 250, 0.1);
    },
    rain(t, { i = 0 } = {}) {
      this.thump(t, 420 + (i % 5) * 60, 160, 0.09, 0.22);
      this.pluck(t, yo(8 + (i % 7)), 0.1, this.sfx, 0.5, 0.2);
    },
    ink(t) {
      this.hiss(t, 'bandpass', 1600, 1.2, 0.22, 0.25, this.sfx, 600, 0.15);
      this.thump(t, 160, 70, 0.12, 0.25);
    },
    perfectHit(t, { combo = 0 } = {}) {
      this.fx.pettan.call(this, t, { power: 1.1 });
      this.bell(t + 0.01, yo(10 + (combo % 5)), 0.18, 0.9);
      this.suzu(t + 0.02, 0.07, 5);
    },
    goodHit(t, { combo = 0 } = {}) {
      this.fx.pettan.call(this, t, { power: 0.85 });
      this.pluck(t + 0.01, yo(5 + (combo % 5)), 0.25);
    },
    swing(t) {
      this.fx.kineWhoosh.call(this, t);
    },
    missHit(t) {
      this.thump(t, 220, 90, 0.2, 0.4);
      this.hiss(t, 'bandpass', 500, 2, 0.15, 0.2);
    },
    ouch(t) {
      this.thump(t, 520, 1300, 0.08, 0.45);
      this.thump(t + 0.09, 900, 260, 0.35, 0.4);
      this.hiss(t, 'highpass', 2500, 1, 0.08, 0.3);
    },
    // 台を動かす音。拍子木を軽くしたような短い「コッ」。
    tick(t, { side = 1 } = {}) {
      const f = side > 0 ? 2300 : 1900;
      this.hiss(t, 'bandpass', f + Math.random() * 300, 9, 0.035, 0.32, this.sfx, 0, 0.05);
      this.thump(t, 700 + side * 60, 420, 0.04, 0.18);
    },
    land(t, { combo = 0, heavy = 1 } = {}) {
      this.thump(t, 170 * heavy, 60, 0.28, 0.85, this.sfx, 0.18);
      this.hiss(t, 'lowpass', 700, 0.6, 0.18, 0.55, this.sfx, 150);
      this.pluck(t + 0.015, yo(5 + Math.min(combo, 14)), 0.32, this.sfx, 0.4);
    },
    landPerfect(t, { combo = 0 } = {}) {
      this.fx.land.call(this, t, { combo });
      this.bell(t + 0.02, yo(10 + Math.min(combo, 10)), 0.2, 1.2);
      this.suzu(t + 0.03, 0.09, 8);
      this.hiss(t, 'highpass', 4000, 0.7, 0.4, 0.08, this.sfx, 9000, 0.3);
    },
    gold(t) {
      [0, 2, 4, 7, 9, 12].forEach((s, i) => this.bell(t + i * 0.055, yo(8 + s), 0.16, 1.6));
      this.suzu(t + 0.1, 0.12, 14);
      this.thump(t, 90, 40, 0.8, 0.7);
    },
    drop(t) {
      const c = this.ctx;
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(1100, t);
      o.frequency.exponentialRampToValueAtTime(240, t + 0.7);
      this.env(g, t, 0.02, 0.25, 0.7);
      o.connect(g).connect(this.sfx);
      o.start(t);
      o.stop(t + 0.8);
      this.thump(t + 0.72, 130, 50, 0.3, 0.6);
    },
    milestone(t, { n = 5 } = {}) {
      this.thump(t, 110, 45, 0.45, 0.9);
      [0, 2, 4, 5].forEach((s, i) => this.pluck(t + i * 0.07, yo(5 + s + Math.floor(n / 5)), 0.35, this.sfx, 0.45));
      this.bell(t + 0.28, yo(12), 0.2, 1.2);
    },
    collapse(t) {
      this.hiss(t, 'lowpass', 400, 0.5, 1.4, 0.9, this.sfx, 80, 0.3);
      for (let i = 0; i < 7; i++) this.thump(t + i * 0.11 + Math.random() * 0.05, 160 - i * 10, 45, 0.3, 0.6);
    },
    clack(t, { hi = false } = {}) {
      // 拍子木
      const f = hi ? 2800 : 2200;
      this.hiss(t, 'bandpass', f, 14, 0.06, 0.9, this.sfx, 0, 0.3);
      this.thump(t, f / 2, f / 3, 0.05, 0.4);
    },
    go(t) {
      this.thump(t, 120, 42, 0.7, 1);
      this.bell(t, yo(10), 0.25, 1.6);
      this.suzu(t, 0.12, 10);
    },
    gong(t) {
      this.bell(t, 98, 0.6, 3.2, this.sfx, 0.6);
      this.bell(t, 147, 0.25, 2.5, this.sfx, 0.6);
      this.thump(t, 80, 40, 0.9, 0.7);
    },
    whoosh(t) {
      this.hiss(t, 'bandpass', 300, 1.5, 0.45, 0.35, this.sfx, 3500, 0.2);
    },
    stamp(t) {
      this.thump(t, 140, 40, 0.5, 1);
      this.hiss(t, 'lowpass', 1200, 0.5, 0.12, 0.7);
    },
    count(t, { i = 0 } = {}) {
      this.pluck(t, yo(10 + (i % 5)), 0.12, this.sfx, 0.6, 0.1);
    },
    fanfare(t) {
      [0, 2, 4, 5, 7, 9, 10].forEach((s, i) => this.pluck(t + i * 0.06, yo(5 + s), 0.3, this.sfx, 0.45));
      this.bell(t + 0.45, yo(15), 0.22, 2);
      this.suzu(t + 0.45, 0.12, 12);
      for (let i = 0; i < 4; i++) this.thump(t + i * 0.11, 120, 45, 0.3, 0.7);
    },
    firework(t) {
      this.thump(t, 60, 30, 0.6, 0.6, this.sfx, 0.5);
      this.hiss(t, 'lowpass', 2500, 0.6, 0.9, 0.35, this.sfx, 300, 0.5);
      for (let i = 0; i < 6; i++) this.hiss(t + 0.2 + Math.random() * 0.6, 'highpass', 5000, 1, 0.03, 0.12);
    },
  };

  // ---- BGM ----
  // beatTime(b) で拍 b の時刻 (曲の頭からの秒) を返す関数を受け取り、拍単位で先読みして鳴らす。
  startMusic(kind, beatTime, opts = {}) {
    if (!this.ctx) return;
    this.stopMusic();
    const song = SONGS[kind];
    if (!song) return;
    const t0 = this.now + (opts.delay ?? 0.08);
    const state = { kind, t0, beat: 0, beatTime, timer: 0, level: 0, song };
    this.musicOn = state;
    this.bgm.gain.cancelScheduledValues(this.now);
    this.bgm.gain.setValueAtTime(0.42, this.now);
    const tick = () => {
      if (this.musicOn !== state) return;
      const horizon = this.now + 0.18;
      while (t0 + beatTime(state.beat) < horizon) {
        const tb = t0 + beatTime(state.beat);
        if (tb > this.now - 0.05 && this.enabled) song.call(this, tb, state.beat, state);
        state.beat += 0.5;
        if (opts.endBeat && state.beat > opts.endBeat) return;
      }
      state.timer = setTimeout(tick, 40);
    };
    tick();
    return state;
  }

  // 時間がゆっくりになったとき、曲を少しこもらせる
  setMuffle(on) {
    if (!this.bgmLp) return;
    this.bgmLp.frequency.setTargetAtTime(on ? 3200 : 18000, this.now, 0.15);
  }

  setMusicLevel(level) {
    if (this.musicOn) this.musicOn.level = level;
  }

  stopMusic(fade = 0.25) {
    if (this.musicOn) {
      clearTimeout(this.musicOn.timer);
      this.musicOn = null;
      if (this.bgm) {
        this.bgm.gain.setTargetAtTime(0.0001, this.now, fade / 3);
      }
    }
  }
}

// 曲はどれもこのゲームのために作った短い繰り返し。拍 (0.5 刻み) ごとに呼ばれる。
const TITLE_MEL = [5, 7, 8, 7, 5, 4, 2, 4, 5, 8, 9, 10, 9, 8, 7, 5];
const POUND_MEL = [5, 5, 7, 8, 7, 5, 4, 5, 8, 9, 10, 9, 8, 7, 8, 5];
const STACK_MEL = [10, 9, 8, 9, 10, 12, 10, 9, 8, 7, 8, 9, 7, 5, 7, 8, 10, 12, 13, 12, 10, 9, 8, 10];
const SONGS = {
  title(t, b) {
    const step = Math.round(b * 2);
    if (step % 2 === 0) {
      const i = (step / 2) % 16;
      this.pluck(t, yo(TITLE_MEL[i]), 0.22, this.bgm, 0.3, 0.5);
      if (i % 4 === 0) this.pluck(t, yo(TITLE_MEL[i] - 5), 0.18, this.bgm, 0.2, 0.5);
    }
    if (step % 8 === 0) this.thump(t, 90, 45, 0.5, 0.35, this.bgm);
    if (step % 16 === 12) this.bell(t, yo(12), 0.06, 1.4, this.bgm);
  },
  // 餅つきは打つ拍 (整数拍) に太鼓の「ドン」を置き、裏拍は縁打ちの「カッ」。
  pound(t, b, s) {
    const step = Math.round(b * 2);
    if (step % 2 === 0) {
      this.thump(t, 110, 48, 0.35, 0.75, this.bgm, 0.1);
      const i = (step / 2) % 16;
      if (i % 2 === 0) this.pluck(t, yo(POUND_MEL[i]), 0.2, this.bgm, 0.35, 0.4);
    } else {
      this.hiss(t, 'bandpass', 2400, 8, 0.04, 0.3, this.bgm, 0, 0.05);
    }
    if (step % 8 === 0) this.bell(t, yo(10), 0.05, 0.6, this.bgm, 0.2);
    if (s.level > 0 && step % 2 === 1) this.suzu(t, 0.03, 3, this.bgm);
    // 拍ごとにうっすら鳴るメトロノーム。ずれたときに戻りやすくする (4 拍目ごとに少し高く)
    if (step % 2 === 0) this.bell(t, step % 8 === 0 ? 1760 : 1320, 0.03, 0.06, this.bgm, 0.02);
  },
  // 積み上げはお囃子ふう。太鼓、鉦、笛。勢いに応じて音を重ねる。
  stack(t, b, s) {
    const step = Math.round(b * 2);
    const bar = step % 16;
    const drum = [1, 0, 0, 1, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 0];
    if (drum[bar]) this.thump(t, bar % 4 === 0 ? 120 : 150, 50, 0.25, bar % 4 === 0 ? 0.8 : 0.5, this.bgm, 0.08);
    if (bar % 4 === 2) this.hiss(t, 'bandpass', 2600, 9, 0.04, 0.35, this.bgm, 0, 0.05);
    // 鉦の「チキチン」
    if (step % 2 === 0 || s.level > 1) this.bell(t, 1900 + (step % 4 === 0 ? 300 : 0), 0.035, 0.18, this.bgm, 0.05);
    if (step % 2 === 0) {
      const i = (step / 2) % STACK_MEL.length;
      if (i % 2 === 0 || s.level > 0) this.fue(t, yo(STACK_MEL[i]) * 2, 0.26, 0.07, this.bgm);
    }
    if (step % 32 === 0) this.bell(t, yo(10), 0.06, 1, this.bgm);
    if (s.level > 2 && step % 2 === 1) this.suzu(t, 0.025, 3, this.bgm);
  },
  result(t, b) {
    const step = Math.round(b * 2);
    if (step % 2 === 0) {
      const i = (step / 2) % 16;
      this.pluck(t, yo(TITLE_MEL[(i + 4) % 16]), 0.18, this.bgm, 0.3, 0.5);
    }
    if (step % 16 === 0) this.thump(t, 90, 45, 0.6, 0.3, this.bgm);
  },
};

export const audio = new Audio();

// 一定テンポ
export const steadyBeat = (bpm) => (b) => (b * 60) / bpm;
// テンポが直線的に上がるときの拍の時刻。bpm(t) = b0 + k t を積分した式の逆。
export const rampBeat = (b0, b1, dur) => {
  const k = (b1 - b0) / dur;
  return (b) => (k === 0 ? (b * 60) / b0 : (-b0 + Math.sqrt(b0 * b0 + 2 * k * 60 * b)) / k);
};
