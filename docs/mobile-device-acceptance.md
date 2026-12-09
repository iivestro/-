# HADER — Device and release acceptance

Use synthetic accounts and files on an isolated temporary Django HTTPS deployment before public launch, using signed production-profile builds and separate test credentials. Never share an endpoint or sensitive data with the real service. Record app identifier, commit SHA, OS/device, build channel, test time, and pass/fail for each row. Never record credentials, health data or notification tokens. Test all rows on both iOS and Android where relevant.

| Area | Acceptance evidence |
|---|---|
| Installation | Install the two signed production-profile applications separately on authorized devices; icons, Arabic title, startup animation, RTL and navigation work on device. Production identifiers remain distinct. |
| Authentication | Registration, login, invalid credentials, restore after force close, logout, session expiry, foreground role check, no role leakage. |
| Patient care | Doctor/center catalog, location denial and nearby search, booking/cancel, queue, offers, medical history, PDF/image access, home care. Emergency chat is retired. |
| Professional roles | Doctor and center doctor, center, representative, lab/nurse. Direct professional accounts and representative approval without email verification, schedules, bookings, care requests, messages, reports. |
| Access control | A patient cannot use provider/admin API or read another patient's files. Professional roles cannot access unrelated records. Reject unauthenticated and expired sessions. |
| Native notifications | Verify token enrollment only for the correct Expo project; permission denied path; foreground/background/closed-app delivery; generic lock-screen text; unregister/logout and sign in as a second synthetic account. |
| Administration | On a separate browser, administrator login with TOTP; test accounts, centers, doctors, memberships, offers, audit events; non-admin denied; public portals closed in mobile-only mode. |
| Production prerequisites | DNS/TLS, independent PostgreSQL, Redis, S3, SMTP, ClamAV, private files, backup restore, monitoring and sustained mixed workload on the actual VPS. |
| Store prerequisites | Review privacy policy and public account-deletion mechanism (support ticket alone does not delete an account), data safety disclosures, permissions, medical disclaimers, review credentials, signing and store ownership. |

Expo Go and the separate QA distribution profile are retired. Use signed production-profile builds in closed store testing for device and push validation. A successful bundle export or contract test cannot replace the evidence above. Do not use real patient data for acceptance. Enable HADER_NATIVE_ONBOARDING_ONLY=1 on the final server only after native onboarding succeeds on signed device builds.

## Mobile security release gate

The shared privacy/session controls apply to both HADER and HADER Pro. Native security is applied by the Expo prebuild config plugin. Expo Go cannot connect to the backend.

| Check | Required evidence before store release |
|---|---|
| Android screen privacy | Signed native build: screenshots and recording are blocked by FLAG_SECURE; app switcher does not reveal records. |
| iOS screen privacy | Signed native build: switcher snapshots and detected screen recording/mirroring show a privacy cover. A normal instantaneous screenshot is not guaranteed to be preventable on iOS. |
| Biometric local lock | Enable in More, background and reopen, cancel and retry, test changed enrolled biometrics, offline recovery and confirmed server logout recovery. Do not retain credentials or biometric samples. |
| Native TLS | Release build rejects plaintext, untrusted certificates and an incorrect pin. Test valid current and backup pins against the actual HTTPS deployment before enabling. |
| Android backup and reverse-engineering resistance | Inspect the signed manifest for allowBackup=false and the release Gradle/R8 configuration. Minification is not a tamper-proof guarantee. |
| Device/app integrity | App Attest and Play Integrity require registered store identities and server-side cryptographic verification. No client-supplied boolean, package string or jailbreak heuristic is proof. Test replay, altered requests, repackaged clients and provider failure on signed devices. |
| Mobile penetration test | Independently test the signed builds and authorized staging backend against OWASP MASVS/MASTG, especially access control, data storage, network trust, platform interaction and resilience. |

### TLS public-key pins

Set HADER_TLS_SPKI_PINS to a comma-separated list of at least two distinct canonical base64 SHA-256 SPKI digests (current and backup leaf public keys). The host is derived from the signed channel's HTTPS origin. Both Android's network security configuration and iOS ATS are generated from this validated configuration. Production builds require both pins. Do not use the synthetic fixture pins from CI for a real deployment. Keep backup private keys offline and plan certificate rotation before distribution. Test actual TLS connections on devices; native project generation alone is not proof.

### Attestation integration prerequisites (not yet enforced)

For iOS register both bundle IDs in the actual Apple Developer team, enable App Attest, and implement a server-issued one-use challenge, verified Apple certificate chain and attestation, application identity binding, key registration and assertion/counter validation. For Android enable Play Integrity for both Play Console apps, configure Google Cloud/service account access only on the server, bind requestHash to the intended operation and verify the decoded Google verdict server-side (package, signing identity, app recognition, device integrity, timestamp and replay protection). Establish an availability and remediation policy before enforcing verdicts. Never ship service account credentials in an app. Do not mark attestation or root/jailbreak resistance as verified before these end-to-end tests pass.

Official references: https://developer.apple.com/documentation/devicecheck/validating-apps-that-connect-to-your-server ; https://developer.android.com/google/play/integrity/standard ; https://mas.owasp.org/ .

Server groundwork: native/device_integrity.py provides 120-second session/account/app/operation-bound challenges, single-use consumption and Google verdict verification. The authenticated POST routes /v2/integrity/play/challenge and /v2/integrity/play/verify are disabled by default. They enforce CSRF, role separation and throttling and grant no permissions. The shared TypeScript checkPlayIntegrity adapter has an injectable native provider; it is not invoked by app login. The Apple module verifies core P-256 assertion signatures and increasing counters using already-attested keys, but enrollment/chain/receipt validation, strict CBOR parsing, newer validation-category/bundle-version extensions, durable counter storage and native integration remain required. Native Android and iOS root/jailbreak warnings are advisory only and can be bypassed; they do not change authorization. Test warnings on signed devices and check for false positives.

### Optional Google verification wiring

On a separately authorized deployment, set HADER_PLAY_INTEGRITY_ENABLED=1 only after providing a server-only mounted service account JSON file via HADER_PLAY_INTEGRITY_SERVICE_ACCOUNT_FILE, and configure the comma-separated canonical base64url SHA-256 Play App Signing certificate digests in HADER_PLAY_PATIENT_SIGNING_DIGESTS and HADER_PLAY_PRO_SIGNING_DIGESTS. Container secret mounting and environment injection are operator tasks and are not automatically configured. Never commit service account keys. Use the registered Google Cloud project number and an SDK-compatible native integrity provider in the client. Verify only actual Play-distributed signed builds with the expected signing identity. Do not gate medical data on an informational session check; operation-specific proof enforcement and a rollout/remediation policy remain separate work.
