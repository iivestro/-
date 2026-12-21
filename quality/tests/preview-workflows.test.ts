import { expect, test, jest, afterEach } from '@jest/globals';
import { createPatientDemo, demoForm } from '../../apps/tests/fixtures/patient-demo';
import { createProDemo } from '../../apps/tests/fixtures/pro-demo';

afterEach(() => jest.restoreAllMocks());

test('patient preview catalog, booking, cancellation and queue remain local and isolated', async () => {
  const network = jest.spyOn(globalThis, 'fetch');
  const first = createPatientDemo();
  const second = createPatientDemo();
  const doctor = (await first.patient.doctors('الأطفال')).items[0]!;
  const center = (await first.patient.centers()).items[0]!;
  expect((await first.patient.doctors('', center.id)).items).toHaveLength(1);
  expect((await first.patient.nearby(0, 0))).toHaveLength(2);
  const day = '2027-01-01';
  const id = await first.patient.book(doctor, day);
  await expect(first.patient.book(doctor, day)).rejects.toThrow('Duplicate');
  const booking = (await first.patient.bookings()).items.find((item) => item.id === id)!;
  expect(booking.status).toBe('pending');
  await first.patient.cancel(booking, 'fixture');
  await expect(first.patient.cancel(booking)).rejects.toThrow('Invalid cancellation');
  expect((await second.patient.bookings()).items).toHaveLength(1);
  const original = (await first.patient.bookings()).items.find((item) => item.status === 'confirmed')!;
  await first.patient.cancel(original);
  expect((await first.patient.queue()).items[0]?.status).toBe('cancelled');
  const notice = (await first.patient.notices()).items[0]!;
  await first.patient.markRead(notice.id);
  expect((await first.patient.notices()).items[0]?.read).toBe(true);
  expect(network).not.toHaveBeenCalled();
});

test('patient preview medical history, reports, home services and support do not use a server', async () => {
  const network = jest.spyOn(globalThis, 'fetch');
  const { care } = createPatientDemo();
  await care.saveHistory('fixture', 'fixture');
  expect(await care.history()).toEqual({ chronic_conditions: 'fixture', current_complaints: 'fixture' });
  await care.uploadRecord(demoForm({ title: 'fixture' }));
  expect((await care.records()).items[0]?.title).toBe('fixture');
  const provider = (await care.providers()).items[0]!;
  await care.requestHome(String(provider.account_id), 'fixture', 'fixture');
  const request = (await care.requests()).items[0]!;
  await care.homeDecision(Number(request.id), 'cancelled', 'fixture');
  await care.uploadHome(Number(request.id), new FormData());
  expect(await care.homeFiles(Number(request.id))).toHaveLength(1);
  expect((await care.offers('doctor')).items).toHaveLength(1);
  expect((await care.offers('center')).items).toHaveLength(1);
  await care.ticket('fixture', 'fixture');
  expect((await care.tickets()).items[0]?.subject).toBe('fixture');
  await expect(care.requestHome('unknown', '', '')).rejects.toThrow();
  await expect(care.homeDecision(-1, 'confirmed')).rejects.toThrow();
  expect(network).not.toHaveBeenCalled();
});

test('professional preview follows booking, queue and representative transitions', async () => {
  const network = jest.spyOn(globalThis, 'fetch');
  const api = createProDemo('doctor');
  const id = String((await api.bookings()).items[0]?.id);
  await api.decision(id, 'doctor', 'confirm', 'fixture');
  await expect(api.decision(id, 'doctor', 'reject')).rejects.toThrow('Invalid state');
  await api.decision(id, 'doctor', 'reschedule', 'fixture');
  await api.checkin(id);
  await api.checkin(id);
  expect((await api.queue()).items.filter((item) => item.appointment_id === id)).toHaveLength(1);
  const queue = (await api.queue()).items.find((item) => item.appointment_id === id)!;
  await expect(api.queueStatus(Number(queue.id), 'completed')).rejects.toThrow();
  await api.queueStatus(Number(queue.id), 'called');
  await api.queueStatus(Number(queue.id), 'completed');
  expect((await api.bookings()).items.find((item) => item.id === id)?.status).toBe('completed');
  await expect(api.createSlot('12:00', '11:00', 1)).rejects.toThrow();
  await api.createSlot('10:00', '11:00', 1);
  const slot = (await api.slots()).items.at(-1)!;
  await api.visit(Number(slot.id));
  await expect(api.visit(Number(slot.id))).rejects.toThrow('Duplicate');
  const visit = (await api.visits()).items[0]!;
  await api.visitDecision(Number(visit.id), 'approved', '10:00');
  await expect(api.visitDecision(Number(visit.id), 'rejected')).rejects.toThrow();
  expect(network).not.toHaveBeenCalled();
});

test('professional preview home requests and notices stay isolated', async () => {
  const network = jest.spyOn(globalThis, 'fetch');
  const api = createProDemo('home-provider', 'nurse_female');
  const id = Number((await api.requests()).items[0]?.id);
  await api.progress(id, { status: 'quoted', arrival: 'fixture', quoted_price: 1000 });
  await api.uploadHome(id, new FormData());
  expect((await api.requests()).items[0]?.status).toBe('quoted');
  const notice = (await api.notices()).items[0]!;
  await api.markRead(Number(notice.id));
  expect((await api.notices()).items[0]?.is_read).toBe(true);
  await api.ticket('fixture', 'fixture');
  expect((await api.tickets()).items[0]?.subject).toBe('fixture');
  await expect(api.markRead(-1)).rejects.toThrow();
  expect(network).not.toHaveBeenCalled();
});
