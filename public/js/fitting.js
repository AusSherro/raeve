// The outfit builder: tap a garment and it goes on.
//
// The hidden fields in [data-picked] are the outfit. Every change edits those
// and then redraws the look, the trays and the labels from them, so there is no
// other state to keep in step. Listeners sit on document because htmx swaps the
// page's body.

const LOOK_CATEGORIES_WITH_MANY = new Set(['accessories', 'bags']);

const form = () => document.querySelector('[data-fitting]');
const pieceButton = (root, id) =>
  root.querySelector(`[data-garment="${CSS.escape(id)}"]`);
const pickedIds = (root) =>
  [...root.querySelectorAll('[data-pick]')].map((el) => el.dataset.pick);
const openCategory = (root) =>
  root.querySelector('[data-tab][aria-selected="true"]').dataset.tab;
const pickedIn = (root, category) =>
  pickedIds(root).filter(
    (id) => pieceButton(root, id)?.dataset.category === category,
  );

function takeOff(root, id) {
  root.querySelector(`[data-pick="${CSS.escape(id)}"]`)?.remove();
}

function putOn(root, button) {
  const { garment, category } = button.dataset;
  const together =
    LOOK_CATEGORIES_WITH_MANY.has(category) ||
    root.querySelector('[data-layer]').checked;
  if (!together) {
    const worn = pickedIn(root, category);
    if (worn.length) takeOff(root, worn[worn.length - 1]);
  }
  const pick = document.createElement('span');
  pick.dataset.pick = garment;
  for (const [name, value] of [
    ['category', category],
    ['garmentId', garment],
  ]) {
    const input = document.createElement('input');
    Object.assign(input, { type: 'hidden', name, value });
    pick.append(input);
  }
  root.querySelector('[data-picked]').append(pick);
}

function lookPiece({ garment, wornAs, name, photo }) {
  const piece = document.createElement('span');
  piece.className = `look__piece look__piece--${wornAs} is-new`;
  piece.dataset.piece = garment;
  if (photo) {
    const img = document.createElement('img');
    img.dataset.cloth = 'center';
    img.alt = name;
    img.src = `/file/thumb/${encodeURIComponent(photo)}`;
    piece.append(img);
  } else {
    const blank = document.createElement('span');
    blank.className = 'look__blank';
    blank.textContent = name;
    piece.append(blank);
  }
  return piece;
}

/** Two or more tops go over each other, as lookBody does on the server. */
function layered(root, pieces) {
  const isTop = (piece) => piece.classList.contains('look__piece--top');
  const tops = pieces.filter(isTop);
  if (tops.length < 2) return pieces;
  const depth = (piece) =>
    Number(pieceButton(root, piece.dataset.piece).dataset.depth);
  const layers = document.createElement('span');
  layers.className = 'look__layers';
  layers.append(...tops.sort((a, b) => depth(a) - depth(b)));
  return [layers, ...pieces.filter((piece) => !isTop(piece))];
}

function draw(root) {
  const ids = pickedIds(root);
  const look = root.querySelector('.look');
  // Pieces that stay on aren't rebuilt, so only the new one moves.
  const drawn = new Map(
    [...look.querySelectorAll('[data-piece]')].map((el) => [
      el.dataset.piece,
      el,
    ]),
  );
  const body = look.querySelector('.look__body');
  const side = look.querySelector('.look__side');
  const kept = { body: [], side: [] };
  for (const id of ids) {
    const button = pieceButton(root, id);
    if (!button) continue;
    kept['side' in button.dataset ? 'side' : 'body'].push(
      drawn.get(id) ?? lookPiece(button.dataset),
    );
  }
  body.replaceChildren(...layered(root, kept.body));
  side.replaceChildren(...kept.side);

  root.querySelectorAll('[data-garment]').forEach((button) => {
    button.setAttribute(
      'aria-pressed',
      String(ids.includes(button.dataset.garment)),
    );
  });
  const open = root.querySelector('[data-tab][aria-selected="true"]');
  root.querySelectorAll('[data-tab]').forEach((tab) => {
    tab.toggleAttribute(
      'data-worn',
      pickedIn(root, tab.dataset.tab).length > 0,
    );
  });
  root.querySelectorAll('[data-step]').forEach((step) => {
    step.setAttribute(
      'aria-label',
      `${step.dataset.label}: ${open.textContent.trim()}`,
    );
  });
  root.toggleAttribute('data-empty', !ids.length);
  const finish = root.querySelector('[data-finish]');
  const { event } = finish.dataset;
  finish.href = `/outfits/shuffle?${new URLSearchParams({
    ...(event && { event }),
    ...(ids.length && { keep: ids.join(',') }),
  })}`;
  if (ids.length) document.getElementById('outfit-empty').hidden = true;
  tint(root, ids);
  // rail.js lines the hem up with the waistband.
  document.dispatchEvent(new Event('look:changed'));
}

