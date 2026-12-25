/**
 * Client-side background removal for garment photo uploads.
 *
 * Runs @imgly/background-removal in a Web Worker (ONNX + WASM) before the
 * form submits, injecting the processed webp into a hidden nobgPhoto field.
 * On any failure the form submits unchanged — the server-side fallback path
 * handles generation lazily on first /file/nobg/ request.
 *
 * Models are served from /bg-removal-models/ (@imgly/background-removal-data
 * installed from the IMG.LY CDN tarball — no runtime CDN required).
 */

let activeProgressHandler = null;

const config = {
  publicPath: location.origin + '/bg-removal-models/',
  debug: false,
  // @imgly/background-removal handles graceful degradation to WASM if navigator.gpu WebGPU is unavailable
  // when set to 'gpu'.
  device: 'gpu',
  proxyToWorker: true,
  // Note when webgpu is used the 'isnet_quint8' 8bit floating point model gets converted at
  // runtime to fp16. Some overhead is incurred in this conversion step.
  model: 'isnet_quint8',
  // Can output to a given format. Notably though webp incurs
  // a compute burden on the client to convert in `imageEncode`.
  // Leave to the default 'image/png' to bypass this.
  // output: { format: 'image/webp', quality: 0.9 },
  // Stable callback required because init() is memoized by config shape.
  progress: (key, current, total) => {
    activeProgressHandler?.(key, current, total);
  },
};

const updateStatusText = (bgStatus, bgStatusText, key) => {
  if (!bgStatus || !bgStatusText) return;

  if (key.startsWith('fetch:') && bgStatus.dataset.textDownloading) {
    bgStatusText.textContent = bgStatus.dataset.textDownloading;
    return;
  }
  if (key === 'compute:decode' && bgStatus.dataset.textDecoding) {
    bgStatusText.textContent = bgStatus.dataset.textDecoding;
    return;
  }
  if (key === 'compute:inference' && bgStatus.dataset.textInference) {
    bgStatusText.textContent = bgStatus.dataset.textInference;
    return;
  }
  if (key === 'compute:mask' && bgStatus.dataset.textMask) {
    bgStatusText.textContent = bgStatus.dataset.textMask;
    return;
  }
  if (key === 'compute:encode' && bgStatus.dataset.textEncoding) {
    bgStatusText.textContent = bgStatus.dataset.textEncoding;
  }
};

let backgroundRemovalModulePromise;

const loadBackgroundRemoval = () => {
  backgroundRemovalModulePromise ??=
    import('/modules/background-removal/index.mjs');
  return backgroundRemovalModulePromise;
};

export const initBackgroundRemoval = async () => {
  try {
    const mod = await loadBackgroundRemoval();
    await mod.preload(config);
  } catch (err) {
    // Package failed to load (old browser, no ES module support, etc.)
    // Leave the form as-is; server fallback will handle it.
    console.warn('[bg-removal] Failed to load background-removal module:', err);
    return;
  }
};

/** Build a hidden file input carrying a single File under the given name. */
const makeFileInput = (name, file) => {
  const input = document.createElement('input');
  input.type = 'file';
  input.name = name;
  input.classList.add('hidden');
  const dt = new DataTransfer();
  dt.items.add(file);
  input.files = dt.files;
  return input;
};

/**
 * Kick off the "still working / staged" status timers for a single photo.
 * Returns a cleanup function that clears every timer.
 */
