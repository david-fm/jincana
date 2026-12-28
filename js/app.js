/**
 * app.js
 * Lógica compartida entre vistas
 */

/**
 * Muestra un modal de confirmación.
 * Retorna una Promise que se resuelve con true/false.
 */
function showConfirmModal(title, text, confirmText = t("Confirmar"), cancelText = t("Cancelar")) {
  return new Promise((resolve) => {
    const overlay = document.getElementById('modal-overlay');
    const modalTitle = document.getElementById('modal-title');
    const modalText = document.getElementById('modal-text');
    const btnConfirm = document.getElementById('modal-btn-confirm');
    const btnCancel = document.getElementById('modal-btn-cancel');

    modalTitle.textContent = title;
    modalText.textContent = text;
    btnConfirm.textContent = confirmText;
    btnCancel.textContent = cancelText;

    overlay.classList.add('active');

    const cleanup = () => {
      overlay.classList.remove('active');
      btnConfirm.onclick = null;
      btnCancel.onclick = null;
    };

    btnConfirm.onclick = () => {
      cleanup();
      resolve(true);
    };

    btnCancel.onclick = () => {
      cleanup();
      resolve(false);
    };

    overlay.onclick = (e) => {
      if (e.target === overlay) {
        cleanup();
        resolve(false);
      }
    };
  });
}

/**
 * Muestra una notificación toast temporal.
 */
function showToast(message, type = 'info') {
  let stack = document.querySelector('.toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.className = 'toast-stack';
    stack.setAttribute('role', 'status');
    document.body.appendChild(stack);
  }
  const toast = document.createElement('div');
  toast.className = `alert alert-${type}`;
  toast.textContent = message;
  stack.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}
