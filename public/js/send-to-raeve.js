/**
 * The "Send to Raeve" bookmark. It runs on a shop's page, in the browser of
 * the person looking at it, and opens Raeve's add form with that page. For
 * shops that turn Raeve away or only show their products inside a browser.
 *
 * The page travels behind the # of the address, the only way from a shop's
 * secure site to a home address. Browsers don't send that part anywhere.
 */
import { copy } from './copy.js';

/** Runs elsewhere, so it can't use anything from outside itself. */
const sendPage = async (raeve) => {
  const pack = async (page) => {
    const packed = new Blob([JSON.stringify(page)])
      .stream()
      .pipeThrough(new CompressionStream('gzip'));
    const bytes = new Uint8Array(await new Response(packed).arrayBuffer());
    let text = '';
    for (const byte of bytes) text += String.fromCharCode(byte);
    return btoa(text).replaceAll('+', '-').replaceAll('/', '_');
  };
  // Chrome stops at two million characters.
  const fits = (text) => text.length < 1_800_000;

  try {
    const html = document.documentElement.cloneNode(true);
    // Menus can hold the shopper's name, and forms what they typed.
    for (const tag of html.querySelectorAll('main header, article header')) {
      tag.replaceWith(...tag.childNodes);
    }
    const unneeded =
      'body header, nav, footer, style, link, svg, iframe, noscript, template, input, textarea, select';
    for (const tag of html.querySelectorAll(unneeded)) tag.remove();
    for (const script of html.querySelectorAll('script')) {
      const isData =
        /json/.test(script.type) ||
        /^\s*(window|self|globalThis)[^=(]*=\s*\{|'colorImages'|"currencyInfo"/.test(
          script.textContent,
        );
      if (!isData) script.remove();
    }
    const photos = [...document.images]
      .filter((image) => {
        const { top, width, height } = image.getBoundingClientRect();
        // Closed menus keep their size, and often hold ads.
        const isHidden =
          image.closest('nav, footer') ||
          getComputedStyle(image).visibility === 'hidden';
        return (
          !isHidden &&
          width >= 200 &&
          height >= 200 &&
          top + scrollY < Math.max(innerHeight * 1.5, 1200)
        );
      })
      .map((image) => image.currentSrc || image.src)
      .filter((src) => /^https?:/.test(src));
    const heading = [...document.querySelectorAll('h1')].find(
      (tag) => tag.innerText.trim() && tag.getClientRects().length,
    );
    const page = {
      url: location.href,
      heading: heading?.innerText ?? '',
      photos,
      html: html.outerHTML,
    };
    let sent = await pack(page);
    if (!fits(sent)) {
      for (const script of html.querySelectorAll('script:not([type*="ld"])')) {
        script.remove();
      }
      sent = await pack({ ...page, html: html.outerHTML });
    }
    if (!fits(sent)) sent = await pack({ ...page, html: '' });
    location.href = `${raeve}/wardrobe/new#shop=${sent}`;
  } catch (err) {
    alert(`Raeve: ${err.message}`);
  }
};

export const wireUpSendToRaeve = () => {
  const bookmark = `javascript:(${encodeURIComponent(String(sendPage))})(${encodeURIComponent(JSON.stringify(location.origin))})`;

  const link = document.getElementById('send-bookmark');
  link.href = bookmark;
  // It only does something on a shop's page.
  link.addEventListener('click', (event) => event.preventDefault());

  const button = document.getElementById('send-copy');
  const status = document.getElementById('send-copied');
  const code = document.getElementById('send-code');
  code.value = bookmark;
  button.addEventListener('click', async () => {
    const copied = await copy(bookmark);
    status.textContent = copied ? status.dataset.copied : status.dataset.failed;
    code.hidden = copied;
    if (!copied) code.select();
  });

  // Open the steps for the device this is.
  const isApple =
    /iPhone|iPad/.test(navigator.userAgent) ||
    // An iPad says it is a Mac, but Macs have no touch screen.
    (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const device = isApple
    ? 'apple'
    : /Android/.test(navigator.userAgent)
      ? 'android'
      : 'computer';
  document.getElementById(`send-${device}`).open = true;
};
