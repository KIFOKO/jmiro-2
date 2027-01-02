#!/usr/bin/env bash
set -eu
dest="$HOME/.local/opt/jmiro-2-tauri"
share="${XDG_DATA_HOME:-$HOME/.local/share}"
icons="$share/icons/hicolor/512x512/apps"
mkdir -p "$dest" "$share/applications" "$icons" "$HOME/.local/bin"
mkdir -p "$dest/mcp"
install -m 644 server/agent.mjs server/mcp.mjs "$dest/mcp/"
install -m 755 src-tauri/target/release/jmiro-2 "$dest/jmiro-2.new"
mv -f "$dest/jmiro-2.new" "$dest/jmiro-2"
install -m 644 public/app-icon.png "$icons/jmiro-2.png"
ln -sfn "$dest/jmiro-2" "$HOME/.local/bin/jmiro-2"
cat > "$share/applications/jmiro-2.desktop" <<END
[Desktop Entry]
Type=Application
Name=Jmiro 2
Comment=Локальная интерактивная доска
Exec="$dest/jmiro-2"
Icon=jmiro-2
Terminal=false
StartupWMClass=jmiro-2
Categories=Graphics;
END
echo "Установлено в $dest"
