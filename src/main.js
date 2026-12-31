// 画面の流れ: タイトル → 餅つき → 積み上げ → 結果
import { fillThumbs } from './thumbs.js';
import { prewarmPieces, prewarmPiecesIdle } from './pieces.js';
import { createWorld } from './world.js';
import { createFx } from './fx.js';
import { Pound, SLOW_RATE } from './pound.js';
import { Stack } from './stack.js';
import { Rain } from './rain.js';
import { inkWrite } from './ink.js';
import { audio, steadyBeat } from './audio.js';
import { voice } from './voice.js';
import { haptics } from './haptics.js';
import { hud } from './hud.js';
import { T } from './text.js';
import { fmt, storeGet, storeSet } from './util.js';
import { rankOf, pickWord, capturePhoto, drawCard, shareText, intentLinks } from './result.js';
import { buildModel, toSTL } from './stl.js';
import { greet } from './greet.js';

const $ = hud.$;
const params = new URLSearchParams(location.search);
const seedParam = Number(params.get('seed')) || 0;

// 遊び方は 2 つ。謹賀新年モードは手の輪がややこしく、時間は倍
export const MODES = {
  easy: { key: 'easy', name: T.modeEasy, pound: 30, stack: 40, hard: false, rankMul: 1 },
  kinga: { key: 'kinga', name: T.modeHard, pound: 60, stack: 80, hard: true, rankMul: 2 },
};
// 確認用に時間を縮める (?short=1)。普段は使わない
if (params.get('short')) for (const m of Object.values(MODES)) {
  m.pound = Math.round(m.pound / 3);
  m.stack = Math.round(m.stack / 3);
}

const settings = {
  sound: storeGet('kagami.sound', true),
  buzz: storeGet('kagami.buzz', true),
  voice: storeGet('kagami.voice', true),
};
const best = {
  easy: storeGet('kagami.best.easy', storeGet('kagami.best', 0)),
  kinga: storeGet('kagami.best.kinga', 0),
};
let lastTower = storeGet('kagami.lastTower', null);
// モードごとの前回の結果。タイトルから結果の画面をもう一度開ける
const recs = { easy: storeGet('kagami.rec.easy', null), kinga: storeGet('kagami.rec.kinga', null) };
// 練習で合わせたずれ (秒)
let calib = storeGet('kagami.calib', 0);
let pracKey = 'easy';
const hot = self.claude?.hot;

const world = createWorld($('gl'), { quality: params.get('q') || (window.devicePixelRatio > 2.5 ? 'mid' : 'high') });
const fx = createFx(world.scene);
const game = {
  world, fx, hud,
  totalBase: 0,
  stopT: 0,
  slow: { scale: 1, left: 0, dur: 0 },
  hitStop(sec) {
    game.stopT = Math.max(game.stopT, sec);
  },
  // しばらく全体の動きを遅くする。終わりに向けて元の速さへ戻す
  slowmo(scale, dur) {
    game.slow = { scale, left: dur, dur };
  },
};
const pound = new Pound(game);
const stack = new Stack(game);
const rain = new Rain(game);

let state = 'title';
let mode = MODES.easy;
let poundRes = null;
let stackRes = null;
let finalRes = null;
let cardCanvas = null;
let downloads = null;
let titleTop = 2;

// 文言を HTML に流し込む。固定の見出しは index.html に、変わる数字はここで入れる。
function fillText() {
  document.querySelectorAll('[data-t]').forEach((el) => {
    const v = T[el.dataset.t];
    if (typeof v === 'string') el.textContent = v;
  });
  showBest();
  $('credit-list').innerHTML = '';
  for (const c of T.creditList) {
    const li = document.createElement('li');
    const b = document.createElement('b');
    b.textContent = c.name;
    const s = document.createElement('span');
    s.textContent = `${c.by} / ${c.lic}`;
    const link = (href, text) => {
      const a = document.createElement('a');
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = text;
      return a;
    };
    li.append(b, s, link(c.file, T.creditMore), link(c.url, T.creditSrc));
    $('credit-list').appendChild(li);
  }
  syncToggles();
}

function showBest() {
  $('best-easy').textContent = fmt(best.easy);
  $('best-kinga').textContent = fmt(best.kinga);
}

