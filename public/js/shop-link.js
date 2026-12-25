/**
 * Fill in the add form from a shop's product page. The server reads the page,
 * because browsers don't let one site read another.
 */
import { suggestFields } from './suggest-fields.js';

/** Fields a shop page can fill, in the order they are named when missing. */
const FIELDS = ['name', 'category', 'brand', 'color', 'purchasePrice'];

const post = async (path, link) => {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ link }),
  });
  if (response.ok) return response;
  const { message } =
    response.status === 422 ? await response.json() : { message: undefined };
  throw Object.assign(new Error('Shop link'), { shown: message });
};

export const wireUpShopLink = (photoPicker) => {
  const root = document.getElementById('shopLink');
  const input = document.getElementById('shop-link-input');
  const button = document.getElementById('shop-link-fill');
  const status = document.getElementById('shop-link-status');
  const form = root.closest('form');
  const text = root.dataset;
  /** The photo from the last link, which the next link replaces. */
  let shopPhoto;

  const show = (state, ...sentences) => {
    status.dataset.state = state;
    status.textContent = sentences.filter(Boolean).join(' ');
  };

  /** Shops list several photos; use the first that works. */
  const loadPhoto = async (images) => {
    for (const image of images) {
      try {
        const response = await post('/shop-link/photo', image);
        const photo = await response.blob();
        return new File([photo], 'shop.webp', { type: 'image/webp' });
      } catch {
        // Try the next one.
      }
    }
    return undefined;
  };

  const missingFields = (photo) => [
    ...(photo ? [] : [text.textPhoto]),
    ...FIELDS.filter((name) => !form.elements[name].value).map((name) =>
      form
        .querySelector(`label[for="${form.elements[name].id}"]`)
        .firstChild.textContent.replace('*', '')
        .trim(),
    ),
  ];

  const fill = async () => {
    const { message, price, images, ...details } = await (
      await post('/shop-link', input.value)
    ).json();
    suggestFields(
      form,
      { ...details, purchasePrice: price?.toFixed(2) },
      'link',
    );
    if (shopPhoto) photoPicker.remove(shopPhoto);
    shopPhoto = await loadPhoto(images);
    if (shopPhoto) await photoPicker.add([shopPhoto]);

    const missing = missingFields(shopPhoto);
    show(
      'done',
      message,
      images.length && !shopPhoto && text.textNoPhoto,
      missing.length && `${text.textMissing}: ${missing.join(', ')}.`,
    );
  };

  const start = async () => {
    if (button.disabled) return;
    if (!input.value.trim()) return input.focus();
    button.disabled = true;
    show('reading', text.textReading);
    try {
      await photoPicker.hold(fill());
    } catch (err) {
      show('failed', err.shown ?? text.textFailed, text.textFallback);
    } finally {
      button.disabled = false;
    }
  };

  button.addEventListener('click', start);
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    // Enter would otherwise save the garment.
    event.preventDefault();
    void start();
  });
  // Sent here with a link that is known to work.
  if ('start' in text) void start();
};
