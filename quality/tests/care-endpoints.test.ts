import { expect, test } from '@jest/globals';
import { careApi } from '../../apps/mobile-shared/src/api/care';
import { checkPlayIntegrity } from '../../apps/mobile-shared/src/api/play-integrity';
import { account, accountId, origin, otherId, scenario } from './api-fixtures';

const session = () => ({ path: '/v2/session', response: account('doctor') });
const page = { results: [{ id: 1 }], next: null };
const read = (path: string, response: unknown = page) => [session(), { path, response }, session()];
const write = (path: string, method: string, body?: unknown) => [
  session(),
  { path, method, body, response: {} },
  session(),
];

test('care read routes include session checks for each resource', async () => {
  const api = careApi(origin, accountId, ['doctor']);
  await scenario(
    [
      ...read('/v2/clinics/managed?cursor=a%26b', { results: [], next: null }),
      ...read('/v2/clinical/patients/' + otherId + '/records'),
      ...read('/v2/medical/history', { data: { chronic_conditions: 'fixture' } }),
      ...read('/v2/medical/records'),
      ...read('/v2/home/providers'),
      ...read('/v2/home/requests'),
      ...read('/v2/home/requests/1/files', [{ id: 1 }]),
      ...read('/v2/offers?audience=center'),
      ...read('/v2/support'),
      ...read('/v2/representatives/slots'),
      ...read('/v2/representatives/visits'),
      ...read('/v2/queue'),
      ...read('/v2/notifications'),
      session(),
    ],
    async () => {
      expect((await api.managedClinics('a&b')).items).toEqual([]);
      expect((await api.clinicalFiles(otherId)).items).toEqual(page.results);
      expect(await api.history()).toEqual({ chronic_conditions: 'fixture' });
      for (const readList of [api.records, api.providers, api.requests])
        expect((await readList()).items).toEqual(page.results);
      expect(await api.homeFiles(1)).toEqual([{ id: 1 }]);
      expect((await api.offers('center')).items).toEqual(page.results);
      for (const readList of [api.tickets, api.slots, api.visits, api.queue, api.notices])
        expect((await readList()).items).toEqual(page.results);
      await api.assertSession();
    },
  );
});

test('care write routes use scoped payloads for history, home services, support and visits', async () => {
  const api = careApi(origin, accountId, ['doctor']);
  await scenario(
    [
      ...write('/v2/medical/history', 'PUT', { chronic_conditions: 'a', current_complaints: 'b' }),
      ...write('/v2/home/requests', 'POST', { provider: otherId, description: 'a', address: 'b' }),
      ...write('/v2/home/requests/1/decision', 'POST', { status: 'confirmed' }),
      ...write('/v2/home/requests/1', 'PATCH', { status: 'arrived' }),
      ...write('/v2/support', 'POST', { subject: 'a', body: 'b' }),
      ...write('/v2/representatives/slots', 'POST', {
        starts: '08:00',
        ends: '10:00',
        capacity: 1,
      }),
      ...write('/v2/representatives/visits', 'POST', { slot: 1 }),
      ...write('/v2/representatives/visits/1', 'PATCH', { status: 'rejected' }),
      ...write('/v2/queue/checkin/' + otherId, 'POST'),
      ...write('/v2/bookings/decision', 'POST', {
        appointment_id: otherId,
        kind: 'doctor',
        action: 'reject',
        rejection_reason: 'fixture',
      }),
      ...write('/v2/bookings/decision', 'POST', {
        appointment_id: otherId,
        kind: 'doctor',
        action: 'complete',
      }),
      ...write('/v2/notifications/devices', 'PUT', { expo: 'fixture' }),
      ...write('/v2/notifications/devices', 'DELETE', { expo: 'fixture' }),
    ],
    async () => {
      await api.saveHistory('a', 'b');
      await api.requestHome(otherId, 'a', 'b');
      await api.homeDecision(1, 'confirmed');
      await api.progress(1, { status: 'arrived' });
      await api.ticket('a', 'b');
      await api.createSlot('08:00', '10:00', 1);
      await api.visit(1);
      await api.visitDecision(1, 'rejected');
      await api.checkin(otherId);
      await api.decision(otherId, 'doctor', 'reject', 'fixture');
      await api.decision(otherId, 'doctor', 'complete');
      await api.registerDevice('fixture');
      await api.unregisterDevice('fixture');
    },
  );
});

test('malformed file lists cannot be treated as valid medical data', async () => {
  await scenario(read('/v2/home/requests/1/files', {}), async () => {
    await expect(careApi(origin, accountId, ['doctor']).homeFiles(1)).rejects.toThrow(
      'Invalid files',
    );
  });
});

test('play integrity proof uses the issued request hash and a fresh session', async () => {
  const nonce = 'a'.repeat(43);
  const hash = 'b'.repeat(43);
  const provider = {
    prepareIntegrityTokenProviderAsync: async (number: string) => {
      expect(number).toBe('123');
    },
    requestIntegrityCheckAsync: async (value: string) => {
      expect(value).toBe(hash);
      return 'synthetic';
    },
  };
  await scenario(
    [
      {
        path: '/v2/integrity/play/challenge',
        method: 'POST',
        body: { app_id: 'com.hader.pro' },
        response: { nonce, request_hash: hash, expires_in: 120 },
      },
      {
        path: '/v2/integrity/play/verify',
        method: 'POST',
        body: { app_id: 'com.hader.pro', nonce, token: 'synthetic' },
        response: { verified: true },
      },
    ],
    async () => {
      await checkPlayIntegrity(origin, 'com.hader.pro', '123', async () => 'fixture', provider);
    },
  );
  await expect(
    checkPlayIntegrity(origin, 'com.hader.pro', 'invalid', async () => 'fixture', provider),
  ).rejects.toThrow('Invalid Cloud project number');
});
