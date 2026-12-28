/**
 * admin.js
 * Lógica del modo creación/administrador
 */

let locations = [];
let adminMap = null;
let tempMarker = null;
let tempCircle = null;
let editingId = null;
let listMarkers = [];
const DEFAULT_NAME = t("Mi Jincana");
let jincanaName = DEFAULT_NAME; // se conserva al reabrir un archivo

/* ============================================
   Inicialización
   ============================================ */

document.addEventListener('DOMContentLoaded', () => {
  initAdminMap();
  renderLocationsList();
  updateStats();
});

function initAdminMap() {
  adminMap = initMap('admin-map', { zoom: 13 });
  if (!adminMap) return;

  addLocateButton(adminMap, () => locateAdmin(true));
  locateAdmin(false);

  adminMap.on('click', (e) => {
    if (captureStartPick(e.latlng)) return;
    const { lat, lng } = e.latlng;
    pointHistory.push(getFormCoords()); // null: aún no había punto
    setFormCoords(lat, lng);
    showTempMarker(lat, lng);
    notifyDraftChanged();
  });

  // Cmd/Ctrl+Z fuera de los campos de texto, donde deshace lo escrito
  document.addEventListener('keydown', (e) => {
    const undo = (e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z';
    if (!undo || !pointHistory.length || e.target.closest('input:not([readonly]), textarea')) return;
    e.preventDefault();
    undoPoint();
  });
}

/* ============================================
   Posición del creador
   ============================================ */

let adminPosition = null;
let adminWatchId = null;
let centerOnNextFix = false;

/** `requested`: lo pidió el usuario con el botón (se centra y se avisa si falla). */
function locateAdmin(requested) {
  if (!navigator.geolocation) {
    if (requested) showToast(t("Este navegador no permite obtener tu ubicación."), 'error');
    return;
  }
  if (adminPosition) {
    if (requested) centerMap(adminMap, adminPosition.lat, adminPosition.lng, 17);
    return;
  }

  centerOnNextFix = requested;
  if (adminWatchId !== null) navigator.geolocation.clearWatch(adminWatchId);
  adminWatchId = navigator.geolocation.watchPosition(
    ({ coords }) => {
      const first = !adminPosition;
      adminPosition = { lat: coords.latitude, lng: coords.longitude };
      setUserPosition(adminMap, coords.latitude, coords.longitude, coords.accuracy);
      document.dispatchEvent(new CustomEvent('jincana:position-changed', { detail: adminPosition }));
      // Al abrir solo se centra si aún no hay nada colocado
      if (centerOnNextFix || (first && !locations.length && !getFormCoords())) {
        centerMap(adminMap, coords.latitude, coords.longitude, centerOnNextFix ? 17 : 15);
        centerOnNextFix = false;
      }
    },
    (error) => {
      if (!centerOnNextFix) return;
      centerOnNextFix = false;
      showToast(error.code === 1
        ? t("Permiso de ubicación denegado. Actívalo en el navegador y en los ajustes del sistema.")
        : t("No se pudo obtener tu ubicación."), 'error');
    },
    { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 }
  );
}

/* ============================================
   Formulario y marcadores temporales
   ============================================ */

function setFormCoords(lat, lng) {
  document.getElementById('loc-lat').value = lat.toFixed(6);
  document.getElementById('loc-lng').value = lng.toFixed(6);
}

function getFormCoords() {
  const lat = parseFloat(document.getElementById('loc-lat').value);
  const lng = parseFloat(document.getElementById('loc-lng').value);
  if (isNaN(lat) || isNaN(lng)) return null;
  return { lat, lng };
}

function showTempMarker(lat, lng) {
  if (tempMarker) adminMap.removeLayer(tempMarker);
  if (tempCircle) adminMap.removeLayer(tempCircle);

  const radio = parseInt(document.getElementById('loc-radio').value) || 20;

  tempMarker = addMarker(adminMap, lat, lng, { popup: pointPopup(), openPopup: true });
  updatePointButtons();
  tempCircle = isPasswordType() ? null : addCircle(adminMap, lat, lng, radio, {
    color: '#0c7f92',
    fillColor: '#0c7f92',
    fillOpacity: 0.1,
  });

  centerMap(adminMap, lat, lng);
}

/* ============================================
   Deshacer el punto elegido
   ============================================ */

let pointHistory = []; // puntos anteriores del formulario, para volver atrás

function pointPopup() {
  const box = document.createElement('div');
  box.className = 'point-popup';
  box.textContent = t("Punto seleccionado");
  if (pointHistory.length) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-sm btn-outline';
    button.textContent = t("Deshacer");
    button.addEventListener('click', undoPoint);
    box.append(button);
  }
  return box;
}