const startStatusTimeline = (bgStatus, bgStatusText, bgStatusHint) => {
  if (bgStatusText && bgStatus?.dataset.textDefault) {
    bgStatusText.textContent = bgStatus.dataset.textDefault;
  }
  if (bgStatusHint && bgStatus?.dataset.textHintTypical) {
    bgStatusHint.textContent = bgStatus.dataset.textHintTypical;
  }

  const stillWorkingTimer = setTimeout(() => {
    if (bgStatusHint && bgStatus?.dataset.textHintSlow) {
      bgStatusHint.textContent = bgStatus.dataset.textHintSlow;
    }
  }, 5000);

  const fallbackStages = [
    { delayMs: 700, textKey: 'textDownloading' },
    { delayMs: 1800, textKey: 'textDecoding' },
    { delayMs: 3200, textKey: 'textInference' },
    { delayMs: 5600, textKey: 'textMask' },
    { delayMs: 7600, textKey: 'textEncoding' },
  ];
  let latestProgressEventAt = Date.now();
  const fallbackTimers = fallbackStages.map(({ delayMs, textKey }) =>
    setTimeout(() => {
      if (Date.now() - latestProgressEventAt < 1500) return;
      const stageText = bgStatus?.dataset[textKey];
      if (stageText && bgStatusText) bgStatusText.textContent = stageText;
    }, delayMs),
  );

  activeProgressHandler = (key) => {
    latestProgressEventAt = Date.now();
    updateStatusText(bgStatus, bgStatusText, key);
  };

  return () => {
    clearTimeout(stillWorkingTimer);
    fallbackTimers.forEach(clearTimeout);
    activeProgressHandler = null;
  };
};

/**
 * Background-remove one original and, on success, append a paired hidden
 * `nobgPhoto<index>` input.  Failures are swallowed so the server fallback can
 * regenerate the variant lazily.
 */
const processOnePhoto = async (file, index, container, ui) => {
  const cleanup = startStatusTimeline(
    ui.bgStatus,
    ui.bgStatusText,
    ui.bgStatusHint,
  );
  try {
    const { removeBackground } = await loadBackgroundRemoval();
    const blob = await removeBackground(file, config);
    container.appendChild(
      makeFileInput(
        'nobgPhoto' + index,
        new File([blob], 'nobg.webp', { type: 'image/webp' }),
      ),
    );
  } catch (err) {
    console.warn('[bg-removal] Processing failed, using server fallback:', err);
  } finally {
    cleanup();
  }
};

/**
 * Cut one photo out of its background, or resolve to null when that fails or
 * takes longer than `timeoutMs`, so a batch never stalls on a single photo.
 */
export const cutOutPhoto = async (file, timeoutMs = 90000) => {
  let timer;
  try {
    const { removeBackground } = await loadBackgroundRemoval();
    const blob = await Promise.race([
      removeBackground(file, config),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Timed out')), timeoutMs);
      }),
    ]);
    return new File([blob], 'nobg.webp', { type: 'image/webp' });
  } catch (err) {
    console.warn('[bg-removal] Processing failed, using server fallback:', err);
    return null;
  } finally {
    clearTimeout(timer);
  }
};

export const wireUpPhotoInput = async () => {
  const photoInput = document.getElementById('photoInput');
  const container = document.getElementById('photoUploadFields');
  const submitBtn = document.getElementById('photoBtn');
  const bgStatus = document.getElementById('bgStatus');
  const bgStatusText = document.getElementById('bgStatusText');
  const bgStatusHint = document.getElementById('bgStatusHint');

  if (!photoInput || !container) return;

  photoInput.addEventListener('change', async function () {
    container.replaceChildren();

    const files = Array.from(photoInput.files ?? []);
    if (!files.length) return;

    // Mirror each chosen original into an indexed hidden input so multiple
    // photos submit as photo0, photo1, … (the visible picker carries no name).
    files.forEach((file, index) => {
      container.appendChild(makeFileInput('photo' + index, file));
    });

    if (submitBtn) submitBtn.disabled = true;
    if (bgStatus) bgStatus.classList.remove('hidden');

    try {
      // Process sequentially to bound memory/CPU on multi-photo uploads.
      for (let index = 0; index < files.length; index++) {
        await processOnePhoto(files[index], index, container, {
          bgStatus,
          bgStatusText,
          bgStatusHint,
        });
      }
    } finally {
      if (bgStatus) bgStatus.classList.add('hidden');
      if (submitBtn) submitBtn.disabled = false;
    }
  });
};

export default {
  initBackgroundRemoval,
  cutOutPhoto,
  wireUpPhotoInput,
};
