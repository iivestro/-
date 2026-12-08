import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Agent, get } from 'node:https';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { connect, createSecureContext, type TLSSocket } from 'node:tls';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    clients: { type: 'string', default: '10000' },
    mode: { type: 'string', default: 'cold' },
    sockets: { type: 'string', default: '256' },
    rate: { type: 'string', default: '0' },
  },
});
const { mode } = values;
const clients = Number(values.clients);
const sockets = Number(values.sockets);
const rate = Number(values.rate);
assert(mode === 'tls' || mode === 'cold' || mode === 'reuse', 'Expected tls, cold or reuse');
assert(Number.isInteger(clients) && clients >= 1 && clients <= 10000);
assert(Number.isInteger(sockets) && sockets >= 1 && sockets <= 4096);
assert(Number.isInteger(rate) && rate >= 0 && rate <= 10000);
assert(rate === 0 || mode === 'reuse', '--rate requires reuse mode');

// The caller opens the certificate on FD 3 and the synthetic sessions on FD 4.
// No CLI-supplied pathname is opened by the load generator.
const secureContext = createSecureContext({ ca: readFileSync(3) });
const origin = { host: '127.0.0.1', servername: 'localhost', port: 18443, secureContext };
const timeout = 12000;
const routes = [
  '/v2/catalog/doctors',
  '/v2/bookings',
  '/v2/medical/history',
  '/v2/notifications',
  '/v2/queue',
];
const sessions = mode === 'tls' ? [] : readFileSync(4, 'utf8').trim().split(/\r?\n/);
if (mode !== 'tls') {
  assert(
    sessions.length === clients &&
      new Set(sessions).size === clients &&
      sessions.every((id) => /^[a-z0-9]{32}$/.test(id)),
    'Supply one distinct synthetic session per client',
  );
}

type Sample = {
  route: string;
  outcome: string;
  elapsed: number;
  connected: number | null;
  firstByte: number | null;
};
const agent = new Agent({
  keepAlive: mode === 'reuse',
  maxSockets: mode === 'reuse' ? sockets : clients,
  maxCachedSessions: 0,
});
function httpSample(route: string, session = '', expectedField = 'results'): Promise<Sample> {
  return new Promise((resolve) => {
    const start = performance.now();
    let connected: number | null = null;
    let firstByte: number | null = null;
    const finish = (outcome: string) => {
      clearTimeout(timer);
      resolve({ route, outcome, elapsed: performance.now() - start, connected, firstByte });
    };
    const request = get(
      {
        ...origin,
        agent,
        path: route,
        headers: {
          Host: 'localhost:18443',
          ...(session ? { Cookie: 'hader_native_session=' + session } : {}),
        },
      },
      (response) => {
        firstByte = performance.now() - start;
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          body += chunk;
        });
        response.on('error', () => finish('response_error'));
        response.on('end', () => {
          if (response.statusCode !== 200) return finish('http_' + response.statusCode);
          try {
            const payload: unknown = JSON.parse(body);
            const valid =
              typeof payload === 'object' &&
              payload !== null &&
              expectedField in payload &&
              (expectedField !== 'service' ||
                (payload as Record<string, unknown>).service === 'hader-native');
            finish(valid ? 'ok' : 'invalid_response');
          } catch {
            finish('invalid_response');
          }
        });
      },
    );
    const timer = setTimeout(() => request.destroy(new Error('deadline')), timeout);
    request.on('socket', (socket: TLSSocket) => {
      if (socket.authorized) connected = performance.now() - start;
      else
        socket.once('secureConnect', () => {
          connected = performance.now() - start;
        });
    });
    request.on('error', (error) =>
      finish(
        error.message === 'deadline' ? 'timeout' : error.name + ':' + error.message.split(' ')[0],
      ),
    );
  });
}

function tlsSample(): Promise<Sample> {
  return new Promise((resolve) => {
    const start = performance.now();
    const finish = (outcome: string) => {
      clearTimeout(timer);
      const elapsed = performance.now() - start;
      resolve({
        route: 'TLS',
        outcome,
        elapsed,
        connected: outcome === 'ok' ? elapsed : null,
        firstByte: null,
      });
    };
    const socket = connect(origin, () => {
      finish('ok');
      socket.end();
    });
    const timer = setTimeout(() => socket.destroy(new Error('deadline')), timeout);
    socket.on('error', (error) => finish(error.message === 'deadline' ? 'timeout' : 'tls_error'));
  });
}

function p95(values: number[]) {
  return values.length
    ? Math.round(values.sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1]!)
    : null;
}
function report(samples: Sample[]) {
  const completed = samples.filter((sample) => sample.outcome === 'ok');
  const milestones = (field: 'connected' | 'firstByte') =>
    samples.flatMap((sample) => (sample[field] === null ? [] : [sample[field]]));
  return {
    attempts: samples.length,
    outcomes: Object.fromEntries(
      [...new Set(samples.map((s) => s.outcome))].map((outcome) => [
        outcome,
        samples.filter((sample) => sample.outcome === outcome).length,
      ]),
    ),
    served_p95_ms: p95(completed.map((sample) => sample.elapsed)),
    socket_wait_and_tls_p95_ms: p95(milestones('connected')),
    first_byte_p95_ms: p95(milestones('firstByte')),
  };
}

try {
  assert.equal(
    (await httpSample('/health', '', 'service')).outcome,
    'ok',
    'Disposable HTTPS deployment unavailable',
  );
  const loop = monitorEventLoopDelay({ resolution: 20 });
  loop.enable();
  const start = performance.now();
  const initialCpu = process.cpuUsage();
  const samples = await Promise.all(
    Array.from({ length: clients }, async (_, index) => {
      if (mode === 'tls') return tlsSample();
      if (rate)
        await new Promise((resolve) =>
          setTimeout(resolve, Math.max(0, start + (index * 1000) / rate - performance.now())),
        );
      const path = routes[index % routes.length]!;
      return httpSample(path, sessions[index], path === '/v2/medical/history' ? 'data' : 'results');
    }),
  );
  loop.disable();
  const cpu = process.cpuUsage(initialCpu);
  console.log(
    JSON.stringify(
      {
        mode,
        clients,
        socket_limit: mode === 'reuse' ? sockets : clients,
        rate,
        duration_ms: Math.round(performance.now() - start),
        generator_cpu_ms: Math.round((cpu.system + cpu.user) / 1000),
        generator_event_loop_p95_ms: Math.round(loop.percentile(95) / 1e6),
        ...report(samples),
        operations: Object.fromEntries(
          [...new Set(samples.map((s) => s.route))].map((route) => [
            route,
            report(samples.filter((s) => s.route === route)),
          ]),
        ),
      },
      null,
      2,
    ),
  );
  const failed = samples.some((sample) => sample.outcome !== 'ok');
  const operations = new Set(samples.map((sample) => sample.route));
  if (
    failed ||
    [...operations].some(
      (route) =>
        (p95(samples.filter((sample) => sample.route === route).map((sample) => sample.elapsed)) ??
          0) >= 1000,
    )
  )
    process.exitCode = 1;
} finally {
  agent.destroy();
}
