# HADER mobile workspace — production only

Two Expo/React Native applications share Strict TypeScript modules. Expo remains the native build framework, not a requirement to install Expo Go. Local demo sign-in and QA distribution profiles are retired. No backend may be selected from a developer/staging environment variable. Automated tests and synthetic test fixtures remain in the source repository for regression checks and are not deployment environments.

Install with Node 22: `npm ci --ignore-scripts` followed by `npm run security:patch`, `npm run typecheck` and `npm run test:contracts` in apps.

## Store build

Provision the independent Django HTTPS backend using infra/production. Set HADER_PRODUCTION_ORIGIN to its verified HTTPS origin and HADER_TLS_SPKI_PINS to two or more distinct canonical base64 SHA-256 leaf SPKI hashes (current and backup). A production build without either setting fails. The two app manifests contain their owner-linked Expo project IDs; retain separate platform signing credentials per application. For Android release builds, supply the package-matching Firebase client configuration (`google-services.json`) through HADER_PATIENT_GOOGLE_SERVICES_FILE or HADER_PRO_GOOGLE_SERVICES_FILE. Configure FCM V1 service credentials in Expo for each application identifier; do not put service-account keys or signing credentials into the repository. Verify the built APK/AAB contains the Firebase resources and register/test push notifications on a physical device before release.

Run from each app directory: `eas build --platform android --profile production` and `eas build --platform ios --profile production`. Android uses AAB and iOS uses store distribution. No hosting, signing service purchase or store submission happens automatically. Verify signed builds and actual server connectivity before releasing. See docs/mobile-device-acceptance.md. Do not stop legacy production services before verified cutover.

## Signed device builds without public submission

Use the owner’s signing credentials and the same production security configuration. Configure the authorized HTTPS origin and its current and backup public-key pins before building; do not use CI fixtures, check private keys into Git, or use the live database for synthetic bookings. Test writes against an isolated HTTPS backend.

| App folder | Direct Android installation | iOS installation through TestFlight |
|---|---|---|
| `apps/hader-patient` | `eas build --platform android --profile android-apk-owner` | `eas build --platform ios --profile production-owner` |
| `apps/hader-pro` | `eas build --platform android --profile android-apk-owner` | `eas build --platform ios --profile production-owner` |

Run each command from its app folder. The APK profile inherits the production and owner-signing settings and changes only Android's output from AAB to APK. No Expo Go, development backend, or store submission is enabled by these commands. Review available build quota before starting any cloud build; do not opt in to a paid plan. For local builds use Expo’s supported Android toolchain or macOS/Xcode for iOS. Keep signing credentials off chat and GitHub. Submit to a controlled TestFlight group only after the owner authorizes that upload and provides an active Apple Developer team. Verify each Android APK with `apksigner verify` and check application identifiers and live connectivity on devices before distribution.

## Public clinic maps and directions

HADER Patient uses the pinned MapLibre React Native package and the OpenFreeMap public OpenStreetMap-derived style. The admin location editor uses a locally compiled TypeScript picker and self-hosted MapLibre GL JS assets. No Google Cloud key or Waze subscription is required for the external HTTPS directions links. The public tile service has no availability guarantee; if the map fails, the clinic list and external navigation remain available. Do not add bulk download, prefetch, offline tile storage, or medical data to tile requests. The map viewport uses registered public clinic points, and the precise location used for nearby search is sent to the configured HADER backend only. Third-party map services receive normal network metadata; external navigation starts only after the user's explicit choice. The links include the destination coordinates, not a patient identifier or clinical record. Test map rendering and link handoff on a real Android/iOS device before release.

## Home visit maps

HADER Patient and HADER Pro share the local Expo module under `hader-pro/modules/hader-visit-maps`. Patient points its Expo autolinking configuration at that module directory. Its Android and iOS interfaces accept only bounded numeric coordinates, construct fixed HTTPS Google Maps or Waze destinations natively, and open it only from the active app. The patient shares a location explicitly when submitting a home visit, and the assigned professional opens it explicitly after session verification. No background tracking is added. Regenerate native projects and rebuild the signed app after changing this module; a JavaScript-only update cannot install it. CI checks autolinking for both Android and iOS in both apps, includes the module's native sources in the existing MobSF warning gate, and compiles isolated Android debug APKs for each app and each supported ABI (`armeabi-v7a`, `arm64-v8a`, `x86_64`). The Android manifests block overlay and legacy broad-storage permissions; verify attachment selection and sharing and inspect the final release manifest before distribution. This compilation is not a signed release, is not distributed, and uses no owner signing credentials.

## Required security backports

After a script-disabled install, run `npm run security:patch` before Expo or tests. Normal npm installs run this as a postinstall hook. The script checks the official lock integrity, exact source replacements, installed package identities and behavioral regressions. It rejects unknown versions or unexpected source. The picomatch globstar fix is upstream commit `838c9d791cbd0e7c92e858f71ae38f6597416c09`; the xml2js CDATA fix is proposed upstream PR 724 (not merged). Do not change package names or versions to make a scanner report zero; remove the backports only after reviewed official releases and complete regression tests. Node 22 is required. Signed EAS device builds still need independent verification.
