import { expect, test } from '@jest/globals';
import { appointmentTime } from '../../apps/hader-pro/src/features/appointment-time';

test('Baghdad scheduling preserves explicit zones and accepts local Arabic digits', () => {
  expect(appointmentTime(' ٢٠٢٧-٠١-٢٠ ٠٩:٣٠ ')).toBe('2027-01-20T09:30:00+03:00');
  expect(appointmentTime('2027-01-20T06:30:00Z')).toBe('2027-01-20T06:30:00Z');
  expect(appointmentTime('')).toBe('');
});