function updatePointButtons() {
  document.getElementById('btn-undo-point').classList.toggle('hidden', !pointHistory.length);
  document.getElementById('btn-clear-point').classList.toggle('hidden', !isPasswordType() || !getFormCoords());
}

function removeTempMarker() {
  if (tempMarker) adminMap.removeLayer(tempMarker);
  if (tempCircle) adminMap.removeLayer(tempCircle);
  tempMarker = null;
  tempCircle = null;
}

/** Vuelve al punto anterior; si no lo había, quita el elegido. */
function undoPoint() {
  if (!pointHistory.length) return;
  const previous = pointHistory.pop();
  if (previous) {
    setFormCoords(previous.lat, previous.lng);
    showTempMarker(previous.lat, previous.lng);
  } else {
    document.getElementById('loc-lat').value = '';
    document.getElementById('loc-lng').value = '';
    removeTempMarker();
    updatePointButtons();
  }
  notifyDraftChanged();
}

/* ============================================
   Tipo de pista
   ============================================ */

const isPasswordType = () => document.querySelector('[name="loc-type"]:checked').value === 'password';

/** Ajusta el formulario; `type` es 'place' o 'password'. */
function setClueType(type) {
  document.querySelector(`[name="loc-type"][value="${type}"]`).checked = true;
  const riddle = type === 'password';
  document.getElementById('password-field').classList.toggle('hidden', !riddle);
  document.getElementById('radio-field').classList.toggle('hidden', riddle);
  document.getElementById('coords-label').textContent = riddle
    ? t("Ubicación (opcional, solo para tu recorrido)")
    : t("Coordenadas (haz clic en el mapa)");
  const coords = getFormCoords();
  if (coords) showTempMarker(coords.lat, coords.lng);
  updatePointButtons();
  notifyDraftChanged();
}

function clearPoint() {
  pointHistory.push(getFormCoords());
  document.getElementById('loc-lat').value = '';
  document.getElementById('loc-lng').value = '';
  removeTempMarker();
  updatePointButtons();
  notifyDraftChanged();
}

/* ============================================
   CRUD Localizaciones
   ============================================ */

function saveLocation() {
  const pista = document.getElementById('loc-pista').value.trim();
  const riddle = isPasswordType();
  const password = riddle ? document.getElementById('loc-password').value.trim() : '';
  const coords = getFormCoords();
  const radio = parseInt(document.getElementById('loc-radio').value) || 20;
  const foto = getDraftPhoto() || undefined;

  if (!pista && !foto) {
    showToast(t("Escribe una pista o añade una foto."), 'warning');
    return;
  }
  if (riddle && !password) {
    showToast(t("Escribe la contraseña que desbloquea esta pista."), 'warning');
    return;
  }
  if (!riddle && !coords) {
    showToast(t("Haz clic en el mapa para seleccionar una ubicación."), 'warning');
    return;
  }

  if (editingId) {
    // Editar existente
    const idx = locations.findIndex((l) => l.id === editingId);
    if (idx !== -1) {
      locations[idx] = {
        ...locations[idx],
        pista,
        foto,
        password: password || undefined,
        lat: coords?.lat,
        lng: coords?.lng,
        radio_metros: radio,
      };
      showToast(t("Localización actualizada."), 'success');
    }
    editingId = null;
    document.getElementById('btn-save').innerHTML = `<span>${t("Guardar localización")}</span>`;
    document.getElementById('btn-cancel').classList.add('hidden');
  } else {
    // Crear nueva
    const newLoc = {
      id: generateId(),
      pista,
      foto,
      lat: coords?.lat,
      lng: coords?.lng,
      radio_metros: radio,
      orden: locations.length + 1,
    };
    if (password) {
      newLoc.password = password;
    }
    locations.push(newLoc);
    showToast(t("Localización añadida."), 'success');
  }

  resetForm();
  renderLocationsList();
  updateStats();
}

