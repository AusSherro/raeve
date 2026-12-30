// How Raeve feels under a finger. Screens opt in with attributes, and every
// gesture here only repeats what an ordinary button on the page already does.
//
//   data-swipe        Swiping sideways presses the [data-swipe-prev] or
//                     [data-swipe-next] inside it. [data-swipe-track] is the
//                     part that follows the finger.
//   data-swipe-stage  A garment or look. Swiping goes through the list it was
//                     opened from, using the step_through partial's links.
//   data-sheet        A dialog, or <details> with a menu, that can be dragged down
//                     to close.
//   data-move="url"   A grip on something planned for a day. Drag it to another
//                     [data-date], or tap it to pick the day from a list.
//   data-swap         The same grip, to swap two suggested days in the plan.
//
// Listeners are delegated from document so they survive htmx body swaps.

const root = document.documentElement;
const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
const SPRING = 'cubic-bezier(0.2, 1.2, 0.35, 1)';
const DECIDE = 8; // pixels before a touch counts as a drag
const EDGE = 24; // the phone's own back gesture starts here
const FLICK = 0.35; // pixels per millisecond

const time = (ms) =>
  matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms;
const tick = (ms = 12) => navigator.vibrate?.(ms);

/** Move an element from where it is to `to`, and leave it there. */
async function glide(el, to, ms, easing = EASE) {
  const from = {
    transform: el.style.transform || 'none',
    opacity: el.style.opacity || 1,
  };
  const animation = el.animate([from, to], { duration: time(ms), easing });
  Object.assign(el.style, to);
  await animation.finished.catch(() => {});
}

function settle(el, ms = 320) {
  return glide(el, { transform: 'none', opacity: 1 }, ms, SPRING).then(() => {
    el.style.transform = el.style.opacity = '';
  });
}

/** Speed over the last moments of a drag, in pixels per millisecond. */
function speedometer() {
  const seen = [];
  return {
    add(at, now) {
      seen.push([at, now]);
      while (seen.length > 2 && now - seen[0][1] > 90) seen.shift();
    },
    read(now) {
      const [first, last] = [seen[0], seen.at(-1)];
      if (!first || now - last[1] > 90 || last[1] === first[1]) return 0;
      return (last[0] - first[0]) / (last[1] - first[1]);
    },
  };
}

/** Lifting the finger after a drag must not also press what is under it. */
function swallowClick() {
  const stop = (event) => {
    if (!event.isTrusted) return; // one of the presses made below
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  addEventListener('click', stop, true);
  setTimeout(() => removeEventListener('click', stop, true), 350);
}

function letGo(el, velocity) {
  delete root.dataset.dragging;
  el.dispatchEvent(
    new CustomEvent('raeve:let-go', { bubbles: true, detail: { velocity } }),
  );
}

/** True when something between the finger and `host` scrolls sideways itself. */
function scrollsSideways(target, host) {
  for (let el = target; el && el !== host; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1) {
      const { overflowX } = getComputedStyle(el);
      if (overflowX === 'auto' || overflowX === 'scroll') return true;
    }
  }
  return false;
}

// ── One finger at a time ────────────────────────────────────────────────────
// Each gesture is { axis, start, move(offset), end(offset, velocity) }. The
// browser keeps scrolling the other way, and cancels the touch when it does.
let touch = null;

document.addEventListener('pointerdown', (event) => {
  if (!event.isPrimary) {
    abandon(); // a second finger means pinching
    return;
  }
  if (event.button) return;
  abandon();
  const gesture = findGesture(event);
  if (!gesture) return;
  touch = {
    gesture,
    id: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    speed: speedometer(),
    dragging: false,
  };
});

