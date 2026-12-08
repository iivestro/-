import { createTransport } from './transport';

type AppId = 'com.hader.patient' | 'com.hader.pro';
type IntegrityProvider = {
  prepareIntegrityTokenProviderAsync: (projectNumber: string) => Promise<void>;
  requestIntegrityCheckAsync: (requestHash: string) => Promise<string>;
};
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid integrity response');
  return value as Record<string, unknown>;
}
function challenge(value: unknown) {
  const row = object(value);
  if (
    typeof row.nonce !== 'string' ||
    !/^[A-Za-z0-9_-]{43}$/.test(row.nonce) ||
    typeof row.request_hash !== 'string' ||
    !/^[A-Za-z0-9_-]{43}$/.test(row.request_hash) ||
    row.expires_in !== 120
  )
    throw new Error('Invalid integrity challenge');
  return { nonce: row.nonce, requestHash: row.request_hash };
}
// This adapter is deliberately not called by login until the real native provider
// and signed store identities are configured. A positive check grants no API rights.
export async function checkPlayIntegrity(
  origin: string,
  appId: AppId,
  projectNumber: string,
  assertSession: () => Promise<string>,
  provider: IntegrityProvider,
): Promise<void> {
  if (!/^[0-9]{1,20}$/.test(projectNumber)) throw new Error('Invalid Cloud project number');
  await assertSession();
  await provider.prepareIntegrityTokenProviderAsync(projectNumber);
  const request = createTransport(origin);
  const csrf = await assertSession();
  const issued = await request('/v2/integrity/play/challenge', challenge, {
    method: 'POST',
    csrf,
    body: { app_id: appId },
  });
  const token = await provider.requestIntegrityCheckAsync(issued.requestHash);
  if (typeof token !== 'string' || !token || token.length > 32768)
    throw new Error('Invalid integrity proof');
  const fresh = await assertSession();
  await request(
    '/v2/integrity/play/verify',
    (value) => {
      if (object(value).verified !== true) throw new Error('Integrity verification denied');
    },
    { method: 'POST', csrf: fresh, body: { app_id: appId, nonce: issued.nonce, token } },
  );
  await assertSession();
}
