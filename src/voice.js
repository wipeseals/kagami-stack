// 声。音源ファイルは使わず、その場で作る。
// 掛け声や悲鳴は母音の響き (フォルマント) を重ねて合成する。
// 数を数える、「そこまで」などの言葉は、端末に日本語の読み上げ音声があればそれで話し、
// なければ同じ合成で言う。
import { audio } from './audio.js';

// 女声の母音の響き (Hz)。日本語の 5 母音。
const VOWEL = {
  a: [850, 1220, 2810],
  i: [320, 2700, 3300],
  u: [380, 1500, 2650],
  e: [560, 2250, 2950],
  o: [520, 920, 2830],
};

// ローマ字の 1 音を子音と母音に分ける。Q は促音 (っ)、- は前の母音を伸ばす。
function parse(syl) {
  if (syl === 'Q' || syl === '-' || syl === 'N') return { c: syl, v: null };
  const v = syl.slice(-1);
  return { c: syl.slice(0, -1), v };
}

// 掛け声の台本。[音, 長さ(秒), 始めの高さ, 終わりの高さ]
const PHRASES = {
  hai: [['ha', 0.11, 360, 470], ['i', 0.13, 470, 400], ['Q', 0.05]],
  yoisho: [['yo', 0.1, 330, 380], ['i', 0.07, 380, 360], ['sho', 0.2, 420, 330], ['Q', 0.04]],
  sore: [['so', 0.12, 360, 420], ['re', 0.1, 430, 470], ['-', 0.16, 470, 380]],
  yoQ: [['yo', 0.14, 380, 520], ['Q', 0.05]],
  ei: [['e', 0.12, 400, 470], ['i', 0.12, 470, 420], ['Q', 0.04]],
  // 悲鳴。高く、震えを強く、息を多く混ぜる。
  kya: [['kya', 0.14, 620, 760], ['-', 0.34, 760, 560], ['Q', 0.04]],
  itaQ: [['i', 0.06, 560, 640], ['ta', 0.09, 680, 720], ['Q', 0.05], ['-', 0.01, 700, 700]],
  wa: [['wa', 0.16, 520, 640], ['-', 0.32, 640, 420], ['Q', 0.04]],
  abunai: [['a', 0.08, 380, 420], ['bu', 0.08, 430, 440], ['na', 0.1, 470, 440], ['i', 0.16, 440, 360], ['Q', 0.04]],
  sokomade: [['so', 0.14, 380, 420], ['ko', 0.1, 430, 420], ['ma', 0.12, 430, 400], ['de', 0.12, 400, 330], ['Q', 0.05]],
  kinga: [['ki', 0.09, 360, 380], ['N', 0.07, 380, 380], ['ga', 0.12, 400, 420], ['shi', 0.1, 440, 440], ['N', 0.06, 440, 440], ['ne', 0.12, 440, 400], ['N', 0.16, 400, 330]],
};

const NUM_KANA = ['ぜろ', 'いち', 'にい', 'さん', 'よん', 'ごー', 'ろく', 'なな', 'はち', 'きゅう', 'じゅう'];
const NUM_ROMA = [
  null,
  [['i', 0.09, 420, 430], ['chi', 0.14, 430, 360]],
  [['ni', 0.12, 430, 430], ['-', 0.12, 430, 360]],
  [['sa', 0.12, 420, 430], ['N', 0.14, 430, 360]],
  [['yo', 0.12, 420, 430], ['N', 0.14, 430, 360]],
  [['go', 0.12, 430, 430], ['-', 0.12, 430, 360]],
  [['ro', 0.1, 420, 430], ['ku', 0.12, 430, 360]],
  [['na', 0.1, 420, 430], ['na', 0.13, 430, 360]],
  [['ha', 0.1, 420, 430], ['chi', 0.13, 430, 360]],
  [['kyu', 0.14, 430, 430], ['-', 0.12, 430, 360]],
  [['ju', 0.14, 430, 430], ['-', 0.12, 430, 360]],
];

