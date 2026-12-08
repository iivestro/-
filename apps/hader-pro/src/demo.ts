import type { careApi, Row } from '../../mobile-shared/src/api/care';
// Local synthetic data only. No network, device files, tokens or clinical advice.
export type ProApi = Pick<
  ReturnType<typeof careApi>,
  | 'bookings'
  | 'decision'
  | 'queue'
  | 'checkin'
  | 'queueStatus'
  | 'slots'
  | 'createSlot'
  | 'visits'
  | 'visit'
  | 'visitDecision'
  | 'requests'
  | 'progress'
  | 'uploadHome'
  | 'notices'
  | 'markRead'
  | 'tickets'
  | 'ticket'
>;
export function createProDemo(
  portal: string,
  providerKind: 'lab' | 'nurse_male' | 'nurse_female' = 'lab',
): ProApi {
  const day = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
  let seq = 100;
  const next = () => ++seq;
  const bookings: Row[] = [
    {
      id: '00000000-0000-4000-8000-000000000071',
      patient_name: 'مراجع تجريبي ١',
      requested_date: day,
      status: 'pending',
    },
    {
      id: '00000000-0000-4000-8000-000000000072',
      patient_name: 'مراجع تجريبي ٢',
      requested_date: day,
      status: 'confirmed',
      appointment_at: day + 'T16:00:00+03:00',
    },
  ];
  const queue: Row[] = [
    {
      id: 73,
      patient_name: 'مراجع تجريبي ٢',
      appointment_id: bookings[1]?.id,
      number: 1,
      status: 'waiting',
    },
  ];
  const slots: Row[] = [{ id: 74, doctor_name: 'طبيب تجريبي', starts: '10:00', ends: '13:00' }];
  const visits: Row[] = [
    {
      id: 75,
      doctor_name: 'طبيب تجريبي',
      representative_name: 'مندوب تجريبي',
      day,
      status: 'pending',
    },
  ];
  const requests: Row[] = [
    {
      id: 76,
      patient_name: 'مراجع تجريبي',
      provider_kind: providerKind,
      description: 'طلب خدمة نموذجي',
      address: 'عنوان وهمي',
      contact_phone: 'رقم غير حقيقي',
      status: 'pending',
    },
    {
      id: 77,
      patient_name: 'مراجع تجريبي ٢',
      provider_kind: providerKind,
      description: 'خدمة نموذجية',
      address: 'عنوان وهمي',
      status: providerKind === 'lab' ? 'completed' : 'confirmed',
    },
  ];
  const notices: Row[] = [
    { id: 80, title: 'أهلاً بك في حاضر برو', body: 'إشعار تجريبي محلي', is_read: false },
  ];
  const tickets: Row[] = [];
  const page = (rows: Row[]) => ({ items: rows.map((r) => ({ ...r })), more: false });
  function find(rows: Row[], id: unknown) {
    const r = rows.find((x) => x.id === id);
    if (!r) throw Error('Unknown preview item');
    return r;
  }
  function notice(body: string) {
    notices.unshift({ id: next(), title: 'تحديث محلي', body, is_read: false });
  }
  return {
    async bookings() {
      return page(bookings);
    },
    async decision(id, kind, action, detail) {
      const r = find(bookings, id);
      const decisions = new Map([
        ['confirm', { expectedStatus: 'pending', update: () => { r.status = 'confirmed'; r.appointment_at = detail; } }],
        ['reject', { expectedStatus: 'pending', update: () => { r.status = 'rejected'; r.rejection_reason = detail; } }],
        ['reschedule', { expectedStatus: 'confirmed', update: () => { r.appointment_at = detail; } }],
      ]);
      const decision = decisions.get(action) || { expectedStatus: 'confirmed', update: () => { r.status = 'completed'; } };
      if (r.status !== decision.expectedStatus) throw Error('Invalid state');
      decision.update();
      notice('تم تعديل حجز وهمي');
      return { ...r };
    },
    async queue() {
      return page(queue);
    },
    async checkin(id) {
      const r = find(bookings, id);
      if (r.status !== 'confirmed' || queue.some((x) => x.appointment_id === id))
        throw Error('Invalid queue');
      queue.push({
        id: next(),
        appointment_id: id,
        patient_name: r.patient_name,
        number: queue.length + 1,
        status: 'waiting',
      });
      return {};
    },
    async queueStatus(id, status) {
      const r = find(queue, id);
      if (
        (status === 'called' && r.status !== 'waiting') ||
        (status === 'completed' && r.status !== 'called')
      )
        throw Error('Invalid queue');
      r.status = status;
      return {};
    },
    async slots() {
      return page(slots);
    },
    async createSlot(starts, ends) {
      if (starts >= ends) throw Error('Invalid period');
      slots.push({ id: next(), doctor_name: 'طبيب تجريبي', starts, ends });
      return {};
    },
    async visits() {
      return page(visits);
    },
    async visit(slot) {
      const r = find(slots, slot);
      if (visits.some((x) => x.slot_id === slot)) throw Error('Duplicate');
      visits.unshift({
        id: next(),
        slot_id: slot,
        doctor_name: r.doctor_name,
        representative_name: 'مندوب تجريبي',
        day,
        status: 'pending',
      });
      return {};
    },
    async visitDecision(id, status, entry_time) {
      const r = find(visits, id);
      if (r.status !== 'pending') throw Error('Invalid visit');
      r.status = status;
      r.entry_time = entry_time;
      return {};
    },
    async requests() {
      return page(requests);
    },
    async progress(id, data) {
      Object.assign(find(requests, id), data);
      notice('تم تحديث طلب منزلي وهمي');
      return {};
    },
    async uploadHome(id) {
      find(requests, id);
      return {};
    },
    async notices() {
      return page(notices);
    },
    async markRead(id) {
      find(notices, id).is_read = true;
      return {};
    },
    async tickets() {
      return page(tickets);
    },
    async ticket(subject, body) {
      tickets.unshift({ id: next(), subject, body, reply: 'محلي فقط — لم يُرسل' });
      return {};
    },
  };
}
