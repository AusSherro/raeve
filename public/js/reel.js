// Surprise me as a slot machine: every piece that isn't being kept spins past
// others of its kind, and they stop one after another.
//
// The server puts the other photos in data-reel, next to the piece's own small
// picture. They are found again in the big look by that picture.

import { pageIsStill } from './page-turns.js';
import { stillness, swing } from './swing.js';

const FIRST_MS = 800;
const NEXT_MS = 170;
const PATIENCE_MS = 450;

const nameOf = (src) => src?.split('/').pop();

/** Those that arrive in time; the spin doesn't wait for the rest. */
async function pictures(names) {
  const ready = [];
  await Promise.race([
    Promise.all(
      names.map(async (name) => {
        const img = new Image();
        img.src = `/file/thumb/${name}`;
        await img.decode().then(
          () => ready.push(img),
          () => {},
        );
      }),
    ),
    new Promise((done) => setTimeout(done, PATIENCE_MS)),
  ]);
  return [...ready];
}

async function spin(piece, own, others, order) {
  const passing = await pictures([...others, nameOf(own)]);
  const last = passing.find((img) => nameOf(img.src) === nameOf(own));
  if (!last || passing.length < 2 || !piece.isConnected) {
    piece.classList.remove('is-spinning');
    return;
  }
  const rest = passing.filter((img) => img !== last);
  // Later ones go round again, so that all of them spin at one speed.
  const cells = [];
  while (cells.length < 4 + order) {
    cells.push(rest[cells.length % rest.length].cloneNode());
  }
  const reel = document.createElement('span');
  reel.className = 'reel';
  reel.setAttribute('aria-hidden', 'true');
  const strip = document.createElement('span');
  strip.className = 'reel__strip';
  for (const img of [last, ...cells]) img.alt = '';
  strip.append(last, ...cells);
  reel.append(strip);
  piece.append(reel);
  await strip
    .animate(
      [
        { transform: `translateY(-${cells.length * 100}%)` },
        { transform: 'translateY(0)' },
      ],
      {
        duration: FIRST_MS + order * NEXT_MS,
        easing: 'cubic-bezier(0.25, 0.6, 0.3, 1.04)',
      },
    )
    .finished.catch(() => {});
  piece.classList.remove('is-spinning');
  reel.remove();
  navigator.vibrate?.(6);
  swing(piece, order % 2 ? 0.5 : -0.5);
}

function start() {
  const side = document.querySelector('[data-reels]');
  if (!side || 'spun' in side.dataset) return;
  side.dataset.spun = '';
  if (stillness.matches) return;
  const pieces = [...document.querySelectorAll('.outfit-stage .look__piece')];
  let order = 0;
  for (const input of side.querySelectorAll('[data-reel]:not(:checked)')) {
    const own = input.parentElement.querySelector('img')?.getAttribute('src');
    const piece = pieces.find(
      (one) =>
        one.querySelector('img')?.getAttribute('src') === own &&
        !one.classList.contains('is-spinning'),
    );
    const others = input.dataset.reel.split(',').filter(Boolean);
    if (!own || !piece || !others.length) continue;
    piece.classList.add('is-spinning');
    const place = order++;
    void pageIsStill().then(() => spin(piece, own, others, place));
  }
}

// Only for an outfit you just asked for, not one you went back to.
document.addEventListener('htmx:afterSwap', start);
