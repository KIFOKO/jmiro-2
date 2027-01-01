#!/usr/bin/env bash
# Run from the repository root after pnpm build. JDK 21, Android SDK 36.
set -euo pipefail
: "${ANDROID_HOME:?}" "${JMIRO_KEYSTORE:?}" "${JMIRO_STORE_PASS:?}"
tools="${BUILD_TOOLS:-$ANDROID_HOME/build-tools/36.0.0}"
jar="${ANDROID_JAR:-$ANDROID_HOME/platforms/android-36/android.jar}"
version=$(node -p "require('./package.json').version")
code=$(node -p "const [x,y,n]='$version'.split('.').map(Number);(x*10+y)*1000+n")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/res/drawable-nodpi" "$work/classes" .tmp
cp public/app-icon.png "$work/res/drawable-nodpi/icon.png"
"$tools/aapt2" compile --dir "$work/res" -o "$work/res.zip"
"$tools/aapt2" link -I "$jar" --manifest android/AndroidManifest.xml --min-sdk-version 30 --target-sdk-version 36 --version-name "$version" --version-code "$code" -A dist -o "$work/app.apk" "$work/res.zip"
javac --release 17 -cp "$jar" -d "$work/classes" android/MainActivity.java
"$tools/d8" --min-api 30 --lib "$jar" --output "$work" "$work"/classes/io/github/kifoko/jmiro2/*.class
(cd "$work"; zip -q app.apk classes.dex)
"$tools/zipalign" -f 4 "$work/app.apk" "$work/aligned.apk"
apk=".tmp/Jmiro-$version-Android.apk"
"$tools/apksigner" sign --ks "$JMIRO_KEYSTORE" --ks-pass env:JMIRO_STORE_PASS --out "$apk" "$work/aligned.apk"
"$tools/apksigner" verify --verbose "$apk"
