// The round rail: the wardrobe on a ring, like the racks in a shop. Drag or
// flick it, step through it with the arrows, or give it a spin and see what
// stops at the front.
//
// Only the ring turns, so a frame costs one change however many clothes there
// are. It has room for SLOTS garments; the rest wait, and take their places at
// the back where nobody sees them swap.

import { clamp, stillness, swing } from './swing.js';

const SLOTS = 14;
const FEWEST = 6; // fewer would stand too far apart, so places stay empty
const DRAG_SLOP = 6; // pixels
const AIR = 2.2; // how quickly a flick slows down, per second
const PULL = 70; // the spring that brings a garment to the front
const DAMPING = 2 * Math.sqrt(PULL);
const CATCH = 1.6; // garments per second, below which the spring takes over
const SPIN_MS = 2600;
const KEPT = 'raeve-round';

const mod = (n, by) => ((n % by) + by) % by;
const easeOut = (t) => 1 - (1 - t) ** 4;

let rail = null; // the one on screen

function setUp(root) {
  const ring = root.querySelector('[data-round-ring]');
  const items = [...ring.querySelectorAll('[data-round-item]')];
  const places = Math.max(items.length, FEWEST);
  const slots = Math.min(places, SLOTS);
  const step = 360 / slots;
  root.style.setProperty('--step', `${step}deg`);
  root.style.setProperty('--sin', Math.sin((step * Math.PI) / 180).toFixed(4));
  const kept = items.findIndex(
    (item) => item.dataset.roundItem === sessionStorage.getItem(KEPT),
  );
  return {
    root,
    ring,
    items,
    places,
    slots,
    step,
    at: Math.max(0, kept), // which place is at the front; can go round forever
    speed: 0, // places per second
    target: null,
    spin: null,
    front: -1,
    shown: new Map(),
    running: false,
    last: 0,
  };
}

/** The closest place to `at` that has a garment on it. */
function nearest({ places, items }, at) {
  const place = Math.round(at);
  for (let away = 0; away < places; away++) {
    for (const way of at > place ? [1, -1] : [-1, 1]) {
      if (mod(place + away * way, places) < items.length) {
        return place + away * way;
      }
    }
  }
  return place;
}

function paint(rail) {
  const { ring, items, places, slots, step, at, shown } = rail;
  ring.style.transform = `rotateY(${(-at * step).toFixed(3)}deg)`;
  const half = slots / 2;
  const now = new Map();
  for (let place = Math.ceil(at - half); place < at + half; place++) {
    const index = mod(place, places);
    if (index < items.length) now.set(index, place);
  }
  for (const index of shown.keys()) {
    if (!now.has(index)) items[index].hidden = true;
  }
  for (const [index, place] of now) {
    const item = items[index];
    if (shown.get(index) !== place) {
      item.hidden = false;
      item.style.setProperty('--turn', `${(place * step).toFixed(3)}deg`);
    }
    // What is further away fades into the wall.
    const away = Math.abs(place - at) / half;
    item.style.opacity = (1 - away ** 1.5 * 0.72).toFixed(3);
  }
  rail.shown = now;
  const front = mod(nearest(rail, at), places);
  if (front !== rail.front) bringForward(rail, front);
}

/** Only the garment at the front is a link you can tab to. */
function markFront(item, isFront) {
  item.toggleAttribute('data-front', isFront);
  item.setAttribute('aria-hidden', String(!isFront));
  item.querySelector('a').tabIndex = isFront ? 0 : -1;
}

function bringForward(rail, front) {
  const { root, items } = rail;
  const spinning = rail.front >= 0 && (rail.spin || Math.abs(rail.speed) > 3);
  // Only these two, or a full wardrobe would be gone through at every step
  if (rail.front >= 0) markFront(items[rail.front], false);
  markFront(items[front], true);
  rail.front = front;
  if (spinning) navigator.vibrate?.(4);
  const { roundItem: id, name } = items[front].dataset;
  root.querySelector('[data-round-name]').textContent = name;
  root.querySelector('[data-round-open]').href = `/wardrobe/${id}`;
  const style = root.querySelector('[data-round-style]');
  if (style) style.href = `/outfits/shuffle?keep=${id}`;
  // The addresses are new, so htmx has to be told about them.
  for (const link of root.querySelectorAll('.round__caption a')) {
    window.htmx?.process(link);
  }
}

