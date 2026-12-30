// The insights page: picking a day on the quilt, and letting each section play
// its entrance when it scrolls into view rather than while nobody is looking.
//
// Listeners are delegated from document so they survive htmx body swaps.

const FALLBACK_REACH = 40; // px a finger may miss a patch by

// ── The quilt ───────────────────────────────────────────────────────────────
function pickDay(patch, { focus = false } = {}) {
  const quilt = patch?.closest('[data-quilt]');
  if (!quilt || patch.hasAttribute('aria-current')) return;
  const before = quilt.querySelector('.patch[aria-current]');
  before?.removeAttribute('aria-current');
  before?.setAttribute('tabindex', '-1');
  patch.setAttribute('aria-current', 'true');
  patch.setAttribute('tabindex', '0');
  if (focus) patch.focus({ preventScroll: true });

  const template = quilt.querySelector('template').content;
  quilt.querySelector('[data-quilt-date]').textContent =
    patch.getAttribute('aria-label');
  quilt.querySelector('[data-quilt-clothes]').replaceChildren(
    ...patch.dataset.garments.split(',').flatMap((id) => {
      const garment = template.querySelector(`[data-garment="${id}"]`);
      return garment ? [document.importNode(garment, true)] : [];
    }),
  );
  quilt.querySelector('.quilt-day').hidden = false;
  const patches = [...quilt.querySelectorAll('button.patch')];
  quilt.querySelector('[data-quilt-step="-1"]').disabled = patch === patches[0];
  quilt.querySelector('[data-quilt-step="1"]').disabled =
    patch === patches.at(-1);
  // The clothes are new links, so htmx has to be told about them.
  window.htmx?.process(quilt.querySelector('[data-quilt-clothes]'));
}

/** The patch under the pointer, or the closest one when a finger just misses. */
function patchNear(days, x, y) {
  let nearest;
  let distance = FALLBACK_REACH;
  for (const patch of days.querySelectorAll('button.patch')) {
    const box = patch.getBoundingClientRect();
    const dx = Math.max(box.left - x, 0, x - box.right);
    const dy = Math.max(box.top - y, 0, y - box.bottom);
    if (Math.hypot(dx, dy) < distance) {
      distance = Math.hypot(dx, dy);
      nearest = patch;
    }
  }
  return nearest;
}

document.addEventListener('pointerover', (event) => {
  if (event.pointerType !== 'mouse') return;
  const patch = event.target.closest?.('button.patch');
  if (patch) pickDay(patch);
});

document.addEventListener('click', (event) => {
  const quilt = event.target.closest?.('.quilt');
  if (quilt) pickDay(patchNear(quilt, event.clientX, event.clientY));

  const step = event.target.closest?.('[data-quilt-step]');
  if (!step) return;
  const patches = [
    ...step.closest('[data-quilt]').querySelectorAll('button.patch'),
  ];
  const now = patches.findIndex((patch) => patch.hasAttribute('aria-current'));
  pickDay(patches[now + Number(step.dataset.quiltStep)]);
});

// A finger can slide along the days. Up and down still scrolls the page.
document.addEventListener('pointermove', (event) => {
  if (event.pointerType === 'mouse') return;
  const quilt = event.target.closest?.('.quilt');
  if (quilt) pickDay(patchNear(quilt, event.clientX, event.clientY));
});

// Keyboard: one stop for the whole quilt, then arrows from day to day.
document.addEventListener('focusin', (event) => {
  if (event.target.matches?.('button.patch')) pickDay(event.target);
});
document.addEventListener('keydown', (event) => {
  if (!event.target.matches?.('button.patch')) return;
  const patches = [
    ...event.target.closest('.quilt').querySelectorAll('button.patch'),
  ];
  const now = patches.indexOf(event.target);
  const next = {
    ArrowRight: now + 1,
    ArrowDown: now + 1,
    ArrowLeft: now - 1,
    ArrowUp: now - 1,
    Home: 0,
    End: patches.length - 1,
  }[event.key];
  if (next === undefined) return;
  event.preventDefault();
  if (patches[next]) pickDay(patches[next], { focus: true });
});

// ── Entrances ───────────────────────────────────────────────────────────────
// The first answer tells what is still below the fold: only that waits, the
// rest is already playing. Nothing is measured here, since that would lay out
// the whole page before any of it is shown.
const seen = new IntersectionObserver(
  (entries) => {
    for (const { isIntersecting, target, boundingClientRect } of entries) {
      const isBelow = !isIntersecting && boundingClientRect.top > 0;
      target.classList.toggle('is-waiting', isBelow);
      if (!isBelow) seen.unobserve(target);
    }
  },
  { rootMargin: '0px 0px -15% 0px' },
);

function start() {
  document
    .querySelectorAll('.insights-page [data-reveal]:not([data-ready])')
    .forEach((section) => {
      section.dataset.ready = '';
      seen.observe(section);
    });
  document.querySelectorAll('[data-quilt]').forEach((quilt) => {
    if (quilt.querySelector('.patch[aria-current]')) return;
    pickDay([...quilt.querySelectorAll('button.patch')].at(-1));
  });
}

document.addEventListener('htmx:afterSettle', start);
start();
