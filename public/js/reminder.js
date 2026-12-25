import webPush from '/js/webPush.js';

// Delegated from the document because boosted navigation swaps the page body
// while this module only ever runs once.
document.addEventListener('submit', async (event) => {
  const form = event.target;
  if (form.id !== 'reminder-form') return;
  event.preventDefault();
  form.timeZone.value = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const error = document.getElementById('reminder-error');
  error.hidden = true;
  if (form.enabled.checked) {
    try {
      await webPush.enable();
    } catch (err) {
      console.warn('Could not turn on notifications:', err);
      error.hidden = false;
      return;
    }
  }
  form.submit();
});