function syncToggles() {
  for (const [id, key] of [['btn-sound', 'sound'], ['btn-buzz', 'buzz'], ['btn-voice', 'voice']]) {
    $(id).dataset.on = settings[key] ? '1' : '0';
    $(id).querySelector('.state').textContent = settings[key] ? T.on : T.off;
  }
  audio.setEnabled(settings.sound);
  voice.enabled = settings.voice;
  haptics.enabled = settings.buzz;
  $('btn-buzz').hidden = !haptics.supported;
}

function saveHot() {
  hot?.snapshot?.(() => ({ best, sound: settings.sound, buzz: settings.buzz, voice: settings.voice, lastTower }));
}

function screen(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('show', s.id === id));
  document.body.dataset.state = state;
}

function seed() {
  return seedParam || ((Date.now() / 1000) | 0);
}

// 確認用の計測値
const times = {};

// ---- タイトル ----
function toTitle() {
  state = 'title';
  pound.exit();
  stack.exit();
  rain.reset();
  // 前に積んだ鏡餅をそのまま飾る
  titleTop = stack.showcase(true, lastTower);
  fx.clear();
  hud.setCombo(0);
  document.body.dataset.phase = '';
  document.body.classList.remove('hurry', 'slowmo');
  screen('s-title');
  showBest();
  const lt = $('last-tower');
  if (lastTower && lastTower.tower?.length) {
    lt.hidden = false;
    $('last-dan').textContent = String(lastTower.tower.length);
    $('last-mode').textContent = lastTower.mode || '';
  } else lt.hidden = true;
  for (const key of Object.keys(recs)) {
    const r = recs[key], el = $(`rec-${key}`);
    el.hidden = !(r && r.res && r.tower?.length);
    if (el.hidden) continue;
    el.querySelector('.rec-dan').textContent = String(r.res.dan);
    el.querySelector('.rec-pt').textContent = fmt(r.res.total);
  }
  if (audio.ok) audio.startMusic('title', steadyBeat(96));
}

function startGame(key) {
  mode = MODES[key] || MODES.easy;
  audio.unlock();
  audio.play('go');
  haptics.buzz('go');
  rain.reset();
  stack.showcase(false);
  state = 'poundIntro';
  document.body.dataset.mode = mode.key;
  pound.reset(seed(), mode);
  pound.enter();
  pound.calib = calib;
  game.totalBase = 0;
  hud.setScore(0);
  $('pound-sec').textContent = T.poundSec(mode.pound);
  $('stack-sec').textContent = T.stackSec(mode.stack);
  $('pound-mode').textContent = mode.name;
  $('stack-mode').textContent = mode.name;
  $('how-hard').hidden = !mode.hard;
  screen('s-pound-intro');
  audio.startMusic('title', steadyBeat(96));
}

// 練習: 同じ速さの輪を数回打って、押すくせのずれを測る
function startPractice(key) {
  pracKey = MODES[key] ? key : 'easy';
  const m = MODES[pracKey];
  mode = m;
  audio.unlock();
  audio.play('ui');
  rain.reset();
  stack.showcase(false);
  state = 'pracIntro';
  document.body.dataset.mode = m.key;
  pound.reset(seed(), { pound: 0, hard: m.hard, practice: true });
  pound.enter();
  game.totalBase = 0;
  hud.setScore(0);
  $('prac-mode').textContent = m.name;
  screen('s-prac-intro');
  audio.startMusic('title', steadyBeat(96));
}

function beginPractice() {
  countdown(() => {
    state = 'pound';
    document.body.dataset.phase = 'pound';
    pound.start();
  }, T.goPound);
}

function endPractice() {
  state = 'pracEnd';
  audio.stopMusic(0.4);
  const c = pound.calibResult();
  let title, note;
  if (c === null) {
    title = T.pracFew;
    note = T.pracFewNote;
  } else {
    const ms = Math.round(c * 1000);
    if (Math.abs(ms) <= 15) {
      calib = 0;
      title = T.pracJust;
      note = T.pracJustNote;
    } else {
      calib = c;
      title = T.pracSet;
      note = T.pracSetNote(ms);
    }
    storeSet('kagami.calib', calib);
  }
  $('prac-title').textContent = title;
  $('prac-detail').textContent = note;
  $('btn-prac-reset').hidden = !calib;
  setTimeout(() => {
    document.body.dataset.phase = '';
    screen('s-prac-end');
    audio.play(c === null ? 'ui' : 'fanfare');
    haptics.buzz('milestone');
  }, 700);
}