function editLocation(id) {
  const loc = locations.find((l) => l.id === id);
  if (!loc) return;

  editingId = id;
  pointHistory = [];
  document.getElementById('loc-id').value = id;
  document.getElementById('loc-pista').value = loc.pista;
  document.getElementById('loc-password').value = loc.password || '';
  document.getElementById('loc-lat').value = hasCoords(loc) ? loc.lat.toFixed(6) : '';
  document.getElementById('loc-lng').value = hasCoords(loc) ? loc.lng.toFixed(6) : '';
  document.getElementById('loc-radio').value = loc.radio_metros;
  setDraftPhoto(loc.foto || null);
  removeTempMarker(); // el de la localización que se estuviera editando
  setClueType(loc.password ? 'password' : 'place'); // pinta el marcador y avisa del cambio

  document.getElementById('btn-save').innerHTML = `<span>${t("Actualizar localización")}</span>`;
  document.getElementById('btn-cancel').classList.remove('hidden');

  if (hasCoords(loc)) centerMap(adminMap, loc.lat, loc.lng, 16);
}

function deleteLocation(id) {
  showConfirmModal(t("¿Eliminar localización?"), t("Esta acción no se puede deshacer."), t("Eliminar"), t("Cancelar")).then((confirmed) => {
    if (!confirmed) return;
    locations = locations.filter((l) => l.id !== id);
    // Reordenar
    locations.forEach((l, i) => (l.orden = i + 1));
    if (editingId === id) cancelEdit();
    renderLocationsList();
    updateStats();
    showToast(t("Localización eliminada."), 'info');
  });
}

function cancelEdit() {
  editingId = null;
  resetForm();
  document.getElementById('btn-save').innerHTML = `<span>${t("Guardar localización")}</span>`;
  document.getElementById('btn-cancel').classList.add('hidden');
}

function resetForm() {
  document.getElementById('loc-id').value = '';
  document.getElementById('loc-pista').value = '';
  document.getElementById('loc-password').value = '';
  document.getElementById('loc-lat').value = '';
  document.getElementById('loc-lng').value = '';
  document.getElementById('loc-radio').value = '20';
  setDraftPhoto(null);
  removeTempMarker();
  pointHistory = [];
  setClueType('place');
}

/* ============================================
   Renderizado de lista
   ============================================ */

