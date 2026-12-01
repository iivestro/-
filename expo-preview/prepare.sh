#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
dest=${1:?Provide a new project directory}
if [[ -e "$dest" ]]; then echo "Choose a new directory" >&2; exit 1; fi
npx --yes create-expo-app@latest "$dest" --template blank
cp "$here/App.js" "$here/navigation.cjs" "$here/PatientBookings.js" "$here/NativeBookingRequest.js" "$here/patient-api.cjs" "$dest/"
mkdir -p "$dest/modules"
cp -R "$here/modules/hader-share" "$dest/modules/"
cd "$dest"
npx expo install react-native-webview react-native-safe-area-context expo-modules-core