document.addEventListener('pointermove', (event) => {
  if (event.pointerId !== touch?.id) return;
  const { gesture, speed } = touch;
  const dx = event.clientX - touch.x;
  const dy = event.clientY - touch.y;
  if (!touch.dragging) {
    if (Math.hypot(dx, dy) < DECIDE) return;
    if (gesture.axis === 'x' && Math.abs(dx) < Math.abs(dy) * 1.2) {
      touch = null;
      return;
    }
    if (gesture.start(event) === false) {
      touch = null;
      return;
    }
    touch.dragging = true;
    // Count from here, so nothing jumps to catch up with the finger.
    touch.x = event.clientX;
    touch.y = event.clientY;
    root.dataset.dragging = '';
    try {
      gesture.host.setPointerCapture(event.pointerId);
    } catch {
      // Already lifted.
    }
    return;
  }
  const offset = gesture.axis === 'x' ? dx : { dx, dy, event };
  speed.add(
    gesture.axis === 'x' ? event.clientX : event.clientY,
    event.timeStamp,
  );
  gesture.move(offset);
});

document.addEventListener('pointerup', (event) => {
  if (event.pointerId !== touch?.id) return;
  const { gesture, speed, dragging } = touch;
  const dx = event.clientX - touch.x;
  touch = null;
  if (!dragging) return;
  swallowClick();
  const velocity = speed.read(event.timeStamp);
  letGo(gesture.moving?.() ?? gesture.host, velocity);
  gesture.end(dx, velocity, event);
});

document.addEventListener('pointercancel', (event) => {
  if (event.pointerId === touch?.id) abandon();
});

function abandon() {
  const last = touch;
  touch = null;
  if (!last?.dragging) return;
  letGo(last.gesture.moving?.() ?? last.gesture.host, 0);
  last.gesture.cancel();
}

function findGesture(event) {
  const target = event.target.closest?.('*');
  if (!target) return null;
  const grip = target.closest('[data-move], [data-swap]');
  if (grip) return dayDrag(grip);
  if (event.pointerType === 'mouse') return null;
  if (target.closest('input, select, textarea, dialog, [popover]')) return null;
  const menu = target.closest('.app-drawer__menu');
  if (menu) return menuDrag(menu);
  if (event.clientX < EDGE || event.clientX > innerWidth - EDGE) return null;
  const host = target.closest('[data-swipe], [data-swipe-stage]');
  if (!host || leaving || scrollsSideways(target, host)) return null;
  return 'swipeStage' in host.dataset ? stageSwipe(host) : trackSwipe(host);
}

// ── Swiping ─────────────────────────────────────────────────────────────────
let leaving = null; // set from letting go until the new content is in place

/** The previous or next button belonging to this host, unless it is off. */
function control(host, way) {
  const scope = 'swipeStage' in host.dataset ? document : host;
  return [...scope.querySelectorAll(`[data-swipe-${way}]`)].find((el) => {
    const owner = el.closest('[data-swipe]');
    return (
      (scope === document ? !owner : owner === host) &&
      !el.disabled &&
      !(el instanceof HTMLAnchorElement && !el.hasAttribute('href'))
    );
  });
}

const wayOf = (dx) => (dx < 0 ? 'next' : 'prev');

/** Follow the finger, but pull back harder and harder where there is no more. */
function give(host, dx) {
  return control(host, wayOf(dx)) ? dx : Math.sign(dx) * Math.abs(dx) ** 0.75;
}

function decided(host, dx, velocity, width) {
  const far = Math.abs(dx) > width * 0.3;
  const flicked =
    Math.abs(velocity) > FLICK && Math.sign(velocity) === Math.sign(dx);
  // Swinging back before letting go means "never mind".
  const back =
    Math.abs(velocity) > FLICK && Math.sign(velocity) !== Math.sign(dx);
  return (far || flicked) && !back ? control(host, wayOf(dx)) : null;
}

const swipeHosts = () => [
  ...document.querySelectorAll('[data-swipe], [data-swipe-stage]'),
];

