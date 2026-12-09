# HADER engineering quality

This is a development-only baseline, not a production dependency or deployment.
The existing security, staging, strict TypeScript and mobile build workflows remain intact.
The committed npm lock is required by CI; install with npm ci, never resolve a fresh lock silently. The initial lock was adopted byte-for-byte from successful run 48033628686 with zero npm audit findings. Re-audit every dependency update.

| Tool | Evidence |
| --- | --- |
| Prettier | format check and reviewable source-only patch |
| ESLint | JSON findings, complexity and long-function warnings |
| Ruff | Python lint, complexity, long-line and formatting reports |
| Knip | unused-code and dependency candidates; review dynamic Expo entry points |
| dependency-cruiser | circular imports and forbidden architectural layer edges |
| Coverage.py | real branch and line coverage in isolated native Django tests |
| Jest | both mobile home components and shared controls, mocked native primitives; LCOV |
| Stryker | mutation score for two selected pure logic modules, not the entire project |

Run the existing mobile and staging checks before approving any formatting changes.
Never delete a file based on a Knip result alone, or hide a security finding to meet a metric.
Historical migrations and generated outputs are not reformatted. Native components
still require signed builds and tests on actual iOS/Android devices.
Initial static findings are reported with exit codes rather than hidden by exclusions.
Architecture contract tests are mandatory. After measuring the baseline, set coverage,
complexity and mutation thresholds based on actual results, then prevent regressions.
Use existing SonarCloud duplication metrics and staging per-operation p95/error rates;
compare resource snapshots before optimizing. Do not infer peak memory or 10,000-user
capacity from a single CI snapshot. Add targeted benchmarks before changing hot paths.
Coverage reports are artifacts for now; importing them into SonarCloud requires a
separately verified scanner configuration. Never add scanner credentials to source.

## Development dependency repair

The isolated tool graph uses glob 14.0.6 and minimatch 11.0.10 for affected
callers, in response to GHSA-c6wh-w8c3-cv3g and GHSA-c859-jr93-m5j4.
These are candidate cross-major overrides: verify the full Jest coverage run,
Stryker and static scans before adoption. The low-severity npm audit gate
remains mandatory. Jest runs via its programmatic CLI with an explicit absolute
root and the tracked configuration; an empty test run fails.

## Regression gates and focused test organization

- Session decoding and role validation live in session-model.ts; the public session API remains in session.ts.
- Transport validation, response decoding and request orchestration are separate functions.
- Jest suites are separated by contract: transport, session, patient bookings, and native components.
- Django tests cover HTTP parsing, private responses and membership boundaries.
- Initial minimums are conservative regression floors, not completion targets: mobile lines 12%, statements 9%, branches 9%, functions 8%; native coverage 84% (previous rounded measurement 85%); Stryker 90% for the two selected files only. Raise floors after verified measurements. No existing security checks or coverage source files are excluded.

Professional care response models and schedule decoding are separate from the request orchestration. Tests exercise the professional workflow, managed-clinic pagination, and identity boundaries. The raised floors use verified run 48041497276, not projected coverage.

## Fourth regression batch

- Archive and staging bucket provisioning separate streaming, bucket verification and retry responsibilities. Storage tests use mock clients and synthetic objects only; never connect to production.
- MFA enrollment tests verify active admin checks, key encryption and rotation.
- Native feature and local preview tests cover booking, queue, notifications and representative workflows.
- Mobile regression floors use run 48043578930 (25% lines, 18% statements/branches and 17% functions). Stryker expands to backend origin and push project validation with the existing 90% floor. These are regression floors, not final coverage targets.
- Knip findings involving Expo native peer dependencies or dynamic config are not deletion authorization. Confirm on both native platforms before removing any dependency.

Apply the formatter-generated changes to the four shared security modules and the admin enrollment command. Dependency Cruiser findings now block CI; existing Prettier/Ruff/Knip findings elsewhere are still reported, pending reviewed remediation.

## Mobile workflow coverage expansion

Use the existing synthetic preview adapters and actual production React components/hooks. Mock only native boundaries or the medical viewer in feature tests; assert domain actions, loading locks, privacy failures, state transitions and reloads. Raise the aggregate coverage floor to 32% lines, 29% statements, 32% functions, 25% branches based on verified run 48054063293. No production coverage files are removed. These tests do not replace signed device tests or real backend integration.

## Clinical and session coverage

Add clinic schedule editing, representative registration, session restoration and foreground/background privacy tests plus scoped care endpoint and integrity proof tests. Keep all current source files in coverage and retain the mutation gate. Raise the measured aggregate regression floor to 42% lines, 40% statements, 50% functions and 39% branches. The 90% target remains a measured goal, not a claimed result.

## Authentication and privacy UI

Exercise full preview navigation and production-form HTTP contracts, local device lock enrollment and verified unlock, medical viewer lifecycle, and accessibility-aware welcome privacy shields. Use synthetic credentials and mock native interfaces, not real device biometrics or medical records. Regression floors use measured run 48057495408 (60% lines, 61% statements, 66% functions, 51% branches). No coverage exclusions were added.

Native build configuration tests execute the actual config-plugin callbacks against synthetic manifest, activity, Gradle, Swift and plist fixtures and verify generated network-security XML in an isolated temporary directory. These tests verify transformations, not real OS enforcement or signed device behavior.

After `npm ci --ignore-scripts`, run `npm run security:patch` from quality before invoking its tools; the same exact-source and behavioral checks apply as in apps. Official versions and advisory visibility are deliberately unchanged.