function countdown(after, goText) {
  state = 'count';
  screen('s-count');
  audio.stopMusic(0.2);
  const el = $('count-num');
  const seq = ['3', '2', '1'];
  let i = 0;
  const step = () => {
    if (i < seq.length) {
      el.textContent = seq[i];
      hud.bump(el);
      audio.play('clack', { hi: false });
      haptics.buzz('count');
      i++;
      setTimeout(step, 560);
    } else {
      el.textContent = goText;
      hud.bump(el);
      audio.play('clack', { hi: true });
      haptics.buzz('go');
      voice.shout(goText === T.goPound ? 'sore' : 'yoisho');
      setTimeout(() => {
        screen('s-play');
        after();
      }, 260);
    }
  };
  step();
}

function beginPound() {
  countdown(() => {
    state = 'pound';
    document.body.dataset.phase = 'pound';
    pound.start();
  }, T.goPound);
}

function endPound() {
  state = 'poundEnd';
  audio.stopMusic(0.5);
  audio.play('gong');
  haptics.buzz('stamp');
  voice.say('そこまで', 'sokomade', { rate: 1.1, pitch: 1.2 });
  hud.pop(T.sokomade, { cls: 'p-brush', x: 0.5, y: 0.3, life: 1500 });
  game.slowmo(0.3, 1.0);
  world.shake(0.4);
  poundRes = pound.results();
  game.totalBase = poundRes.score;
  setTimeout(() => {
    $('pe-score').textContent = fmt(poundRes.score);
    $('pe-perfect').textContent = poundRes.perfect;
    $('pe-good').textContent = poundRes.good;
    $('pe-miss').textContent = poundRes.miss + poundRes.ouch;
    $('pe-combo').textContent = poundRes.maxCombo;
    $('pe-stage').textContent = T.stages[poundRes.maxStage] || '—';
    $('pe-neba').textContent = T.nebaRank[poundRes.neba];
    $('pe-neba').dataset.lv = poundRes.neba;
    $('pe-gold').hidden = poundRes.goldChance < 0.06;
    screen('s-pound-end');
    audio.play('fanfare');
    haptics.buzz('milestone');
    fx.confetti(0, 2.6, 0.4, 100, 8);
    if (audio.ok) audio.startMusic('result', steadyBeat(100));
  }, 1300);
}

function toStackIntro() {
  audio.play('ui');
  state = 'stackIntro';
  pound.exit();
  stack.reset(seed() + 7, poundRes, mode);
  stack.enter();
  hud.setCombo(0);
  screen('s-stack-intro');
  // 積み上げで出るものの模様を先に作り、説明の絵も入れる
  requestAnimationFrame(() => {
    prewarmPieces();
    fillThumbs();
  });
}

function beginStack() {
  countdown(() => {
    state = 'stack';
    document.body.dataset.phase = 'stack';
    stack.start();
  }, T.goStack);
}

async function endStack() {
  state = 'result';
  stackRes = stack.results();
  const total = poundRes.score + stackRes.score;
  const isBest = total > best[mode.key];
  if (isBest) {
    best[mode.key] = total;
    storeSet(`kagami.best.${mode.key}`, total);
  }
  const res = {
    total,
    mode: mode.name,
    modeKey: mode.key,
    pound: poundRes.score,
    stack: stackRes.score,
    dan: stackRes.dan,
    maxCombo: Math.max(poundRes.maxCombo, stackRes.maxCombo),
    neba: T.nebaRank[poundRes.neba],
    tier: rankOf(total / mode.rankMul),
    collapsed: stackRes.collapsed,
    lostDan: stackRes.lostDan,
    isBest,
  };
  res.rank = pickWord(res, poundRes, stackRes, mode.rankMul);
  // 作った鏡餅はタイトルに戻っても残す
  lastTower = { tower: stackRes.tower, mode: mode.name, modeKey: mode.key, total, crown: true };
  storeSet('kagami.lastTower', lastTower);
  recs[mode.key] = { res: { ...res, isBest: false }, tower: stackRes.tower, crown: true };
  storeSet(`kagami.rec.${mode.key}`, recs[mode.key]);
  saveHot();
  await showResult(res);
}

