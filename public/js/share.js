// Progressive share handler for [data-share] buttons.
//
// Tries, in order:
//   1. Web Share API Level 2 — shares the generated poster image (the "cool
//      screenshot") straight to the native share sheet.
//   2. Web Share API Level 1 — shares a link.
//   3. Clipboard — copies the link and reveals a "Copied!" status element.
//
// A single delegated listener is bound to document.body so it survives
// htmx hx-boost body swaps without rebinding.

function revealStatus(statusId) {
  if (!statusId) return;
  const el = document.getElementById(statusId);
  if (!el) return;
  el.classList.remove('hidden');
  clearTimeout(el._shareStatusTimer);
  el._shareStatusTimer = setTimeout(() => el.classList.add('hidden'), 3000);
}

function sanitizeFileName(name) {
  return (name || 'raeve').replace(/[^\w.-]+/g, '-').slice(0, 60) || 'raeve';
}

async function shareFromButton(btn) {
  const cardUrl = btn.getAttribute('data-card-url');
  const sharePath = btn.getAttribute('data-share-path') || '';
  const shareUrl = sharePath
    ? new URL(sharePath, window.location.origin).href
    : window.location.href;
  const title = btn.getAttribute('data-title') || document.title;
  const text = btn.getAttribute('data-text') || title;
  const statusId = btn.getAttribute('data-status-id');

  // 1) Try to share the generated poster image as a file.
  if (cardUrl && typeof navigator.canShare === 'function') {
    try {
      const response = await fetch(cardUrl, { credentials: 'same-origin' });
      if (response.ok) {
        const blob = await response.blob();
        const file = new File([blob], `${sanitizeFileName(title)}.png`, {
          type: blob.type || 'image/png',
        });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title, text });
          return;
        }
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return; // user dismissed the sheet
      // otherwise fall through to link sharing
    }
  }

  // 2) Fall back to sharing the link.
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url: shareUrl });
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      // otherwise fall through to clipboard
    }
  }

  // 3) Fall back to copying the link.
  try {
    await navigator.clipboard.writeText(shareUrl);
    revealStatus(statusId);
  } catch {
    window.prompt('Copy this link', shareUrl);
  }
}

function init() {
  if (window.__raeveShareBound) return;
  window.__raeveShareBound = true;
  document.body.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-share]');
    if (!btn) return;
    event.preventDefault();
    shareFromButton(btn);
  });
}

init();