/** Press the button, then call `arrive` once its new content is on the page. */
function press(button, host, arrive, giveUp) {
  const index = swipeHosts().indexOf(host);
  let asked = false;
  const { signal, abort } = scoped();
  const finish = (then) => {
    clearTimeout(timer);
    abort();
    leaving = null;
    then(swipeHosts()[index]);
  };
  const timer = setTimeout(() => finish(giveUp), 12_000);
  leaving = { index };
  const on = (type, run) => document.addEventListener(type, run, { signal });
  on('htmx:beforeRequest', () => (asked = true));
  // The finger has already moved the page; a second transition would replay it.
  on('htmx:beforeTransition', (event) => event.preventDefault());
  on('htmx:afterSettle', () => finish(arrive));
  for (const failed of ['htmx:sendError', 'htmx:timeout', 'htmx:sendAbort']) {
    on(failed, () => finish(giveUp));
  }
  button.click();
  // Some buttons change the page by themselves, without asking for anything.
  requestAnimationFrame(() => {
    if (!asked) finish(arrive);
  });
}

function scoped() {
  const controller = new AbortController();
  return { signal: controller.signal, abort: () => controller.abort() };
}

function trackSwipe(host) {
  if (!control(host, 'prev') && !control(host, 'next')) return null;
  const track = () => host.querySelector('[data-swipe-track]') ?? host;
  const el = track();
  const width = el.offsetWidth;
  const put = (dx) => {
    el.style.transform = `translateX(${dx}px)`;
    el.style.opacity = 1 - Math.min(0.5, Math.abs(dx) / width / 1.4);
  };
  return {
    axis: 'x',
    host,
    moving: () => el,
    start: () => {},
    move: (dx) => put(give(host, dx)),
    cancel: () => settle(el),
    async end(dx, velocity) {
      const button = decided(host, dx, velocity, width);
      if (!button) return settle(el);
      tick(8);
      const way = Math.sign(dx);
      leaving = {};
      await glide(
        el,
        { transform: `translateX(${way * width * 0.6}px)`, opacity: 0 },
        140,
      );
      press(
        button,
        host,
        (now) => {
          el.style.transform = el.style.opacity = '';
          const fresh = now?.querySelector('[data-swipe-track]') ?? now;
          if (!fresh) return;
          Object.assign(fresh.style, {
            transform: `translateX(${-way * width * 0.4}px)`,
            opacity: 0,
          });
          settle(fresh, 340);
        },
        () => settle(el),
      );
    },
  };
}

function menuDrag(menu) {
  const toggle = document.getElementById('my-drawer-2');
  const width = menu.offsetWidth;
  if (!toggle) return null;
  return {
    axis: 'x',
    host: menu,
    start: () => {},
    move: (dx) => {
      menu.style.transform = `translateX(${Math.min(0, dx)}px)`;
    },
    cancel: () => settle(menu),
    async end(dx, velocity) {
      if (dx > -width * 0.35 && velocity > -FLICK) return settle(menu);
      await glide(menu, { transform: 'translateX(-100%)' }, 160);
      toggle.checked = false;
      toggle.dispatchEvent(new Event('change', { bubbles: true }));
      setTimeout(() => (menu.style.transform = ''), 350);
    },
  };
}

// ── The list a garment or outfit was opened from ────────────────────────────
// Kept for this tab only, so filters and sorting carry over to the swiping.
const LIST = 'raeve-list';

function readList() {
  try {
    return JSON.parse(sessionStorage.getItem(LIST)) ?? [];
  } catch {
    return [];
  }
}

function saveList(list) {
  try {
    sessionStorage.setItem(LIST, JSON.stringify(list));
  } catch {
    // Full or blocked: the page still works, without the swiping.
  }
}

/** The clothes in a tile, as they are before rail.js fits them to their box. */
function picture(link) {
  const art = link.querySelector('.hang, .look')?.cloneNode(true);
  if (!art) return '';
  for (const el of [art, ...art.querySelectorAll('[style], [data-fitted]')]) {
    el.removeAttribute('style');
    el.removeAttribute('data-fitted');
  }
  for (const img of art.querySelectorAll('img')) img.loading = 'eager';
  return art.outerHTML;
}