// タイトルから前回の結果をもう一度開く
function openRecord(key) {
  const r = recs[key];
  if (!r || !r.res || !r.tower?.length) return;
  audio.unlock();
  audio.play('ui');
  mode = MODES[key] || MODES.easy;
  document.body.dataset.mode = mode.key;
  rain.reset();
  fx.clear();
  stack.showcase(true, r);
  return showResult({ ...r.res, isBest: false }, { replay: true });
}

async function showResult(res, { replay = false } = {}) {
  state = 'result';
  finalRes = res;
  cardCanvas = null;
  audio.startMusic('result', steadyBeat(100));
  // 写真は HUD を消してから撮る
  document.body.dataset.phase = '';
  screen('s-result');
  $('r-mode').textContent = res.mode;
  $('r-total').textContent = '0';
  $('r-pound').textContent = fmt(res.pound);
  $('r-stack').textContent = fmt(res.stack);
  $('r-dan').textContent = String(res.dan);
  $('r-neba').textContent = res.neba;
  $('r-rank').textContent = res.rank;
  $('r-best').hidden = !res.isBest;
  $('r-crash').hidden = !res.collapsed;
  if (res.collapsed) $('r-crash').textContent = T.lostTotal(res.lostDan);
  const box = $('s-result');
  box.classList.remove('stamped');
  box.scrollTop = 0;
  const links = intentLinks(res);
  $('btn-x').href = links.x;
  $('btn-bsky').href = links.bsky;
  $('share-text').textContent = shareText(res);
  $('btn-share').hidden = typeof navigator.share !== 'function';
  $('card-img').removeAttribute('src');
  $('card-wrap').classList.remove('ready');

  // 墨で謹賀新年。書き終わる頃に点数を数え上げる
  const ink = inkWrite($('r-ink'), { delay: replay ? 0 : 200 });
  await new Promise((r) => setTimeout(r, replay ? 300 : 700));
  if (finalRes !== res || state !== 'result') return;
  await hud.countUp($('r-total'), res.total, replay ? 700 : 1400, (i) => {
    audio.play('count', { i });
  });
  await ink;
  if (finalRes !== res || state !== 'result') return;
  box.classList.add('stamped');
  audio.play('stamp');
  haptics.buzz('stamp');
  world.shake(0.3);
  if (res.isBest) {
    setTimeout(() => {
      audio.play('fanfare');
      fx.confetti(stack.baseX.x, stack.topY() + 1, 0, 160, 9);
    }, 300);
  }
  try {
    const c0 = performance.now();
    const photo = capturePhoto(world, stack);
    const c1 = performance.now();
    const card = await drawCard(res, photo);
    if (finalRes !== res || state !== 'result') return;
    cardCanvas = card;
    times.photo = c1 - c0;
    times.card = performance.now() - c1;
    $('card-img').src = cardCanvas.toDataURL('image/png');
    $('card-wrap').classList.add('ready');
  } catch (e) {
    console.warn('card', e);
  }
}

// 端末のシェア (画像つき) を開く。使えなければ false
async function shareNative(res, canvas) {
  if (typeof navigator.share !== 'function') return false;
  const data = { text: shareText(res) };
  try {
    if (canvas) {
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
      const file = blob && new File([blob], 'kagamimochi-2027.png', { type: 'image/png' });
      if (file && navigator.canShare?.({ files: [file] })) data.files = [file];
    }
    await navigator.share(data);
    return true;
  } catch (e) {
    return e?.name === 'AbortError';
  }
}

// タイトルのシェア。端末のシェアが使えれば画像を作って開き、使えなければその回の結果の画面を開く
async function shareFromTitle() {
  const key = lastTower?.modeKey && recs[lastTower.modeKey] ? lastTower.modeKey : Object.keys(recs).find((k) => recs[k]);
  const r = key && recs[key];
  if (!r) return;
  audio.unlock();
  audio.play('ui');
  if (typeof navigator.share === 'function') {
    let card = null;
    try {
      card = await drawCard(r.res, capturePhoto(world, stack));
    } catch {
      card = null;
    }
    if (await shareNative(r.res, card)) return;
  }
  openRecord(key);
}

