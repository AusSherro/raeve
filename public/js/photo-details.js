/**
 * Fills in the add form from the first chosen photo. Raeve looks at the photo
 * on the computer it runs on, before anything is saved.
 */
import { suggestFields } from './suggest-fields.js';

const LARGEST_SIDE = 1024;
const SLOW_MS = 6000;

/** Smaller, so that it's quick to send. The whole photo is sent when saving. */
export const shrink = async (photo, largestSide = LARGEST_SIDE) => {
  try {
    const image = await createImageBitmap(photo);
    const scale = Math.min(
      1,
      largestSide / Math.max(image.width, image.height),
    );
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    const context = canvas.getContext('2d');
    // JPEG has no transparency, and would show it as black.
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.close();
    const small = await new Promise((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.9),
    );
    return small ?? photo;
  } catch {
    return photo;
  }
};

export const wireUpPhotoDetails = () => {
  const picker = document.getElementById('photoPicker');
  const status = document.getElementById('photoReading');
  if (!picker || !status) return;
  const { form } = document.getElementById('photoInput');
  let current;
  let stop = new AbortController();

  picker.addEventListener('photoschange', async ({ detail }) => {
    const photo = detail.files[0];
    if (photo === current) return;
    current = photo;
    stop.abort();
    stop = new AbortController();
    const { signal } = stop;
    status.textContent = '';
    if (!photo) return suggestFields(form, {}, 'photo');

    status.textContent = status.dataset.reading;
    const slow = setTimeout(() => {
      if (!signal.aborted) status.textContent = status.dataset.slow;
    }, SLOW_MS);
    let details = {};
    try {
      const body = await shrink(photo);
      const response = await fetch('/photo-details', {
        method: 'POST',
        headers: { 'Content-Type': body.type },
        body,
        signal,
      });
      if (response.ok) details = await response.json();
    } catch (err) {
      if (!signal.aborted) console.warn('Could not look at the photo:', err);
    } finally {
      clearTimeout(slow);
    }
    if (signal.aborted) return;
    suggestFields(form, details, 'photo');
    status.textContent = details.category ? '' : status.dataset.none;
  });
};