/** Clothes lag behind the ring when it speeds up or slows down. */
function sway(rail, change) {
  if (Math.abs(change) < 0.6) return;
  for (const index of rail.shown.keys()) {
    swing(
      rail.items[index].querySelector('[data-hang]'),
      clamp(change * 0.09, 0.9),
    );
  }
}

function arrive(rail) {
  rail.speed = 0;
  rail.target = null;
  rail.at = mod(rail.at, rail.places);
  paint(rail);
  const item = rail.items[rail.front];
  sessionStorage.setItem(KEPT, item.dataset.roundItem);
  // Said once it has stopped, not for everything that goes past
  rail.root.querySelector('[data-round-say]').textContent = item.dataset.name;
}

function frame(now) {
  if (!rail?.root.isConnected) {
    rail = null;
    return;
  }
  const dt = Math.min((now - rail.last) / 1000, 1 / 30);
  rail.last = now;
  if (rail.held) {
    rail.running = false;
    return;
  }
  const before = rail.speed;
  let done = false;
  if (rail.spin) {
    const { from, to, began } = rail.spin;
    const t = Math.min((now - began) / SPIN_MS, 1);
    const at = from + (to - from) * easeOut(t);
    rail.speed = dt ? (at - rail.at) / dt : 0;
    rail.at = at;
    if (t === 1) {
      rail.spin = null;
      done = true;
      const hang = rail.items[mod(to, rail.places)].querySelector('.hang');
      swing(hang, 1.4);
      navigator.vibrate?.([10, 50, 16]);
    }
  } else {
    if (rail.target === null && Math.abs(rail.speed) < CATCH) {
      rail.target = nearest(rail, rail.at + rail.speed * 0.2);
    }
    if (rail.target === null) {
      rail.speed *= Math.exp(-AIR * dt);
    } else {
      const away = rail.target - rail.at;
      rail.speed += (PULL * away - DAMPING * rail.speed) * dt;
      done = Math.abs(away) < 0.002 && Math.abs(rail.speed) < 0.02;
    }
    rail.at += rail.speed * dt;
  }
  sway(rail, rail.speed - before);
  if (done) {
    rail.running = false;
    arrive(rail);
    return;
  }
  paint(rail);
  requestAnimationFrame(frame);
}

function run() {
  if (rail.running) return;
  rail.running = true;
  rail.last = performance.now();
  requestAnimationFrame(frame);
}

function turnTo(place) {
  rail.spin = null;
  rail.target = place;
  if (stillness.matches) {
    rail.at = place;
    arrive(rail);
  } else {
    run();
  }
}

/** One along, past any empty places. */
function turnBy(way) {
  const { places, items } = rail;
  let place = (rail.target ?? Math.round(rail.at)) + way;
  while (mod(place, places) >= items.length) place += way;
  turnTo(place);
}

/** A couple of times round, and it stops at something else. */
function spin() {
  const { items, places, slots, front } = rail;
  if (items.length < 2) return;
  const other = Math.floor(Math.random() * (items.length - 1));
  const chosen = other >= front ? other + 1 : other;
  const from = rail.at;
  const nearby = Math.floor(from) + 2 * slots;
  const to = nearby + mod(chosen - nearby, places);
  if (stillness.matches) {
    turnTo(chosen);
    return;
  }
  // A full wardrobe is a long way round, so skip what nobody could see.
  const skip = Math.max(0, to - from - 3 * slots);
  rail.target = null;
  rail.spin = {
    from: from + skip,
    to,
    began: performance.now(),
  };
  run();
}

// ── Turning it by hand ──────────────────────────────────────────────────────
let drag = null;

/** How many pixels at the front make one place. */
const placeWidth = () => rail.items[rail.front].offsetWidth * 0.85 || 200;

