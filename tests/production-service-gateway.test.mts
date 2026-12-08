import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
const root = path.join(import.meta.dirname, '..');
type Init = {
  body: string;
  headers: Record<string, string>;
  redirect: string;
  cache: string;
  credentials: string;
  method: string;
};
type Reply = Error | { ok: boolean; json?: () => Promise<unknown> };
const source = fs.readFileSync(path.join(root, 'assets/js/api/service-gateway.js'), 'utf8');
function setup(
  config: Record<string, string> = {},
  reply: Reply = { ok: true, json: async () => ({ success: true, data: [] }) },
) {
  const calls: [unknown, unknown?, unknown?, Init?][] = [];
  const ctx = vm.createContext({
    URL,
    AbortSignal,
    HADER_SUPABASE_CONFIG: config,
    fetch: async (url: URL, init: Init) => {
      calls.push(['fetch', String(url), JSON.parse(init.body), init]);
      return reply;
    },
  });
  vm.runInContext(source, ctx);
  const client: {
    auth: { getSession(): Promise<{ data: { session: unknown }; error?: Error }> };
    [k: string]: unknown;
  } = {
    auth: { getSession: async () => ({ data: { session: { access_token: 'fixture' } } }) },
    rpc: async (...args: [string, unknown?]) => {
      calls.push(['rpc', ...args]);
      return { data: [], error: null };
    },
  };
  return { ctx, client, calls };
}
test('disabled gateway preserves RPC names and omitted parameters', async () => {
  const { ctx, client, calls } = setup();
  await ctx.haderServiceRpc(client, 'home_service_directory');
  await ctx.haderServiceRpc(client, 'admin_get_profile_phones', { p_profile_ids: ['fixture'] });
  assert.deepEqual(calls, [
    ['rpc', 'home_service_directory'],
    ['rpc', 'admin_get_profile_phones', { p_profile_ids: ['fixture'] }],
  ]);
});
test('enabled gateway routes domains and preserves envelope', async () => {
  const config = {
    servicesApiUrl: 'https://fixture.test/',
    homeApiUrl: 'https://fixture.test/',
    adminApiUrl: 'https://fixture.test/',
  };
  const { ctx, client, calls } = setup(config);
  await ctx.haderServiceRpc(client, 'patient_visit_action', {
    p_action: 'support_list',
    p_data: {},
  });
  await ctx.haderServiceRpc(client, 'book_rep_visit', { p_slot_id: 'fixture', p_notes: null });
  await ctx.haderServiceRpc(client, 'home_service_directory');
  await ctx.haderServiceRpc(client, 'home_service_progress', {
    p_request: 'fixture',
    p_status: 'arrived',
    p_price: null,
    p_time: null,
  });
  await ctx.haderServiceRpc(client, 'admin_get_profile_phones', { p_profile_ids: ['fixture'] });
  assert.deepEqual(
    calls.map((x) => x[1]),
    [
      'https://fixture.test/v1/visit-services',
      'https://fixture.test/v1/representatives',
      'https://fixture.test/v1/home-services/directory',
      'https://fixture.test/v1/home-services/provider',
      'https://fixture.test/v1/admin/actions',
    ],
  );
  assert.deepEqual(calls[0]![2], { action: 'support_list', data: {} });
  assert.deepEqual(calls[2]![2], {});
  assert.equal(calls[4]![3]!.headers.Authorization, 'Bearer fixture');
  assert.equal(calls[4]![3]!.redirect, 'error');
  assert.equal(calls[4]![3]!.cache, 'no-store');
});
test('failed configured requests never fall back; unknown paths never send credentials', async () => {
  const { ctx, client, calls } = setup({ servicesApiUrl: 'https://fixture.test/' }, { ok: false });
  assert.ok((await ctx.haderServiceRpc(client, 'book_rep_visit', {})).error);
  assert.ok((await ctx.haderServiceRpc(client, 'toString', {})).error);
  assert.ok((await ctx.haderServiceRequest(client, 'servicesApiUrl', '/arbitrary', {})).error);
  assert.equal(calls.length, 1);
});
test('insecure origin rejected before transport', async () => {
  const { ctx, client, calls } = setup({ servicesApiUrl: 'http://fixture.test/' });
  assert.ok((await ctx.haderServiceRpc(client, 'book_rep_visit', {})).error);
  assert.equal(calls.length, 0);
});
test('each portal includes adapter before its application scripts', () => {
  for (const name of [
    'patients',
    'doctor',
    'medical-center',
    'representative',
    'visit-services',
    'home-provider',
    'home-services',
    'admin',
    'admin-representatives',
    'home-admin',
  ]) {
    const html = fs.readFileSync(path.join(root, name + '.html'), 'utf8');
    const service = html.indexOf('assets/js/api/service-gateway.js');
    const config = html.indexOf('assets/js/supabase-config.js');
    assert.ok(config >= 0 && service > config, name);
    const matches = [
      ...html.matchAll(
        /<script src="\.\/assets\/js\/((?:pages|patient|doctor|medical-center|admin)\/[^"]+)"/g,
      ),
    ];
    assert.ok(matches.length > 0, name);
    assert.ok(
      matches.every((m) => m.index > service),
      name,
    );
    if (['patients', 'doctor', 'medical-center'].includes(name))
      assert.ok(
        html.indexOf('assets/js/api/booking-write.js') > service &&
          html.indexOf('assets/js/api/booking-write.js') < matches[0]!.index,
        name,
      );
  }
});

test('retired emergency pages load no adapters, scripts, or forms', () => {
  for (const name of ['emergency', 'emergency-chat']) {
    const html = fs.readFileSync(path.join(root, name + '.html'), 'utf8');
    assert.match(html, /تم إيقاف خدمة طبيب الطوارئ نهائياً/, name);
    assert.doesNotMatch(html, /<(?:script|form|input|textarea)\b/i, name);
    assert.doesNotMatch(
      html,
      /assets\/js\/api\/service-gateway\.js|assets\/js\/supabase-config\.js/,
      name,
    );
  }
  for (const name of ['index', 'patients', 'admin']) {
    const html = fs.readFileSync(path.join(root, name + '.html'), 'utf8');
    assert.doesNotMatch(
      html,
      /href="(?:\.\/)?emergency(?:-chat)?\.html"|data-hader-action="(?:haderGo-emergency|startPatientEmergencyChat|showSection-emergencyDoctorSection|loadEmergencyDoctor|toggleEmergencyDoctor)"|id="(?:emergencyChat|emergencyDoctorSection)"/i,
      name,
    );
  }
});
