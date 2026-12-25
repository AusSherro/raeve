/**
 * Painting a cut-out by hand. The photo stays as it is; what changes is a mask,
 * kept as a white drawing whose transparency says how much of the photo shows.
 */
import { refreshPhoto } from './photo-refresh.js';

/** Large enough to keep edges sharp, small enough for a phone's memory. */
const LONGEST_SIDE = 1600;
const ZOOMS = [1, 1.5, 2, 3, 4];

const loadImage = async (url) => {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
};

const makeCanvas = (width, height) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext('2d');
};

export const wireUpPhotoFix = async () => {
  const root = document.getElementById('photo-fix');
  if (!root) return;
  const find = (selector) => root.querySelector(selector);
  const { photo: name, cutout, back } = root.dataset;
  const stage = find('.photo-fix__stage');
  const canvas = find('canvas');
  const save = find('[data-save]');
  const undo = find('[data-undo]');
  const size = find('[data-size]');

  const photo = await loadImage(`/file/${name}`);
  const current = await loadImage(`/file/${cutout}?v=${Date.now()}`).catch(
    () => null,
  );
  const scale = Math.min(
    1,
    LONGEST_SIDE / Math.max(photo.naturalWidth, photo.naturalHeight),
  );
  const width = Math.round(photo.naturalWidth * scale);
  const height = Math.round(photo.naturalHeight * scale);
  canvas.width = width;
  canvas.height = height;
  const view = canvas.getContext('2d');
  const start = makeCanvas(width, height);
  if (current) {
    start.drawImage(current, 0, 0, width, height);
    start.globalCompositeOperation = 'source-in';
  }
  start.fillStyle = '#fff';
  start.fillRect(0, 0, width, height);
  const mask = makeCanvas(width, height);
  mask.drawImage(start.canvas, 0, 0);
  mask.lineCap = 'round';
  mask.lineJoin = 'round';
  mask.strokeStyle = '#fff';
  const kept = makeCanvas(width, height);

  let tool = 'remove';
  let zoom = 0;
  let strokes = [];
  let stroke = null;
  let frame = 0;

  const draw = () => {
    frame = 0;
    kept.globalCompositeOperation = 'copy';
    kept.drawImage(mask.canvas, 0, 0);
    kept.globalCompositeOperation = 'source-in';
    kept.drawImage(photo, 0, 0, width, height);
    view.clearRect(0, 0, width, height);
    view.globalAlpha = 0.22;
    view.drawImage(photo, 0, 0, width, height);
    view.globalAlpha = 1;
    view.drawImage(kept.canvas, 0, 0);
  };
  const redraw = () => (frame ||= requestAnimationFrame(draw));

  const paint = ({ keep, thickness, points }, from = 0) => {
    mask.globalCompositeOperation = keep ? 'source-over' : 'destination-out';
    mask.lineWidth = thickness;
    mask.beginPath();
    const first = Math.max(0, from - 1);
    mask.moveTo(...points[first]);
    // A line to the same point is a dot.
    for (const point of points.slice(first)) mask.lineTo(...point);
    mask.stroke();
  };

  const position = (event) => {
    const box = canvas.getBoundingClientRect();
    return [
      ((event.clientX - box.left) / box.width) * width,
      ((event.clientY - box.top) / box.height) * height,
    ];
  };

  const update = () => {
    undo.disabled = save.disabled = !strokes.length;
    canvas.style.touchAction = tool === 'move' ? 'auto' : 'none';
    canvas.dataset.tool = tool;
    for (const button of root.querySelectorAll('[data-tool]')) {
      button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
    }
  };

  canvas.addEventListener('pointerdown', (event) => {
    if (tool === 'move' || !event.isPrimary || event.button) return;
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    const box = canvas.getBoundingClientRect();
    stroke = {
      keep: tool === 'keep',
      thickness: (Number(size.value) / box.width) * width,
      points: [position(event)],
    };
    paint(stroke);
    redraw();
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!stroke || !event.isPrimary) return;
    const from = stroke.points.length;
    const events = event.getCoalescedEvents?.() ?? [];
    stroke.points.push(...(events.length ? events : [event]).map(position));
    paint(stroke, from);
    redraw();
  });
  for (const type of ['pointerup', 'pointercancel']) {
    canvas.addEventListener(type, (event) => {
      if (!stroke || !event.isPrimary) return;
      strokes.push(stroke);
      stroke = null;
      update();
    });
  }

  undo.addEventListener('click', () => {
    strokes.pop();
    mask.globalCompositeOperation = 'copy';
    mask.drawImage(start.canvas, 0, 0);
    strokes.forEach((each) => paint(each));
    update();
    redraw();
  });

  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-tool], [data-zoom]');
    if (!button) return;
    if (button.dataset.tool) tool = button.dataset.tool;
    else {
      const before = ZOOMS[zoom];
      zoom = Math.max(
        0,
        Math.min(ZOOMS.length - 1, zoom + Number(button.dataset.zoom)),
      );
      const middle = (side, scroll) =>
        ((scroll + side / 2) * ZOOMS[zoom]) / before - side / 2;
      const left = middle(stage.clientWidth, stage.scrollLeft);
      const top = middle(stage.clientHeight, stage.scrollTop);
      stage.style.setProperty('--zoom', ZOOMS[zoom]);
      stage.scrollTo(left, top);
    }
    update();
  });

  save.addEventListener('click', async () => {
    save.disabled = true;
    find('[data-failed]').hidden = true;
    const result = makeCanvas(width, height);
    result.fillStyle = '#000';
    result.fillRect(0, 0, width, height);
    result.drawImage(mask.canvas, 0, 0);
    try {
      const body = await new Promise((done) => result.canvas.toBlob(done));
      const response = await fetch(location.pathname, {
        method: 'POST',
        headers: { 'Content-Type': 'image/png' },
        body,
      });
      if (response.status !== 204) throw new Error(`HTTP ${response.status}`);
      await refreshPhoto(name);
      location.assign(back);
    } catch (err) {
      console.warn('[photo-fix] Could not save:', err);
      find('[data-failed]').hidden = false;
      save.disabled = false;
    }
  });

  stage.style.setProperty('--ratio', width / height);
  update();
  draw();
  root.dataset.ready = '';
};
