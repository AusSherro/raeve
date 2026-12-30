// Makes everything on the rail hang by a real hook: brush it, scroll past it or
// knock the one beside it, and it swings and comes to rest like cloth would.
//
// Each garment is a damped pendulum. Only garments that are moving are worked
// out, so a still page costs nothing. Listeners sit on document so they survive
// htmx body swaps.

const PULL = 26; // gravity over length: about 1.2 seconds a swing
const DRAG = 2.1; // how quickly air stops it
const LIMIT = 0.6; // radians, about 35 degrees
const REST = 0.0015;

export const stillness = matchMedia('(prefers-reduced-motion: reduce)');
export const clamp = (value, most) => Math.max(-most, Math.min(most, value));

/** One step of a pendulum. `push` is any sideways acceleration, in rad/s². */
export function swingStep(body, dt, push = 0) {
  body.speed += (-PULL * body.angle - DRAG * body.speed + push) * dt;
  body.angle = clamp(body.angle + body.speed * dt, LIMIT);
  return Math.abs(body.angle) > REST || Math.abs(body.speed) > REST * 8;
}

const bodies = new WeakMap();
const moving = new Set();
let last = 0;

function paint(el, { angle }) {
  // Shoes stand on the floor, so they hop instead.
  if (el.matches('.hang--floor:not(.is-print)')) {
    el.style.translate = `0 ${(-Math.abs(angle) * 90).toFixed(2)}px`;
  } else {
    el.style.rotate = `${angle.toFixed(4)}rad`;
  }
}

function frame(now) {
  const dt = Math.min((now - last) / 1000, 1 / 30);
  last = now;
  for (const el of moving) {
    const body = bodies.get(el);
    if (el.isConnected && swingStep(body, dt)) {
      paint(el, body);
    } else {
      body.angle = body.speed = 0;
      moving.delete(el);
      el.style.rotate = el.style.translate = el.style.willChange = '';
    }
  }
  if (moving.size) requestAnimationFrame(frame);
}

/** Give something hanging a push, in radians per second. */
export function swing(el, speed) {
  if (stillness.matches || !el) return;
  let body = bodies.get(el);
  if (!body) bodies.set(el, (body = { angle: 0, speed: 0 }));
  body.speed = clamp(body.speed + speed, 3);
  if (moving.has(el)) return;
  if (!moving.size) {
    last = performance.now();
    requestAnimationFrame(frame);
  }
  el.style.willChange = 'transform';
  moving.add(el);
}

// ── What is on screen ───────────────────────────────────────────────────────
const inView = new Set();
const watcher = new IntersectionObserver((entries) => {
  let place = 0;
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) {
      inView.delete(target);
      continue;
    }
    inView.add(target);
    // Just hung up: it settles, each a moment after the last.
    if ('hung' in target.dataset) continue;
    target.dataset.hung = '';
    const speed = 0.45 + Math.random() * 0.45;
    setTimeout(swing, 55 * place++, target, place % 2 ? speed : -speed);
  }
});

function watch() {
  watcher.disconnect();
  inView.clear();
  for (const el of document.querySelectorAll('[data-hang]')) {
    watcher.observe(el);
  }
}
document.addEventListener('htmx:afterSettle', watch);
document.addEventListener('htmx:historyRestore', watch);
watch();

// ── What pushes ─────────────────────────────────────────────────────────────
const isDragging = () => 'dragging' in document.documentElement.dataset;

/** The garments either side get a gentler knock, a beat later. */
function knockNeighbours(hang, speed) {
  const all = [...inView];
  const { left, top, width } = hang.getBoundingClientRect();
  for (const other of all) {
    if (other === hang) continue;
    const box = other.getBoundingClientRect();
    const gap = box.left - left;
    if (Math.abs(box.top - top) > 40 || Math.abs(gap) > width * 1.6) continue;
    if (Math.sign(gap) !== -Math.sign(speed)) continue;
    setTimeout(swing, 110, other, speed * 0.4);
  }
}

document.addEventListener('pointerover', (event) => {
  const hang = event.target.closest?.('[data-hang]');
  if (!hang || hang.contains(event.relatedTarget) || isDragging()) return;
  // Clockwise is positive, so brushing to the right pushes the hem right: minus.
  const side = event.movementX
    ? Math.sign(event.movementX)
    : event.clientX < hang.getBoundingClientRect().left + hang.clientWidth / 2
      ? 1
      : -1;
  const speed = -side * Math.min(0.6 + Math.abs(event.movementX) * 0.05, 1.5);
  swing(hang, speed);
  if (event.pointerType === 'mouse') knockNeighbours(hang, speed);
});

// Not read from the page here: that would lay it all out before it is shown.
let scrolledTo = 0;
let scrolledAt = 0;
let scrollSpeed = 0;
addEventListener(
  'scroll',
  () => {
    const now = performance.now();
    const elapsed = now - scrolledAt;
    const speed =
      elapsed > 250 ? 0 : clamp((scrollY - scrolledTo) / (elapsed || 16), 6);
    const change = speed - scrollSpeed;
    scrolledTo = scrollY;
    scrolledAt = now;
    scrollSpeed = speed;
    if (Math.abs(change) < 0.4 || isDragging()) return;
    let i = 0;
    for (const el of inView)
      swing(el, clamp(change, 2) * (i++ % 2 ? 0.1 : -0.1));
  },
  { passive: true },
);

// Clothes sliding along a rail of their own trail behind their hooks.
const slides = new WeakMap();
document.addEventListener(
  'scroll',
  ({ target }) => {
    if (!(target instanceof Element) || !target.scrollWidth) return;
    const now = performance.now();
    const before = slides.get(target) ?? { left: 0, at: 0, speed: 0 };
    const elapsed = now - before.at;
    const speed =
      elapsed > 250
        ? 0
        : clamp((target.scrollLeft - before.left) / (elapsed || 16), 6);
    slides.set(target, { left: target.scrollLeft, at: now, speed });
    const change = clamp(speed - before.speed, 2);
    if (Math.abs(change) < 0.05 || isDragging()) return;
    for (const el of inView) {
      if (target.contains(el)) swing(el, change * -0.55);
    }
  },
  { passive: true, capture: true },
);

// Something was dragged (touch.js) and let go of; speed in pixels per ms.
document.addEventListener('raeve:let-go', ({ target, detail }) => {
  const speed = -clamp((detail?.velocity ?? 0) * 1.2, 2.5);
  if (!speed || !(target instanceof Element)) return;
  const hangs = target.matches('[data-hang]')
    ? [target]
    : target.querySelectorAll('[data-hang]');
  hangs.forEach((hang) => swing(hang, speed));
});
