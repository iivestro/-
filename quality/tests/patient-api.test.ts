import { expect, test } from '@jest/globals';
import { canCancel, patientApi, type Booking } from '../../apps/mobile-shared/src/api/patient';
import { account, accountId, origin, otherId, scenario } from './api-fixtures';

const booking: Booking = {
  id: otherId, kind: 'doctor', day: '2027-01-01', status: 'confirmed', time: '', provider: 'Synthetic',
};
const session = () => ({ path: '/v2/session', response: account() });

test.each(['pending', 'confirmed', 'cancelled', 'completed', 'rejected'])(
  'booking cancellation policy for %s', (status) => {
    expect(canCancel({ ...booking, status })).toBe(status === 'pending' || status === 'confirmed');
  },
);

test('booking uses scoped identity and correct doctor request fields', async () => {
  await scenario([
    session(),
    { path: '/v2/bookings', method: 'POST', response: { id: otherId },
      body: { kind: 'doctor', doctor_id: otherId, requested_date: booking.day } },
    session(),
  ], async () => {
    const api = patientApi(origin, accountId);
    expect(await api.book({ id: otherId, name: 'Synthetic', specialty: '', centerId: null }, booking.day))
      .toBe(otherId);
  });
});

test('patient cancellation requires the expected appointment and confirmed status', async () => {
  await scenario([
    session(),
    { path: '/v2/bookings/decision', method: 'POST', response: { id: otherId, status: 'cancelled' },
      body: { kind: 'doctor', appointment_id: otherId, action: 'cancel', cancellation_reason: 'fixture' } },
    session(),
  ], async () => {
    expect(await patientApi(origin, accountId).cancel(booking, ' fixture ')).toBeNull();
  });
  await scenario([
    session(),
    { path: '/v2/bookings/decision', method: 'POST', response: { id: accountId, status: 'cancelled' } },
  ], async () => {
    await expect(patientApi(origin, accountId).cancel(booking)).rejects.toThrow('Cancellation not confirmed');
  });
});

test('data is discarded if the session changes after a read', async () => {
  await scenario([
    session(),
    { path: '/v2/bookings', response: { results: [], next: null } },
    { path: '/v2/session', response: account('patient', otherId) },
  ], async () => {
    await expect(patientApi(origin, accountId).bookings()).rejects.toThrow('Session changed');
  });
});

test('nearby results filter non-doctors and sort by distance', async () => {
  await scenario([
    session(),
    { path: '/v2/providers/nearby?kind=doctors', method: 'POST', body: { latitude: 32, longitude: 44 },
      response: [
        { account__role: 'doctor', account_id: otherId, account__full_name: 'Far', distance_km: 4 },
        { account__role: 'lab', account_id: otherId, distance_km: 1 },
        { account__role: 'doctor', account_id: accountId, account__full_name: 'Near', distance_km: 2 },
      ] },
    session(),
  ], async () => {
    expect((await patientApi(origin, accountId).nearby(32, 44)).map((doctor) => doctor.distanceKm))
      .toEqual([2, 4]);
  });
});

test('nearby centers use the authenticated session and reject invalid coordinates before networking',async()=>{
 await scenario([
  session(),
  {path:'/v2/providers/nearby?kind=centers',method:'POST',body:{latitude:32,longitude:44},response:[
   {account_id:accountId,name:'Far center',address:'Najaf',latitude:32.04,longitude:44,distance_km:4},
   {account_id:otherId,name:'Near center',address:'Najaf',latitude:32.01,longitude:44,distance_km:1},
  ]},
  session(),
 ],async()=>{
  expect((await patientApi(origin,accountId).nearbyCenters(32,44)).map(c=>c.id)).toEqual([otherId,accountId]);
 });
 await scenario([],async()=>{expect(()=>patientApi(origin,accountId).nearbyCenters(NaN,44)).toThrow('Invalid location')});
});