function renderLocationsList() {
  const container = document.getElementById('locations-list');
  if (locations.length === 0) {
    container.innerHTML = `
      <div class="list-empty">
        <p>${t("Haz clic en el mapa para añadir la primera localización.")}</p>
      </div>
    `;
    clearMapLayers(adminMap);
    listMarkers = [];
    return;
  }

  const sorted = sortLocations(locations);
  container.innerHTML = '';
  sorted.forEach((loc, index) => {
    const item = document.createElement('div');
    item.className = 'location-item';
    item.setAttribute('draggable', 'true');
    item.dataset.id = loc.id;
    item.innerHTML = `
      <div class="location-number">${index + 1}</div>
      ${loc.foto ? `<img class="location-thumb" src="${loc.foto}" alt="" draggable="false">` : ''}
      <div class="location-content">
        <div class="location-pista" title="${escapeHtml(loc.pista)}">${escapeHtml(loc.pista || t("Pista con foto"))}</div>
        <div class="location-meta">${loc.password ? `<span>${icon('lock')} ${t("Contraseña")}</span>${hasCoords(loc) ? '' : `<span>${t("Sin ubicación")}</span>`}` : `<span>${t("Radio")} ${loc.radio_metros} m</span>`}</div>
      </div>
      <div class="location-actions">
        <button class="btn btn-ghost" title="${t("Vista previa")}" aria-label="${t("Vista previa")}" onclick="previewLocation('${loc.id}')">${icon('eye')}</button>
        <button class="btn btn-ghost" title="${t("Editar")}" aria-label="${t("Editar")}" onclick="editLocation('${loc.id}')">${icon('edit')}</button>
        <button class="btn btn-ghost" title="${t("Eliminar")}" aria-label="${t("Eliminar")}" onclick="deleteLocation('${loc.id}')">${icon('trash')}</button>
      </div>
    `;

    // Drag & Drop events
    item.addEventListener('dragstart', handleDragStart);
    item.addEventListener('dragover', handleDragOver);
    item.addEventListener('drop', handleDrop);
    item.addEventListener('dragend', handleDragEnd);

    container.appendChild(item);
  });

  // Actualizar marcadores en el mapa
  refreshMapMarkers();
}

/* ============================================
   Drag & Drop
   ============================================ */

let dragSrcEl = null;

function handleDragStart(e) {
  dragSrcEl = this;
  this.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', this.dataset.id);
}

function handleDragOver(e) {
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  return false;
}

function handleDrop(e) {
  e.stopPropagation();
  e.preventDefault();

  if (dragSrcEl !== this) {
    const draggedId = dragSrcEl.dataset.id;
    const targetId = this.dataset.id;

    const draggedIdx = locations.findIndex((l) => l.id === draggedId);
    const targetIdx = locations.findIndex((l) => l.id === targetId);

    if (draggedIdx !== -1 && targetIdx !== -1) {
      const [removed] = locations.splice(draggedIdx, 1);
      locations.splice(targetIdx, 0, removed);
      locations.forEach((l, i) => (l.orden = i + 1));
      renderLocationsList();
      updateStats();
    }
  }
  return false;
}

function handleDragEnd() {
  this.classList.remove('dragging');
  document.querySelectorAll('.location-item').forEach((item) => item.classList.remove('dragging'));
}

/* ============================================
   Marcadores en mapa
   ============================================ */

function refreshMapMarkers() {
  if (!adminMap) return;
  clearMapLayers(adminMap);
  listMarkers = [];

  const sorted = sortLocations(locations);
  sorted.forEach((loc, index) => {
    if (!hasCoords(loc)) return;
    const marker = addMarker(adminMap, loc.lat, loc.lng, {
      popup: `<b>#${index + 1}</b><br>${escapeHtml(loc.pista)}${loc.foto ? `<img class="popup-thumb" src="${loc.foto}" alt="${t("Foto de la pista")}">` : ''}`,
    });

    if (!loc.password) {
      addCircle(adminMap, loc.lat, loc.lng, loc.radio_metros, {
        color: '#0c7f92',
        fillColor: '#0c7f92',
        fillOpacity: 0.08,
        weight: 1,
      });
    }

    listMarkers.push(marker);
  });

  if (listMarkers.length > 1) {
    fitBounds(adminMap, listMarkers);
  } else if (listMarkers.length === 1) {
    const { lat, lng } = listMarkers[0].getLatLng();
    centerMap(adminMap, lat, lng, 16);
  }
}

/* ============================================
   Estadísticas
   ============================================ */

function updateStats() {
  notifyLocationsChanged();
}

/* ============================================
   Importar
   ============================================ */

