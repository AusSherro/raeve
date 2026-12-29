// Tells the view transition which way you are going, so that pages move like
// rooms: the dock walks you into the next room, a garment comes forward when
// you open it, and goes back where it was when you leave.
// The movements themselves are in views/assets/motion.css.

import { fitNow } from './rail.js';

const root = document.documentElement;
const PATIENCE_MS = 250;

const depth = (path) => path.split('/').filter(Boolean).length;

// htmx changes the address before it starts the transition, so the address of
// the page on screen is kept here.
let shown = location.pathname;
const remember = () => {
  shown = location.pathname;
};
document.addEventListener('htmx:afterSettle', remember);
document.addEventListener('htmx:historyRestore', remember);

const whereAmI = (path = location.pathname) => ({
  path,
  tab: [...document.querySelectorAll('.app-dock a')].findIndex((a) =>
    a.classList.contains('dock-active'),
  ),
});

function direction(from, to) {
  if (from.path === to.path) return 'same';
  if (from.tab !== to.tab && from.tab >= 0 && to.tab >= 0) {
    return to.tab > from.tab ? 'next' : 'previous';
  }
  const deeper = depth(to.path) - depth(from.path);
  if (!deeper) return 'same';
  return deeper > 0 ? 'in' : 'out';
}

/** Leaving a garment or outfit, it flies back to its place in the list. */
function putBack(from) {
  const link = document.querySelector(
    `a[data-lift][href="${CSS.escape(from.path).replaceAll('\\/', '/')}"]`,
  );
  const isLook = link?.dataset.lift === 'look';
  const moving = isLook ? link : link?.querySelector('img[data-cloth]');
  if (!moving) return null;
  const { top, bottom } = moving.getBoundingClientRect();
  if (bottom < 0 || top > innerHeight) return null;
  // Tiles are only drawn once the browser has seen that they are on screen
  link.style.contentVisibility = 'visible';
  moving.style.viewTransitionName = isLook ? 'look' : 'garment';
  return moving;
}

/** Wait a moment for the picture, or there is nothing to see flying. */
async function pictureIsReady(img) {
  if (!img || 'fitted' in img.dataset) return;
  await Promise.race([
    fitNow(img),
    new Promise((done) => setTimeout(done, PATIENCE_MS)),
  ]);
}

let current = null;

/** Resolves once the page has stopped moving. */
export const pageIsStill = () => current ?? Promise.resolve();

if (document.startViewTransition) {
  const start = document.startViewTransition.bind(document);
  document.startViewTransition = (change) => {
    const from = whereAmI(shown);
    let moved = null;
    const transition = start(async () => {
      await change?.();
      const way = direction(from, whereAmI());
      root.dataset.going = way;
      if (way === 'out') moved = putBack(from);
      await pictureIsReady(
        way === 'in'
          ? document.getElementById('garment-main-image')
          : moved?.matches('img') && moved,
      );
    });
    const finished = transition.finished
      .catch(() => {})
      .then(() => {
        if (moved) {
          moved.style.viewTransitionName = '';
          moved.closest('a').style.contentVisibility = '';
        }
        if (current !== finished) return;
        current = null;
        delete root.dataset.going;
      });
    current = finished;
    return transition;
  };
}

// A new page may fetch a part of itself straight away. Swapping that in with a
// transition of its own would cut the page's short.
document.addEventListener('htmx:beforeTransition', (event) => {
  if (current && !event.detail.boosted) event.preventDefault();
});
