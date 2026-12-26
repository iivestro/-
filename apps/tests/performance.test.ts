import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parallelReads} from '../hader-patient/src/hooks/parallel-read';
import {createTransport} from '../mobile-shared/src/api/transport';
import {patientApi} from '../mobile-shared/src/api/patient';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return {promise, resolve};
}

test('independent reads start together and preserve result order', async () => {
  const first = deferred<string>(), second = deferred<number>();
  const started: string[] = [];
  const result = parallelReads(
    () => { started.push('first'); return first.promise; },
    () => { started.push('second'); return second.promise; },
  );
  await Promise.resolve();
  assert.deepEqual(started, ['first', 'second']);
  second.resolve(42);
  first.resolve('fixture');
  assert.deepEqual(await result, ['fixture', 42]);
});

test('failed independent read never publishes partial results or unlocks early', async () => {
  const second = deferred<number>();
  let settled = false;
  const result = parallelReads(
    () => Promise.reject(new Error('Session changed')),
    () => second.promise,
  );
  const rejection = assert.rejects(result, /Session changed/).then(() => { settled = true; });
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(settled, false);
  second.resolve(42);
  await rejection;
});

test('transport deadline releases a stalled read even when native fetch ignores abort', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const original = globalThis.fetch;
  let signal: AbortSignal | null | undefined;
  let calls = 0;
  globalThis.fetch = (_input, init) => {
    calls++;
    signal = init?.signal;
    return new Promise<Response>(() => {});
  };
  try {
    const result = createTransport('https://stage.invalid')('/v2/session', value => value);
    const rejection = assert.rejects(result, /Request timed out/);
    t.mock.timers.tick(15000);
    await rejection;
    assert.equal(signal?.aborted, true);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
    t.mock.timers.reset();
  }
});

test('transport deadline covers a stalled response body and never retries writes', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const original = globalThis.fetch;
  let calls = 0;
  let decodeCalls = 0;
  const body = deferred<string>();
  globalThis.fetch = async () => {
    calls++;
    const response = new Response(null, {headers: {'Content-Type': 'application/json'}});
    response.text = () => body.promise;
    return response;
  };
  try {
    const result = createTransport('https://stage.invalid')(
      '/v2/bookings', v => { decodeCalls++; return v; },
      {method: 'POST', csrf: 'fixture', body: {}},
    );
    const rejection = assert.rejects(result, /Request timed out/);
    await Promise.resolve();
    t.mock.timers.tick(15000);
    await rejection;
    body.resolve('{}');
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(calls, 1);
    assert.equal(decodeCalls, 0);
  } finally {
    globalThis.fetch = original;
    t.mock.timers.reset();
  }
});

test('parallel nearby lookups keep coordinates in POST bodies and reverify both sessions', async () => {
  const origin = 'https://stage.invalid';
  const uid = '11111111-1111-4111-8111-111111111111';
  const other = '22222222-2222-4222-8222-222222222222';
  const json = (data: unknown) => new Response(JSON.stringify(data), {
    headers: {'Content-Type': 'application/json'},
  });
  const original = globalThis.fetch;
  for (const changed of [false, true]) {
    let sessionReads = 0;
    const started: string[] = [];
    const both = deferred<void>(), release = deferred<void>();
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.origin, origin);
      assert.equal(init?.credentials, 'include');
      if (url.pathname === '/v2/session') {
        sessionReads++;
        return json({role: 'patient', account: {id: changed && sessionReads > 2 ? other : uid}, csrfToken: 'fixture'});
      }
      assert.equal(url.pathname, '/v2/providers/nearby');
      assert.equal(init?.method, 'POST');
      assert.ok(new Headers(init.headers).get('X-CSRFToken'));
      assert.deepEqual(JSON.parse(String(init.body)), {latitude: 32, longitude: 44});
      assert.equal([...url.searchParams.keys()].join(','), 'kind');
      started.push(url.searchParams.get('kind') ?? '');
      if (started.length === 2) both.resolve();
      await release.promise;
      return json([]);
    };
    try {
      const api = patientApi(origin, uid);
      const result = parallelReads(() => api.nearby(32,44), () => api.nearbyCenters(32,44));
      const check = changed ? assert.rejects(result, /Session changed/) : result.then(value => {
        assert.deepEqual(value, [[],[]]);
      });
      await both.promise;
      assert.deepEqual(started.sort(), ['centers','doctors']);
      assert.equal(sessionReads, 2);
      release.resolve();
      await check;
      assert.equal(sessionReads, 4);
    } finally {
      release.resolve();
      globalThis.fetch = original;
    }
  }
});