// 保存の共通部分。埋め込み表示ではページの保存の仕組みを使い、外ではふつうのダウンロードにする。
// ふつうのダウンロードは成功したか分からないので false を返す。
async function saveBlob(blob, name) {
  if (downloads) {
    try {
      await downloads.save({ filename: name, data: blob });
      return true;
    } catch (e) {
      if (e?.code === 'declined') return null;
    }
  }
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch {
    // 何もしない
  }
  return false;
}

async function saveCard() {
  if (!cardCanvas) return;
  audio.play('ui');
  const blob = await new Promise((r) => cardCanvas.toBlob(r, 'image/png'));
  const ok = await saveBlob(blob, 'kagamimochi-2027.png');
  if (ok) toast(T.saved);
  else if (ok === false) toast(T.saveNo);
}

// 積んだ塔を 3D プリント用の STL にして保存する。tower は [{kind, lx}]。
async function saveStl(tower, crown) {
  if (!tower || !tower.length) return;
  audio.play('ui');
  haptics.buzz('ui');
  try {
    const blob = new Blob([toSTL(buildModel(tower, crown))], { type: 'model/stl' });
    window.__lastStl = blob;
    const ok = await saveBlob(blob, `kagamimochi-${tower.length}dan.stl`);
    if (ok !== null) toast(T.stlSaved);
  } catch {
    toast(T.stlNo);
  }
}

async function copyShare() {
  if (!finalRes) return;
  audio.play('ui');
  const text = shareText(finalRes);
  try {
    await navigator.clipboard.writeText(text);
    toast(T.copied);
  } catch {
    const r = document.createRange();
    r.selectNodeContents($('share-text'));
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
  }
}

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('show');
  void t.offsetWidth;
  t.classList.add('show');
}

// ---- 入力 ----
function isUi(el) {
  return !!el.closest?.('button, a, .no-tap');
}

// 積み上げの左右。どの指がどちらを押しているかを覚えて、離したときにためを放つ
const pointerDir = new Map();

function onPress(e) {
  if (isUi(e.target)) return;
  audio.unlock();
  if (state === 'pound') {
    e.preventDefault();
    pound.tap(e.timeStamp);
  } else if (state === 'stack') {
    e.preventDefault();
    const x = e.clientX ?? innerWidth / 2;
    const dir = x < innerWidth / 2 ? -1 : 1;
    pointerDir.set(e.pointerId ?? 0, dir);
    stack.press(dir);
  } else if (state === 'poundIntro') {
    audio.play('ui');
    beginPound();
  } else if (state === 'pracIntro') {
    audio.play('ui');
    beginPractice();
  } else if (state === 'stackIntro') {
    audio.play('ui');
    beginStack();
  } else if (state === 'title') {
    rain.tap(performance.now() / 1000, (e.clientX ?? innerWidth / 2) / innerWidth);
  }
}

function onRelease(e) {
  const id = e.pointerId ?? 0;
  if (!pointerDir.has(id)) return;
  const dir = pointerDir.get(id);
  pointerDir.delete(id);
  if (state === 'stack') stack.release(dir);
}

window.addEventListener('pointerdown', onPress, { passive: false });
window.addEventListener('pointerup', onRelease);
window.addEventListener('pointercancel', onRelease);
const LEFT = ['ArrowLeft', 'a', 'A'];
const RIGHT = ['ArrowRight', 'd', 'D'];
window.addEventListener('keydown', (e) => {
  if (e.repeat) {
    if (state === 'stack' && (LEFT.includes(e.key) || RIGHT.includes(e.key))) e.preventDefault();
    return;
  }
  const k = e.key;
  if (state === 'pound' && [' ', 'Enter', 'j', 'f', 'k', 'd', 'J', 'F', 'K', 'D'].includes(k)) {
    e.preventDefault();
    pound.tap(e.timeStamp);
  } else if (state === 'stack') {
    if (LEFT.includes(k)) {
      e.preventDefault();
      stack.press(-1);
    } else if (RIGHT.includes(k)) {
      e.preventDefault();
      stack.press(1);
    }
  } else if ((state === 'poundIntro' || state === 'stackIntro' || state === 'pracIntro') && (k === ' ' || k === 'Enter')) {
    e.preventDefault();
    onPress({ target: document.body, preventDefault() {} });
  }
});
window.addEventListener('keyup', (e) => {
  if (state !== 'stack') return;
  if (LEFT.includes(e.key)) stack.release(-1);
  else if (RIGHT.includes(e.key)) stack.release(1);
});
document.addEventListener('contextmenu', (e) => {
  if (state === 'pound' || state === 'stack') e.preventDefault();
});

