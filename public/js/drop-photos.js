/** Photos dragged from another window onto `area`. */
export const acceptDroppedPhotos = (area, onPhotos) => {
  const hasFiles = (event) => event.dataTransfer?.types.includes('Files');
  // Counted, because moving onto a child also leaves its parent.
  let inside = 0;
  const mark = (change) => {
    inside = Math.max(0, inside + change);
    area.classList.toggle('is-dropping', inside > 0);
  };
  area.addEventListener('dragenter', (event) => hasFiles(event) && mark(1));
  area.addEventListener('dragleave', (event) => hasFiles(event) && mark(-1));
  area.addEventListener('dragover', (event) => {
    if (hasFiles(event)) event.preventDefault();
  });
  area.addEventListener('drop', (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    mark(-inside);
    const photos = [...event.dataTransfer.files].filter(({ type }) =>
      /^image\/(jpeg|png|gif|webp)$/.test(type),
    );
    if (photos.length) void onPhotos(photos);
  });
};
