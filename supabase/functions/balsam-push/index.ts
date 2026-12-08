import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2.49.1';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const headers = {
  'Access-Control-Allow-Origin': 'https://iivestro.github.io',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Cache-Control': 'no-store',
};
const reply = (body: object, status = 200) => Response.json(body, { status, headers });
let keys: { publicKey: string; privateKey: string } | undefined;
async function vapid() {
  if (!keys) {
    const { data, error } = await db.rpc('balsam_push_keys', {
      candidate: webpush.generateVAPIDKeys(),
    });
    if (error || !data) throw new Error('Key configuration failed');
    keys = data;
  }
  return keys!;
}
async function deliver(
  row: { job: number; subscription: webpush.PushSubscription },
  signing: Awaited<ReturnType<typeof vapid>>,
) {
  const endpoint = new URL(row.subscription.endpoint);
  if (
    endpoint.protocol !== 'https:' ||
    endpoint.username ||
    endpoint.password ||
    endpoint.port ||
    !/^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/.test(
      endpoint.hostname,
    )
  )
    return;
  const req = webpush.generateRequestDetails(
    row.subscription,
    JSON.stringify({ notice: String(row.job) }),
    {
      TTL: 3600,
      vapidDetails: { subject: 'https://iivestro.github.io/-/', ...signing },
    },
  );
  const res = await fetch(req.endpoint, {
    method: 'POST',
    headers: req.headers,
    body: req.body,
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  await res.body?.cancel();
  if (res.ok || [404, 410].includes(res.status)) {
    const { error } = await db.rpc('balsam_push_finish', { job: row.job, expired: !res.ok });
    if (error) throw new Error('Completion failed');
  } else throw new Error('Provider delivery failed');
}
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return reply({}, 405);
  try {
    const { action } = await req.json();
    if (action === 'dispatch') {
      const runner = req.headers.get('x-balsam-runner');
      if (!runner) return reply({}, 401);
      const { data, error } = await db.rpc('balsam_push_claim', { runner });
      if (error) return reply({}, 403);
      if (!data.length) return reply({ count: 0 });
      const signing = await vapid();
      const results = await Promise.allSettled(
        data.map((row: Parameters<typeof deliver>[0]) => deliver(row, signing)),
      );
      return reply({
        count: data.length,
        failed: results.filter((r) => r.status === 'rejected').length,
      });
    }
    if (action !== 'key') return reply({}, 400);
    const token = req.headers.get('authorization')?.replace(/^Bearer /i, '');
    if (!token || (await db.auth.getUser(token)).error) return reply({}, 401);
    return reply({ publicKey: (await vapid()).publicKey });
  } catch {
    return reply({ error: 'Push request failed' }, 500);
  }
});
