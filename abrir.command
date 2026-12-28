#!/bin/zsh -l
# Doble clic para abrir Jincana: arranca un servidor local (Vite) y abre el navegador.
# Se necesita Node.js. Para pararlo, cierra la ventana de Terminal.
cd "$(dirname "$0")" || exit 1
exec npx --yes vite --open /admin.html
