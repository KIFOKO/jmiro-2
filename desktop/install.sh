#!/usr/bin/env bash
set -eu
dest="$HOME/.local/opt/jmiro-2"
share="${XDG_DATA_HOME:-$HOME/.local/share}"
icons="$share/icons/hicolor/512x512/apps"
mkdir -p "$dest" "$share/applications" "$icons" "$HOME/.local/bin"
node -e 'require("electron")'
cp -a node_modules/electron/dist/. "$dest/"
mv -f "$dest/electron" "$dest/jmiro-2"
target="$dest/resources/app"
mkdir -p "$target/desktop"
cp -r dist package.json "$target/"
cp desktop/preload.cjs "$target/desktop/"
node -e 'require("esbuild").buildSync({entryPoints:["desktop/main.cjs"],platform:"node",bundle:true,external:["electron"],outfile:process.argv[1]})' "$target/desktop/main.cjs"
cp public/logo.png "$icons/jmiro-2.png"
ln -sf "$dest/jmiro-2" "$HOME/.local/bin/jmiro-2"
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
