// Makes garments hang properly on the rail.
//
//   1. Photos arrive with uneven transparent margins, so a shirt can float
//      below its hanger. Each [data-cloth] image is measured once and scaled so
//      the garment itself, not its canvas, fills the space.
//   2. Photos that still have a background are shown as clipped-up prints.
//   3. Garments sway when a pointer brushes past them.
//
// Listeners are delegated from document so they survive htmx body swaps.

const SAMPLE = 96;
const canvas = document.createElement('canvas');
canvas.width = canvas.height = SAMPLE;
const ctx = canvas.getContext('2d', { willReadFrequently: true });

/** Bounds of the visible pixels as fractions of the image, or null if opaque. */
function visibleBounds(img) {
  ctx.clearRect(0, 0, SAMPLE, SAMPLE);
  ctx.drawImage(img, 0, 0, SAMPLE, SAMPLE);
  const { data } = ctx.getImageData(0, 0, SAMPLE, SAMPLE);
  let left = SAMPLE;
  let top = SAMPLE;
  let right = -1;
  let bottom = -1;
  let clear = 0;
  for (let y = 0; y < SAMPLE; y++) {
    for (let x = 0; x < SAMPLE; x++) {
      if (data[(y * SAMPLE + x) * 4 + 3] < 24) {
        clear++;
        continue;
      }
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < 0 || clear < SAMPLE * SAMPLE * 0.03) return null;
  return {
    x: left / SAMPLE,
    y: top / SAMPLE,
    w: (right - left + 1) / SAMPLE,
    h: (bottom - top + 1) / SAMPLE,
  };
}

/** Where spare height goes: 0 keeps the garment at the top, 1 at the bottom. */
function alignment(img, hang) {
  if (hang) return hang.classList.contains('hang--floor') ? 1 : 0;
  // In a look, a top drops to meet the waistband and the bottoms rise to it.
  const body = img.closest('.look__body');
  if (body?.querySelector('.look__piece--bottoms')) {
    if (img.closest('.look__piece--bottoms')) return 0;
    if (img.closest('.look__piece--tops')) return 1;
  }
  return img.dataset.cloth === 'center' ? 0.5 : 0;
}

function fit(img) {
  if (!img.naturalWidth) return;
  const box = img.parentElement;
  const hang = img.closest('[data-hang]');
  img.removeAttribute('style');
  hang?.classList.remove('is-print');
  let bounds = null;
  try {
    bounds = visibleBounds(img);
  } catch {
    // Unreadable pixels: leave the plain contained image in place.
  }

  // On its own page a short garment gives back the room it doesn't need.
  const shrinks = hang && box.closest('.garment-stage');
  if (shrinks) hang.style.aspectRatio = box.style.flex = box.style.height = '';

  const boxW = box.clientWidth;
  const boxH = box.clientHeight;
  if (!bounds) {
    hang?.classList.add('is-print');
  } else if (boxW && boxH) {
    const { naturalWidth: nw, naturalHeight: nh } = img;
    const scale = Math.min(boxW / (nw * bounds.w), boxH / (nh * bounds.h));
    const width = nw * scale;
    const height = nh * scale;
    const spare = boxH - height * bounds.h;
    const align = alignment(img, hang);
    const left = (boxW - width * bounds.w) / 2 - width * bounds.x;
    const top = spare * align - height * bounds.y;
    // Percentages keep the fit when the box resizes, since its ratio is fixed.
    Object.assign(img.style, {
      width: `${(width / boxW) * 100}%`,
      height: `${(height / boxH) * 100}%`,
      left: `${(left / boxW) * 100}%`,
      top: `${(top / boxH) * 100}%`,
      objectFit: 'fill',
    });
    if (shrinks && !align) {
      hang.style.aspectRatio = 'auto';
      box.style.flex = 'none';
      box.style.height = `${height * bounds.h}px`;
      img.style.height = `${100 / bounds.h}%`;
      img.style.top = `${(-bounds.y / bounds.h) * 100}%`;
    }
  }
  img.dataset.fitted = '';
}

function fitAll() {
  document.querySelectorAll('img[data-cloth]').forEach((img) => {
    if (img.complete) fit(img);
  });
}

const isCloth = (el) => el instanceof HTMLImageElement && 'cloth' in el.dataset;

document.addEventListener(
  'load',
  (e) => isCloth(e.target) && fit(e.target),
  true,
);
document.addEventListener(
  'error',
  (e) => isCloth(e.target) && (e.target.dataset.fitted = ''),
  true,
);
document.addEventListener('htmx:afterSettle', fitAll);

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(fitAll, 150);
});
fitAll();

// ── Wall colour ─────────────────────────────────────────────────────────────
// Android paints its status bar in theme-color; keep it the colour of the wall.
function matchStatusBar() {
  const lit = getComputedStyle(document.documentElement)
    .getPropertyValue('--wall-lit')
    .trim();
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', lit);
}
document.addEventListener('htmx:afterSettle', matchStatusBar);
matchStatusBar();

// ── Touch ───────────────────────────────────────────────────────────────────
// A small tick under the thumb for logging a wear and for picking garments.
const tick = () => navigator.vibrate?.(12);
document.addEventListener('submit', (event) => {
  if (event.target.action?.endsWith('/wear')) tick();
});
document.addEventListener('change', (event) => {
  if (event.target.matches('.bulk-check')) tick();
});

// ── Sway ────────────────────────────────────────────────────────────────────
document.addEventListener('pointerover', (event) => {
  const hang = event.target.closest?.('[data-hang]');
  if (!hang || hang.contains(event.relatedTarget)) return;
  if (hang.classList.contains('is-swinging')) return;
  hang.style.setProperty('--push', event.movementX < 0 ? -1 : 1);
  hang.classList.add('is-swinging');
});
document.addEventListener('animationend', (event) => {
  if (event.animationName === 'sway') {
    event.target.classList.remove('is-swinging');
  }
});

// ── Take it off the rail ────────────────────────────────────────────────────
// Names the clicked garment or look so the view transition carries it to its
// page, where #garment-main-image or .outfit-stage has the same name.
document.addEventListener(
  'click',
  (event) => {
    const link = event.target.closest?.('a[data-lift]');
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const isLook = link.dataset.lift === 'look';
    const moving = isLook ? link : link.querySelector('img[data-cloth]');
    if (moving) moving.style.viewTransitionName = isLook ? 'look' : 'garment';
  },
  true,
);
