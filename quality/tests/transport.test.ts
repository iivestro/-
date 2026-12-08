import { afterEach, expect, jest, test } from '@jest/globals';
import { ApiError, createTransport } from '../../apps/mobile-shared/src/api/transport';
import { origin } from './api-fixtures';

afterEach(() => jest.restoreAllMocks());
const identity = (value: unknown) => value;

test.each(['http://stage.invalid', origin + '/path', origin + '?x=1', origin + '#x'])(
  'rejects unsafe backend origin %#',
  (value) => expect(() => createTransport(value)).toThrow(),
);

test('invalid route or missing CSRF fails before fetch', async () => {
  const fetch = jest.spyOn(globalThis, 'fetch');
  const request = createTransport(origin);
  for (const path of [
    '/admin',
    '/v2/%2fadmin',
    'https://other.invalid/v2/session',
    '/v2/session#x',
  ]) {
    await expect(request(path, identity)).rejects.toThrow('Invalid API route');
  }
  await expect(request('/v2/session', identity, { method: 'POST' })).rejects.toThrow(
    'CSRF required',
  );
  expect(fetch).not.toHaveBeenCalled();
});

test('multipart retains native content type generation and CSRF', async () => {
  const fetch = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response(null, { status: 204 }));
  const body = new FormData();
  body.append('description', 'Synthetic');
  expect(
    await createTransport(origin)('/v2/medical/records', identity, {
      method: 'POST',
      body,
      csrf: 'fixture',
    }),
  ).toBeNull();
  const init = fetch.mock.calls[0]?.[1];
  expect(init?.body).toBe(body);
  const headers = new Headers(init?.headers);
  expect(headers.has('Content-Type')).toBe(false);
  expect(headers.get('X-CSRFToken')).toBe('fixture');
  expect(headers.get('Origin')).toBe(origin);
});

test('HTTP errors do not expose private response bodies', async () => {
  jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValue(new Response('Private fixture', { status: 403 }));
  await expect(createTransport(origin)('/v2/session', identity)).rejects.toBeInstanceOf(ApiError);
});

test.each([
  [
    'oversized length',
    () => new Response('{}', { headers: { 'Content-Length': '2097153' } }),
    'Invalid response size',
  ],
  [
    'malformed length',
    () => new Response('{}', { headers: { 'Content-Length': 'invalid' } }),
    'Invalid response size',
  ],
  ['unexpected type', () => new Response('<html>fixture</html>'), 'Invalid response type'],
] as const)('rejects %s', async (_name, response, message) => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(response());
  await expect(createTransport(origin)('/v2/session', identity)).rejects.toThrow(message);
});
