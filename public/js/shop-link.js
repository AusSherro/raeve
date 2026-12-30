/**
 * Fill in the add form from a shop's product page. The server reads the page,
 * because browsers don't let one site read another.
 */
import { suggestFields } from './suggest-fields.js';
import { wireUpShopPhotos } from './shop-photos.js';

/** Fields a shop page can fill, in the order they are named when missing. */
const FIELDS = [
  'name',
  'category',
  'brand',
  'color',
  'fabric',
  'purchasePrice',
];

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
  const shopPhotos = wireUpShopPhotos(
    document.getElementById('shop-link-photos'),
    photoPicker,
    async (image) => {
      const response = await post('/shop-link/photo', image);
      return response.blob();
    },
    text.textShopPhoto,
  );

  const show = (state, ...sentences) => {
    status.dataset.state = state;
    const sentence = sentences.filter(Boolean).join(' ');
    // Setting the same text again would have screen readers repeat it.
    if (status.textContent !== sentence) status.textContent = sentence;
  };

  const missingFields = (hasPhoto) => [
    ...(hasPhoto ? [] : [text.textPhoto]),
    ...FIELDS.filter((name) => !form.elements[name].value).map((name) =>
      form
        .querySelector(`label[for="${form.elements[name].id}"]`)
        .firstChild.textContent.replace('*', '')
        .trim(),
    ),
  ];

  let showFilledIn;

  const fill = async () => {
    const { message, price, images, ...details } = await (
      await post('/shop-link', input.value)
    ).json();
    suggestFields(
      form,
      { ...details, purchasePrice: price?.toFixed(2) },
      'link',
    );
    const hasPhoto = await shopPhotos.show(images);
    showFilledIn = () => {
      const missing = missingFields(hasPhoto);
      show(
        'done',
        message,
        images.length && !hasPhoto && text.textNoPhoto,
        missing.length && `${text.textMissing}: ${missing.join(', ')}.`,
      );
    };
    showFilledIn();
  };

  // The photo or the person may fill in what the page didn't have.
  for (const event of ['input', 'fieldssuggested']) {
    form.addEventListener(event, () => {
      if (status.dataset.state === 'done') showFilledIn();
    });
  }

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

  root.addEventListener('toggle', () => {
    if (root.open && !input.value) input.focus();
  });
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
