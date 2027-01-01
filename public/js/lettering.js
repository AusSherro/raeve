// Titles and numbers that move.
//
//   .page-header .page-title   the first time you walk into a room, its name
//                              is hung up letter by letter
//   data-roll                  a number that rolls up when it is first seen
//   data-roll="wears-12"       a number with a name: when it comes back with
//                              another value, it rolls from the old one
//
// Each puts the plain text back when it is done, so that nothing else on the
// page ever has to know.

import { stillness } from './swing.js';

const ROOMS = 'raeve-rooms';
const ROLL_MS = 900;

/** What is moving now, and how to end it at once. */
const moving = new Set();

/** Shows `parts` in place of a text node until `done` is called. */
function standIn(text, parts) {
  const holder = document.createElement('span');
  const spoken = document.createElement('span');
  spoken.className = 'sr-only';
  spoken.textContent = text.data;
  const drawn = document.createElement('span');
  drawn.setAttribute('aria-hidden', 'true');
  drawn.append(...parts);
  holder.append(spoken, drawn);
  text.replaceWith(holder);
  const done = () => {
    if (!moving.delete(done)) return;
    holder.replaceWith(text);
  };
  moving.add(done);
  return { drawn, done };
}

const element = (name, className, ...children) => {
  const el = document.createElement(name);
  if (className) el.className = className;
  el.append(...children);
  return el;
};

const textIn = (el) =>
  [...el.childNodes].find((n) => n.nodeType === 3 && n.data.trim());

// ── Titles ──────────────────────────────────────────────────────────────────
function hangTitle() {
  const title = document.querySelector('.page-header .page-title');
  const text = title && textIn(title);
  if (!text) return;
  const seen = (sessionStorage.getItem(ROOMS) ?? '').split(' ');
  const room = location.pathname;
  if (seen.includes(room)) return;
  sessionStorage.setItem(ROOMS, [...seen, room].join(' ').trim());
  let i = 0;
  const words = text.data.trim().split(/(\s+)/);
  const { done } = standIn(
    text,
    words.map((word) => {
      if (!word.trim()) return ' ';
      const letters = [...word].map((letter) => {
        const el = element('i', '', letter);
        el.style.setProperty('--i', i++);
        return el;
      });
      return element('span', 'letters__word', ...letters);
    }),
  );
  setTimeout(done, 800 + i * 32);
}

// ── Numbers ─────────────────────────────────────────────────────────────────
const known = new Map();

/** Every digit is a strip of the ones between, and slides to its own. */
function roll(el, before = '') {
  const text = textIn(el);
  if (!text || stillness.matches) return;
  const after = text.data.trim();
  const was = before.padStart(after.length, '0').slice(-after.length);
  const strips = [];
  const parts = [...after].map((character, place) => {
    if (!/\d/.test(character)) return element('span', '', character);
    const from = Number(was[place]) || 0;
    const count = (Number(character) - from + 10) % 10;
    const strip = element(
      'span',
      '',
      ...Array.from({ length: count + 1 }, (_, n) =>
        element('i', '', String((from + n) % 10)),
      ),
    );
    strips.push({ strip, count, place });
    return element('span', 'rolling__digit', strip);
  });
  const { drawn, done } = standIn(text, parts);
  drawn.className = 'rolling';
  const rolls = strips.map(
    ({ strip, count, place }) =>
      strip.animate([{ translate: '0 0' }, { translate: `0 -${count}em` }], {
        duration: ROLL_MS + place * 90,
        easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)',
        fill: 'both',
      }).finished,
  );
  Promise.allSettled(rolls).then(done);
}

const watcher = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue;
    watcher.unobserve(target);
    roll(target);
  }
});

function findNumbers() {
  watcher.disconnect();
  for (const el of document.querySelectorAll('[data-roll]')) {
    const name = el.dataset.roll;
    const value = textIn(el)?.data.trim();
    if (!value) continue;
    if (!name) {
      if (!('rolled' in el.dataset)) watcher.observe(el);
      el.dataset.rolled = '';
      continue;
    }
    const before = known.get(name);
    known.set(name, value);
    if (before !== undefined && before !== value) roll(el, before);
  }
}

// ── When ────────────────────────────────────────────────────────────────────
// Before the new page is drawn, so that the title isn't seen twice.
document.addEventListener('htmx:afterSwap', ({ detail }) => {
  if (detail.boosted && !stillness.matches) hangTitle();
});
document.addEventListener('htmx:afterSettle', findNumbers);
// The page is kept as it is for going back to: plain.
document.addEventListener('htmx:beforeHistorySave', () => {
  for (const done of [...moving]) done();
});
findNumbers();
