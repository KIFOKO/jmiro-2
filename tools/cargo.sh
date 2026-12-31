#!/usr/bin/env bash
set -eu
if ! command -v cargo >/dev/null; then
  source "$HOME/.cargo/env"
fi
# Optional user-local Fedora development files on hosts without system headers.
sdk="${XDG_DATA_HOME:-$HOME/.local/share}/jmiro-2-sdk"
if [[ -d "$sdk/lib64/pkgconfig" ]]; then
  export PKG_CONFIG_PATH="$sdk/lib64/pkgconfig:$sdk/share/pkgconfig${PKG_CONFIG_PATH:+:$PKG_CONFIG_PATH}"
  export LIBRARY_PATH="$sdk/lib64${LIBRARY_PATH:+:$LIBRARY_PATH}"
fi
cd src-tauri
exec cargo "$@"
