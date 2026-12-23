import http, { type Response } from 'k6/http';
import { check } from 'k6';
import exec from 'k6/execution';
import { Trend } from 'k6/metrics';

type RecordValue = Record<string, unknown>;
type Fixture = { session: string; csrf: string; patient: string; clinic: string; day: string };
type Fixtures = { protected: string; sessions: Fixture[] };
type Method = 'GET' | 'POST';

const object = (data: unknown): data is RecordValue =>
  data !== null && typeof data === 'object' && !Array.isArray(data);
const page = (data: unknown): data is RecordValue & { results: unknown[] } =>
  object(data) && Array.isArray(data.results);

function isFixture(value: unknown): value is Fixture {
  return object(value) && typeof value.session === 'string' && typeof value.csrf === 'string'
    && typeof value.patient === 'string' && typeof value.clinic === 'string' && typeof value.day === 'string';
}

function isFixtures(value: unknown): value is Fixtures {
  return object(value) && typeof value.protected === 'string' && Array.isArray(value.sessions)
    && value.sessions.length === 160 && value.sessions.every(isFixture)
    && new Set(value.sessions.map((entry: Fixture) => entry.session)).size === 160
    && new Set(value.sessions.map((entry: Fixture) => entry.patient)).size === 160;
}

// No configurable remote origin: all probes must hit this run's disposable Compose proxy.
const origin = 'https://localhost:18443';
const fixturePath = __ENV.HADER_K6_FIXTURES;
if (!fixturePath) throw new Error('Missing isolated fixture path.');
const parsed: unknown = JSON.parse(open(fixturePath));
const vus = Number(__ENV.HADER_K6_VUS);
const offsets = { 10: 0, 50: 10, 100: 60 };
if ((vus !== 10 && vus !== 50 && vus !== 100) || !isFixtures(parsed)) {
  throw new Error('Expected bounded, distinct synthetic sessions.');
}
const offset = offsets[vus];
const fixtures = parsed;
const successful = new Trend('hader_successful_duration', true);
const operations = ['session', 'doctors', 'bookings', 'history', 'notifications', 'queue',
  'create_booking', 'own_booking', 'cancel_booking', 'cancelled_booking'];
const thresholds: Record<string, string[]> = {
  checks: ['rate==1'],
  http_req_failed: ['rate==0'],
  iterations: ['count==' + vus],
  http_reqs: ['count==' + (11 * vus)],
  hader_successful_duration: ['p(95)<1000'],
};
for (const operation of operations) {
  thresholds['hader_successful_duration{operation:' + operation + '}'] = ['p(95)<1000'];
}
export const options = {
  scenarios: { booking_journey: { executor: 'per-vu-iterations', vus, iterations: 1,
    maxDuration: '2m' } },
  thresholds,
  summaryTrendStats: ['avg', 'min', 'med', 'p(50)', 'p(95)', 'p(99)', 'max'],
  insecureSkipTLSVerify: false,
  maxRedirects: 0,
  systemTags: ['status', 'method', 'name', 'expected_response', 'scenario', 'error_code'],
};

function payload(response: Response): unknown {
  try { return response.json(); } catch { return null; }
}

function probe(method: Method, path: string, name: string, status: number, csrf: string,
  body: RecordValue | null, verify: (data: unknown) => boolean, denied = false): unknown {
  const response = http.request(method, origin + '/v2/' + path,
    body ? JSON.stringify(body) : null, {
      headers: { 'Content-Type': 'application/json', 'Origin': origin, 'X-CSRFToken': csrf },
      tags: { name, operation: name }, responseCallback: http.expectedStatuses(status),
      timeout: '15s',
    });
  const data = payload(response);
  const valid = response.status === status && (denied || verify(data));
  check(valid, { [name]: (result) => result === true });
  if (valid && !denied) successful.add(response.timings.duration, { operation: name });
  return valid ? data : null;
}

function singleBooking(data: unknown, id: string, status?: string): boolean {
  if (!page(data) || data.results.length !== 1) return false;
  const booking = data.results[0];
  return object(booking) && booking.id === id && (status === undefined || booking.status === status);
}

export default function () {
  const fixture = fixtures.sessions[offset + exec.vu.idInTest - 1];
  if (!fixture) throw new Error('Synthetic session allocation is outside the current phase.');
  const jar = http.cookieJar();
  jar.set(origin, 'hader_native_session', fixture.session, { secure: true, path: '/' });
  jar.set(origin, 'csrftoken', fixture.csrf, { secure: true, path: '/' });
  let csrf = fixture.csrf;
  const session = probe('GET', 'session', 'session', 200, csrf, null,
    (data) => object(data) && data.role === 'patient' && object(data.account)
      && data.account.id === fixture.patient && typeof data.csrfToken === 'string');
  if (object(session) && typeof session.csrfToken === 'string') csrf = session.csrfToken;
  probe('GET', 'catalog/doctors', 'doctors', 200, csrf, null,
    (data) => page(data) && data.results.length > 0);
  probe('GET', 'bookings', 'bookings', 200, csrf, null,
    (data) => page(data) && data.results.length === 0);
  probe('GET', 'medical/history', 'history', 200, csrf, null,
    (data) => object(data) && Object.prototype.hasOwnProperty.call(data, 'data'));
  probe('GET', 'notifications', 'notifications', 200, csrf, null, page);
  probe('GET', 'queue', 'queue', 200, csrf, null, page);
  const booking = probe('POST', 'bookings', 'create_booking', 201, csrf, {
    kind: 'doctor', doctor_id: fixture.clinic, requested_date: fixture.day,
    notes: 'Synthetic k6 booking',
  }, (data) => object(data) && typeof data.id === 'string' && data.status === 'pending');
  const id = object(booking) && typeof booking.id === 'string' ? booking.id : '';
  probe('GET', 'bookings', 'own_booking', 200, csrf, null,
    (data) => singleBooking(data, id));
  probe('POST', 'bookings/decision', 'deny_cross_patient_cancel', 404, csrf,
    { kind: 'doctor', action: 'cancel', appointment_id: fixtures.protected }, () => true, true);
  probe('POST', 'bookings/decision', 'cancel_booking', 200, csrf,
    { kind: 'doctor', action: 'cancel', appointment_id: id },
    (data) => object(data) && data.id === id && data.status === 'cancelled');
  probe('GET', 'bookings', 'cancelled_booking', 200, csrf, null,
    (data) => singleBooking(data, id, 'cancelled'));
}
