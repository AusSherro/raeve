/**
 * Choosing photos for one garment. Camera shots and picked files build up in
 * one list with previews, mirrored into hidden photo0, photo1, … inputs that
 * the surrounding form submits.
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
  let cutting = 0;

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
    submit.disabled = cutting > 0;
    if (hideWhenEmpty) submit.hidden = !photos.length;
  };

  const addPreview = (photo) => {
    const row = document.createElement('li');
    const image = document.createElement('img');
    const remove = document.createElement('button');
    image.src = URL.createObjectURL(photo.file);
    image.alt = '';
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute(
      'aria-label',
      `${picker.dataset.removeLabel}: ${photo.file.name}`,
    );
    remove.addEventListener('click', () => {
      photos = photos.filter((other) => other !== photo);
      URL.revokeObjectURL(image.src);
      render();
    });
    row.append(image, remove);
    photo.row = row;
  };

  const add = async (files) => {
    const added = files
      .slice(0, MAX_PHOTOS - photos.length)
      .map((file) => ({ file }));
    added.forEach(addPreview);
    photos.push(...added);
    if (!('cutOut' in picker.dataset)) return render();

    cutting++;
    render();
    try {
      const { cutOutWithStatus } = await import('./background-removal.js');
      // One at a time, to limit memory use on phones.
      for (const photo of added) {
        photo.cutout = await cutOutWithStatus(photo.file);
      }
    } finally {
      cutting--;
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
};
