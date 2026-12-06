# حاضر برو | HADER PRO
Independent Expo project. Install dependencies and run typecheck and Expo device tests before release. Portal screens remain placeholders. Production integration disabled. Proposed bundle ID: com.hader.pro (availability not verified).

Professional design and local synthetic preview: all five original provider portals retain their actual staging login path, with explicit development-only demo login when no stage origin is configured. Nursing/lab and center-doctor previews are separate. Shared visual components, vertical service cards, independent screens and fixed navigation. Demo mutations are memory-only; no uploads, patient data, notifications, real accounts or production access. Existing backend limitations, provider onboarding/registration, schedule/clinical-file functionality and native device testing remain release gates.

## مسار الإنتاج الحالي

The app now has explicit production-origin build configuration using HADER_PRODUCTION_BUILD=1 and HADER_PRODUCTION_ORIGIN=<verified HTTPS Django origin>. Native API-backed professional workspaces are present. Account invitations and representative registration/email verification still require the independent server's minimal onboarding forms until native onboarding is implemented. Signed device builds, native notification tests, role-by-role functional coverage and final backend provisioning remain release gates. Public patient/provider web portals are not required for normal native operation.

Native onboarding implementation: invitation activation for professional roles; representative registration and email verification; explicit administrator approval remains enforced by Django. No automatic login, credential persistence or bypass of CSRF. Browser onboarding fallback stays enabled until signed-device validation and final server configuration.
