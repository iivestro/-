import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPatientDemo, demoForm } from '../hader-patient/src/demo';
import { createProDemo } from '../hader-pro/src/demo';
test('patient preview booking, cancellation, queue and rebooking', async () => {
  const d = createPatientDemo();
  const initial = (await d.patient.bookings()).items[0]!;
  await d.patient.cancel(initial, 'fixture reason');
  assert.equal((await d.patient.bookings()).items[0]?.cancellationReason, 'fixture reason');
  assert.equal((await d.patient.queue()).items[0]?.status, 'cancelled');
  const doctor = (await d.patient.doctors()).items[0]!;
  const pk = await d.patient.book(doctor, initial.day);
  await assert.rejects(d.patient.book(doctor, initial.day));
  const next = (await d.patient.bookings()).items.find((b) => b.id === pk)!;
  await d.patient.cancel(next);
  assert.ok(await d.patient.book(doctor, initial.day));
  assert.equal((await createPatientDemo().patient.bookings()).items.length, 1);
});
test('patient preview centers, search and local distance', async () => {
  const p = createPatientDemo().patient;
  const c = (await p.centers()).items[0]!;
  assert.equal((await p.doctors('', c.id)).items.length, 1);
  assert.equal((await p.doctors('الأطفال')).items.length, 1);
  const near = await p.nearby(0, 0);
  assert.equal(near.length, 2);
  assert.ok(near[0]!.distanceKm < near[1]!.distanceKm);
});
test('patient medical preview isolated and attachments synthetic', async () => {
  const c = createPatientDemo().care;
  await c.saveHistory('fixture', '');
  assert.deepEqual(await c.history(), { chronic_conditions: 'fixture', current_complaints: '' });
  await c.uploadRecord(demoForm({ title: 'local fixture' }));
  assert.equal((await c.records()).items[0]?.title, 'local fixture');
  assert.equal((await createPatientDemo().care.records()).items.length, 1);
  assert.equal(Object.hasOwn(c, 'createChat'), false);
});
test('patient home requests and support do not escape preview', async () => {
  const c = createPatientDemo().care;
  const provider = (await c.providers()).items[0]!;
  await c.requestHome(String(provider.account_id), 'fixture', 'synthetic address');
  assert.equal((await c.requests()).items[0]?.status, 'pending');
  await c.ticket('fixture', 'local');
  assert.equal((await c.tickets()).items.length, 1);
});
test('pro doctor preview booking, queue, representative and new session isolation', async () => {
  const d = createProDemo('doctor');
  const row = (await d.bookings()).items[0]!;
  await d.decision(String(row.id), 'doctor', 'confirm', '2026-12-03T15:00:00+03:00');
  await d.checkin(String(row.id));
  const q = (await d.queue()).items.find((x) => x.appointment_id === row.id)!;
  await d.queueStatus(Number(q.id), 'called');
  await d.queueStatus(Number(q.id), 'completed');
  assert.equal((await d.queue()).items.find((x) => x.id === q.id)?.status, 'completed');
  const visit = (await d.visits()).items[0]!;
  await d.visitDecision(Number(visit.id), 'approved', '11:00');
  assert.equal((await d.visits()).items[0]?.status, 'approved');
  assert.equal((await createProDemo('doctor').bookings()).items[0]?.status, 'pending');
});
test('pro lab and nurse previews', async () => {
  const l = createProDemo('home-provider', 'lab');
  const r = (await l.requests()).items.find((x) => x.status === 'completed')!;
  await l.uploadHome(Number(r.id), new FormData());
  await l.progress(Number(r.id), { status: 'results_ready' });
  assert.equal((await l.requests()).items.find((x) => x.id === r.id)?.status, 'results_ready');
  const n = createProDemo('home-provider', 'nurse_female');
  assert.equal((await n.requests()).items[0]?.provider_kind, 'nurse_female');
  assert.equal(Object.hasOwn(n, 'chats'), false);
});
