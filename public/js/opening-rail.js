// The opening scene: clothes ride in on the rail like a dry cleaner's conveyor,
// it brakes, and they swing. Then it's yours to drag and fling.
//
// The rail is one moving thing; every garment on it is a pendulum whose hook
// goes where the rail goes, so braking and dragging swing them by themselves.

import { clamp, stillness, swingStep } from './swing.js';

const ARRIVE = 2300; // px/s
const BRAKE = 1900; // px/s²
const FLING = 5000; // px/s, at most
const SWING = 0.0045; // how much a push on the rail reaches the cloth
const OVERLAP = 26; // garments hang closer than their sleeves
const HANGER = 53; // height of a hanger above the cloth, in garment units
const TALLEST = 340;

function open(rail) {
  if ('ready' in rail.dataset) return;
  rail.dataset.ready = '';

  const pieces = [...rail.querySelectorAll('.hang')].map((el, i) => ({
    el,
    w: +el.style.getPropertyValue('--w'),
    angle: 0,
    speed: 0,
    turn: 0,
    turnSpeed: 0,
    // No two garments answer quite alike
    give: 0.85 + ((i * 37) % 10) / 28,
  }));

  let width = 0;
  let length = 0;
  let place = 0;
  let speed = 0;
  let held = null;
  let running = false;
  let last = 0;
  let lastSpeed = 0;
  let onScreen = true;

  function measure() {
    width = rail.clientWidth;
    const scale = Math.min(
      (rail.clientHeight - 24) / (TALLEST + HANGER),
      width / 520,
    );
    rail.style.setProperty('--scale', scale);
    const natural = pieces.reduce((sum, { w }) => sum + w - OVERLAP, 0) * scale;
    // Enough rail that the wrap-around always happens out of sight
    const spread = Math.max(1, (width + 340 * scale) / natural);
    let x = 0;
    for (const piece of pieces) {
      const room = (piece.w - OVERLAP) * scale * spread;
      piece.x = x + room / 2;
      piece.half = (piece.w * scale) / 2;
      x += room;
    }
    length = x;
  }

  function paint() {
    const margin = 170 * +rail.style.getPropertyValue('--scale');
    for (const piece of pieces) {
      const x =
        ((((piece.x + place + margin) % length) + length) % length) - margin;
      const seen = x - margin < width;
      piece.el.style.visibility = seen ? '' : 'hidden';
      if (!seen) continue;
      piece.el.style.transform = `translate3d(${(x - piece.half).toFixed(1)}px, 0, 0) perspective(900px) rotateZ(${piece.angle.toFixed(4)}rad) rotateY(${piece.turn.toFixed(4)}rad)`;
    }
  }

  function frame(now) {
    const dt = Math.min((now - last) / 1000, 1 / 30) || 1 / 60;
    last = now;
    if (held) {
      speed = clamp((held.x - held.from) / dt, FLING);
      place += held.x - held.from;
      held.from = held.x;
      // Remembered for a moment, since a finger stops just before it lifts
      held.speed = held.speed * 0.6 + speed * 0.4;
    } else {
      const slower = Math.max(0, Math.abs(speed) - BRAKE * dt);
      speed = Math.sign(speed) * slower;
      place += speed * dt;
    }
    const push = clamp((speed - lastSpeed) / dt, 9000);
    lastSpeed = speed;

    let busy = !!held || speed !== 0;
    for (const piece of pieces) {
      busy = swingStep(piece, dt, push * SWING * piece.give) || busy;
      piece.turnSpeed +=
        (-14 * piece.turn - 2.4 * piece.turnSpeed + push * SWING * 0.5) * dt;
      piece.turn = clamp(piece.turn + piece.turnSpeed * dt, 0.7);
    }
    paint();
    running = busy && onScreen && rail.isConnected;
    if (running) requestAnimationFrame(frame);
  }

  function start() {
    if (running || stillness.matches) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }

  rail.addEventListener('pointerdown', (event) => {
    if (event.button || stillness.matches) return;
    held = { x: event.clientX, from: event.clientX, speed: 0 };
    rail.setPointerCapture(event.pointerId);
    start();
  });
  rail.addEventListener('pointermove', (event) => {
    if (held) {
      held.x = event.clientX;
      return;
    }
    const el = event.target.closest?.('.hang');
    const piece = pieces.find((one) => one.el === el);
    if (!piece || !event.movementX) return;
    piece.speed = clamp(piece.speed - clamp(event.movementX, 30) * 0.03, 2.2);
    start();
  });
  const release = () => {
    if (!held) return;
    speed = clamp(held.speed, FLING);
    held = null;
  };
  rail.addEventListener('pointerup', release);
  rail.addEventListener('pointercancel', release);

  // Also runs once before the rail is first shown. Measuring it right here
  // would lay out the whole page while nothing can be seen yet.
  new ResizeObserver(() => {
    if (!rail.clientWidth) return;
    measure();
    paint();
  }).observe(rail);
  new IntersectionObserver(([{ isIntersecting }]) => {
    onScreen = isIntersecting;
    if (onScreen) start();
  }).observe(rail);

  if (!stillness.matches) {
    // Far enough back that it stops with the first garment near the left edge
    speed = lastSpeed = -ARRIVE;
    place = (ARRIVE * ARRIVE) / (2 * BRAKE);
  }
  rail.classList.add('is-riding');

  // Don't set off before there is something to see
  const pictures = [...rail.querySelectorAll('img')].map((img) =>
    img.decode().catch(() => {}),
  );
  const patience = new Promise((done) => setTimeout(done, 1500));
  void Promise.race([Promise.all(pictures), patience]).then(start);
}

const openAll = () => document.querySelectorAll('[data-opening]').forEach(open);
document.addEventListener('htmx:afterSettle', openAll);
openAll();
