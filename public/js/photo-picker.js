/**
 * Choosing photos for one garment. Camera shots and picked files build up in
 * one list with previews, mirrored into hidden photo0, photo1, … inputs that
 * the surrounding form submits.
 *
 * Returns `add(files)` and `remove(file)` for photos that come from elsewhere.
 * `hold(promise)` keeps the form from being submitted until a photo is ready.
 * The picker fires `photoschange` with `detail.files` when its list changes.
 */
const MAX_PHOTOS = 8;

const makeFileInput = (name, file) => {
  const input = document.createElement('input');
  input.type = 'file';
  input.name = name;
  const transfer = new DataTransfer();
  transfer.items.add(file);
  input.files = transfer.files;
  return input;
};

export const wireUpPhotoPicker = () => {
  const picker = document.getElementById('photoPicker');
  if (!picker) return;
  const fields = document.getElementById('photoUploadFields');
  const previews = document.getElementById('photoPreviews');
  const submit = document.getElementById('photoBtn');
  // On a garment's own page there is nothing to save until a photo is added.
  const hideWhenEmpty = submit?.hidden;
  let photos = [];
  /** Work to wait for before the form can be submitted. */
  let busy = 0;

  const announce = () =>
    picker.dispatchEvent(
      new CustomEvent('photoschange', {
        detail: { files: photos.map(({ file }) => file) },
      }),
    );

  const render = () => {
    fields.replaceChildren(
      ...photos.flatMap(({ file, cutout }, index) => [
        makeFileInput(`photo${index}`, file),
        ...(cutout ? [makeFileInput(`nobgPhoto${index}`, cutout)] : []),
      ]),
    );
    previews.hidden = !photos.length;
    previews.replaceChildren(...photos.map(({ row }) => row));
    if (!submit) return;
    submit.disabled = busy > 0;
    if (hideWhenEmpty) submit.hidden = !photos.length;
  };

  const removePhoto = (photo) => {
    if (!photos.includes(photo)) return;
    photos = photos.filter((other) => other !== photo);
    URL.revokeObjectURL(photo.url);
    render();
    announce();
  };

  const addPreview = (photo) => {
    const row = document.createElement('li');
    const image = document.createElement('img');
    const remove = document.createElement('button');
    photo.url = URL.createObjectURL(photo.file);
    image.src = photo.url;
    image.alt = '';
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute(
      'aria-label',
      `${picker.dataset.removeLabel}: ${photo.file.name}`,
    );
    remove.addEventListener('click', () => removePhoto(photo));
    row.append(image, remove);
    photo.row = row;
  };

  const add = async (files) => {
    const added = files
      .slice(0, MAX_PHOTOS - photos.length)
      .map((file) => ({ file }));
    added.forEach(addPreview);
    photos.push(...added);
    announce();
    if (!('cutOut' in picker.dataset)) return render();

    busy++;
    render();
    try {
      const { cutOutWithStatus } = await import('./background-removal.js');
      // One at a time, to limit memory use on phones.
      for (const photo of added) {
        photo.cutout = await cutOutWithStatus(photo.file);
      }
    } finally {
      busy--;
      render();
    }
  };

  for (const id of ['cameraInput', 'photoInput']) {
    const input = document.getElementById(id);
    input.addEventListener('change', () => {
      const files = Array.from(input.files);
      // Cleared so the same photo can be chosen again after removing it.
      input.value = '';
      void add(files);
    });
  }

  const hold = async (promise) => {
    busy++;
    render();
    try {
      return await promise;
    } finally {
      busy--;
      render();
    }
  };

  return {
    add,
    hold,
    remove: (file) =>
      photos
        .filter((photo) => photo.file === file)
        .forEach((photo) => removePhoto(photo)),
  };
};
