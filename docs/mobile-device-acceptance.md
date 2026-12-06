# HADER — Device and release acceptance

Use synthetic accounts and files in a separate Django HTTPS staging environment. Record app identifier, commit SHA, OS/device, build channel, test time, and pass/fail for each row. Never record credentials, health data or notification tokens. Test all rows on both iOS and Android where relevant.

| Area | Acceptance evidence |
|---|---|
| Installation | Install HADER QA and HADER Pro QA separately; icons, Arabic title, startup animation, RTL and navigation work on device. Production identifiers remain distinct. |
| Authentication | Registration, login, invalid credentials, restore after force close, logout, session expiry, foreground role check, no role leakage. |
| Patient care | Doctor/center catalog, location denial and nearby search, booking/cancel, queue, offers, medical history, PDF/image access, home care and emergency chat. |
| Professional roles | Doctor and center doctor, center, representative, lab/nurse, emergency doctor. Invitation, email verification, approval gate, schedules, bookings, care requests, messages, reports. |
| Access control | A patient cannot use provider/admin API or read another patient's files. Professional roles cannot access unrelated records. Reject unauthenticated and expired sessions. |
| Native notifications | Verify token enrollment only for the correct Expo project; permission denied path; foreground/background/closed-app delivery; generic lock-screen text; unregister/logout and sign in as a second synthetic account. |
| Administration | On a separate browser, administrator login with TOTP; test accounts, centers, doctors, memberships, offers, audit events; non-admin denied; public portals closed in mobile-only mode. |
| Production prerequisites | DNS/TLS, independent PostgreSQL, Redis, S3, SMTP, ClamAV, private files, backup restore, monitoring and sustained mixed workload on the actual VPS. |
| Store prerequisites | Review privacy policy and public account-deletion mechanism (support ticket alone does not delete an account), data safety disclosures, permissions, medical disclaimers, review credentials, signing and store ownership. |

Run Expo Go only as a local UI preview. Run signed or internal native builds for device and push validation. A successful bundle export or contract test cannot replace the evidence above. Do not use production data in QA. Enable HADER_NATIVE_ONBOARDING_ONLY=1 on the final server only after native onboarding succeeds on signed device builds.