class Voice {
  constructor() {
    this.enabled = true;
    this.jaVoice = null;
    this.speech = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null;
    this.log = [];
    if (this.speech) {
      const pick = () => {
        const vs = this.speech.getVoices() || [];
        this.jaVoice = vs.find((v) => /^ja/i.test(v.lang)) || null;
      };
      pick();
      this.speech.addEventListener?.('voiceschanged', pick);
    }
  }

  get ok() {
    return this.enabled && audio.ok && audio.enabled;
  }

  // 合成の声を鳴らす。script は PHRASES の形。
  sing(script, { gain = 0.5, vibrato = 0.02, breath = 0.18, rate = 1 } = {}) {
    const c = audio.ctx;
    let t = audio.now + 0.01;
    const src = c.createOscillator();
    src.type = 'sawtooth';
    const vib = c.createOscillator();
    vib.frequency.value = 6.2;
    const vg = c.createGain();
    vib.connect(vg).connect(src.frequency);
    // 喉の音の荒さ。悲鳴ほど強くする
    const breathSrc = c.createBufferSource();
    breathSrc.buffer = audio.noise;
    breathSrc.loop = true;
    const bf = c.createBiquadFilter();
    bf.type = 'highpass';
    bf.frequency.value = 900;
    const bg = c.createGain();
    bg.gain.value = 0;
    breathSrc.connect(bf).connect(bg);
    const voiced = c.createGain();
    voiced.gain.value = 0;
    src.connect(voiced);
    // 母音の響きを 3 つの帯で作る
    const out = c.createGain();
    out.gain.value = gain;
    const bands = [0, 1, 2].map((k) => {
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = [9, 12, 14][k];
      const g = c.createGain();
      g.gain.value = [1, 0.65, 0.3][k];
      voiced.connect(f);
      bg.connect(f);
      f.connect(g).connect(out);
      return f;
    });
    const lo = c.createBiquadFilter();
    lo.type = 'lowshelf';
    lo.frequency.value = 400;
    lo.gain.value = 6;
    out.connect(lo).connect(audio.dest(audio.sfx, 0.25));
    // 子音のための雑音
    const cons = c.createGain();
    cons.gain.value = 0;
    const cf = c.createBiquadFilter();
    cf.type = 'bandpass';
    cf.Q.value = 1.2;
    const cs = c.createBufferSource();
    cs.buffer = audio.noise;
    cs.loop = true;
    cs.connect(cf).connect(cons).connect(audio.dest(audio.sfx, 0.2));

    const setVowel = (v, at, tc = 0.015) => {
      const fm = VOWEL[v];
      if (!fm) return;
      bands.forEach((b, k) => b.frequency.setTargetAtTime(fm[k], at, tc));
    };
    let lastV = 'a';
    let lastP = 400;
    const t0 = t;
    vg.gain.setValueAtTime(0, t);
    for (const [syl, durRaw, p0 = lastP, p1 = p0] of script) {
      const dur = durRaw / rate;
      const { c: con, v } = parse(syl);
      if (con === 'Q') {
        // 息を止める
        voiced.gain.setTargetAtTime(0, t, 0.008);
        bg.gain.setTargetAtTime(0, t, 0.008);
        t += dur;
        continue;
      }
      src.frequency.setValueAtTime(p0, t);
      src.frequency.linearRampToValueAtTime(p1, t + dur);
      vg.gain.setValueAtTime(p0 * vibrato, t);
      if (con === '-' || con === 'N') {
        if (con === 'N') {
          // ん: 鼻に抜ける低い響き
          bands.forEach((b, k) => b.frequency.setTargetAtTime([260, 1400, 2500][k], t, 0.02));
          voiced.gain.setTargetAtTime(0.5, t, 0.02);
        } else {
          voiced.gain.setTargetAtTime(1, t, 0.02);
        }
        bg.gain.setTargetAtTime(breath, t, 0.02);
        t += dur;
        lastP = p1;
        continue;
      }
      let vt = t;
      // 子音
      const burst = (freq, len, amt = 0.9, q = 1.2) => {
        cf.frequency.setValueAtTime(freq, t);
        cf.Q.setValueAtTime(q, t);
        cons.gain.setValueAtTime(0, t);
        cons.gain.linearRampToValueAtTime(amt, t + 0.004);
        cons.gain.setTargetAtTime(0, t + len * 0.6, len * 0.25);
      };
      const glide = (from) => {
        setVowel(from, t, 0.005);
        vt = t + 0.04;
      };
      voiced.gain.setTargetAtTime(0, t, 0.006);
      switch (con) {
        case 'h': burst(VOWEL[v][1], 0.07, 0.6, 0.8); vt = t + 0.05; break;
        case 's': burst(5200, 0.09, 0.7, 1.5); vt = t + 0.08; break;
        case 'sh': burst(3200, 0.1, 0.8, 1.4); vt = t + 0.09; break;
        case 'ch': burst(3400, 0.06, 0.9, 1.6); vt = t + 0.06; break;
        case 'j': burst(3000, 0.06, 0.5, 1.4); vt = t + 0.04; break;
        case 'k': burst(2600, 0.03, 1, 2); vt = t + 0.03; break;
        case 'ky': burst(3000, 0.03, 1, 2); glide('i'); break;
        case 't': burst(4200, 0.02, 1, 2); vt = t + 0.025; break;
        case 'd': burst(3600, 0.015, 0.6, 2); vt = t + 0.015; break;
        case 'g': burst(1800, 0.02, 0.6, 2); vt = t + 0.02; break;
        case 'b': burst(600, 0.015, 0.7, 1); vt = t + 0.015; break;
        case 'm': case 'n':
          bands.forEach((b, k) => b.frequency.setTargetAtTime([260, 1400, 2500][k], t, 0.005));
          voiced.gain.setTargetAtTime(0.45, t, 0.006);
          vt = t + 0.045;
          break;
        case 'y': glide('i'); break;
        case 'w': glide('u'); break;
        case 'r': vt = t + 0.02; break;
        default: break;
      }
      if (vt > t + dur * 0.6) vt = t + dur * 0.6;
      setVowel(v, vt, con === 'y' || con === 'w' || con === 'ky' ? 0.03 : 0.012);
      voiced.gain.setTargetAtTime(1, vt, 0.012);
      bg.gain.setTargetAtTime(breath, vt, 0.02);
      lastV = v;
      lastP = p1;
      t += dur;
    }
    voiced.gain.setTargetAtTime(0, t, 0.02);
    bg.gain.setTargetAtTime(0, t, 0.02);
    const end = t + 0.15;
    for (const s of [src, vib, breathSrc, cs]) {
      s.start(t0);
      s.stop(end);
    }
    void lastV;
    return end - t0;
  }

