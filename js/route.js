/**
 * route.js
 * Previsualización del recorrido completo en el modo creación.
 *
 * Servicios (sin clave; solo se les envían coordenadas y, en transporte público, la hora):
 *  - routing.openstreetmap.de (FOSSGIS, OSRM): andando, bici y coche.
 *    Máximo 1 petición/s, sin uso intensivo, atribución a OpenStreetMap.
 *  - valhalla1.openstreetmap.de (FOSSGIS): segunda opinión andando cuando la ruta sale rara.
 *  - api.transitous.org (MOTIS): transporte público. Solo proyectos no comerciales
 *    y de código abierto, con enlace visible a https://transitous.org/sources/.
 */

(() => {
  const MODES = {
    foot: { label: t("Andando"), speed: 4.8, google: 'walking' },
    bike: { label: t("Bici"), speed: 15, google: 'bicycling' },
    car: { label: t("Coche"), speed: 30, google: 'driving' },
    transit: { label: t("Transporte público"), speed: 15, google: 'transit' },
  };
  const OSRM_MODES = ['foot', 'bike', 'car'];
  const DETOUR = 1.3; // las calles alargan la línea recta, aprox.
  const DEBOUNCE_MS = 600;
  const MIN_INTERVAL_MS = 1100;
  const TIMEOUT_MS = 15000;
  const MAX_POINTS_PER_REQUEST = 25;
  const SNAP_WARNING_M = 40;
  const COLORS = { route: '#0c7f92', draft: '#cd3f22', estimate: '#6c757d' };

  const cache = new Map(); // clave de tramo -> resultado del servicio
  const failed = new Set(); // claves de tramo que el servicio no pudo resolver
  const queues = {}; // cola por servidor, para no pasar de 1 petición/s

  let saved = [];
  let map = null;
  let layer = null;
  let mode = 'foot';
  let signature = '';
  let controller = null;
  let timer = null;
  let departure = nextDeparture();
  let ui = null;
  let selectedLeg = null;

  // Punto 0: salida del creador para medir distancias. No se exporta ni se juega.
  const START_MOVE_M = 50; // el GPS oscila: no recalcular por menos
  let startMode = 'auto'; // 'auto' (mi ubicación) | 'manual' (elegido en el mapa) | 'none'
  let myPosition = null;
  let manualStart = null;
  let picking = false;

  const startPoint = () => ({ auto: myPosition, manual: manualStart, none: null })[startMode];

  /* ============================================
     Puntos y tramos
     ============================================ */

  const coordKey = (p) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

  /** El recorrido completo: punto 0 (si lo hay), guardadas y la que se está colocando. */
  function getPoints() {
    const points = getCluePoints();
    const start = startPoint();
    if (start && points.length) points.unshift({ ...start, label: '0', start: true, draft: false });
    return points;
  }

  function getCluePoints() {
    let points = saved.map((l, i) => ({ id: l.id, lat: l.lat, lng: l.lng, label: String(i + 1), draft: false }));
    const draft = typeof getDraftLocation === 'function' ? getDraftLocation() : null;
    const placed = !!draft && hasCoords(draft);
    // Si al editar se le quita la ubicación, sale ya del recorrido
    if (draft?.id && !placed) points = points.filter((p) => p.id !== draft.id);
    points = points.filter(hasCoords);
    if (!placed) return points;

    const existing = points.find((p) => p.id === draft.id);
    if (!existing) {
      points.push({ lat: draft.lat, lng: draft.lng, label: t("nuevo"), draft: true });
    } else if (coordKey(existing) !== coordKey(draft)) {
      Object.assign(existing, { lat: draft.lat, lng: draft.lng, draft: true });
    }
    return points;
  }

  function nextDeparture() {
    const step = 5 * 60 * 1000;
    return Math.ceil(Date.now() / step) * step;
  }

  const osrmKey = (m, a, b) => `${m}:${coordKey(a)}>${coordKey(b)}`;
  const transitKey = (a, b, time) => `transit:${coordKey(a)}>${coordKey(b)}@${time}`;

  function estimate(m, a, b) {
    const distance = haversineDistance(a.lat, a.lng, b.lat, b.lng) * DETOUR;
    return {
      distance,
      duration: distance / (MODES[m].speed / 3.6),
      coords: [[a.lat, a.lng], [b.lat, b.lng]],
    };
  }

  /** Estado actual de cada tramo: 'ok', 'estimate' (servicio caído) o 'pending'. */
  function getLegs(m, points) {
    const legs = [];
    let time = departure;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      // En transporte público cada tramo sale cuando se llega del anterior
      const key = m === 'transit' ? (time === null ? null : transitKey(a, b, time)) : osrmKey(m, a, b);
      const base = { a, b, draft: a.draft || b.draft };
      let leg;
      if (cache.has(key)) leg = { ...base, ...cache.get(key), status: 'ok' };
      else if (failed.has(key)) leg = { ...base, ...estimate(m, a, b), status: 'estimate' };
      else leg = { ...base, coords: [[a.lat, a.lng], [b.lat, b.lng]], status: 'pending' };
      legs.push(leg);
      if (m === 'transit') time = leg.status === 'pending' ? null : time + Math.round(leg.duration) * 1000;
    }
    return legs;
  }

  function totals(legs) {
    if (!legs.length || legs.some((l) => l.status === 'pending')) return null;
    return {
      distance: legs.reduce((sum, l) => sum + l.distance, 0),
      duration: legs.reduce((sum, l) => sum + l.duration, 0),
      estimated: legs.filter((l) => l.status === 'estimate').length,
    };
  }

  /* ============================================
     Peticiones: cola, límite y cancelación
     ============================================ */

  function fetchJson(url, signal) {
    const host = new URL(url).host;
    const queue = queues[host] || (queues[host] = { tail: Promise.resolve(), last: 0 });

    const run = async () => {
      signal.throwIfAborted();
      const wait = queue.last + MIN_INTERVAL_MS - Date.now();
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
      signal.throwIfAborted();
      queue.last = Date.now();

      const request = new AbortController();
      const abort = () => request.abort();
      signal.addEventListener('abort', abort);
      const timeout = setTimeout(abort, TIMEOUT_MS);
      try {
        const response = await fetch(url, { signal: request.signal });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data) {
          const error = new Error(`HTTP ${response.status}`);
          error.code = data && data.code;
          throw error;
        }
        return data;
      } finally {
        clearTimeout(timeout);
        signal.removeEventListener('abort', abort);
      }
    };

    const result = queue.tail.then(run);
    queue.tail = result.catch(() => {});
    return result;
  }

  /** Rodeo exagerado o punto lejos de cualquier camino: suele faltar algo en el mapa. */
  function isSuspicious(a, b, route) {
    const straight = haversineDistance(a.lat, a.lng, b.lat, b.lng);
    const detour = route.distance > 2 * straight && route.distance - straight > 300;
    return detour || Math.max(...route.snap) > SNAP_WARNING_M;
  }

  /** El hueco hasta cada punto pesa mucho más: puede ser agua, un muro o un barranco. */
  const cost = (route) => route.distance + 10 * (route.snap[0] + route.snap[1]);

  /** Otro motor con los mismos datos enlaza de otra forma; nos quedamos con la mejor. */
  async function secondOpinion(a, b, signal) {
    const key = osrmKey('foot', a, b);
    const first = cache.get(key);
    if (!first || !isSuspicious(a, b, first)) return;
    const query = { locations: [a, b].map((p) => ({ lat: p.lat, lon: p.lng })), costing: 'pedestrian', units: 'kilometers' };
    try {
      const data = await fetchJson(`https://valhalla1.openstreetmap.de/route?json=${encodeURIComponent(JSON.stringify(query))}`, signal);
      const { summary, shape } = data.trip.legs[0];
      const coords = decodePolyline(shape);
      const other = {
        distance: summary.length * 1000,
        duration: summary.time,
        coords,
        snap: [
          haversineDistance(a.lat, a.lng, ...coords[0]),
          haversineDistance(b.lat, b.lng, ...coords[coords.length - 1]),
        ],
      };
      if (cost(other) < cost(first)) cache.set(key, other);
    } catch (error) {
      if (signal.aborted) throw error;
      console.warn('Sin segunda opinión para el tramo:', error);
    }
  }

  /** Pide de una vez una cadena de puntos consecutivos y guarda cada tramo. */
  async function fetchOsrm(m, chain, signal) {
    const coords = chain.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
    // El perfil lo decide el servidor (routed-foot/bike/car); "driving" es fijo en la URL
    const url = `https://routing.openstreetmap.de/routed-${m}/route/v1/driving/${coords}`
      + '?overview=false&steps=true&geometries=geojson&continue_straight=false';
    try {
      const data = await fetchJson(url, signal);
      if (data.code !== 'Ok') throw Object.assign(new Error(data.code), { code: data.code });
      data.routes[0].legs.forEach((leg, i) => {
        cache.set(osrmKey(m, chain[i], chain[i + 1]), {
          distance: leg.distance,
          duration: leg.duration,
          coords: leg.steps.flatMap((s) => s.geometry.coordinates.map(([lng, lat]) => [lat, lng])),
          snap: [data.waypoints[i].distance, data.waypoints[i + 1].distance],
        });
      });
      if (m === 'foot') {
        for (let i = 0; i < chain.length - 1; i++) await secondOpinion(chain[i], chain[i + 1], signal);
      }
    } catch (error) {
      if (signal.aborted) throw error;
      // Un solo punto inalcanzable no debe dejar sin ruta a todos los demás
      if ((error.code === 'NoRoute' || error.code === 'NoSegment') && chain.length > 2) {
        const half = Math.floor(chain.length / 2);
        await fetchOsrm(m, chain.slice(0, half + 1), signal);
        await fetchOsrm(m, chain.slice(half), signal);
        return;
      }
      console.warn('No se pudo calcular la ruta:', error);
      for (let i = 0; i < chain.length - 1; i++) failed.add(osrmKey(m, chain[i], chain[i + 1]));
    }
  }

  async function computeOsrm(m, points, signal) {
    let chain = [];
    const flush = async () => {
      if (chain.length > 1) await fetchOsrm(m, chain, signal);
      chain = [];
      render();
    };
    for (let i = 0; i < points.length - 1; i++) {
      if (cache.has(osrmKey(m, points[i], points[i + 1]))) {
        if (chain.length) await flush();
        continue;
      }
      if (!chain.length) chain.push(points[i]);
      chain.push(points[i + 1]);
      if (chain.length === MAX_POINTS_PER_REQUEST) await flush();
    }
    await flush();
  }

  async function computeTransit(points, signal) {
    let time = departure;
    let down = false;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const key = transitKey(a, b, time);
      if (!cache.has(key)) {
        try {
          if (down) throw new Error('Servicio no disponible');
          const url = 'https://api.transitous.org/api/v5/plan'
            + `?fromPlace=${coordKey(a)}&toPlace=${coordKey(b)}&time=${new Date(time).toISOString()}`;
          const data = await fetchJson(url, signal);
          const result = bestItinerary(data, time);
          if (result) cache.set(key, result);
          else failed.add(key);
        } catch (error) {
          if (signal.aborted) throw error;
          console.warn('No se pudo calcular el transporte público:', error);
          down = true; // no insistir con el resto de tramos
          failed.add(key);
        }
        render();
      }
      const result = cache.get(key) || estimate('transit', a, b);
      time += Math.round(result.duration) * 1000;
    }
    render();
  }

  /** La opción que antes llega, sea en transporte público o andando. */
  function bestItinerary(data, time) {
    const options = [...(data.direct || []), ...(data.itineraries || [])];
    if (!options.length) return null;
    const best = options.reduce((x, y) => (Date.parse(y.endTime) < Date.parse(x.endTime) ? y : x));
    let distance = 0;
    const coords = [];
    const steps = [];
    best.legs.forEach((leg) => {
      const path = leg.legGeometry ? decodePolyline(leg.legGeometry.points, leg.legGeometry.precision) : [];
      coords.push(...path);
      for (let i = 1; i < path.length; i++) distance += haversineDistance(...path[i - 1], ...path[i]);
      steps.push(leg.mode === 'WALK' ? t("A pie") : `${transitName(leg.mode)} ${leg.routeShortName || ''}`.trim());
    });
    return {
      distance,
      duration: Math.max(0, (Date.parse(best.endTime) - time) / 1000), // incluye la espera
      coords,
      steps: steps.join(' → '),
    };
  }

  function transitName(m) {
    if (m.includes('BUS') || m === 'COACH') return 'Bus';
    if (m === 'SUBWAY' || m === 'METRO') return 'Metro';
    if (m === 'TRAM') return t("Tranvía");
    if (m.includes('RAIL') || m === 'SUBURBAN') return t("Tren");
    if (m === 'FERRY') return t("Ferri");
    return t("Transporte");
  }

  function decodePolyline(text, precision = 6) {
    const factor = 10 ** precision;
    const points = [];
    let index = 0;
    const value = [0, 0];
    while (index < text.length) {
      for (let axis = 0; axis < 2; axis++) {
        let result = 0;
        let shift = 0;
        let byte;
        do {
          byte = text.charCodeAt(index++) - 63;
          result += (byte & 0x1f) * 2 ** shift;
          shift += 5;
        } while (byte >= 0x20);
        value[axis] += result % 2 ? -(result + 1) / 2 : result / 2;
      }
      points.push([value[0] / factor, value[1] / factor]);
    }
    return points;
  }

  /* ============================================
     Actualización
     ============================================ */

  /** Repinta al instante y, si el recorrido ha cambiado, lo recalcula tras una pausa. */
  function update(force = false) {
    const points = getPoints();
    const next = `${mode}|${points.map(coordKey).join(';')}`;
    if (next !== signature || force) {
      signature = next;
      selectedLeg = null;
      clearTimeout(timer);
      if (controller) controller.abort();
      controller = null;
      failed.clear();
      departure = nextDeparture();
      if (points.length > 1) timer = setTimeout(compute, DEBOUNCE_MS);
    }
    render();
  }

  async function compute() {
    const points = getPoints();
    controller = new AbortController();
    const { signal } = controller;
    const active = mode;
    try {
      if (active === 'transit') await computeTransit(points, signal);
      else await computeOsrm(active, points, signal);
      // El resto de medios, para enseñar su tiempo en las pestañas como en Google Maps.
      // El transporte público solo se pide al elegirlo (una petición por tramo).
      for (const other of OSRM_MODES) {
        if (other !== active) await computeOsrm(other, points, signal);
      }
    } catch (error) {
      if (!signal.aborted) console.error(error);
    }
  }

  /* ============================================
     Pintado
     ============================================ */

  function formatDuration(seconds) {
    if (seconds < 60) return '< 1 min';
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return `${minutes} min`;
    return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  }

  const link = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;

  function googleUrl(a, b) {
    return 'https://www.google.com/maps/dir/?api=1'
      + `&origin=${coordKey(a)}&destination=${coordKey(b)}&travelmode=${MODES[mode].google}`;
  }

  function buildPanel() {
    const panel = document.getElementById('route-panel');
    if (!panel) return null;
    panel.className = 'card route-card';
    panel.innerHTML = `
      <div class="card-title">${t("Recorrido")}</div>
      <div class="route-start" role="group" aria-label="${t("Punto 0, desde dónde sales")}">
        <span class="route-start-title">${t("Salida (punto 0)")}</span>
        <button type="button" class="route-start-option" data-start="auto">${t("Mi ubicación")}</button>
        <button type="button" class="route-start-option" data-start="manual">${t("Elegir en el mapa")}</button>
        <button type="button" class="route-start-option" data-start="none">${t("Sin salida")}</button>
        <p class="route-start-status" role="status"></p>
      </div>
      <div class="route-modes" role="group" aria-label="${t("Medio de transporte")}">
        ${Object.entries(MODES).map(([id, m]) => `
          <button type="button" class="route-mode" data-mode="${id}" title="${m.label}">
            <span class="route-mode-icon">${icon(id)}</span>
            <span class="route-mode-name">${m.label}</span>
            <span class="route-mode-time">–</span>
          </button>`).join('')}
      </div>
      <div class="route-summary" aria-live="polite"></div>
      <div class="route-notes"></div>
      <div class="route-actions">
        <button type="button" class="btn btn-ghost btn-sm" data-action="fit">${t("Ver recorrido completo")}</button>
        <button type="button" class="btn btn-outline btn-sm" data-action="retry">${t("Reintentar")}</button>
      </div>
      <ol class="route-legs"></ol>
      <div class="route-credits"></div>
    `;
    panel.addEventListener('click', onPanelClick);
    const q = (s) => panel.querySelector(s);
    return {
      panel,
      summary: q('.route-summary'),
      notes: q('.route-notes'),
      legs: q('.route-legs'),
      credits: q('.route-credits'),
      fit: q('[data-action="fit"]'),
      retry: q('[data-action="retry"]'),
      startStatus: q('.route-start-status'),
    };
  }

  function setPicking(value) {
    picking = value;
    if (map) map.getContainer().classList.toggle('picking-start', value);
  }

  function chooseStart(choice) {
    setPicking(choice === 'manual');
    if (choice === 'manual') {
      if (map) map.getContainer().scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else {
      startMode = choice;
      if (choice === 'auto' && !myPosition) locateAdmin(true);
    }
    update();
  }

  /** admin.js le ofrece cada clic del mapa: devuelve true si era para el punto 0. */
  window.captureStartPick = ({ lat, lng }) => {
    if (!picking) return false;
    manualStart = { lat, lng };
    startMode = 'manual';
    setPicking(false);
    update();
    return true;
  };

  function renderStart() {
    const shown = picking ? 'manual' : startMode;
    ui.panel.querySelectorAll('[data-start]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.start === shown));
    });
    let status = '';
    if (picking) status = t("Haz clic en el mapa para colocar la salida. Esc cancela.");
    else if (startMode === 'auto' && !myPosition) status = t("Aún no tengo tu ubicación.");
    ui.startStatus.textContent = status;
  }

  function onPanelClick(e) {
    const start = e.target.closest('[data-start]');
    if (start) {
      chooseStart(start.dataset.start);
      return;
    }
    const tab = e.target.closest('[data-mode]');
    if (tab) {
      mode = tab.dataset.mode;
      update();
      return;
    }
    const action = e.target.closest('[data-action]');
    if (action && action.dataset.action === 'retry') update(true);
    if (action && action.dataset.action === 'fit') {
      selectedLeg = null;
      render();
      fit(getLegs(mode, getPoints()).flatMap((l) => l.coords));
    }
    const row = e.target.closest('[data-leg]');
    if (row && !e.target.closest('a')) {
      selectedLeg = Number(row.dataset.leg);
      render();
      fit(getLegs(mode, getPoints())[selectedLeg].coords);
      document.getElementById('admin-map').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function fit(coords) {
    if (map && coords.length) map.fitBounds(L.latLngBounds(coords).pad(0.1));
  }

  function render() {
    if (!ui) return;
    const points = getPoints();
    const legs = getLegs(mode, points);
    const total = totals(legs);
    const hasDraft = points.some((p) => p.draft);

    ui.panel.querySelectorAll('[data-mode]').forEach((button) => {
      const id = button.dataset.mode;
      const t = totals(getLegs(id, points));
      button.setAttribute('aria-pressed', String(id === mode));
      button.querySelector('.route-mode-time').textContent =
        t ? `${t.estimated ? '≈ ' : ''}${formatDuration(t.duration)}` : '–';
    });

    renderStart();
    renderSummary(points, legs, total, hasDraft);
    renderLegs(legs);
    drawRoute(legs);
  }

  function renderSummary(points, legs, total, hasDraft) {
    const notes = [];
    if (!legs.length) {
      ui.summary.textContent = points.length
        ? t("Añade otra localización para ver el recorrido.")
        : t("Haz clic en el mapa para empezar el recorrido.");
    } else if (!total) {
      ui.summary.textContent = t("Calculando la ruta…");
    } else {
      const approx = total.estimated ? '≈ ' : '';
      ui.summary.innerHTML = `<strong>${approx}${formatDuration(total.duration)}</strong>
        <span>${approx}${formatDistance(total.distance)}</span>`;
    }

    if (total && total.estimated) {
      const what = total.estimated === legs.length ? t("No hay ruta disponible") : t("{0} de {1} tramos sin ruta", total.estimated, legs.length);
      notes.push(t("<p class=\"route-warning\">{0}: lo marcado con ≈ es una <strong>estimación</strong> (línea recta +30 % a {1} km/h), no una ruta real.</p>", what, MODES[mode].speed));
    }
    if (total && legs.length > 1 && legs[0].a.start) {
      const between = totals(legs.slice(1));
      notes.push(t("<p>Incluye el trayecto desde tu salida. Solo entre pistas: {0}, {1}.</p>", formatDuration(between.duration), formatDistance(between.distance)));
    }
    if (hasDraft && legs.length) notes.push(`<p class="route-draft-note">${t("Incluye el punto sin guardar (en naranja).")}</p>`);
    const far = legs.some((l) => l.snap && Math.max(...l.snap) > SNAP_WARNING_M);
    if (far) notes.push(t("<p>Algún punto queda a más de {0} m de una vía transitable; ese trecho (línea fina) no se suma.</p>", SNAP_WARNING_M));
    if (legs.length) {
      if (mode === 'transit') {
        const when = new Date(departure).toLocaleString(pageLanguage, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
        notes.push(t("<p>Saliendo ahora ({0}), con esperas incluidas.</p>", when));
      } else {
        notes.push(t("<p>Solo desplazamiento, sin contar el tiempo en cada localización{0}.</p>", mode === "car" ? t(" ni el tráfico") : ""));
      }
    }
    ui.notes.innerHTML = notes.join('');
    ui.fit.classList.toggle('hidden', !legs.length);
    ui.retry.classList.toggle('hidden', !(total && total.estimated));

    const osm = link('https://www.openstreetmap.org/copyright', '© OpenStreetMap');
    ui.credits.innerHTML = mode === 'transit'
      ? t("Datos: {0} y {1}.", osm, link("https://transitous.org/sources/", t("fuentes de Transitous")))
      : `${t("Rutas")}: ${link('https://routing.openstreetmap.de/about.html', t("routing.openstreetmap.de y Valhalla (FOSSGIS)"))},
         ${t("datos")} ${osm}. ${link('https://www.openstreetmap.org/fixthemap', t("Corregir el mapa"))}.`;
  }

  function renderLegs(legs) {
    ui.legs.innerHTML = legs.map((leg, i) => {
      const approx = leg.status === 'estimate' ? '≈ ' : '';
      const value = leg.status === 'pending'
        ? '…'
        : `<span>${approx}${formatDuration(leg.duration)}</span><span>${approx}${formatDistance(leg.distance)}</span>`;
      const classes = ['route-leg', leg.draft ? 'draft' : '', leg.status, i === selectedLeg ? 'selected' : ''].join(' ');
      const doubtful = mode !== 'transit' && leg.status === 'ok' && isSuspicious(leg.a, leg.b, leg);
      const detail = leg.status === 'estimate'
        ? t("Estimación")
        : doubtful ? t("Ruta dudosa: puede faltar un camino en el mapa. Compárala en Google Maps.") : leg.steps;
      return `<li class="${classes}" data-leg="${i}">
        <button type="button" class="route-leg-main">
          <span class="route-leg-name">${leg.a.label} → ${leg.b.label}</span>
          <span class="route-leg-value">${value}</span>
          ${detail ? `<span class="route-leg-detail">${escapeHtml(detail)}</span>` : ''}
        </button>
        ${link(googleUrl(leg.a, leg.b), 'Google Maps ↗')}
      </li>`;
    }).join('');
  }

  function drawRoute(legs) {
    if (!map) return;
    if (layer) map.removeLayer(layer);
    layer = L.layerGroup().addTo(map);
    const line = (coords, options) => L.polyline(coords, { interactive: false, ...options }).addTo(layer);

    const start = startPoint();
    if (start) {
      const flag = L.divIcon({ className: 'start-point', html: '0', iconSize: [24, 24], iconAnchor: [12, 12] });
      L.marker([start.lat, start.lng], { icon: flag, interactive: false }).addTo(layer);
    }

    legs.forEach((leg, i) => {
      const real = leg.status === 'ok';
      const color = leg.draft ? COLORS.draft : real ? COLORS.route : COLORS.estimate;
      const dim = selectedLeg !== null && i !== selectedLeg;
      if (real) line(leg.coords, { color: '#fff', weight: 9, opacity: dim ? 0.3 : 0.9 });
      line(leg.coords, {
        color,
        weight: real ? 5 : 3,
        opacity: dim ? 0.35 : 0.95,
        dashArray: !real ? '2, 8' : leg.draft ? '10, 9' : null,
      });
      // Trecho entre el punto y la vía más cercana
      if (real && leg.snap && leg.coords.length) {
        [[leg.a, leg.coords[0], leg.snap[0]], [leg.b, leg.coords[leg.coords.length - 1], leg.snap[1]]]
          .filter(([, , distance]) => distance > SNAP_WARNING_M)
          .forEach(([point, end]) => line([[point.lat, point.lng], end], { color, weight: 2, dashArray: '2, 6' }));
      }
    });
  }

  /* ============================================
     Enganche con el admin
     ============================================ */

  document.addEventListener('DOMContentLoaded', () => {
    ui = buildPanel();
    render();
  });

  document.addEventListener('jincana:locations-changed', (e) => {
    saved = e.detail.locations;
    map = e.detail.map;
    update();
  });

  document.addEventListener('jincana:position-changed', (e) => {
    const next = e.detail;
    if (myPosition && haversineDistance(myPosition.lat, myPosition.lng, next.lat, next.lng) < START_MOVE_M) return;
    myPosition = { lat: next.lat, lng: next.lng };
    if (startMode === 'auto') update();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !picking) return;
    setPicking(false);
    render();
  });

  document.addEventListener('jincana:draft-changed', () => {
    if (!map && typeof adminMap !== 'undefined') map = adminMap;
    update();
  });
})();
