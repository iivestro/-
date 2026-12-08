import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('shared Baghdad calendar crosses midnight and year boundaries', () => {
  const source = readFileSync(
    new URL('../assets/js/api/baghdad-dates.js', import.meta.url),
    'utf8',
  );
  const result = runInNewContext(
    source +
      `
    JSON.stringify([
      baghdadDateOffset(0, new Date("2026-12-31T20:59:59Z")),
      baghdadDateOffset(0, new Date("2026-12-31T21:00:00Z")),
      baghdadDateOffset(1, new Date("2026-12-31T20:59:59Z")),
      baghdadDateOffset(-1, new Date("2026-12-31T21:00:00Z")),
      haderAppointmentDayTime(null, "2000-01-01", "موعدك: "),
      haderAppointmentDayTime("2000-01-01T09:00:00Z", "", "الموعد: ").startsWith("الموعد: 2000-01-01، الساعة ")
    ])
  `,
  );
  assert.deepEqual(JSON.parse(result), [
    '2026-12-31',
    '2027-01-01',
    '2027-01-01',
    '2026-12-31',
    'اليوم المطلوب: 2000-01-01 — بانتظار تحديد الساعة',
    true,
  ]);
});