document.addEventListener(
  'click',
  (event) => {
    const link = event.target.closest?.('a[data-lift]');
    if (!link) return;
    const seen = new Set();
    saveList(
      [...document.querySelectorAll('main a[data-lift]')]
        .filter((one) => one.dataset.lift === link.dataset.lift)
        .map((one) => ({ href: one.pathname, art: picture(one) }))
        .filter(({ href }) => !seen.has(href) && seen.add(href)),
    );
  },
  true,
);

// Something thrown away is no longer next in line.
document.addEventListener('htmx:afterRequest', ({ detail }) => {
  const { verb, path } = detail.requestConfig ?? {};
  if (verb !== 'delete' || !detail.successful) return;
  saveList(readList().filter(({ href }) => href !== path));
});

function neighbours() {
  const list = readList();
  const at = list.findIndex(({ href }) => href === location.pathname);
  return { list, at, prev: list[at - 1], next: at < 0 ? null : list[at + 1] };
}

/** Fill in the step_through partial, or leave it hidden without a list. */
function wireSteps() {
  const steps = document.querySelector('[data-steps]');
  if (!steps) return;
  const { list, at, prev, next } = neighbours();
  steps.hidden = at < 0 || list.length < 2;
  if (steps.hidden) return;
  steps.querySelector('[data-step-count]').textContent =
    `${at + 1} / ${list.length}`;
  for (const [way, item] of Object.entries({ prev, next })) {
    const link = steps.querySelector(`[data-swipe-${way}]`);
    if (item) link.setAttribute('href', item.href);
    else link.removeAttribute('href');
    link.toggleAttribute('aria-disabled', !item);
    window.htmx?.process(link);
    // Have the big photo ready before the finger asks for it.
    const small = item?.art.match(/\/file\/thumb\/([^"]+)/)?.[1];
    if (small && document.querySelector('.garment-stage')) {
      new Image().src = `/file/nobg/${small}`;
    }
  }
}

function stageSwipe(stage) {
  const { prev, next } = neighbours();
  if (!prev && !next) return null;
  const width = stage.offsetWidth;
  const gap = Math.min(64, width * 0.12);
  const el = stage.firstElementChild;
  const ghosts = [];
  const put = (dx) => {
    el.style.transform = `translateX(${dx}px)`;
    for (const { ghost, side } of ghosts) {
      ghost.style.transform = `translateX(${side * (width + gap) + dx}px)`;
      ghost.style.opacity = Math.min(1, (Math.abs(dx) / width) * 1.6);
    }
  };
  const clear = () => {
    ghosts.forEach(({ ghost }) => ghost.remove());
    el.style.transform = '';
    delete stage.dataset.swiping;
  };
  const back = async () => {
    await Promise.all([
      settle(el),
      ...ghosts.map(({ ghost, side }) =>
        glide(
          ghost,
          { transform: `translateX(${side * (width + gap)}px)`, opacity: 0 },
          200,
        ),
      ),
    ]);
    clear();
  };
  return {
    axis: 'x',
    host: stage,
    moving: () => el,
    start() {
      stage.dataset.swiping = '';
      for (const [item, side] of [
        [prev, -1],
        [next, 1],
      ]) {
        if (!item) continue;
        const ghost = document.createElement('div');
        ghost.className = 'swipe-ghost';
        ghost.setAttribute('aria-hidden', 'true');
        ghost.innerHTML = stage.matches('.garment-stage')
          ? item.art.replace('/file/thumb/', '/file/nobg/')
          : item.art;
        stage.append(ghost);
        ghosts.push({ ghost, side });
      }
      put(0);
    },
    move: (dx) => put(give(stage, dx)),
    cancel: back,
    async end(dx, velocity) {
      const button = decided(stage, dx, velocity, width);
      if (!button) return back();
      tick(8);
      const way = Math.sign(dx);
      const coming = ghosts.find(({ side }) => side === -way).ghost;
      leaving = {};
      await Promise.all([
        glide(
          el,
          { transform: `translateX(${way * (width + gap)}px)`, opacity: 0 },
          260,
        ),
        glide(coming, { transform: 'none', opacity: 1 }, 260),
      ]);
      press(button, stage, () => {}, back);
    },
  };
}

// ── Sheets ──────────────────────────────────────────────────────────────────
// Touch events here, because only they can take over from the sheet's own
// scrolling once it is at the top.
const isSmall = () => matchMedia('(max-width: 639px)').matches;

function wireSheet(sheet) {
  if (sheet.dataset.sheet === 'ready') return;
  sheet.dataset.sheet = 'ready';
  let drag = null;
  const box = () =>
    sheet.querySelector('.modal-box, .more-menu__list') ?? sheet;

  sheet.addEventListener(
    'touchstart',
    (event) => {
      drag = null;
      const { target, touches } = event;
      if (touches.length > 1 || !isSmall() || !box().contains(target)) return;
      if (target.closest('input[type=range], textarea')) return;
      for (let el = target; el && el !== sheet; el = el.parentElement) {
        if (el.scrollTop > 0) return;
      }
      if (sheet.scrollTop > 0) return;
      drag = {
        x: touches[0].clientX,
        y: touches[0].clientY,
        dy: 0,
        on: false,
        speed: speedometer(),
      };
    },
    { passive: true },
  );
  sheet.addEventListener(
    'touchmove',
    (event) => {
      if (!drag) return;
      const { clientX, clientY } = event.touches[0];
      const dy = clientY - drag.y;
      if (!drag.on) {
        if (Math.hypot(dy, clientX - drag.x) < 4) return;
        if (dy <= 0 || dy < Math.abs(clientX - drag.x)) {
          drag = null;
          return;
        }
        drag.on = true;
        root.dataset.dragging = '';
      }
      event.preventDefault();
      event.stopPropagation();
      drag.dy = Math.max(0, dy);
      drag.speed.add(clientY, event.timeStamp);
      box().style.transform = `translateY(${drag.dy}px)`;
      sheet.style.setProperty('--sheet-gone', drag.dy / box().offsetHeight);
    },
    { passive: false },
  );
  const end = async (event) => {
    const last = drag;
    drag = null;
    if (!last?.on) return;
    delete root.dataset.dragging;
    const el = box();
    const velocity = last.speed.read(event.timeStamp);
    const shut =
      event.type === 'touchend' &&
      velocity > -FLICK &&
      (velocity > FLICK || last.dy > el.offsetHeight * 0.35);
    if (shut) {
      swallowClick();
      await glide(el, { transform: 'translateY(110%)' }, 180);
      if (sheet instanceof HTMLDialogElement) sheet.close();
      else sheet.open = false; // <details>
      setTimeout(() => (el.style.transform = ''), 320);
    } else {
      await settle(el);
    }
    sheet.style.removeProperty('--sheet-gone');
  };
  sheet.addEventListener('touchend', end);
  sheet.addEventListener('touchcancel', end);
}

/** A short list to pick from, as a sheet on phones and a small box elsewhere. */
function pick(title, closeLabel, options) {
  const dialog = document.createElement('dialog');
  dialog.className = 'modal modal-bottom sm:modal-middle pick-sheet';
  dialog.dataset.sheet = '';
  const box = document.createElement('div');
  box.className = 'modal-box';
  const heading = document.createElement('h2');
  heading.id = 'pick-title';
  heading.className = 'pick-sheet__title';
  heading.textContent = title;
  dialog.setAttribute('aria-labelledby', heading.id);
  const list = document.createElement('div');
  list.className = 'pick-sheet__list';
  for (const { label, run } of options) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', () => {
      dialog.close();
      run();
    });
    list.append(button);
  }
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'btn btn-ghost pick-sheet__close';
  close.textContent = closeLabel;
  box.append(heading, list, close);
  dialog.append(box);
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog || event.target === close) dialog.close();
  });
  dialog.addEventListener('close', () =>
    setTimeout(() => dialog.remove(), 350),
  );
  document.body.append(dialog);
  wireSheet(dialog);
  dialog.showModal();
}

