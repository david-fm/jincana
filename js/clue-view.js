/**
 * clue-view.js
 * Tarjeta de pista compartida: la usan el juego y la vista previa del admin,
 * de modo que lo que ve el creador es exactamente lo que verá el jugador.
 */

/**
 * Pinta la pista de una localización dentro de `card` (un elemento .clue-card).
 * Si tiene contraseña, el texto y la foto son el acertijo y debajo se responde.
 * options.solved    -> ya se acertó (solo lo usa la vista previa)
 * options.onSolved  -> se llama cuando se introduce la contraseña correcta
 */
function renderClueCard(card, loc, options = {}) {
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  };

  card.replaceChildren();

  if (loc.foto) {
    const img = el('img', 'clue-photo');
    img.src = loc.foto;
    img.alt = t("Foto de la pista");
    card.append(img);
  }
  if (loc.pista) card.append(el('div', 'clue-text', loc.pista));

  if (!loc.password) return;
  if (options.solved) {
    card.append(el('div', 'clue-password-solved', t("Correcto. El jugador pasa a la siguiente pista.")));
    return;
  }

  const prompt = el('form', 'clue-password-prompt');
  const row = el('div', 'clue-password-input-row');
  const input = el('input', 'clue-password-input');
  input.type = 'text';
  input.placeholder = t("Contraseña");
  input.autocomplete = 'off';
  input.autocapitalize = 'off';
  input.spellcheck = false;
  input.setAttribute('aria-label', t("Contraseña"));
  const button = el('button', 'btn btn-sm btn-clue-unlock', t("Comprobar"));
  button.type = 'submit';
  const error = el('div', 'clue-password-error hidden', t("Contraseña incorrecta"));
  error.setAttribute('role', 'alert');

  prompt.addEventListener('submit', (e) => {
    e.preventDefault();
    if (passwordMatches(input.value, loc.password)) {
      if (options.onSolved) options.onSolved();
    } else {
      error.classList.remove('hidden');
      input.select();
    }
  });

  row.append(input, button);
  prompt.append(row, error);
  card.append(prompt);
}
