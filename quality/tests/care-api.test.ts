import { expect, test } from '@jest/globals';
import { careApi } from '../../apps/mobile-shared/src/api/care';
import {
  decodeCarePage,
  decodeClinicSchedule,
  decodeManagedClinics,
  num,
  record,
  txt,
  uuid,
} from '../../apps/mobile-shared/src/api/care-model';
import { account, accountId, origin, otherId, scenario } from './api-fixtures';

const session = () => ({ path: '/v2/session', response: account('doctor') });
const clinicPath = '/v2/clinics/' + otherId + '/schedule';
const shift = { weekday: 1, starts: '08:00', ends: '12:00', daily_limit: null, is_available: true };
const schedule = { daily_limit: 20, shifts: [shift] };

test('care decoders reject non-records, invalid IDs and unbounded numbers', () => {
  for (const value of [null, [], false, 1]) expect(() => record(value)).toThrow();
  for (const value of [0, -1, 0.5, NaN, Infinity, '1']) expect(() => num(value)).toThrow();
  expect(num(1)).toBe(1);
  expect(txt(3)).toBe('3');
  expect(txt(null)).toBe('');
  expect(uuid(accountId)).toBe(accountId);
  expect(() => uuid('invalid')).toThrow();
  expect(() => decodeCarePage({ results: null })).toThrow('Invalid page');
  expect(decodeCarePage({ results: [{ id: 1 }], next: 'cursor' })).toEqual({
    items: [{ id: 1 }],
    more: true,
  });
});

test('clinic schedule decoder accepts bounded shifts and rejects malformed records', () => {
  expect(decodeClinicSchedule(schedule)).toEqual(schedule);
  expect(
    decodeClinicSchedule({ ...schedule, shifts: [{ ...shift, daily_limit: 8 }] }).shifts[0]
      ?.daily_limit,
  ).toBe(8);
  for (const value of [
    { ...schedule, daily_limit: 1001 },
    { ...schedule, shifts: null },
    { ...schedule, shifts: Array(71).fill(shift) },
    { ...schedule, shifts: [{ ...shift, weekday: 7 }] },
    { ...schedule, shifts: [{ ...shift, weekday: 0.5 }] },
    { ...schedule, shifts: [{ ...shift, starts: 8 }] },
    { ...schedule, shifts: [{ ...shift, is_available: 'yes' }] },
  ])
    expect(() => decodeClinicSchedule(value)).toThrow();
});

test('managed clinics only accept cursors for the same origin and route', () => {
  const base = new URL(origin);
  const row = { doctor_id: otherId, doctor__full_name: 'Synthetic' };
  expect(
    decodeManagedClinics({ results: [row], next: '/v2/clinics/managed?cursor=abc' }, base),
  ).toEqual({
    items: [{ id: otherId, name: 'Synthetic' }],
    nextCursor: 'abc',
  });
  expect(decodeManagedClinics({ results: [], next: null }, base).nextCursor).toBeNull();
  for (const next of ['https://other.invalid/v2/clinics/managed', '/v2/bookings']) {
    expect(() => decodeManagedClinics({ results: [], next }, base)).toThrow('Invalid clinic page');
  }
});

test('professional schedule read and write preserve session and payload', async () => {
  await scenario(
    [
      session(),
      { path: clinicPath, response: schedule },
      session(),
      session(),
      { path: clinicPath, method: 'PUT', body: schedule, response: null, status: 204 },
      session(),
    ],
    async () => {
      const api = careApi(origin, accountId, ['doctor']);
      expect(await api.clinicSchedule(otherId)).toEqual(schedule);
      expect(await api.saveClinicSchedule(otherId, schedule)).toBeNull();
    },
  );
});

test('professional booking decisions and queue actions use their exact contracts', async () => {
  await scenario(
    [
      session(),
      {
        path: '/v2/bookings/decision',
        method: 'POST',
        response: {},
        body: {
          appointment_id: otherId,
          kind: 'doctor',
          action: 'confirm',
          appointment_at: '2027-01-01T09:00:00Z',
        },
      },
      session(),
      session(),
      { path: '/v2/queue/3', method: 'PATCH', response: {}, body: { status: 'called' } },
      session(),
    ],
    async () => {
      const api = careApi(origin, accountId, ['doctor']);
      await api.decision(otherId, 'doctor', 'confirm', '2027-01-01T09:00:00Z');
      await api.queueStatus(3, 'called');
    },
  );
});

test('care requests cannot return data after an identity change', async () => {
  await scenario(
    [
      session(),
      { path: '/v2/bookings', response: { results: [], next: null } },
      { path: '/v2/session', response: account('doctor', otherId) },
    ],
    async () => {
      await expect(careApi(origin, accountId, ['doctor']).bookings()).rejects.toThrow(
        'Session changed',
      );
    },
  );
});

test('wrong role prevents access before the medical request', async () => {
  await scenario([{ path: '/v2/session', response: account('patient') }], async () => {
    await expect(careApi(origin, accountId, ['doctor']).history()).rejects.toThrow(
      'Session changed',
    );
  });
});

test('home care, representatives and notifications use scoped write contracts', async () => {
  await scenario(
    [
      session(),
      {
        path: '/v2/home/requests/3/decision',
        method: 'POST',
        response: {},
        body: { status: 'cancelled', cancellation_reason: 'fixture' },
      },
      session(),
      session(),
      {
        path: '/v2/representatives/visits/3',
        method: 'PATCH',
        response: {},
        body: { status: 'approved', entry_time: '09:00' },
      },
      session(),
      session(),
      { path: '/v2/notifications/3/read', method: 'PUT', response: null, status: 204 },
      session(),
    ],
    async () => {
      const api = careApi(origin, accountId, ['doctor']);
      await api.homeDecision(3, 'cancelled', ' fixture ');
      await api.visitDecision(3, 'approved', '09:00');
      await api.markRead(3);
    },
  );
});