// ── From one day to another ─────────────────────────────────────────────────
const dayOf = (el) => el?.closest?.('[data-date]');

/** Days this grip can go to: any other day, or one with a suggestion to swap. */
function daysFor(grip) {
  const own = dayOf(grip);
  return [...document.querySelectorAll('[data-date]')].filter(
    (day) =>
      day !== own &&
      (!('swap' in grip.dataset) || day.querySelector('input[name=day]')),
  );
}

/** The day at a point. Between two days, the nearest one within a fingertip. */
function dayAt({ x, y }, days) {
  let best = null;
  let nearest = 32;
  for (const day of days) {
    const { left, right, top, bottom } = day.getBoundingClientRect();
    const away = Math.hypot(
      Math.max(left - x, 0, x - right),
      Math.max(top - y, 0, y - bottom),
    );
    if (away < nearest) [best, nearest] = [day, away];
  }
  return best;
}

function dayLabel(day) {
  const heading = day.querySelector('h2, h3');
  return (day.dataset.label ?? heading?.textContent ?? day.dataset.date)
    .replace(/\s+/g, ' ')
    .trim();
}

function moveTo(grip, day) {
  tick();
  if ('swap' in grip.dataset) {
    const form = grip.closest('form');
    const [one, other] = [dayOf(grip), day].map((el) =>
      el.querySelector('input[name=day]'),
    );
    const [first, second] = [one, other].map(({ value }) => value.slice(11));
    one.value = one.value.slice(0, 11) + second;
    other.value = other.value.slice(0, 11) + first;
    // The page works the weather and reasons out again for the new days.
    const target = `#${form.id}`;
    return window.htmx.ajax('GET', '/calendar/plan', {
      source: target,
      target,
      select: target,
      swap: 'outerHTML transition:false',
      replace: 'true',
    });
  }
  const target = `#${grip.closest('[id]:not([data-move])')?.id || 'week-grid'}`;
  return window.htmx.ajax('POST', grip.dataset.move, {
    values: { date: day.dataset.date },
    source: grip,
    target,
    select: target,
    swap: 'outerHTML transition:false',
  });
}

