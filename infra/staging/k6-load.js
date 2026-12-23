import http from 'k6/http';
import { check } from 'k6';
import exec from 'k6/execution';
import { Trend } from 'k6/metrics';

// No configurable remote origin: all probes must hit this run's disposable Compose proxy.
const origin = 'https://localhost:18443';
const fixtures = JSON.parse(open(__ENV.HADER_K6_FIXTURES));
const vus = Number(__ENV.HADER_K6_VUS);
const offsets = { 10: 0, 50: 10, 100: 60 };
if (!(vus in offsets) || fixtures.sessions.length !== 160) {
  throw new Error('Expected bounded, distinct synthetic sessions.');
}
const successful = new Trend('hader_successful_duration', true);
const operations = ['session', 'doctors', 'bookings', 'history', 'notifications', 'queue',
  'create_booking', 'own_booking', 'cancel_booking', 'cancelled_booking'];
const thresholds = {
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

function payload(response) {
  try { return response.json(); } catch (_) { return null; }
}

function probe(method, path, name, status, csrf, body, verify, denied = false) {
  const accepted = [status];
  const response = http.request(method, origin + '/v2/' + path,
    body ? JSON.stringify(body) : null, {
      headers: { 'Content-Type': 'application/json', 'Origin': origin, 'X-CSRFToken': csrf },
      tags: { name, operation: name }, responseCallback: http.expectedStatuses(...accepted),
      timeout: '15s',
    });
  const data = payload(response);
  const valid = accepted.includes(response.status) && (denied || verify(data));
  check(valid, { [name]: (result) => result === true });
  if (valid && !denied) successful.add(response.timings.duration, { operation: name });
  return valid ? data : null;
}

const page = (data) => data !== null && Array.isArray(data.results);
const object = (data) => data !== null && typeof data === 'object' && !Array.isArray(data);

export default function () {
  const fixture = fixtures.sessions[offsets[vus] + exec.vu.idInTest - 1];
  const jar = http.cookieJar();
  jar.set(origin, 'hader_native_session', fixture.session, { secure: true, path: '/' });
  jar.set(origin, 'csrftoken', fixture.csrf, { secure: true, path: '/' });
  let csrf = fixture.csrf;
  const session = probe('GET', 'session', 'session', 200, csrf, null,
    (data) => object(data) && data.role === 'patient' && data.account?.id === fixture.patient
      && typeof data.csrfToken === 'string');
  if (session) csrf = session.csrfToken;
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
  const id = booking ? booking.id : '';
  probe('GET', 'bookings', 'own_booking', 200, csrf, null,
    (data) => page(data) && data.results.length === 1 && data.results[0].id === id);
  probe('POST', 'bookings/decision', 'deny_cross_patient_cancel', 404, csrf,
    { kind: 'doctor', action: 'cancel', appointment_id: fixtures.protected }, () => true, true);
  probe('POST', 'bookings/decision', 'cancel_booking', 200, csrf,
    { kind: 'doctor', action: 'cancel', appointment_id: id },
    (data) => object(data) && data.id === id && data.status === 'cancelled');
  probe('GET', 'bookings', 'cancelled_booking', 200, csrf, null,
    (data) => page(data) && data.results.length === 1 && data.results[0].id === id
      && data.results[0].status === 'cancelled');
}