document.addEventListener('pointerdown', (event) => {
  const stage = event.target.closest?.('[data-round-stage]');
  if (!stage || !rail || event.button || !event.isPrimary) return;
  drag = {
    stage,
    id: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    at: rail.at,
    moved: false,
    seen: [],
  };
});

document.addEventListener('pointermove', (event) => {
  if (event.pointerId !== drag?.id) return;
  const dx = event.clientX - drag.x;
  if (!drag.moved) {
    if (Math.abs(dx) < DRAG_SLOP) return;
    drag.moved = true;
    drag.x = event.clientX;
    drag.at = rail.at;
    rail.held = true;
    rail.spin = rail.target = null;
    drag.stage.setPointerCapture(event.pointerId);
    return;
  }
  const at = drag.at - dx / placeWidth();
  drag.seen.push([at, event.timeStamp]);
  while (drag.seen.length > 2 && event.timeStamp - drag.seen[0][1] > 90) {
    drag.seen.shift();
  }
  const speed = (at - rail.at) * 30;
  sway(rail, clamp(speed - rail.speed, 8) * 0.5);
  rail.speed = speed;
  rail.at = at;
  paint(rail);
});

function letGo(event) {
  if (event.pointerId !== drag?.id) return;
  const { moved, seen } = drag;
  drag = null;
  if (!moved || !rail) return;
  rail.held = false;
  const [first, last] = [seen[0], seen.at(-1)];
  const ms = last ? last[1] - first[1] : 0;
  const flicked = ms > 0 && event.timeStamp - last[1] < 90;
  rail.speed = flicked ? clamp(((last[0] - first[0]) / ms) * 1000, 30) : 0;
  if (stillness.matches) turnTo(nearest(rail, rail.at));
  else run();
  // Letting go must not also press the garment under the pointer.
  const stop = (click) => {
    click.preventDefault();
    click.stopImmediatePropagation();
  };
  addEventListener('click', stop, { capture: true, once: true });
  setTimeout(() => removeEventListener('click', stop, true), 50);
}
document.addEventListener('pointerup', letGo);
document.addEventListener('pointercancel', letGo);

// A garment further round comes to the front first; the one there opens.
document.addEventListener(
  'click',
  (event) => {
    const item = event.target.closest?.('[data-round-item]');
    if (!item || !rail) return;
    const index = rail.items.indexOf(item);
    if (index === rail.front && !rail.spin) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    turnTo(rail.shown.get(index) ?? index);
  },
  true,
);

document.addEventListener('click', (event) => {
  if (!rail) return;
  const button = event.target.closest?.('[data-round-by], [data-round-spin]');
  if (!button) return;
  if (button.dataset.roundBy) turnBy(Number(button.dataset.roundBy));
  else spin();
});

document.addEventListener('keydown', (event) => {
  const way = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
  if (!way || !rail || !event.target.closest?.('[data-round]')) return;
  event.preventDefault();
  const onGarment = event.target.closest('[data-round-item]');
  turnBy(way);
  if (!onGarment) return;
  // Keep the focus on whatever is at the front.
  const next = rail.items[mod(rail.target ?? rail.at, rail.places)];
  next.hidden = false;
  next.querySelector('a').focus({ preventScroll: true });
});

// Images and links would otherwise be dragged off the page by a mouse.
document.addEventListener('dragstart', (event) => {
  if (event.target.closest?.('[data-round-stage]')) event.preventDefault();
});

function start() {
  const root = document.querySelector('[data-round]');
  if (!root) {
    rail = null;
    return;
  }
  if (rail?.root === root) return;
  drag = null;
  rail = setUp(root);
  for (const item of rail.items) {
    item.hidden = true;
    markFront(item, false);
  }
  root.dataset.ready = '';
  if (stillness.matches) {
    paint(rail);
    return;
  }
  // It is still turning a little when you walk in.
  rail.target = rail.at;
  rail.at -= Math.min(2.5, rail.places / 3);
  paint(rail);
  run();
}
document.addEventListener('htmx:afterSettle', start);
document.addEventListener('htmx:historyRestore', start);
start();
