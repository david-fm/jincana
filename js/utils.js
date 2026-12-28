/**
 * utils.js
 * Helpers compartidos para la app Jincana
 */

const JINCANA_STORAGE_KEY = 'jincana_progress';

/**
 * Genera un ID único simple
 */
function generateId() {
  return Math.random().toString(36).substring(2, 11) + Date.now().toString(36);
}

/**
 * Calcula la distancia entre dos puntos usando la fórmula de Haversine.
 * Retorna la distancia en metros.
 */
function haversineDistance(lat1, lng1, lat2, lng2) {
  const R = 6371000; // Radio de la Tierra en metros
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Guarda el progreso del jugador en localStorage.
 * Retorna false si no se pudo (p. ej. cuota superada).
 */
function saveProgress(progress) {
  try {
    localStorage.setItem(JINCANA_STORAGE_KEY, JSON.stringify(progress));
    return true;
  } catch (e) {
    console.warn('No se pudo guardar el progreso:', e);
    return false;
  }
}

/**
 * Carga el progreso del jugador desde localStorage.
 */
function loadProgress() {
  try {
    const raw = localStorage.getItem(JINCANA_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    console.warn('No se pudo cargar el progreso:', e);
    return null;
  }
}

/**
 * Elimina el progreso guardado.
 */
function clearProgress() {
  localStorage.removeItem(JINCANA_STORAGE_KEY);
}

/* La jincana en juego (con sus fotos) no cabe en localStorage: va a IndexedDB. */

/**
 * Ejecuta `action` sobre el almacén de jincanas y resuelve con su resultado
 * cuando la transacción se ha confirmado.
 */
function withJincanaStore(mode, action) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('jincana', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('jincanas');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction('jincanas', mode);
        const request = action(tx.objectStore('jincanas'));
        tx.oncomplete = () => {
          db.close();
          resolve(request.result);
        };
        tx.onabort = () => {
          db.close();
          reject(tx.error);
        };
      } catch (e) {
        db.close();
        reject(e);
      }
    };
  });
}

function storeJincana(data, hash) {
  return withJincanaStore('readwrite', (store) => store.put({ data, hash }, 'activa'));
}

/** Resuelve con { data, hash } o undefined. */
function loadStoredJincana() {
  return withJincanaStore('readonly', (store) => store.get('activa'));
}

function deleteStoredJincana() {
  return withJincanaStore('readwrite', (store) => store.delete('activa'));
}

/**
 * Descarga un objeto como archivo JSON con extensión .jincana
 */
function downloadAsJincanaFile(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.jincana') ? filename : `${filename}.jincana`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Lee un archivo como texto.
 * Retorna una Promise con el contenido.
 */
function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

function isImageDataUrl(value) {
  return typeof value === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value);
}

/**
 * Valida que el objeto parsed sea una jincana válida.
 */
function validateJincanaData(data) {
  if (!data || typeof data !== 'object') return { valid: false, error: t("El archivo no es un objeto JSON válido.") };
  if (!data.version || !data.nombre || !Array.isArray(data.localizaciones)) {
    return { valid: false, error: t("Estructura de jincana inválida. Faltan campos obligatorios.") };
  }
  if (data.localizaciones.length === 0) {
    return { valid: false, error: 'La jincana no tiene localizaciones.' };
  }
  for (const loc of data.localizaciones) {
    if (!loc || typeof loc !== 'object') {
      return { valid: false, error: t("Hay una localización con formato inválido.") };
    }
    // El archivo no es de fiar: solo se admiten imágenes incrustadas, nunca URLs
    const hasPhoto = loc.foto !== undefined && loc.foto !== null;
    if (hasPhoto && !isImageDataUrl(loc.foto)) {
      return { valid: false, error: t("Una de las fotos no tiene un formato válido.") };
    }
    if (loc.pista !== undefined && typeof loc.pista !== 'string') {
      return { valid: false, error: t("La pista de una localización debe ser un texto.") };
    }
    if (!hasPhoto && !(loc.pista && loc.pista.trim())) {
      return { valid: false, error: 'Todas las localizaciones deben tener una pista o una foto.' };
    }
    // Las pistas de contraseña pueden no tener ubicación
    const noCoords = loc.password && loc.lat === undefined && loc.lng === undefined;
    if (!noCoords && (typeof loc.lat !== 'number' || typeof loc.lng !== 'number')) {
      return { valid: false, error: t("Todas las localizaciones deben tener coordenadas válidas.") };
    }
    if (loc.password !== undefined && typeof loc.password !== 'string') {
      return { valid: false, error: t("La contraseña de una localización debe ser un texto.") };
    }
  }
  return { valid: true };
}

/**
 * Genera un hash simple para identificar una jincana.
 */
function hashJincana(data) {
  // Sin foto la cadena no cambia, para que los hashes ya guardados sigan valiendo
  const str = JSON.stringify(data.localizaciones.map(l => `${l.lat},${l.lng},${l.pista || ''},${l.password || ''}${l.foto ? `,${l.foto}` : ''}`));
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return hash.toString(16);
}

/**
 * Formatea una distancia en metros a texto legible.
 */
function formatDistance(meters) {
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  return `${(meters / 1000).toFixed(1)} km`;
}

/**
 * Ordena localizaciones por el campo "orden".
 */
function sortLocations(locations) {
  return [...locations].sort((a, b) => (a.orden || 0) - (b.orden || 0));
}

/**
 * Escapa HTML para prevenir XSS.
 */
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  // innerHTML no escapa las comillas, y el resultado también se usa en atributos
  return div.innerHTML.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function hasCoords(loc) {
  return Number.isFinite(loc.lat) && Number.isFinite(loc.lng);
}

/** La respuesta no distingue mayúsculas ni espacios sobrantes: se teclea en el móvil. */
function passwordMatches(typed, password) {
  const normalize = (text) => text.trim().normalize('NFC').toLocaleLowerCase('es');
  return normalize(typed) === normalize(password);
}
