import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
type Init = {
  body: string;
  headers: Record<string, string>;
  redirect: string;
  cache: string;
  credentials: string;
  method: string;
};
type Reply = Error | { ok: boolean; json?: () => Promise<unknown> };
const source = fs.readFileSync(
  path.join(import.meta.dirname, '../assets/js/api/booking-write.js'),
  'utf8',
);
const args = {
  p_appointment_id: 'synthetic',
  p_action: 'cancel',
  p_appointment_at: null,
  p_rejection_reason: null,
};
function setup(
  config: Record<string, string>,
  reply: Reply = { ok: true, json: async () => ({ success: true }) },
) {
  const calls: [unknown, unknown?, unknown?, Init?][] = [];
  const ctx = vm.createContext({
    URL,
    AbortSignal,
    HADER_SUPABASE_CONFIG: config,
    fetch: async (url: URL, init: Init) => {
      calls.push(['fetch', String(url), JSON.parse(init.body), init]);
      if (reply instanceof Error) throw reply;
      return reply;
    },
  });
  vm.runInContext(source, ctx);
  const client: {
    auth: { getSession(): Promise<{ data: { session: unknown }; error?: Error }> };
    [k: string]: unknown;
  } = {
    auth: { getSession: async () => ({ data: { session: { access_token: 'synthetic-token' } } }) },
    from(table: string) {
      return {
        insert: async (payload: unknown) => {
          calls.push(['insert', table, payload]);
          return { data: null, error: null };
        },
      };
    },
    rpc: async (name: string, payload: unknown) => {
      calls.push(['rpc', name, payload]);
      return { data: { success: true }, error: null };
    },
  };
  return { ctx, client, calls };
}
const plain = (v: unknown) => JSON.parse(JSON.stringify(v));
test('disabled gateway preserves original doctor and center creation', async () => {
  const { ctx, client, calls } = setup({});
  await ctx.haderCreateBooking(client, 'doctor', 'u', 'd', null, '2026-12-01', '');
  await ctx.haderCreateBooking(client, 'center', 'u', 'd', 'c', '2026-12-01', 'note');
  assert.deepEqual(plain(calls), [
    [
      'rpc',
      'patient_request_doctor_appointment',
      { p_doctor_id: 'd', p_requested_date: '2026-12-01', p_notes: null },
    ],
    [
      'insert',
      'center_appointments',
      {
        patient_id: 'u',
        center_id: 'c',
        center_doctor_id: 'd',
        requested_date: '2026-12-01',
        appointment_at: null,
        status: 'pending',
        notes: 'note',
      },
    ],
  ]);
});
test('disabled gateway preserves both decision RPCs', async () => {
  const { ctx, client, calls } = setup({});
  await ctx.haderDecideBooking(client, 'doctor', args);
  await ctx.haderDecideBooking(client, 'center', args);
  assert.deepEqual(plain(calls), [
    ['rpc', 'doctor_decide_appointment', args],
    ['rpc', 'center_decide_appointment', args],
  ]);
});
test('gateway sends only the caller JWT and permitted booking fields', async () => {
  const { ctx, client, calls } = setup({ bookingApiUrl: 'https://example.test/' });
  const result = await ctx.haderCreateBooking(
    client,
    'center',
    'not-forwarded',
    'd',
    'c',
    '2026-12-01',
    '',
  );
  assert.equal(result.data.success, true);
  assert.equal(calls.length, 1);
  const [type, url, body, init] = calls[0]!;
  assert.equal(type, 'fetch');
  assert.equal(url, 'https://example.test/v1/bookings');
  assert.deepEqual(body, {
    kind: 'center',
    doctor_id: 'd',
    center_id: 'c',
    requested_date: '2026-12-01',
    notes: null,
  });
  assert.equal(init!.headers.Authorization, 'Bearer synthetic-token');
  assert.equal(init!.redirect, 'error');
  assert.equal(init!.cache, 'no-store');
  assert.equal(init!.credentials, 'omit');
  assert.equal(init!.method, 'POST');
  await ctx.haderDecideBooking(client, 'doctor', args);
  assert.equal(calls[1]![1], 'https://example.test/v1/bookings/decision');
  assert.deepEqual(calls[1]![2], {
    kind: 'doctor',
    appointment_id: 'synthetic',
    action: 'cancel',
    appointment_at: null,
    rejection_reason: null,
  });
});
test('network, HTTP and malformed-response failures never retry a write', async () => {
  for (const reply of [
    new Error('network'),
    { ok: false },
    { ok: true, json: async () => ({ success: false }) },
  ]) {
    const { ctx, client, calls } = setup({ bookingApiUrl: 'https://example.test/' }, reply);
    assert.ok(
      (await ctx.haderCreateBooking(client, 'doctor', 'u', 'd', null, '2026-12-01', '')).error,
    );
    assert.equal(calls.length, 1);
    assert.equal(calls[0]![0], 'fetch');
  }
});
test('insecure configuration and missing sessions cause no database or network call', async () => {
  for (const url of [
    'http://example.test/',
    'https://user:pass@example.test/',
    'https://example.test/path',
  ]) {
    const { ctx, client, calls } = setup({ bookingApiUrl: url });
    assert.ok((await ctx.haderDecideBooking(client, 'doctor', args)).error);
    assert.equal(calls.length, 0);
  }
  const { ctx, client, calls } = setup({ bookingApiUrl: 'https://example.test/' });
  client.auth.getSession = async () => ({ data: { session: null } });
  assert.ok((await ctx.haderDecideBooking(client, 'center', args)).error);
  assert.equal(calls.length, 0);
});
test('unsupported booking kinds fail before transport', async () => {
  const { ctx, client, calls } = setup({});
  assert.ok(
    (await ctx.haderCreateBooking(client, 'unknown', 'u', 'd', null, '2026-12-01', '')).error,
  );
  assert.ok((await ctx.haderDecideBooking(client, 'unknown', args)).error);
  assert.equal(calls.length, 0);
});
