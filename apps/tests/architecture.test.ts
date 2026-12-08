import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(__dirname, '../../..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');

const features = {
  'hader-patient': [
    'PatientDirectoryResults',
    'PatientBookings',
    'PatientNotices',
    'PatientQueue',
    'PatientBookingDialog',
    'MedicalHistory',
    'HomeCareRequests',
    'MedicalOffers',
    'PatientSupport',
  ],
  'hader-pro': [
    'ProfessionalBookings',
    'ProfessionalQueue',
    'RepresentativeSlots',
    'RepresentativeVisits',
    'ProfessionalHomeRequests',
    'ProfessionalNotices',
    'ProfessionalSupport',
    'ProfessionalAttachments',
  ],
} as const;

test('mobile screens compose independently typed features and retain shared security controls', () => {
  for (const app of ['hader-patient', 'hader-pro'] as const) {
    const base = `apps/${app}/src/`;
    const dashboard = read(base + 'dashboard.tsx');
    const screens = dashboard + (app === 'hader-patient' ? read(base + 'care.tsx') : '');
    assert.match(dashboard, /<DeviceLockSetting\s*\/>/);
    assert.match(dashboard, /<StageNotifications\b/);
    assert.doesNotMatch(dashboard, /StyleSheet\.create\(|useState\(|useRef\(/);
    for (const name of features[app]) {
      const feature = read(base + `features/${name}.tsx`);
      assert.ok(screens.includes(`./features/${name}`), name);
      assert.match(screens, new RegExp(`<${name}\\b`), name);
      assert.ok(feature.includes(`export function ${name}(`), name);
      assert.match(feature, /Pick\s*<\s*ReturnType\s*<\s*typeof\s+use/);
      assert.doesNotMatch(feature, /@ts-ignore|@ts-nocheck/);
    }
  }
});

test('admin pages compose independent Django templates without moving authorization into markup', () => {
  const root = 'services/booking-api/native/templates/';
  const pages = {
    admin_dashboard: ['dashboard/sidebar', 'dashboard/metrics', 'dashboard/sections'],
    admin_accounts: ['accounts/create-form', 'accounts/search-form', 'accounts/account-list'],
    admin_bookings: ['bookings/search-form', 'bookings/booking-list'],
    admin_metrics: ['metrics/totals', 'metrics/trends'],
  };
  for (const [page, parts] of Object.entries(pages)) {
    const source = read(root + page + '.html');
    for (const part of parts) {
      assert.ok(source.includes(`{% include "admin/${part}.html" %}`), part);
      assert.ok(read(root + `admin/${part}.html`).trim(), part);
    }
  }
  assert.match(read(root + 'admin/accounts/create-form.html'), /{% csrf_token %}/);
  assert.match(read(root + 'admin/accounts/account-list.html'), /{% csrf_token %}/);
  const handlers = read('services/booking-api/native/admin_accounts_portal.py');
  assert.match(handlers, /from \.admin_account_forms import/);
  assert.match(handlers, /@csrf_protect/);
  assert.match(handlers, /frame-ancestors 'none'/);
});
