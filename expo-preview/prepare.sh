#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
dest=${1:?Provide a new project directory}
if [[ -e "$dest" ]]; then echo "Choose a new directory" >&2; exit 1; fi
npx --yes create-expo-app@latest "$dest" --template blank-typescript
cp "$here/App.tsx" "$here/navigation.ts" "$dest/"
mkdir -p "$dest/modules"
cp -R "$here/modules/hader-share" "$dest/modules/"
cd "$dest"
./node_modules/.bin/expo install react-native-webview react-native-safe-area-context expo-modules-core
./node_modules/.bin/tsc --noEmit --strict --noUncheckedIndexedAccess