/** Abre un .jincana para seguir editándolo; sustituye a lo que haya en pantalla. */
async function importJincana(input) {
  const file = input.files[0];
  input.value = ''; // permite volver a elegir el mismo archivo
  if (!file) return;

  let data;
  try {
    data = JSON.parse(await readFileAsText(file));
  } catch (err) {
    console.error(err);
    showToast(t("No se pudo leer el archivo. Asegúrate de que sea un .jincana válido."), 'error');
    return;
  }
  const validation = validateJincanaData(data);
  if (!validation.valid) {
    showToast(validation.error, 'error');
    return;
  }

  if (locations.length) {
    const confirmed = await showConfirmModal(
      t("¿Sustituir las localizaciones actuales?"),
      t("Se perderá lo que no hayas exportado."),
      t("Sustituir"),
      t("Cancelar")
    );
    if (!confirmed) return;
  }

  // Solo se copian los campos conocidos: el archivo puede venir de otra persona
  const ids = new Set();
  locations = sortLocations(data.localizaciones).map((l, i) => {
    const reusable = typeof l.id === 'string' && /^[\w-]+$/.test(l.id) && !ids.has(l.id);
    const id = reusable ? l.id : generateId();
    ids.add(id);
    return {
      id,
      pista: l.pista || '',
      foto: l.foto || undefined,
      password: l.password || undefined,
      lat: l.lat,
      lng: l.lng,
      radio_metros: Number(l.radio_metros) || 20,
      orden: i + 1,
    };
  });
  jincanaName = String(data.nombre);

  cancelEdit();
  renderLocationsList();
  updateStats();
  showToast(t("Jincana \"{0}\" abierta.", jincanaName), 'success');
}

/* ============================================
   Exportar y borrar
   ============================================ */

function exportJincana() {
  if (locations.length === 0) {
    showToast(t("Añade al menos una localización antes de exportar."), 'warning');
    return;
  }

  const data = {
    // 1.1 añade el campo "foto"; sin fotos el archivo sigue siendo 1.0
    // 1.2: pistas de contraseña sin ubicación
    version: locations.some((l) => !hasCoords(l)) ? '1.2' : locations.some((l) => l.foto) ? '1.1' : '1.0',
    nombre: jincanaName,
    localizaciones: sortLocations(locations).map((l) => {
      const exported = {
        id: l.id,
        pista: l.pista,
        lat: l.lat,
        lng: l.lng,
        radio_metros: l.radio_metros,
        orden: l.orden,
      };
      if (l.foto) {
        exported.foto = l.foto;
      }
      if (l.password) {
        exported.password = l.password;
      }
      return exported;
    }),
  };

  const filename = `jincana_${new Date().toISOString().slice(0, 10)}`;
  downloadAsJincanaFile(data, filename);
  showToast(t("Archivo .jincana descargado."), 'success');
}

function clearAll() {
  if (locations.length === 0) return;
  showConfirmModal(t("¿Borrar todo?"), t("Se eliminarán todas las localizaciones. Esta acción no se puede deshacer."), t("Borrar todo"), t("Cancelar")).then((confirmed) => {
    if (!confirmed) return;
    locations = [];
    jincanaName = DEFAULT_NAME;
    cancelEdit();
    renderLocationsList();
    updateStats();
    showToast(t("Todas las localizaciones han sido eliminadas."), 'info');
  });
}

/* ============================================
   Puntos de enganche para los módulos del admin
   ============================================ */

/** Localización que se está rellenando en el formulario, aún sin guardar. */
function getDraftLocation() {
  return {
    id: editingId,
    pista: document.getElementById('loc-pista').value.trim(),
    password: (isPasswordType() && document.getElementById('loc-password').value.trim()) || undefined,
    foto: getDraftPhoto() || undefined,
    ...getFormCoords(),
  };
}

function notifyDraftChanged() {
  document.dispatchEvent(new CustomEvent('jincana:draft-changed'));
}

/** `locations` va ordenado; se emite después de repintar los marcadores. */
function notifyLocationsChanged() {
  document.dispatchEvent(new CustomEvent('jincana:locations-changed', {
    detail: { locations: sortLocations(locations), map: adminMap },
  }));
}