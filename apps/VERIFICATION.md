# Six-stage verification
- Mobile contracts: deterministic TypeScript unit tests use a mocked Fetch interface, not a live server. Test payloads, session changes, route rejection and role separation. CI also runs independent disposable Django/PostgreSQL/S3/TLS tests, browser tests and the existing read/write capacity measurements on mobile PR changes. These are not native end-to-end tests.
- Dependency audit: npm production dependency audit runs as a separate gate; inspect results before upgrades, and retain exact SDK compatibility. Not proof of no vulnerabilities.
- Medical reports are upload/list only except chat image viewing. No PDF viewer yet. Account deletion is a support request; actual deletion and legal retention policy require server workflow and validation, not a destructive shortcut.
- Foreground session gate unmounts protected content until the current account and role are reverified. Still verify native cookie isolation, navigation, background and logout with real devices.
- Original visual parity requires actual screenshots and accessibility review. Build export is not visual testing.
- Load: existing stage script measures the isolated API against 500k synthetic accounts, not 500k simultaneous clients. No traffic against production. Mobile latency requires devices and staging network.
