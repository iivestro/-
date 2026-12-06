# حاضر | HADER
Independent Expo project. Install dependencies and run typecheck and Expo device tests before release. Portal screens remain placeholders. Production integration disabled. Proposed bundle ID: com.hader.patient (availability not verified).

Development preview: when __DEV__ is true and no EXPO_PUBLIC_HADER_STAGE_ORIGIN is configured, the auth page offers explicit synthetic registration/login preview. Same dashboard and care screens use an in-memory demo adapter only; no server calls, real accounts, device uploads or notifications. All data resets when leaving the demo. Actual stage mode remains separate and must use synthetic staging accounts. Doctor and center browsing, home nursing/lab, records, emergency text, offers, support, appointments and notifications can be previewed. This is not a native live integration or production release.

Nearby doctors: explicit foreground location permission only, server-calculated straight-line distances for independent active doctors with configured locations. Demo uses fixed fictional distances, never reads device position. Cancellation supports pending/confirmed bookings, verifies ownership server-side and clears active queue entries and notifies clinician/patient. Stage/device validation is required. No production cutover.

## مسار الإنتاج الحالي

The app now has explicit production-origin build configuration using HADER_PRODUCTION_BUILD=1 and HADER_PRODUCTION_ORIGIN=<verified HTTPS Django origin>. Native API-backed screens and contract tests are present; the earlier preview description is historical. A signed iOS/Android build, real-device session, booking, file and notification checks and final backend provisioning remain required. Public website hosting is not required for the native patient app.
