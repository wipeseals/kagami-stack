// 結果画面の墨文字。半紙の帯に一文字ずつ書いていく。
import { audio } from './audio.js';
import { haptics } from './haptics.js';
import { voice } from './voice.js';
import { T } from './text.js';

export function inkWrite(el, { delay = 0 } = {}) {
  if (!el) return Promise.resolve();
  el.innerHTML = '';
  el.classList.remove('go');
  const chars = [...T.kinga];
  chars.forEach((c, i) => {
    const s = document.createElement('span');
    s.className = 'ink-ch';
    s.textContent = c;
    s.style.setProperty('--i', String(i));
    el.appendChild(s);
  });
  // はね
  const blot = document.createElement('i');
  blot.className = 'ink-blot';
  el.appendChild(blot);
  return new Promise((resolve) => {
    setTimeout(() => {
      void el.offsetWidth;
      el.classList.add('go');
      voice.say('きんがしんねん', 'kinga', { rate: 1.05, pitch: 1.15 });
      chars.forEach((_, i) => {
        setTimeout(() => {
          audio.play('ink', { i });
          haptics.buzz('ink');
        }, 90 + i * 150);
      });
      setTimeout(resolve, 90 + chars.length * 150 + 200);
    }, delay);
  });
}
