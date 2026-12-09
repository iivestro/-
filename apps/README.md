# HADER mobile workspace

Two Expo/React Native applications share Strict TypeScript modules. Install the locked dependencies from apps with `npm ci --ignore-scripts`. Run `npm run typecheck`, `npm run test:contracts` and start either workspace with `npm run start --workspace hader-patient` or `npm run start --workspace hader-pro`.

## Free local design preview

Run each app from its workspace with the compatible Expo Go client and no backend environment configured. The explicitly development-only synthetic previews do not create real accounts, send messages, upload files or enable remote push. This is not a signed build or actual backend test. Native device compatibility must be verified with the installed Expo SDK. No tunnel or public staging endpoint is created by this repository.

## Build profiles

Each app has its own eas.json. Run EAS commands from that app's directory, only after confirming its Expo project, signing credentials, applicable plan/quota and staging HTTPS address. No build is submitted automatically.

| Profile | Distribution | Android | iOS |
|---|---|---|---|
| qa | Internal, synthetic staging only | APK | Ad hoc device build |
| qa-simulator | Internal staging | APK inherited | Simulator only (not installable on iPhone) |
| production | Store, verified independent HTTPS backend | AAB | Store build |

The qa profile sets HADER_QA_BUILD=1, while production explicitly sets HADER_PRODUCTION_BUILD=1. QA and production have distinct bundle/package IDs and URL schemes, and must never share a backend. Set EXPO_PUBLIC_HADER_STAGE_ORIGIN in the Expo preview environment and HADER_PRODUCTION_ORIGIN in the production environment. A missing or invalid origin stops configured builds. Do not use GitHub Pages, Cloudflare static preview or the old Supabase website as a Django origin.

Use the correct linked Expo project per app (EXPO_PUBLIC_HADER_PATIENT_EAS_PROJECT_ID or EXPO_PUBLIC_HADER_PRO_EAS_PROJECT_ID, alternatively linked extra.eas.projectId). The identifier must be a UUID and agree with the native project's identity. Remote push remains disabled without a valid project, native runtime and matching backend. For Android set the app-specific HADER_PATIENT_GOOGLE_SERVICES_FILE or HADER_PRO_GOOGLE_SERVICES_FILE to the matching environment's Firebase configuration file path. Keep FCM service account credentials and APNs signing keys outside git; configure them through the authorized Expo/Apple/Google accounts.

Example commands (not executed by CI):

```sh
cd apps/hader-patient
eas build --platform android --profile qa
eas build --platform ios --profile qa
# Repeat from apps/hader-pro, using its own linked project and credentials.
```

iOS real-device ad hoc distribution requires appropriate Apple signing and registered device(s); a simulator is not a real iPhone. Android APK testing can be independent of Google Play publication. CI uses synthetic origins and only exports bundles; it does not create APKs, IPAs or store uploads. Expo Go does not prove remote push delivery.

## Release gates

Follow docs/mobile-device-acceptance.md. No claim of real-device or production readiness until the test evidence is recorded. Do not retire the legacy website or Supabase until verified cutover. No hosting, signing or build service purchase is authorized by these profiles.

Production builds require HADER_TLS_SPKI_PINS: two or more distinct current and backup leaf SHA-256 SPKI hashes in canonical base64, separated by commas. Use the actual deployment's public keys, never CI fixture pins. QA pins are optional. See docs/mobile-device-acceptance.md for native-security verification and remaining platform attestation gates.

## Required security backports

After a script-disabled install, run `npm run security:patch` before Expo or tests. Normal npm installs run this as a postinstall hook. The script checks the official lock integrity, exact source replacements, installed package identities and behavioral regressions. It rejects unknown versions or unexpected source. The picomatch globstar fix is upstream commit `838c9d791cbd0e7c92e858f71ae38f6597416c09`; the xml2js CDATA fix is proposed upstream PR 724 (not merged). Do not change package names or versions to make a scanner report zero; remove the backports only after reviewed official releases and complete regression tests. Node 22 is required. Signed EAS device builds still need independent verification.
