// Makes garments hang properly on the rail.
//
//   1. Photos arrive with uneven transparent margins, so a shirt can float
//      below its hanger. Each [data-cloth] image is measured once and scaled so
//      the garment itself, not its canvas, fills the space.
//   2. Photos that still have a background are shown as clipped-up prints.
//
// How they move is in swing.js.
// Listeners are delegated from document so they survive htmx body swaps.

const SAMPLE = 96;
let ctx;

/** Made for the first photo, since pages without any shouldn't wait for it. */
function sampler() {
  if (!ctx) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SAMPLE;
    ctx = canvas.getContext('2d', { willReadFrequently: true });
  }
  return ctx;
}

/** Bounds of the visible pixels as fractions of the image, or null if opaque. */
function visibleBounds(image) {
  const ctx = sampler();
  ctx.clearRect(0, 0, SAMPLE, SAMPLE);
  ctx.drawImage(image, 0, 0, SAMPLE, SAMPLE);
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
  if (body?.querySelector('.look__piece--bottom')) {
    if (img.closest('.look__piece--bottom')) return 0;
    if (img.closest('.look__piece--top')) return 1;
  }
  return img.dataset.cloth === 'center' ? 0.5 : 0;
}

// ── Shorts and skirts in a look ─────────────────────────────────────────────
// Photos have no scale: a pair of shorts would fill its space from side to side
// and come out far wider than the shirt above. What is worn on top says how
// large it may be.

/** Wider than this for its height, and it is short rather than long. */
const SHORT = 1.05;

const shapeOf = (img) => {
  const bounds = known.get(img)?.bounds;
  return bounds
    ? (img.naturalWidth * bounds.w) / (img.naturalHeight * bounds.h)
    : null;
};

const isBottom = (img) => !!img.closest('.look__piece--bottom');

/** The cut-outs worn in the middle of the same look, this one among them. */
const wornTogether = (img) =>
  [
    ...(img.closest('.look__body')?.querySelectorAll('img[data-cloth]') ?? []),
  ].filter((one) => one.naturalWidth && isKnown(one) && shapeOf(one));

/** Give short bottoms less of the height, and the clothes above them more. */
function shareHeight(img) {
  if (!isBottom(img)) return;
  const above = wornTogether(img).some((one) => !isBottom(one));
  img
    .closest('.look__piece')
    .classList.toggle('look__piece--short', above && shapeOf(img) > SHORT);
}

/** The widest the bottoms may be drawn. Trousers are longer, so get more. */
function widest({ img, shape }, jobs) {
  const body = isBottom(img) && img.closest('.look__body');
  if (!body) return Infinity;
  const above = jobs
    .filter((job) => job.drawn && !isBottom(job.img) && body.contains(job.img))
    .map(({ drawn }) => Math.max(drawn.width, drawn.height * 0.9));
  if (!above.length) return Infinity;
  const long = Math.max(0, Math.min(1, (1.1 - shape) / 0.3));
  return Math.max(...above) * (0.95 + 0.4 * long);
}

/** What was found per image element, for fitting it again after a resize. */
const known = new WeakMap();

const isKnown = (img) => known.get(img)?.src === img.currentSrc;

/**
 * Find an image's bounds. A canvas would unpack a photo while the page waits,
 * so a small copy is unpacked in the background instead.
 */
async function measure(img) {
  const src = img.currentSrc;
  let bounds = null;
  try {
    const blob = await (await fetch(src, { cache: 'force-cache' })).blob();
    const small = await createImageBitmap(blob, {
      resizeWidth: SAMPLE,
      resizeHeight: SAMPLE,
    });
    bounds = visibleBounds(small);
    small.close();
  } catch {
    try {
      // Drawings (SVG) can't be unpacked that way.
      bounds = visibleBounds(img);
    } catch {
      // Unreadable pixels: leave the plain contained image in place.
    }
  }
  known.set(img, { src, bounds });
}

/** Undo an earlier fit, so that the box can be measured afresh. */
function reset({ img, box, hang, shrinks }) {
  const { viewTransitionName } = img.style;
  if (img.hasAttribute('style')) img.removeAttribute('style');
  // It may be on its way between pages
  if (viewTransitionName) img.style.viewTransitionName = viewTransitionName;
  (hang ?? img.closest('.look__piece'))?.classList.remove('is-print');
  if (shrinks) hang.style.aspectRatio = box.style.flex = box.style.height = '';
}