// The same rule as lookTint on the server.
const TINT_ORDER = ['dresses', 'bottoms', 'tops', 'outerwear'];
const NEUTRAL = /^(white|beige|brown|black|grey|silver|pattern|other)$/;

function tint(root, ids) {
  const rank = (category) => {
    const index = TINT_ORDER.indexOf(category);
    return index < 0 ? TINT_ORDER.length : index;
  };
  const colors = ids
    .map((id) => pieceButton(root, id)?.dataset)
    .filter((garment) => garment?.color)
    .sort((a, b) => rank(a.category) - rank(b.category))
    .map(({ color }) => color);
  root.querySelector('.fitting-stage').dataset.tint =
    colors.find((color) => !NEUTRAL.test(color)) ?? colors[0] ?? '';
}

function openTray(root, category) {
  root.querySelectorAll('[data-tab]').forEach((tab) => {
    const open = tab.dataset.tab === category;
    tab.setAttribute('aria-selected', String(open));
    tab.tabIndex = open ? 0 : -1;
    if (open) {
      const strip = tab.parentElement;
      strip.scrollTo({
        left: tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2,
        behavior: 'smooth',
      });
    }
  });
  root.querySelectorAll('[data-tray]').forEach((tray) => {
    tray.hidden = tray.dataset.tray !== category;
  });
  draw(root);
}

/** Flip through the open tray. One stop on the way round wears nothing. */
function step(root, by) {
  const category = openCategory(root);
  const buttons = [
    ...root.querySelectorAll(
      `[data-garment][data-category="${CSS.escape(category)}"]`,
    ),
  ];
  const worn = pickedIn(root, category);
  const current = worn[worn.length - 1];
  const stops = buttons.length + 1;
  const at =
    buttons.findIndex((button) => button.dataset.garment === current) + 1;
  const next = buttons[((at + by + stops) % stops) - 1];
  if (current) takeOff(root, current);
  // With two on, the other one can be next in the tray; it stays as it is.
  if (next && !pickedIds(root).includes(next.dataset.garment)) {
    putOnAlone(root, next);
  }
  draw(root);
  const tray = next?.parentElement;
  if (tray) {
    tray.scrollTo({
      left: next.offsetLeft - (tray.clientWidth - next.offsetWidth) / 2,
      top: next.offsetTop - (tray.clientHeight - next.offsetHeight) / 2,
      behavior: 'smooth',
    });
  }
  root.querySelector('[data-now]').textContent = next?.dataset.name ?? '';
}

/** The piece it replaces is already off, so nothing else has to go. */
function putOnAlone(root, button) {
  const layer = root.querySelector('[data-layer]');
  const { checked } = layer;
  layer.checked = true;
  putOn(root, button);
  layer.checked = checked;
}

document.addEventListener('click', (event) => {
  const root = event.target.closest?.('[data-fitting]');
  if (!root) return;
  const on = (selector) => event.target.closest(selector);

  const garment = on('[data-garment]');
  if (garment) {
    const id = garment.dataset.garment;
    if (pickedIds(root).includes(id)) takeOff(root, id);
    else putOn(root, garment);
    navigator.vibrate?.(8);
    return draw(root);
  }
  const tab = on('[data-tab]');
  if (tab) return openTray(root, tab.dataset.tab);
  const arrow = on('[data-step]');
  if (arrow) return step(root, Number(arrow.dataset.step));
  // Tapping what's on the stage opens the tray it came from.
  const piece = on('[data-piece]');
  if (piece) {
    const from = pieceButton(root, piece.dataset.piece);
    return from && openTray(root, from.dataset.category);
  }
  if (on('[data-clear]')) {
    root.querySelector('[data-picked]').replaceChildren();
    return draw(root);
  }
  // Enter in a field also clicks Save.
  if (on('[type="submit"]') && !pickedIds(root).length) {
    event.preventDefault();
    document.getElementById('outfit-empty').hidden = false;
  }
});

document.addEventListener('keydown', (event) => {
  const tab = event.target.closest?.('[data-fitting] [data-tab]');
  const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
  if (!tab || !by) return;
  event.preventDefault();
  const tabs = [...tab.parentElement.children];
  const next = tabs[(tabs.indexOf(tab) + by + tabs.length) % tabs.length];
  openTray(form(), next.dataset.tab);
  next.focus();
});

function start() {
  const root = form();
  if (!root || root.dataset.ready) return;
  root.dataset.ready = '';
  // The server's look has no ids on its pieces, so draw it afresh.
  root
    .querySelector('.look')
    .querySelectorAll('.look__body, .look__side')
    .forEach((column) => column.replaceChildren());
  draw(root);
}
document.addEventListener('htmx:afterSettle', start);
document.addEventListener('htmx:historyRestore', start);
start();
