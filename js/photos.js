/**
 * photos.js
 * Foto de la pista en el formulario del admin.
 *
 * La imagen se reescala y recomprime a JPEG en el navegador y se guarda como
 * data URL, de modo que viaja dentro del propio archivo .jincana.
 */
const PHOTO_MAX_SIDE = 1280;
const PHOTO_MIN_SIDE = 640;
const PHOTO_MAX_CHARS = 550000; // ~400 KB por foto
const PHOTO_MAX_INPUT_BYTES = 50 * 1024 * 1024;

let draftPhoto = null;
let photoJob = 0; // invalida los procesados que terminan tarde
let photoUI = null;

function getDraftPhoto() { return draftPhoto; }

/** Lo llama admin.js al editar o limpiar: descarta cualquier procesado en curso. */
function setDraftPhoto(dataUrl) {
  photoJob++;
  draftPhoto = dataUrl;
  setPhotoBusy(false);
  showPhotoError('');
  renderPhotoField();
}

document.addEventListener('DOMContentLoaded', initPhotoField);

function initPhotoField() {
  const field = document.getElementById('photo-field');
  if (!field) return;

  field.innerHTML = `
    <span class="form-label">${t("Foto de la pista (opcional)")}</span>
    <div class="photo-preview hidden">
      <img class="photo-thumb" alt="${t("Miniatura de la foto elegida")}">
      <span class="photo-size"></span>
    </div>
    <div class="photo-actions">
      <button type="button" class="btn btn-outline btn-sm photo-pick">${t("Elegir foto")}</button>
      <button type="button" class="btn btn-outline btn-sm photo-camera">${t("Hacer foto")}</button>
      <button type="button" class="btn btn-ghost btn-sm photo-remove hidden">${t("Quitar foto")}</button>
    </div>
    <input type="file" class="photo-input hidden" accept="image/*">
    <input type="file" class="photo-input-camera hidden" accept="image/*" capture="environment">
    <p class="photo-status hidden" role="status">${t("Procesando la foto…")}</p>
    <p class="photo-error hidden" role="alert"></p>
  `;

  const find = (selector) => field.querySelector(selector);
  photoUI = {
    preview: find('.photo-preview'),
    thumb: find('.photo-thumb'),
    size: find('.photo-size'),
    pick: find('.photo-pick'),
    camera: find('.photo-camera'),
    remove: find('.photo-remove'),
    status: find('.photo-status'),
    error: find('.photo-error'),
  };

  // La cámara solo tiene sentido en dispositivos táctiles
  if (!window.matchMedia('(pointer: coarse)').matches) photoUI.camera.classList.add('hidden');

  [[photoUI.pick, find('.photo-input')], [photoUI.camera, find('.photo-input-camera')]].forEach(([button, input]) => {
    button.addEventListener('click', () => input.click());
    input.addEventListener('change', () => {
      const file = input.files[0];
      input.value = '';
      if (file) handlePhotoFile(file);
    });
  });

  photoUI.remove.addEventListener('click', () => {
    setDraftPhoto(null);
    notifyDraftChanged();
  });

  renderPhotoField();
}

class PhotoInputError extends Error {}

async function handlePhotoFile(file) {
  const job = ++photoJob;
  showPhotoError('');
  setPhotoBusy(true);
  try {
    const dataUrl = await compressPhoto(file);
    if (job !== photoJob) return; // el usuario ya cambió de localización o de foto
    draftPhoto = dataUrl;
    renderPhotoField();
    notifyDraftChanged();
  } catch (err) {
    if (job !== photoJob) return;
    console.warn('No se pudo procesar la foto:', err);
    showPhotoError(err instanceof PhotoInputError
      ? err.message
      : t('No se pudo procesar la foto. Prueba con otra imagen.'));
  } finally {
    if (job === photoJob) setPhotoBusy(false);
  }
}

/** Mientras se procesa no se puede guardar: se guardaría sin la foto nueva. */
function setPhotoBusy(busy) {
  if (!photoUI) return;
  photoUI.status.classList.toggle('hidden', !busy);
  document.getElementById('btn-save').disabled = busy;
}

function showPhotoError(message) {
  if (!photoUI) return;
  photoUI.error.textContent = message;
  photoUI.error.classList.toggle('hidden', !message);
}

function renderPhotoField() {
  if (!photoUI) return;
  const has = !!draftPhoto;
  photoUI.preview.classList.toggle('hidden', !has);
  photoUI.remove.classList.toggle('hidden', !has);
  photoUI.pick.textContent = has ? t("Cambiar foto") : t("Elegir foto");
  if (has) {
    photoUI.thumb.src = draftPhoto;
    const bytes = (draftPhoto.length - draftPhoto.indexOf(',') - 1) * 0.75;
    photoUI.size.textContent = t("{0} KB en el archivo", Math.round(bytes / 1024));
  } else {
    photoUI.thumb.removeAttribute('src');
  }
}

function loadImageFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      const heic = /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
      reject(new PhotoInputError(heic
        ? t("Este navegador no puede abrir fotos HEIC/HEIF. Conviértela a JPG (en el iPhone: Ajustes > Cámara > Formatos > «Más compatible») y vuelve a elegirla.")
        : t("No se pudo abrir la imagen. Usa una foto JPG, PNG o WebP.")));
    };
    img.src = url;
  });
}

/**
 * Devuelve la foto como data URL JPEG reducida. El navegador aplica la
 * orientación EXIF al dibujar un <img> en el canvas.
 */
async function compressPhoto(file) {
  if (file.type && !file.type.startsWith('image/')) {
    throw new PhotoInputError(t("El archivo elegido no es una imagen."));
  }
  if (file.size > PHOTO_MAX_INPUT_BYTES) {
    throw new PhotoInputError(t("La imagen es demasiado grande (máximo 50 MB)."));
  }

  const img = await loadImageFile(file);
  const width = img.naturalWidth;
  const height = img.naturalHeight;
  if (!width || !height) throw new PhotoInputError(t("No se pudo abrir la imagen. Usa una foto JPG, PNG o WebP."));

  const canvas = document.createElement('canvas');
  let maxSide = PHOTO_MAX_SIDE;
  let dataUrl = '';

  while (true) {
    const scale = Math.min(1, maxSide / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // JPEG no tiene transparencia
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    for (const quality of [0.82, 0.7, 0.6]) {
      dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (!dataUrl.startsWith('data:image/jpeg')) throw new PhotoInputError(t("El navegador no pudo comprimir la imagen."));
      if (dataUrl.length <= PHOTO_MAX_CHARS) return dataUrl;
    }
    if (maxSide <= PHOTO_MIN_SIDE) return dataUrl;
    maxSide = Math.max(PHOTO_MIN_SIDE, Math.round(maxSide * 0.8));
  }
}