function place(job, _, jobs) {
  const { img, box, hang, shrinks, bounds, boxW, boxH } = job;
  if (!bounds) {
    (hang ?? img.closest('.look__piece'))?.classList.add('is-print');
  } else if (boxW && boxH) {
    const { naturalWidth: nw, naturalHeight: nh } = img;
    const scale = Math.min(
      Math.min(boxW, widest(job, jobs)) / (nw * bounds.w),
      boxH / (nh * bounds.h),
    );
    const width = nw * scale;
    const height = nh * scale;
    job.drawn = { width: width * bounds.w, height: height * bounds.h };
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
      // Never stretched, even if its box does change before the next fit
      objectFit: 'contain',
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

/**
 * Fit several images at once. All boxes are read before anything is placed:
 * taking turns would make the browser lay the whole page out for every image.
 */
function fit(images) {
  const jobs = [];
  // Clothes worn together are sized by each other, bottoms last.
  const together = new Set(
    images.flatMap((img) => [img, ...wornTogether(img)]),
  );
  const inOrder = [...together].sort((a, b) => isBottom(a) - isBottom(b));
  for (const img of inOrder) {
    if (!img.isConnected || !img.naturalWidth) continue;
    const box = img.parentElement;
    const hang = img.closest('[data-hang]');
    // On its own page a short garment gives back the room it doesn't need.
    const shrinks = hang && box.closest('.garment-stage');
    const { bounds } = known.get(img);
    jobs.push({ img, box, hang, shrinks, bounds, shape: shapeOf(img) });
  }
  jobs.forEach(reset);
  jobs.forEach(({ img }) => shareHeight(img));
  for (const job of jobs) {
    job.boxW = job.box.clientWidth;
    job.boxH = job.box.clientHeight;
  }
  jobs.forEach(place);
}

// Photos that are ready within the same frame are fitted together.
const ready = new Set();

function fitSoon(img) {
  if (!ready.size) {
    requestAnimationFrame(() => {
      const images = [...ready].filter(isKnown);
      ready.clear();
      fit(images);
    });
  }
  ready.add(img);
}

async function measureAndFit(img) {
  if (!isKnown(img)) await measure(img);
  fitSoon(img);
}

/** Fit one photo without waiting for a frame, which never comes mid-transition. */
export async function fitNow(img) {
  if (!img.complete) await img.decode().catch(() => {});
  if (!img.naturalWidth) return;
  if (!isKnown(img)) await measure(img);
  fit([img]);
}

function fitAll() {
  document.querySelectorAll('img[data-cloth]').forEach((img) => {
    if (img.complete && img.naturalWidth) void measureAndFit(img);
  });
}

const isCloth = (el) => el instanceof HTMLImageElement && 'cloth' in el.dataset;

document.addEventListener(
  'load',
  (e) => isCloth(e.target) && void measureAndFit(e.target),
  true,
);
document.addEventListener(
  'error',
  (e) => isCloth(e.target) && (e.target.dataset.fitted = ''),
  true,
);
document.addEventListener('htmx:afterSettle', fitAll);
// The outfit builder changes a look without loading a page.
document.addEventListener('look:changed', fitAll);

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
// Left until the page has been shown, when the browser has worked its styles out
// anyway. Asking earlier makes the page wait for the answer.
if (document.readyState === 'complete') matchStatusBar();
else addEventListener('load', () => setTimeout(matchStatusBar, 300));

// ── Touch ───────────────────────────────────────────────────────────────────
// A small tick under the thumb for logging a wear and for picking garments.
const tick = () => navigator.vibrate?.(12);
document.addEventListener('submit', (event) => {
  if (event.target.action?.endsWith('/wear')) tick();
});
document.addEventListener('change', (event) => {
  if (event.target.matches('.bulk-check')) tick();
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

// Its page shows a larger picture. Fetched as the finger lands, so that it has
// usually arrived by the time the page opens.
document.addEventListener('pointerdown', ({ target }) => {
  const img = target
    .closest?.('a[data-lift]')
    ?.querySelector('img[data-cloth]');
  if (img?.src.includes('/file/thumb/')) {
    new Image().src = img.src.replace('/file/thumb/', '/file/nobg/');
  }
});