function dayDrag(grip) {
  const card = grip.closest('[data-move-card], .calendar-entry-group');
  if (!card) return null;
  const days = daysFor(grip);
  let clone, box, over, frame, pointer;

  const aim = () => {
    const found = dayAt(pointer, [dayOf(grip), ...days]);
    if (found === dayOf(grip)) return aimAt(null);
    aimAt(found);
  };
  const aimAt = (found) => {
    if (found === over) return;
    over?.removeAttribute('data-drop-here');
    found?.setAttribute('data-drop-here', '');
    if (found) tick(6);
    over = found;
  };
  // Holding it near the top or bottom brings the other days into view.
  const scroll = () => {
    const reach = 110;
    const above = reach - pointer.y;
    const below = pointer.y - (innerHeight - reach);
    const by = above > 0 ? -above : below > 0 ? below : 0;
    if (by) {
      scrollBy({ top: by / 7, behavior: 'instant' });
      aim();
    }
    frame = requestAnimationFrame(scroll);
  };
  const tidy = () => {
    cancelAnimationFrame(frame);
    over?.removeAttribute('data-drop-here');
    delete root.dataset.moving;
  };
  const back = async () => {
    tidy();
    const { left, top } = card.getBoundingClientRect();
    await glide(
      clone,
      { transform: `translate(${left - box.left}px, ${top - box.top}px)` },
      240,
    );
    clone.remove();
    card.style.visibility = '';
  };

  return {
    axis: 'both',
    host: grip,
    moving: () => clone,
    start(event) {
      box = card.getBoundingClientRect();
      pointer = { x: event.clientX, y: event.clientY };
      clone = card.cloneNode(true);
      clone.classList.add('is-carried');
      clone.setAttribute('aria-hidden', 'true');
      clone.inert = true;
      // Copied fields would otherwise be sent along with the real ones.
      clone
        .querySelectorAll('[name]')
        .forEach((el) => el.removeAttribute('name'));
      Object.assign(clone.style, {
        left: `${box.left}px`,
        top: `${box.top}px`,
        width: `${box.width}px`,
      });
      document.body.append(clone);
      card.style.visibility = 'hidden';
      root.dataset.moving = '';
      tick();
      frame = requestAnimationFrame(scroll);
    },
    move({ dx, dy, event }) {
      pointer = { x: event.clientX, y: event.clientY };
      clone.style.transform = `translate(${dx}px, ${dy}px) rotate(2deg)`;
      aim();
    },
    cancel: back,
    async end() {
      const day = over;
      if (!day) return back();
      tidy();
      const to = day.getBoundingClientRect();
      await glide(
        clone,
        {
          transform: `translate(${to.left - box.left}px, ${to.top - box.top}px) scale(0.6)`,
          opacity: 0,
        },
        200,
      );
      clone.remove();
      try {
        await moveTo(grip, day);
      } finally {
        card.style.visibility = '';
      }
    },
  };
}

