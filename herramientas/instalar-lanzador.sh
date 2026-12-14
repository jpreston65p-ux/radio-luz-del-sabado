#!/usr/bin/env bash
# Instala en este PC el lanzador "Transmitir radio" (menú de aplicaciones).
# Copia la página y las herramientas a ~/.local/share/radio-luz-del-sabado
# Vuelve a ejecutarlo cuando cambies la página para actualizar la copia local.
set -euo pipefail

ORIGEN="$(cd "$(dirname "$0")/.." && pwd)"
DESTINO="$HOME/.local/share/radio-luz-del-sabado"

mkdir -p "$DESTINO"
rm -rf "$DESTINO/www" "$DESTINO/herramientas"
cp -r "$ORIGEN/www" "$ORIGEN/herramientas" "$DESTINO/"
chmod +x "$DESTINO/herramientas/"*.py

mkdir -p "$HOME/.local/share/applications"
cat > "$HOME/.local/share/applications/transmitir-radio.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Transmitir radio
Comment=Abre Mixxx y pone la radio al aire automáticamente
Exec=/usr/bin/python3 "$DESTINO/herramientas/transmitir.py" --abrir-pagina
Icon=$DESTINO/www/icons/icon-512.png
Terminal=false
Categories=AudioVideo;Audio;
EOF

update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true
echo "Instalado. Búscalo en el menú como «Transmitir radio»."
