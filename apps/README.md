# HADER mobile workspace
Run `npm install` from apps, then `npm run typecheck` and `npm run start --workspace hader-patient` or `hader-pro`. The workspace allows Expo Metro to resolve shared TypeScript source. CI checks TypeScript and exports iOS/Android bundles separately. Exports are not signed native builds or device tests. Patient auth is an intentionally disabled UI preview, with no production data submission. Before enabling it, implement and verify native authentication and role enforcement, privacy policy and account deletion, medical emergency disclaimer, support, permissions, private storage, and review test accounts. No store or hosting purchases.

Development-only auth wiring: set EXPO_PUBLIC_HADER_STAGE_ORIGIN to a dedicated HTTPS test server with Django native API enabled. Never use production or real patient data. Default release bundles leave auth disabled. Native cookie/CSRF behavior, logout, account isolation and redirects still require real device verification. npm workspace package @hader/mobile-shared resolves shared sources.

Patient development dashboard: account-bound doctor/center catalog search, first-page bookings/queue/notices, booking creation for Baghdad today or tomorrow (existing backend contract), mark-read. No real health data or release activation. Remaining: pagination, visual parity, reports, emergency, home services, professional dashboards, real device session tests and signed builds.

To package QA builds for device verification, set `HADER_QA_BUILD=1` and
`EXPO_PUBLIC_HADER_STAGE_ORIGIN` to the separate HTTPS Django staging origin.
The QA variant uses distinct iOS and Android identifiers and its own URL scheme,
so it can be installed separately. Configure native signing and push separately
for those identifiers, and use only synthetic data. Setting the stage origin
alone does not enable a backend in the default release bundle.
