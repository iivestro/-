# Medical release gates — both apps
Development-only HTTPS Django connection, synthetic accounts only. No production enablement.
- Verify device cookie/CSRF/redirect behavior and account isolation on actual iOS and Android, including backgrounding, logout, navigation and interrupted requests. Server authorization remains mandatory.
- Finish complete cursor pagination, original visual parity, schedule editing, center-doctor booking distinction, medical file upload/download and deletion, guest chat, chat image attachments, home location permission and lab PDF results.
- Complete account deletion workflow with verified identity, retention obligations, actual server-side execution and confirmation (a support ticket is only a request). Publish real privacy policy, support contact, provider verification and emergency limitations. Do not represent these as approved by either store.
- Configure APNs/FCM and Expo project credentials, explicit permission, unregister on logout, generic notification content, real device delivery tests.
- Run native signed builds, review test accounts, privacy labels, store declarations, accessibility and realistic performance/security tests before release. No paid purchases authorized.

Implemented stage upload paths for reports, home prescriptions/results and chat images using a native document picker, size/type checks and cache cleanup. Device tests and private file/image viewing, secure cache recovery after process termination, result publication and server file validation remain release gates. Provider role now distinguishes center doctors for booking decisions. No production enablement.

Chat image viewer implemented for scoped authenticated HTTPS responses (JPEG/PNG/WebP, 5 MiB check, memory-only display, cleared on background). Verify native cookie handling, FileReader, redirect enforcement and image cache behavior on both real platforms. PDF/record downloads remain unimplemented; do not use public URLs or external viewers as a workaround.

Stage push enrollment implemented using SDK 54 compatible expo-notifications, explicit opt-in, per-app project ID environment variable and SecureStore device token. Requires actual EAS projects, APNs/FCM credentials and native development builds; Expo Go remote push not supported on Android. Verify enrollment, receipt, logout/device revocation (including interrupted logout), token rotation, and account changes. Do not configure production credentials yet.
