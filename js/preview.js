/**
 * preview.js
 * Vista previa de la pista en el admin, pintada con la misma tarjeta que el juego
 * (renderClueCard): en vivo bajo el formulario y en un diálogo para las guardadas.
 */

/** Monta una vista previa en `root` y devuelve la función que la actualiza. */
function createCluePreview(root) {
  root.innerHTML = `
    <div class="preview-header">
      <span class="form-label">Vista previa del jugador</span>
      <button type="button" class="btn btn-sm btn-outline preview-relock hidden">Volver a bloquear</button>
    </div>
    <p class="preview-empty">Escribe una pista o añade una foto para ver cómo quedará.</p>
    <div class="clue-card hidden"></div>
    <p class="preview-hint hidden" aria-live="polite"></p>
  `;
  const empty = root.querySelector('.preview-empty');
  const card = root.querySelector('.clue-card');
  const hint = root.querySelector('.preview-hint');
  const relock = root.querySelector('.preview-relock');

  let loc = {};
  let unlocked = false;
  let painted = null;

  function paint() {
    const hasContent = !!(loc.pista || loc.foto || loc.password);
    const locked = !!loc.password && !unlocked;

    empty.classList.toggle('hidden', hasContent);
    card.classList.toggle('hidden', !hasContent);
    relock.classList.toggle('hidden', !loc.password || !unlocked);
    hint.classList.toggle('hidden', !loc.password);
    hint.textContent = locked
      ? 'Así la verá al llegar a ella. Prueba la contraseña para ver la pista desbloqueada.'
      : 'Pista desbloqueada: es lo que verá tras acertar la contraseña.';

    // La tarjeta bloqueada solo depende de la contraseña. No repintarla si no
    // cambia evita borrar lo que se está tecleando en la prueba.
    const state = JSON.stringify(locked ? [loc.password] : [loc.pista, loc.foto, loc.password]);
    if (!hasContent || state === painted) return;
    painted = state;

    renderClueCard(card, loc, {
      unlocked,
      onUnlock: () => {
        unlocked = true;
        paint();
        relock.focus();
      },
    });
  }

  relock.addEventListener('click', () => {
    unlocked = false;
    paint();
    card.querySelector('.clue-password-input').focus();
  });

  return (next) => {
    // Otra localización u otra contraseña: hay que volver a probarla
    if (next.id !== loc.id || next.password !== loc.password) {
      unlocked = false;
      painted = null;
    }
    loc = next;
    paint();
  };
}

/** Abre en un diálogo la vista previa de una localización ya guardada. */
function previewLocation(id) {
  const index = sortLocations(locations).findIndex((l) => l.id === id);
  if (index === -1) return;

  const dialog = document.createElement('dialog');
  dialog.className = 'preview-dialog';
  dialog.setAttribute('aria-label', `Vista previa de la pista ${index + 1}`);
  dialog.innerHTML = `
    <div class="preview-dialog-body">
      <div class="card-title">Pista ${index + 1}</div>
      <div class="preview-dialog-content"></div>
      <button type="button" class="btn btn-ghost btn-block preview-close">Cerrar</button>
    </div>
  `;
  document.body.appendChild(dialog);
  createCluePreview(dialog.querySelector('.preview-dialog-content'))(sortLocations(locations)[index]);

  dialog.addEventListener('close', () => dialog.remove());
  // El cuerpo cubre todo el diálogo: un clic sobre el propio <dialog> es en el fondo
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
  dialog.querySelector('.preview-close').addEventListener('click', () => dialog.close());
  dialog.showModal();
}

document.addEventListener('DOMContentLoaded', () => {
  const update = createCluePreview(document.getElementById('clue-preview'));
  const refresh = () => update(getDraftLocation());

  // Solo estos dos campos: la contraseña de prueba de la tarjeta no debe repintar nada
  document.getElementById('loc-pista').addEventListener('input', refresh);
  document.getElementById('loc-password').addEventListener('input', refresh);
  document.addEventListener('jincana:draft-changed', refresh);
});
