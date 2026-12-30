/** Sends the photo of an outfit to put together, and opens the result. */
import { acceptDroppedPhotos } from './drop-photos.js';
import { shrink } from './photo-details.js';

/** Sharp enough to cut each piece of clothing out. */
const LARGEST_SIDE = 2048;

export const wireUpRecreate = () => {
  const area = document.getElementById('recreate-drop');
  const status = document.getElementById('recreate-status');
  const inputs = ['recreate-photo', 'recreate-camera'].map((id) =>
    document.getElementById(id),
  );
  let busy = false;

  const send = async (photo) => {
    if (!photo || busy) return;
    busy = true;
    area.classList.add('is-sending');
    status.textContent = status.dataset.sending;
    try {
      const body = await shrink(photo, LARGEST_SIDE);
      const response = await fetch('/recreate', {
        method: 'POST',
        headers: { 'Content-Type': body.type },
        body,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const { path } = await response.json();
      window.location.assign(path);
    } catch (err) {
      console.warn('Could not send the photo:', err);
      status.textContent = status.dataset.failed;
    } finally {
      busy = false;
      area.classList.remove('is-sending');
    }
  };

  for (const input of inputs) {
    input.addEventListener('change', () => {
      const [photo] = input.files;
      // Choosing the same photo again must count as a change.
      input.value = '';
      void send(photo);
    });
  }
  acceptDroppedPhotos(area, ([photo]) => send(photo));

  const paste = (event) => {
    if (!area.isConnected) {
      document.removeEventListener('paste', paste);
      return;
    }
    const photo = [...(event.clipboardData?.files ?? [])].find(({ type }) =>
      type.startsWith('image/'),
    );
    if (photo) void send(photo);
  };
  document.addEventListener('paste', paste);
};
