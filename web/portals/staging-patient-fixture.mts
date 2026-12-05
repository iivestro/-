import assert from "node:assert/strict";

// Only used by the disposable staging acceptance tests.
export function stagingPatientPassword(): string {
  const value = process.env.HADER_STAGE_PATIENT_PASSWORD;
  assert.ok(value && /^Aa![a-f0-9]{48}$/.test(value),
    "The disposable patient fixture must be provisioned by infra/staging/verify.sh");
  return value;
}
