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

/** Problems that sending the page from the browser gets around. */
const SENDING_HELPS = ['blocked', 'emptyPage', 'noProduct'];

const post = async (path, body, type = 'application/json') => {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': type },
    body,
  });
  if (response.ok) return response;
  const { message, problem } =
    response.status === 422 ? await response.json() : {};
  throw Object.assign(new Error('Shop link'), { shown: message, problem });
};

const postLink = (path, link) => post(path, JSON.stringify({ link }));

/**
 * A page sent with the "Send to Raeve" bookmark. It's taken out of the
 * address, so that reloading or going back doesn't fill the form in again.
 */
const takeSentPage = () => {
  const [, packed] = /^#shop=([\w-]+=*)$/.exec(location.hash) ?? [];
  if (!packed) return undefined;
  history.replaceState(history.state, '', location.pathname + location.search);
  const text = atob(packed.replaceAll('-', '+').replaceAll('_', '/'));
  return Uint8Array.from(text, (character) => character.charCodeAt(0));
};

export const wireUpShopLink = (photoPicker) => {
  const root = document.getElementById('shopLink');
  const input = document.getElementById('shop-link-input');
  const button = document.getElementById('shop-link-fill');
  const status = document.getElementById('shop-link-status');
  const help = document.getElementById('shop-link-help');
  const form = root.closest('form');
  const text = root.dataset;
  const shopPhotos = wireUpShopPhotos(
    document.getElementById('shop-link-photos'),
    photoPicker,
    async (image) => {
      const response = await postLink('/shop-link/photo', image);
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

  const fill = async (answer) => {
    const { message, price, images, link, ...details } = await (
      await answer
    ).json();
    if (link) input.value = link;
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

  const read = async (ask) => {
    button.disabled = true;
    help.hidden = true;
    show('reading', text.textReading);
    try {
      await photoPicker.hold(fill(ask()));
    } catch (err) {
      show('failed', err.shown ?? text.textFailed, text.textFallback);
      help.hidden = !SENDING_HELPS.includes(err.problem);
    } finally {
      button.disabled = false;
    }
  };

  const start = async () => {
    if (button.disabled) return;
    if (!input.value.trim()) return input.focus();
    await read(() => postLink('/shop-link', input.value));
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

  const sentPage = takeSentPage();
  if (sentPage) {
    root.open = true;
    void read(() => post('/shop-link/sent', sentPage, 'application/gzip'));
  }
};
