#!/usr/bin/env bash
# Build the regular client even when pnpm test last built the automation variant.
set -euo pipefail
pnpm build:local
version=$(node -p "require('./package.json').version")
base="$PWD/.tmp/packages"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$base" "$work/SOURCES"
cp src-tauri/target/release/jmiro-2 public/app-icon.png "$work/SOURCES"
rpmbuild -bb --define "_topdir $work" --define "app_version $version" desktop/jmiro.spec
cp "$work"/RPMS/x86_64/*.rpm "$base/"
tar -C "$work/SOURCES" -czf "$base/Jmiro-$version-Linux-x64.tar.gz" jmiro-2 app-icon.png
