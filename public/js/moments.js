// Says that something worked. A tag drops in on a thread, its tick is stitched,
// and it is pulled back up.
//
//   <form data-done="Saved">              after the form goes through
//   <form data-done="Added" data-cheer>   the same, with a burst of buttons
//   <form data-done="Sold" data-tear>      the tag tears off instead
//   <form data-tick>                      only a tick where you pressed, for
//                                         things done many times a day
//
// A swapped-in part can carry data-celebrate="Everything is packed".
//
// From JavaScript:
//   document.dispatchEvent(new CustomEvent('raeve:done',
//     { detail: { text: 'Copied', cheer: false } }));

import { pageIsStill } from './page-turns.js';
import { stillness, swing } from './swing.js';

const KEPT = 'raeve-done';
const SHOWN_MS = 2400;
const TEAR_MS = 1500;

const TICK =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5"/><path pathLength="1" d="m7 12.6 3.500 3.6L17.200 8.5"/></svg>';

let hideTimer;

function show({ text, cheer, tear }) {
  document.querySelector('.done-tag')?.remove();
  clearTimeout(hideTimer);
  const tag = document.createElement('div');
  tag.className = 'done-tag';
  tag.setAttribute('role', 'status');
  const stub = tear ? '<span class="done-tag__stub"></span>' : '';
  if (tear) tag.classList.add('done-tag--tears');
  tag.innerHTML = `<span class="done-tag__swing">${stub}<span class="done-tag__paper">${TICK}<span></span></span></span>`;
  tag.querySelector('svg').classList.add('done-tag__tick');
  document.body.append(tag);
  // Filled in after it exists, so that screen readers announce it
  requestAnimationFrame(() => {
    tag.querySelector('.done-tag__paper > span').textContent = text;
  });
  setTimeout(swing, 160, tag.firstElementChild, 1.7);
  if (cheer) setTimeout(burst, 380, tag);
  navigator.vibrate?.(cheer ? [12, 60, 18] : 12);
  if (tear) setTimeout(tearOff, TEAR_MS, tag);
  hideTimer = setTimeout(() => {
    tag.classList.add('is-leaving');
    setTimeout(() => tag.remove(), 400);
  }, SHOWN_MS);
}

