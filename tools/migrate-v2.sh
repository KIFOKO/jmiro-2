#!/usr/bin/env bash
# Run before the first normal Tauri launch. The legacy profile is never opened in place.
set -euo pipefail
umask 077
old="${XDG_CONFIG_HOME:-$HOME/.config}/jmiro-2"
share="${XDG_DATA_HOME:-$HOME/.local/share}"
legacy="$HOME/.local/opt/jmiro-2"
target="$share/io.github.kifoko.jmiro2/boards"
if [[ -e "$target" ]]; then
  echo "Каталог $target уже существует. Перенос отменён." >&2
  exit 1
fi
if [[ -e "$old/SingletonLock" || -L "$old/SingletonLock" ]]; then
  echo "Закройте Jmiro 2 v0.2 перед переносом." >&2
  exit 1
fi
test -d "$old/IndexedDB"
test -x "$legacy/jmiro-2"
mkdir -p "$share/jmiro-backups"
backup=$(mktemp -d "$share/jmiro-backups/v0.2.0-XXXXXXXX")
echo "Копия профиля и экспорт в $backup"
cp -a --reflink=auto "$old" "$backup/profile"
tmp=$(mktemp -d "$backup/tmp.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
cp -a --reflink=auto "$backup/profile" "$tmp/profile"
# Reuse only the old runtime, leaving its original application intact.
mkdir "$tmp/runtime"
tar -C "$legacy" --exclude=./resources/app -cf - . | tar -C "$tmp/runtime" -xf -
"$tmp/runtime/jmiro-2" tools/export-v2.cjs "$tmp/profile" "$backup/export-v1"
src-tauri/target/release/jmiro-2 --import "$backup/export-v1"
diff -qr "$backup/export-v1" "$target"
