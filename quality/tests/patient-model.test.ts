import { expect, test } from '@jest/globals';
import { patientApi } from '../../apps/mobile-shared/src/api/patient';
import {
  decodeBooking,
  decodeCenter,
  decodeDoctor,
  decodeNearby,
  decodeNotice,
  decodePage,
  decodeQueue,
  integer,
  row,
  uuid,
  validateLocation,
} from '../../apps/mobile-shared/src/api/patient-model';
import { account, accountId, origin, otherId, scenario } from './api-fixtures';

const session = () => ({ path: '/v2/session', response: account() });

test('catalog records validate identifiers and use the existing specialty fallback', () => {
  const doctor = {
    doctor_id: accountId,
    doctor__full_name: 'Synthetic',
    specialty_name: 'General',
    center_id: null,
  };
  expect(decodeDoctor(doctor)).toEqual({
    id: accountId,
    name: 'Synthetic',
    specialty: 'General',
    centerId: null,
  });
  expect(decodeDoctor({ ...doctor, specialty__name_ar: 'عام', center_id: otherId }).specialty).toBe(
    'عام',
  );
  expect(decodeCenter({ account_id: otherId, name: 'Synthetic' }).address).toBe('');
  expect(() => decodeDoctor({ ...doctor, center_id: 'bad' })).toThrow('Invalid ID');
});

test('patient page, numeric IDs and records reject malformed payloads', () => {
  for (const value of [null, [], 1]) expect(() => row(value)).toThrow();
  for (const value of [-1, 0.1, Infinity, '1']) expect(() => integer(value)).toThrow();
  expect(integer(0)).toBe(0);
  expect(() => uuid(123)).toThrow();
  expect(() => decodePage({ results: {} }, row)).toThrow('Invalid page');
  expect(decodePage({ results: [{ id: 1 }], next: '/v2/queue?cursor=abc' }, row).more).toBe(true);
  expect(decodePage({ results: [], next: null }, row).more).toBe(false);
});

test('booking, queue and notification data retain the approved interface contracts', () => {
  const data = { id: otherId, requested_date: '2027-01-01', status: 'confirmed', kind: 'center' };
  expect(decodeBooking({ ...data, patients_ahead: 0 })).toMatchObject({
    kind: 'center',
    patientsAhead: 0,
  });
  expect(decodeBooking(data).patientsAhead).toBeUndefined();
  expect(() => decodeBooking({ ...data, kind: 'other' })).toThrow('Unknown booking kind');
  expect(decodeQueue({ id: 1, number: 2, ahead: 0, status: 'called' }).ahead).toBe(0);
  expect(decodeNotice({ id: 1, body: 'Synthetic', is_read: true }).read).toBe(true);
  expect(decodeNotice({ id: 1, body: 'Synthetic', is_read: false }).read).toBe(false);
});

test('geographic and nearby data validation rejects impossible values', () => {
  for (const [lat, lon] of [
    [91, 0],
    [0, -181],
    [NaN, 0],
    [0, Infinity],
  ] as const) {
    expect(() => validateLocation(lat, lon)).toThrow('Invalid location');
  }
  expect(() => validateLocation(-90, 180)).not.toThrow();
  expect(() => decodeNearby(null)).toThrow('Invalid nearby result');
  expect(() => decodeNearby([{ account__role: 'doctor', distance_km: -1 }])).toThrow(
    'Invalid distance',
  );
});

test('patient catalog, queue and notices revalidate identity and encode queries', async () => {
  await scenario(
    [
      session(),
      {
        path: '/v2/catalog/doctors?q=a%26b&center=' + otherId,
        response: { results: [], next: null },
      },
      session(),
      session(),
      { path: '/v2/catalog/centers?q=a%26b', response: { results: [], next: null } },
      session(),
      session(),
      {
        path: '/v2/queue',
        response: { results: [{ id: 1, number: 2, ahead: 0, status: 'called' }] },
      },
      session(),
      session(),
      {
        path: '/v2/notifications',
        response: { results: [{ id: 1, body: 'Synthetic', is_read: false }] },
      },
      session(),
      session(),
      { path: '/v2/notifications/1/read', method: 'PUT', response: null, status: 204 },
      session(),
    ],
    async () => {
      const api = patientApi(origin, accountId);
      await api.doctors('a&b', otherId);
      await api.centers('a&b');
      expect((await api.queue()).items[0]?.number).toBe(2);
      expect((await api.notices()).items[0]?.read).toBe(false);
      await api.markRead(1);
    },
  );
});

test('center booking includes both verified identifiers', async () => {
  await scenario(
    [
      session(),
      {
        path: '/v2/bookings',
        method: 'POST',
        response: { id: otherId },
        body: {
          kind: 'center',
          doctor_id: accountId,
          center_id: otherId,
          requested_date: '2027-01-01',
        },
      },
      session(),
    ],
    async () => {
      expect(
        await patientApi(origin, accountId).book(
          { id: accountId, name: 'Synthetic', specialty: '', centerId: otherId },
          '2027-01-01',
        ),
      ).toBe(otherId);
    },
  );
});
