/**
 * maps.js
 * Wrapper para Leaflet - inicialización y helpers de mapa
 */

let mapInstances = {};

/**
 * Inicializa un mapa Leaflet en el contenedor dado.
 * Retorna la instancia del mapa.
 */
function initMap(containerId, options = {}) {
  const container = document.getElementById(containerId);
  if (!container) {
    console.error(`Contenedor #${containerId} no encontrado`);
    return null;
  }

  // Evitar reinicialización
  if (mapInstances[containerId]) {
    mapInstances[containerId].remove();
  }

  const center = options.center || [40.4168, -3.7038]; // Madrid por defecto
  const zoom = options.zoom || 15;

  const map = L.map(containerId, { zoomControl: false }).setView(center, zoom);
  L.control.zoom({
    zoomInTitle: t('Acercar'),
    zoomOutTitle: t('Alejar'),
  }).addTo(map);

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  }).addTo(map);

  mapInstances[containerId] = map;
  return map;
}

/**
 * Añade un marcador al mapa con popup opcional.
 */
function addMarker(map, lat, lng, options = {}) {
  const marker = L.marker([lat, lng]).addTo(map);
  if (options.popup) {
    marker.bindPopup(options.popup);
  }
  if (options.openPopup) {
    marker.openPopup();
  }
  return marker;
}

/**
 * Añade un círculo al mapa (para mostrar el radio de llegada).
 */
function addCircle(map, lat, lng, radiusMeters, options = {}) {
  return L.circle([lat, lng], {
    radius: radiusMeters,
    color: options.color || '#0c7f92',
    fillColor: options.fillColor || '#0c7f92',
    fillOpacity: options.fillOpacity || 0.15,
    weight: options.weight || 2,
    dashArray: options.dashArray || '5, 10',
  }).addTo(map);
}

/**
 * Centra el mapa en una coordenada con animación.
 */
function centerMap(map, lat, lng, zoom = null) {
  if (!map || typeof lat !== 'number' || typeof lng !== 'number' || isNaN(lat) || isNaN(lng)) {
    console.warn('centerMap recibido coordenadas inválidas:', lat, lng);
    return;
  }
  const targetZoom = zoom !== null ? zoom : map.getZoom();
  map.flyTo([lat, lng], targetZoom, { duration: 1 });
}

/**
 * Elimina todas las capas de un mapa excepto el tile layer.
 */
function clearMapLayers(map) {
  map.eachLayer((layer) => {
    // La posición del usuario (keep) sobrevive a los repintados
    if (!(layer instanceof L.TileLayer) && !layer.options.keep) {
      map.removeLayer(layer);
    }
  });
}

/**
 * Ajusta el mapa para que quepan todos los marcadores dados.
 */
function fitBounds(map, markers) {
  if (markers.length === 0) return;
  const group = L.featureGroup(markers);
  map.fitBounds(group.getBounds().pad(0.1));
}

/**
 * Destruye una instancia de mapa.
 */
function destroyMap(containerId) {
  if (mapInstances[containerId]) {
    mapInstances[containerId].remove();
    delete mapInstances[containerId];
  }
}

/**
 * Pone (o mueve) el pin de la posición del usuario, con su margen de error.
 */
function setUserPosition(map, lat, lng, accuracy) {
  if (!map.userPin) {
    const pinIcon = L.divIcon({
      className: 'user-pin',
      html: '<svg viewBox="0 0 24 32" aria-hidden="true"><path d="M12 1C5.9 1 1 5.9 1 12c0 8 11 19 11 19s11-11 11-19C23 5.9 18.1 1 12 1z"/><circle cx="12" cy="12" r="4.5"/></svg>',
      iconSize: [30, 40],
      iconAnchor: [15, 39],
    });
    // No interactivo: un clic encima del pin sigue llegando al mapa
    map.userAccuracy = L.circle([lat, lng], { radius: 0, keep: true, interactive: false, className: 'user-accuracy' }).addTo(map);
    map.userPin = L.marker([lat, lng], { icon: pinIcon, keep: true, interactive: false, zIndexOffset: 1000 }).addTo(map);
  }
  map.userPin.setLatLng([lat, lng]);
  map.userAccuracy.setLatLng([lat, lng]).setRadius(accuracy || 0);
}

function removeUserPosition(map) {
  if (!map.userPin) return;
  map.userPin.remove();
  map.userAccuracy.remove();
  map.userPin = map.userAccuracy = null;
}

/** Botón «Mi ubicación» sobre el mapa. */
function addLocateButton(map, onClick) {
  const control = L.control({ position: 'topleft' });
  control.onAdd = () => {
    const box = L.DomUtil.create('div', 'leaflet-bar');
    const button = L.DomUtil.create('button', 'locate-button', box);
    button.type = 'button';
    button.title = t("Mi ubicación");
    button.setAttribute('aria-label', t("Mi ubicación"));
    button.innerHTML = icon('locate');
    L.DomEvent.disableClickPropagation(box);
    button.addEventListener('click', onClick);
    return box;
  };
  control.addTo(map);
}