const on = (id, fn) => $(id).addEventListener('click', fn);
on('btn-easy', () => startGame('easy'));
on('btn-kinga', () => startGame('kinga'));
on('btn-prac-easy', () => startPractice('easy'));
on('btn-prac-kinga', () => startPractice('kinga'));
on('btn-prac-go', () => startGame(pracKey));
on('btn-prac-again', () => startPractice(pracKey));
on('btn-prac-title', () => {
  audio.play('ui');
  toTitle();
});
on('btn-prac-reset', () => {
  calib = 0;
  storeSet('kagami.calib', 0);
  audio.play('ui');
  toast(T.pracCleared);
  $('btn-prac-reset').hidden = true;
});
on('rec-easy', () => openRecord('easy'));
on('rec-kinga', () => openRecord('kinga'));
on('btn-share-title', (e) => {
  e.stopPropagation();
  shareFromTitle();
});
on('btn-share', async () => {
  audio.play('ui');
  if (!(await shareNative(finalRes, cardCanvas))) copyShare();
});
on('btn-next', toStackIntro);
on('btn-again', () => {
  audio.play('ui');
  stack.exit();
  fx.clear();
  startGame(mode.key);
});
on('btn-title', () => {
  audio.play('ui');
  toTitle();
});
on('btn-save', saveCard);
on('btn-stl', () => saveStl(stack.towerData(), !!stack.crown));
on('btn-stl-title', (e) => { e.stopPropagation(); saveStl(lastTower?.tower, lastTower?.crown !== false); });
on('btn-copy', copyShare);
on('btn-sound', () => {
  settings.sound = !settings.sound;
  storeSet('kagami.sound', settings.sound);
  audio.unlock();
  syncToggles();
  audio.play('ui');
  saveHot();
});
on('btn-voice', () => {
  settings.voice = !settings.voice;
  storeSet('kagami.voice', settings.voice);
  audio.unlock();
  syncToggles();
  if (settings.voice) voice.shout('yoQ');
  else voice.stop();
  saveHot();
});
on('btn-buzz', () => {
  settings.buzz = !settings.buzz;
  storeSet('kagami.buzz', settings.buzz);
  syncToggles();
  haptics.buzz('good');
  saveHot();
});
on('btn-credits', () => {
  audio.unlock();
  audio.play('ui');
  $('credits').classList.add('show');
});
on('btn-credits-close', () => {
  audio.play('ui');
  $('credits').classList.remove('show');
});
for (const id of ['btn-x', 'btn-bsky']) $(id).addEventListener('click', () => audio.play('ui'));

