// Bounded synthetic readiness load: not an estimate of booking capacity.
import http from 'k6/http';
import { check, sleep } from 'k6';

const origin = 'https://localhost:18443';
export const options = {
  vus: 10,
  duration: '30s',
  // The isolated runner creates its own temporary CA. Production must validate TLS.
  insecureSkipTLSVerify: true,
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<1000'],
    checks: ['rate==1'],
  },
};
export default function (): void {
  const response = http.get(origin + '/health');
  check(response, { 'health returns 200': (r) => r.status === 200 });
  const ready = http.get(origin + '/ready');
  check(ready, { 'readiness returns 200': (r) => r.status === 200 });
  sleep(1);
}
