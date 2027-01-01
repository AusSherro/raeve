// The garment on its own page turns a little towards the mouse, and light moves
// over the cloth. Fingers already swipe it, so there it is lit once instead,
// as it arrives.

import { pageIsStill } from './page-turns.js';
import { stillness } from './swing.js';

const TURN = 13; // degrees
const FOLLOW = 9; // how quickly it catches up, per second

/** A sheet of light in the shape of the garment, right on top of it. */
function sheetOver(img) {
  const box = img.parentElement;
  const sheet = box.querySelector('.sheen') ?? document.createElement('span');
  sheet.className = 'sheen';
  sheet.setAttribute('aria-hidden', 'true');
  const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = img;
  Object.assign(sheet.style, {
    left: `${offsetLeft}px`,
    top: `${offsetTop}px`,
    width: `${offsetWidth}px`,
    height: `${offsetHeight}px`,
    maskImage: `url("${img.currentSrc}")`,
  });
  if (!sheet.isConnected) box.append(sheet);
  return sheet;
}

const isCutOut = (img) =>
  img && 'fitted' in img.dataset && !img.closest('.is-print');

let turning = null;

function frame(now) {
  const { box, sheet, to, at } = turning;
  const dt = Math.min((now - turning.last) / 1000, 1 / 30);
  turning.last = now;
  const share = 1 - Math.exp(-FOLLOW * dt);
  at.x += (to.x - at.x) * share;
  at.y += (to.y - at.y) * share;
  const still = Math.hypot(to.x - at.x, to.y - at.y) < 0.002;
  if (!box.isConnected || (still && turning.left)) {
    box.style.transform = '';
    turning = null;
    return;
  }
  box.style.transform = `perspective(70rem) rotateX(${(-at.y * TURN).toFixed(2)}deg) rotateY(${(at.x * TURN).toFixed(2)}deg)`;
  sheet.style.setProperty('--sheen-x', `${50 + at.x * 50}%`);
  sheet.style.setProperty('--sheen-y', `${50 + at.y * 50}%`);
  if (still) turning.running = false;
  else requestAnimationFrame(frame);
}

function follow() {
  if (turning.running) return;
  turning.running = true;
  turning.last = performance.now();
  requestAnimationFrame(frame);
}

document.addEventListener('pointermove', (event) => {
  if (event.pointerType !== 'mouse') return;
  const stage = event.target.closest?.('.garment-stage');
  if (!stage) {
    if (!turning || turning.left) return;
    turning.left = true;
    turning.to = { x: 0, y: 0 };
    turning.sheet.classList.remove('is-lit');
    follow();
    return;
  }
  const img = stage.querySelector('img[data-cloth]');
  if (stillness.matches || !isCutOut(img)) return;
  const box = img.parentElement;
  if (turning?.box !== box) {
    turning = { box, at: { x: 0, y: 0 }, running: false };
  }
  if (turning.src !== img.currentSrc || turning.left !== false) {
    turning.src = img.currentSrc;
    turning.left = false;
    turning.sheet = sheetOver(img);
    turning.sheet.classList.add('is-lit');
  }
  const { left, top, width, height } = stage.getBoundingClientRect();
  turning.to = {
    x: ((event.clientX - left) / width) * 2 - 1,
    y: ((event.clientY - top) / height) * 2 - 1,
  };
  follow();
});

// ── Lit once, on a phone or tablet ──────────────────────────────────────────
async function sweep() {
  const img = document.getElementById('garment-main-image');
  if (!img || 'lit' in img.dataset) return;
  img.dataset.lit = '';
  if (stillness.matches || !matchMedia('(hover: none)').matches) return;
  await pageIsStill();
  setTimeout(() => {
    if (!img.isConnected || !isCutOut(img)) return;
    const sheet = sheetOver(img);
    sheet.classList.add('is-lit');
    const light = sheet.animate(
      [
        { '--sheen-x': '-60%', '--sheen-y': '0%' },
        { '--sheen-x': '160%', '--sheen-y': '70%' },
      ],
      { duration: 1100, easing: 'ease-in-out' },
    );
    light.finished.catch(() => {}).then(() => sheet.remove());
  }, 350);
}
document.addEventListener('htmx:afterSettle', () => void sweep());
void sweep();
