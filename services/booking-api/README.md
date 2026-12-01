# HADER booking API — Django
خدمة تجريبية قابلة للنشر بصورة منفصلة. لا تنشئ قاعدة بيانات أخرى ولا تستخدم مفتاح service role.
POST /v1/bookings: kind (doctor/center), doctor_id, center_id (center only), requested_date, notes.
POST /v1/bookings/decision: kind, appointment_id, action, appointment_at, rejection_reason.
Both require Authorization: Bearer <user JWT>. Ownership is enforced by the existing Supabase policies and RPCs.
Environment: HADER_ENVIRONMENT=staging or production, HADER_SUPABASE_URL (matching existing project exactly), HADER_SUPABASE_PUBLIC_KEY (publishable or legacy anon only), DJANGO_SECRET_KEY (random private secret), HADER_ALLOWED_HOSTS (API hostname).
Deploy behind a TLS reverse proxy with request limits. Never log authorization headers, notes or response payloads; do not retry ambiguous booking writes.
Browser rollout: set bookingApiUrl to the trusted HTTPS service origin in the environment-specific supabase-config.js only after the service is deployed and authenticated staging checks pass. Leave unset to preserve current behavior. No automatic fallback after a write.
Local tests: set DJANGO_SECRET_KEY to a disposable random value and run python manage.py test booking.
This is an optional gateway; direct database routes remain open according to existing RLS. It does not replace database-level authorization or capacity rules. The production/staging schema difference must be reconciled separately before enabling production.

The doctor, center and patient cancellation screens use the same opt-in decision gateway. Direct fallback is available only when the URL is not configured; no fallback occurs after a failed request.

## Existing visit and home-service modules (candidate only)
POST /v1/visit-services accepts {action,data}; the server explicitly allows the 13 existing visit actions and their exact fields, role and value constraints. Existing RPC remains the authority for session, ownership and concurrency. POST /v1/home-services/directory accepts {} and returns only directory fields needed by the current UI. Both use the caller JWT, no privileged key. Client routing is opt-in via servicesApiUrl (unset in both environments until deployed and verified); no automatic RPC retry after an attempted gateway request. No patient records accessed by offline tests. Home booking/location/attachments, emergency chat, representatives, administration and standalone auth/storage migration still need separate parity work.

## Additional existing clinical workflows (candidate only)
POST /v1/representatives covers four representative RPCs with role and field validation. POST /v1/medical/history reads/saves the authenticated patient's own history. POST /v1/medical/records returns bounded metadata pages (50 records), not yet wired to the current unpaginated UI. POST /v1/emergency/doctor covers the four existing doctor actions through the existing Edge Function. All operations forward caller JWTs; no privileged credential. Existing RLS/RPC/Edge permissions, concurrency and rate limits remain authoritative. Both browser configurations keep servicesApiUrl unset pending isolated end-to-end verification. File upload/download/delete and guest/patient emergency chat remain on existing services. No production changes or real patient data used.

## Home care patient/provider routes (candidate only)
POST /v1/home-services/patient supports book with contact/location, accept saved or GPS location, and queue positions. POST /v1/home-services/provider supports request list, quote/progress and results publishing, with separate verified provider-account approval and role checks. Both forward only the caller JWT. The separate homeApiUrl flag is unset in both environments. Catalog comparison on 2026-12-01 found production/staging differences: contact-phone booking signature, provider list v2, patient queue and arrival-time contract. The four affected actions fail closed in staging until a separately approved and verified schema migration; no silent contact loss or database mutation. Mocked tests verify service behavior, not production capacity or live database parity.
