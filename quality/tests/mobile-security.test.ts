import { afterEach, expect, jest, test } from '@jest/globals';
import { resolveBackendOrigin } from '../../apps/mobile-shared/src/api/backend-origin';
import { resolvePushProjectId } from '../../apps/mobile-shared/src/api/push-project';
import { readPrivateDocument } from '../../apps/mobile-shared/src/api/private-document';
import { parsePins } from '../../apps/mobile-shared/src/pinning-config';
import { withSessionDeadline } from '../../apps/mobile-shared/src/session-deadline';
import { accountId, origin, otherId } from './api-fixtures';

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

test('release channels reject ambiguous, malformed and non-HTTPS origins', () => {
  expect(resolveBackendOrigin(true, origin, undefined, undefined)).toBe(origin);
  expect(resolveBackendOrigin(false, origin, undefined, undefined)).toBeUndefined();
  expect(resolveBackendOrigin(false, undefined, origin + '/', undefined)).toBe(origin);
  expect(resolveBackendOrigin(false, undefined, undefined, origin)).toBe(origin);
  expect(resolveBackendOrigin(false, undefined, origin, origin)).toBeUndefined();
  for (const value of [
    null,
    1,
    'not a URL',
    'http://stage.invalid',
    origin + '/path',
    origin + '?x=1',
  ]) {
    expect(resolveBackendOrigin(false, undefined, undefined, value)).toBeUndefined();
  }
});

test('push registration requires matching valid project identifiers', () => {
  expect(resolvePushProjectId(undefined, null, '')).toBeUndefined();
  expect(resolvePushProjectId(accountId, accountId.toUpperCase())).toBe(accountId);
  expect(resolvePushProjectId(accountId, otherId)).toBeUndefined();
  for (const value of [1, 'invalid', '00000000-0000-0000-0000-000000000000']) {
    expect(resolvePushProjectId(value)).toBeUndefined();
  }
});

test('TLS pin configuration requires distinct canonical 32-byte keys for HTTPS', () => {
  const a = Buffer.alloc(32, 1).toString('base64');
  const b = Buffer.alloc(32, 2).toString('base64');
  expect(parsePins(undefined, undefined)).toBeUndefined();
  expect(parsePins(' ', new URL(origin))).toBeUndefined();
  expect(parsePins(a + ',' + b, new URL(origin))).toEqual({ host: 'stage.invalid', pins: [a, b] });
  for (const raw of [a, a + ',' + a, a + ',bad']) {
    expect(() => parsePins(raw, new URL(origin))).toThrow();
  }
  expect(() => parsePins(a + ',' + b, new URL('http://stage.invalid'))).toThrow();
});

test('session deadline releases timers after success, rejection and timeout', async () => {
  jest.useFakeTimers();
  await expect(withSessionDeadline(async () => 'ok')).resolves.toBe('ok');
  await expect(
    withSessionDeadline(async () => {
      throw new Error('fixture');
    }),
  ).rejects.toThrow('fixture');
  const pending = withSessionDeadline(() => new Promise<never>(() => {}), 20);
  const assertion = expect(pending).rejects.toThrow('Session verification timed out');
  await jest.advanceTimersByTimeAsync(20);
  await assertion;
  expect(jest.getTimerCount()).toBe(0);
});

test('medical file reader rejects unsafe route and MIME before network or session access', async () => {
  const fetch = jest.spyOn(globalThis, 'fetch');
  const assertSession = jest.fn(async () => undefined);
  for (const path of [
    'http://stage.invalid/v2/medical/records',
    origin + '/admin',
    origin + '/v2/%2fadmin',
  ]) {
    await expect(
      readPrivateDocument(new URL(path), 'application/pdf', assertSession),
    ).rejects.toThrow('Invalid medical document route');
  }
  await expect(
    readPrivateDocument(new URL(origin + '/v2/medical/records'), 'text/html', assertSession),
  ).rejects.toThrow('Unsupported medical document');
  expect(fetch).not.toHaveBeenCalled();
  expect(assertSession).not.toHaveBeenCalled();
});

test('medical file reader rejects missing lengths, oversized data and incorrect content types', async () => {
  const url = new URL(origin + '/v2/medical/records');
  const fetch = jest.spyOn(globalThis, 'fetch');
  const assertSession = jest.fn(async () => undefined);
  for (const response of [
    new Response('fixture', { status: 403 }),
    new Response('fixture', { headers: { 'Content-Type': 'application/octet-stream' } }),
    new Response('fixture', {
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': '10485761' },
    }),
    new Response('fixture', { headers: { 'Content-Type': 'text/html', 'Content-Length': '7' } }),
  ]) {
    fetch.mockResolvedValueOnce(response);
    await expect(readPrivateDocument(url, 'application/pdf', assertSession)).rejects.toThrow(
      'Invalid medical document response',
    );
  }
  fetch.mockResolvedValueOnce(
    new Response('fixture', {
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': '1' },
    }),
  );
  await expect(readPrivateDocument(url, 'application/pdf', assertSession)).rejects.toThrow(
    'Unexpected medical document length',
  );
});

test('optional push project candidates do not invalidate a configured project', () => {
  const id = 'abcdef12-3456-4abc-8def-123456789abc';
  for (const absent of [undefined, null, '']) {
    expect(resolvePushProjectId(absent, id)).toBe(id);
    expect(resolvePushProjectId(id, absent)).toBe(id);
  }
  expect(resolvePushProjectId(undefined, id.toUpperCase(), null, '', id)).toBe(id);
  expect(resolvePushProjectId(id.toUpperCase())).toBe(id);
  expect(resolvePushProjectId()).toBeUndefined();
});

test('push project IDs require exact UUID strings rather than substrings or coercible objects', () => {
  const id = 'abcdef12-3456-4abc-8def-123456789abc';
  for (const invalid of [
    'prefix-' + id,
    id + '-suffix',
    { toString: () => id },
    { toString: () => id, toLowerCase: () => id },
  ]) {
    expect(resolvePushProjectId(invalid)).toBeUndefined();
    expect(resolvePushProjectId(id, invalid)).toBeUndefined();
  }
});