  shout(name, opts) {
    this.log.push(name);
    if (!this.ok) return;
    const s = PHRASES[name];
    if (!s) return;
    const scream = name === 'kya' || name === 'wa' || name === 'itaQ';
    this.sing(s, { gain: scream ? 0.5 : 0.45, vibrato: scream ? 0.05 : 0.015, breath: scream ? 0.45 : 0.15, ...opts });
  }

  // 言葉を話す。日本語の読み上げがあればそれを使い、なければ合成で言う。
  say(kana, fallback, { rate = 1.25, pitch = 1.35, cut = true } = {}) {
    this.log.push(kana);
    if (!this.ok) return;
    if (this.speech && this.jaVoice && typeof SpeechSynthesisUtterance !== 'undefined') {
      try {
        if (cut) this.speech.cancel();
        const u = new SpeechSynthesisUtterance(kana);
        u.voice = this.jaVoice;
        u.lang = this.jaVoice.lang;
        u.rate = rate;
        u.pitch = pitch;
        u.volume = 1;
        this.speech.speak(u);
        return;
      } catch {
        // 合成の声で言う
      }
    }
    const s = typeof fallback === 'string' ? PHRASES[fallback] : fallback;
    if (s) this.sing(s, { gain: 0.45, vibrato: 0.015, breath: 0.15 });
  }

  count(n) {
    if (n < 1 || n > 10) return;
    this.say(NUM_KANA[n], NUM_ROMA[n], { rate: 1.4, pitch: 1.3 });
  }

  stop() {
    try {
      this.speech?.cancel();
    } catch {
      // 何もしない
    }
  }
}

export const voice = new Voice();