// ---- 描画の繰り返し ----
let last = performance.now();
let t = 0;
const perf = { n: 0, sum: 0, checked: 0 };
function frame(now) {
  requestAnimationFrame(frame);
  const real = Math.min(0.1, (now - last) / 1000);
  last = now;
  let dt = real;
  if (game.stopT > 0) {
    game.stopT -= real;
    dt = real * 0.06;
  }
  const sl = game.slow;
  if (sl.left > 0) {
    sl.left -= real;
    // 最後の 3 割で元の速さへ戻す
    const back = Math.min(1, Math.max(0, sl.left / (sl.dur * 0.3)));
    dt *= 1 - (1 - sl.scale) * back;
  } else if (state === 'pound' && pound.slow) {
    dt *= SLOW_RATE;
  }
  t += dt;

  if (state === 'title') {
    const portrait = innerWidth / innerHeight < 0.8;
    // 前の鏡餅が高いほど引いて、全体が入るようにする
    const h = Math.max(2.2, titleTop);
    // 縦は橙の冠まで、横は餅の幅と揺れの分が画面に収まる距離をとる
    const tanV = Math.tan((world.camera.fov * Math.PI) / 360);
    const fitV = (((h + 1.8) / 2) * 1.18) / tanV;
    const fitW = 2.2 / (tanV * world.camera.aspect);
    const dist = Math.max(portrait ? 11.5 : 8.5, fitV, fitW);
    // 横長の画面では、ロゴとボタンに重ならないよう塔を右へ寄せる
    const halfW = dist * tanV * world.camera.aspect;
    const side = world.camera.aspect > 1.25 ? Math.max(0, Math.min(halfW * 0.5, halfW - 2.2)) : 0;
    if (Math.abs(stack.baseX.x - side) > 1e-3) stack.baseX.set(side);
    world.aim(0, Math.max(2.2, (h + 1.8) * 0.5), 0, dist, { yaw: Math.sin(t * 0.25) * 0.4, pitch: 0.2 + Math.sin(t * 0.17) * 0.04 });
    titleTop = stack.updateTower(dt);
    rain.update(dt, stack.baseX.x, titleTop, 1.4);
    if (Math.random() < dt * 3) fx.petals(0, 6 + h * 0.5, -1, 1, 6);
  } else if (state === 'pound' || state === 'poundIntro' || state === 'count' || state === 'poundEnd' || state === 'pracIntro' || state === 'pracEnd') {
    if (pound.group.visible) {
      if (pound.update(dt) === 'end' && state === 'pound') {
        if (pound.practice) endPractice();
        else endPound();
      }
    }
    if (stack.root.visible) stack.update(dt, 0);
  } else if (state === 'stack' || state === 'stackIntro') {
    if (stack.update(dt, state === 'stack' ? real : 0) === 'end' && state === 'stack') endStack();
  } else if (state === 'result') {
    world.aim(stack.baseX.x, stack.topY() * 0.55 + 0.8, 0, Math.max(9, stack.topY() * 1.5 + 4), {
      yaw: Math.sin(t * 0.3) * 0.5, pitch: 0.16,
    });
    stack.updateTower(dt);
    stack.updateDebris(dt);
  }

  fx.update(dt);
  world.update(dt);
  world.render();

  // 重い端末では描画の質を下げる
  if (state === 'pound' || state === 'stack') {
    perf.n++;
    perf.sum += real;
    if (perf.n >= 60) {
      const avg = perf.sum / perf.n;
      perf.n = 0;
      perf.sum = 0;
      // 60 枚の平均が 45 fps を切ったら影とにじみの解像度を下げ、28 fps を切ったら外す
      if (avg > 1 / 28 && world.quality !== 'low') world.setQuality((world.quality = 'low'));
      else if (avg > 1 / 45 && !world.quality) world.setQuality((world.quality = 'mid'));
    }
  }
}

function onResize() {
  world.resize();
  const portrait = innerWidth / innerHeight < 0.8;
  world.aim(undefined, undefined, undefined, undefined, { fov: portrait ? 48 : 38 });
}
window.addEventListener('resize', onResize);

// 埋め込み表示の機能。なくても遊べる。
self.claude?.use?.('downloads').then((d) => {
  downloads = d;
}).catch(() => {});
if (hot?.ready) {
  hot.ready((d) => {
    if (!d) return;
    if (d.best && typeof d.best === 'object') {
      for (const k of Object.keys(best)) if (d.best[k] > best[k]) best[k] = d.best[k];
    }
    if (!lastTower && d.lastTower) lastTower = d.lastTower;
    showBest();
  });
}

// 確認用の窓口 (状態の読み出しのみ)
window.__kagami = {
  get state() { return state; },
  get mode() { return mode; },
  pound, stack, rain, world, fx, haptics, audio, voice, game,
  get result() { return finalRes; },
  get poundResult() { return poundRes; },
  get lastTower() { return lastTower; },
  get recs() { return recs; },
  get calib() { return calib; },
  times, MODES,
};

// 道具の札に Dela Gothic One を使うので、先に読み込んでおく
document.fonts?.load?.('80px "Dela Gothic One"').catch(() => {});
fillText();
onResize();
toTitle();
prewarmPiecesIdle(() => state === 'title');
document.body.classList.add('loaded');
greet();
requestAnimationFrame(frame);
