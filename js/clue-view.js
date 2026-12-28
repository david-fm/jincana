/**
 * clue-view.js
 * Tarjeta de pista compartida: la usan el juego y la vista previa del admin,
 * de modo que lo que ve el creador es exactamente lo que verá el jugador.
 */

/**
 * Pinta la pista de una localización dentro de `card` (un elemento .clue-card).
 * options.unlocked  -> la contraseña ya se introdujo
 * options.onUnlock  -> se llama cuando se introduce la contraseña correcta
 */
function renderClueCard(card, loc, options = {}) {
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  };

  card.replaceChildren(el('div', 'clue-label', 'Pista actual'));

  if (loc.password && !options.unlocked) {
    const prompt = el('form', 'clue-password-prompt');
    const row = el('div', 'clue-password-input-row');
    const input = el('input', 'clue-password-input');
    input.type = 'password';
    input.placeholder = 'Introduce la contraseña';
    input.setAttribute('aria-label', 'Contraseña de la pista');
    const button = el('button', 'btn btn-sm btn-clue-unlock', 'Desbloquear');
    button.type = 'submit';
    const error = el('div', 'clue-password-error hidden', 'Contraseña incorrecta');

    prompt.addEventListener('submit', (e) => {
      e.preventDefault();
      if (input.value === loc.password) {
        if (options.onUnlock) options.onUnlock();
      } else {
        error.classList.remove('hidden');
        input.value = '';
        input.focus();
      }
    });

    const lockIcon = el('div', 'clue-lock-icon');
    lockIcon.innerHTML = icon('lock');

    row.append(input, button);
    prompt.append(
      lockIcon,
      el('div', 'clue-password-label', 'Esta pista está protegida'),
      row,
      error
    );
    card.append(prompt);
    return;
  }

  if (loc.foto) {
    const img = el('img', 'clue-photo');
    img.src = loc.foto;
    img.alt = 'Foto de la pista';
    card.append(img);
  }
  if (loc.pista) card.append(el('div', 'clue-text', loc.pista));
}