/** One corner gives way first, then the rest, and it flutters down. */
function tearOff(tag) {
  const paper = tag.querySelector('.done-tag__paper');
  if (!paper.isConnected || stillness.matches) return;
  swing(tag.firstElementChild, -1.3);
  paper.style.transformOrigin = '100% 0';
  const torn = { rotate: '-9deg', translate: '0 0' };
  paper.animate(
    [
      { rotate: '0deg', translate: '0 0', easing: 'ease-out' },
      { ...torn, offset: 0.16 },
      { ...torn, offset: 0.24, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' },
      { rotate: '38deg', translate: '-3rem 105vh' },
    ],
    { duration: 1100, fill: 'forwards' },
  );
}

const announce = (done) => void pageIsStill().then(() => show(done));

document.addEventListener('raeve:done', ({ detail }) => announce(detail));

/** Where the last press was; the button itself may be gone by then. */
let pressed = null;
document.addEventListener(
  'click',
  ({ target }) => {
    const button = target.closest?.('[data-tick] button, [data-tick] input');
    if (!button) return;
    const { left, top, width, height } = button.getBoundingClientRect();
    pressed = { x: left + width / 2, y: top + height / 2 };
  },
  true,
);

function tick({ x, y }) {
  document.querySelector('.done-tick')?.remove();
  const holder = document.createElement('div');
  holder.innerHTML = TICK;
  const mark = holder.firstElementChild;
  mark.classList.add('done-tick');
  mark.style.left = `${x}px`;
  mark.style.top = `${y}px`;
  document.body.append(mark);
  navigator.vibrate?.(8);
  setTimeout(() => mark.remove(), 950);
}

document.addEventListener('htmx:afterRequest', ({ detail }) => {
  if (!detail.successful || !detail.elt.closest?.('[data-tick]')) return;
  const at = pressed;
  pressed = null;
  if (at) pageIsStill().then(() => tick(at));
});

// A part of the page that arrives with its own good news
document.addEventListener('htmx:load', ({ detail }) => {
  const text = detail.elt.dataset?.celebrate;
  if (!text) return;
  delete detail.elt.dataset.celebrate;
  announce({ text, cheer: true });
});

// ── Forms ───────────────────────────────────────────────────────────────────
let waiting = null;

document.addEventListener('htmx:beforeOnLoad', ({ detail }) => {
  const form = detail.elt.closest?.('[data-done]');
  const { xhr, requestConfig, boosted } = detail;
  if (!form || xhr.status >= 400) return;
  const done = {
    text: form.dataset.done,
    cheer: 'cheer' in form.dataset,
    tear: 'tear' in form.dataset,
  };
  const leaves = ['HX-Redirect', 'HX-Location', 'HX-Refresh'].some((name) =>
    xhr.getResponseHeader(name),
  );
  if (leaves) {
    sessionStorage.setItem(KEPT, JSON.stringify(done));
    return;
  }
  // A form with mistakes in it comes back from the address it was sent to.
  const sentTo = new URL(requestConfig.path, location.href).pathname;
  const cameFrom = new URL(xhr.responseURL || location.href).pathname;
  if ((boosted ?? requestConfig.boosted) && sentTo === cameFrom) return;
  waiting = done;
});

document.addEventListener('htmx:afterSettle', () => {
  if (!waiting) return;
  announce(waiting);
  waiting = null;
});

const kept = sessionStorage.getItem(KEPT);
if (kept) {
  sessionStorage.removeItem(KEPT);
  announce(JSON.parse(kept));
}

// ── Buttons and thread ──────────────────────────────────────────────────────
const COLOURS = [
  '#ffd028',
  '#c9341d',
  '#2b5fa8',
  '#f2a0b5',
  '#2f8f6b',
  '#e4572e',
  '#5b3fa6',
];

function drawButton(ctx, size) {
  ctx.beginPath();
  ctx.arc(0, 0, size, 0, 7);
  ctx.fill();
  ctx.strokeStyle = 'rgb(18 41 31 / .35)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.68, 0, 7);
  ctx.stroke();
  ctx.fillStyle = 'rgb(18 41 31 / .75)';
  for (const [x, y] of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    ctx.beginPath();
    ctx.arc(x * size * 0.26, y * size * 0.26, size * 0.13, 0, 7);
    ctx.fill();
  }
}

function drawThread(ctx, size) {
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-size * 1.6, 0);
  ctx.bezierCurveTo(-size, -size * 1.6, size, size * 1.6, size * 1.6, 0);
  ctx.stroke();
}

function burst(from) {
  if (stillness.matches || !from.isConnected) return;
  const box = from.getBoundingClientRect();
  const canvas = document.createElement('canvas');
  const scale = Math.min(devicePixelRatio, 2);
  canvas.className = 'done-burst';
  canvas.width = innerWidth * scale;
  canvas.height = innerHeight * scale;
  document.body.append(canvas);
  const ctx = canvas.getContext('2d');
  const reach = Math.min(innerWidth, 900);
  const bits = Array.from({ length: 54 }, (_, i) => {
    const angle = Math.random() * Math.PI * 2;
    const speed = (0.35 + Math.random() * 0.85) * reach;
    return {
      x: box.left + box.width * Math.random(),
      y: box.bottom - 24,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed * 0.6 - 260,
      size: 5 + Math.random() * 7,
      spin: Math.random() * 7,
      turn: (Math.random() - 0.5) * 14,
      tumble: 4 + Math.random() * 7,
      colour: COLOURS[i % COLOURS.length],
      draw: i % 3 ? drawButton : drawThread,
    };
  });
  const began = performance.now();
  let last = began;
  const frame = (now) => {
    const dt = Math.min((now - last) / 1000, 1 / 30);
    const age = (now - began) / 1000;
    last = now;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    ctx.globalAlpha = Math.min(1, (2.2 - age) * 2);
    for (const bit of bits) {
      bit.vy += 1150 * dt;
      bit.vx *= 1 - 1.1 * dt;
      bit.x += bit.vx * dt;
      bit.y += bit.vy * dt;
      bit.spin += bit.turn * dt;
      ctx.save();
      ctx.translate(bit.x, bit.y);
      ctx.rotate(bit.spin);
      // Tumbling: seen edge-on now and then
      ctx.scale(1, 0.25 + 0.75 * Math.abs(Math.cos(age * bit.tumble)));
      ctx.fillStyle = ctx.strokeStyle = bit.colour;
      bit.draw(ctx, bit.size);
      ctx.restore();
    }
    if (age < 2.15 && canvas.isConnected) requestAnimationFrame(frame);
    else canvas.remove();
  };
  requestAnimationFrame(frame);
}