document.addEventListener('click', (event) => {
  const grip = event.target.closest?.('[data-move], [data-swap]');
  if (!grip) return;
  event.preventDefault();
  pick(
    grip.getAttribute('aria-label'),
    grip.dataset.close,
    daysFor(grip).map((day) => ({
      label: dayLabel(day),
      run: () => moveTo(grip, day),
    })),
  );
});

// ── Press and hold to select ────────────────────────────────────────────────
let holding = null;
const letHoldGo = () => {
  clearTimeout(holding?.timer);
  holding = null;
};

document.addEventListener('pointerdown', (event) => {
  letHoldGo();
  if (event.pointerType === 'mouse' || !event.isPrimary) return;
  const page = event.target.closest?.('.wardrobe-page:not(.selecting)');
  const wrap = event.target.closest?.('.garment-tile-wrap');
  const toggle = page?.querySelector('.wardrobe-select-toggle');
  const check = wrap?.querySelector('.bulk-check');
  if (!toggle || !check) return;
  holding = {
    x: event.clientX,
    y: event.clientY,
    timer: setTimeout(() => {
      holding = null;
      toggle.click();
      check.checked = true;
      check.dispatchEvent(new Event('change', { bubbles: true }));
      // However long the finger stays, lifting it must not undo this.
      addEventListener('pointerup', swallowClick, {
        once: true,
        capture: true,
      });
    }, 420),
  };
});
document.addEventListener('pointermove', (event) => {
  if (!holding) return;
  if (Math.hypot(event.clientX - holding.x, event.clientY - holding.y) > 10) {
    letHoldGo();
  }
});
for (const type of ['pointerup', 'pointercancel']) {
  document.addEventListener(type, letHoldGo);
}
// Android offers to open the link just as the hold takes effect.
document.addEventListener('contextmenu', (event) => {
  if (event.pointerType === 'mouse') return;
  if (event.target.closest?.('.wardrobe-page .garment-tile-wrap')) {
    event.preventDefault();
  }
});

// ── Housekeeping ────────────────────────────────────────────────────────────
// Safari only shows :active on pages that listen for touches.
document.addEventListener('touchstart', () => {}, { passive: true });
// Pulling to refresh listens on window: don't let a drag set it off.
document.addEventListener(
  'touchmove',
  (event) => {
    if ('dragging' in root.dataset) event.stopPropagation();
  },
  { passive: true },
);
// htmx keeps a copy of the page for the back button: leave no half-done swipe.
document.addEventListener('htmx:beforeHistorySave', () => {
  document
    .querySelectorAll('.swipe-ghost, .is-carried, .pick-sheet')
    .forEach((el) => el.remove());
  document
    .querySelectorAll('[data-sheet=ready]')
    .forEach((el) => (el.dataset.sheet = ''));
  // What was swiped away has to be back in place when you return to it.
  document
    .querySelectorAll('[data-swipe-track], [data-swipe-stage] > *')
    .forEach((el) => {
      el.style.transform = '';
      el.style.opacity = '';
    });
});

function wire() {
  wireSteps();
  document.querySelectorAll('[data-sheet]').forEach(wireSheet);
}
wire();
document.addEventListener('htmx:afterSettle', wire);
document.addEventListener('htmx:historyRestore', wire);
