# HADER release security status — 2026-12-01

## Verified
- Production public tables have RLS enabled.
- Production medical-report, home-service document and emergency-chat attachment buckets are private.
- Public SECURITY DEFINER functions are not executable by anonymous users.
- Six public admin-prefixed RPC definitions contain an explicit administrative-role guard.
- A medical record file-path ownership constraint was applied to staging and production. A synthetic staging transaction accepted an owner path and rejected a different owner's path; rollback completed. The production constraint was validated and the existing three record rows remained.
- Staging synthetic SQL transaction: owner read allowed; self-role change rejected; seven unrelated roles denied access to the synthetic record; six non-admin roles denied the tested admin RPC; admin check succeeded. All fixture writes were rolled back.
- Public availability workflow includes hourly Django staging health checks and public web checks; no patient records or credentials are accessed. First execution must be verified.

## Release blockers
- 39 authenticated SECURITY DEFINER advisory findings require per-function authorization review and coverage. Advisory findings are not all confirmed vulnerabilities.
- Leaked-password protection and the pg_net extension location require review.
- Full authenticated portal/browser/device journeys, signed-file link access and every authorization scenario are not yet proven.
- Independent authorized penetration test, restore drill into an isolated environment, and capacity test against final infrastructure remain outstanding.
- Health monitoring does not replace private application errors, database metrics, operational alerting or on-call response.
- Production currently uses Supabase; neither Neon migration nor a replacement production hosting environment has been completed. Do not use existing isolated load-test figures as proof of 10,000 real concurrent users.
