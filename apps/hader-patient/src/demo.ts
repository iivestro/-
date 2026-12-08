// Explicit local-only preview. No fetch, persistence, native permissions, or real account credentials.
import type {
  patientApi,
  Doctor,
  Center,
  Booking,
  Notice,
  Queue,
} from '../../mobile-shared/src/api/patient';
import type { careApi, Row } from '../../mobile-shared/src/api/care';
export type PatientCareApi = Pick<
  ReturnType<typeof careApi>,
  | 'history'
  | 'saveHistory'
  | 'records'
  | 'uploadRecord'
  | 'homeFiles'
  | 'uploadHome'
  | 'providers'
  | 'requests'
  | 'requestHome'
  | 'homeDecision'
  | 'offers'
  | 'tickets'
  | 'ticket'
>;
export type PatientDemo = { patient: ReturnType<typeof patientApi>; care: PatientCareApi };
export const demoAccount = {
  id: '00000000-0000-4000-8000-000000000001',
  full_name: 'مراجع تجريبي',
};
const metadata = new WeakMap<FormData, Record<string, string>>();
export function demoForm(extra: Record<string, string>) {
  const form = new FormData();
  metadata.set(form, { ...extra });
  return form;
}
const field = (form: FormData, name: string) => metadata.get(form)?.[name];
const day = (offset = 0) =>
  new Date(Date.now() + 3 * 3600000 + offset * 86400000).toISOString().slice(0, 10);
const page = <T>(items: T[]) => ({ items: items.map((x) => ({ ...x })), more: false });
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const center: Center = { id: id(10), name: 'مركز حاضر التجريبي', address: 'عنوان وهمي — النجف' };
const doctors: Doctor[] = [
  { id: id(11), name: 'طبيب تجريبي ١', specialty: 'الباطنية', centerId: null },
  { id: id(12), name: 'طبيب تجريبي ٢', specialty: 'الأطفال', centerId: null },
  { id: id(13), name: 'طبيبة تجريبية ٣', specialty: 'الجلدية', centerId: center.id },
];
const providers: Row[] = [
  {
    account_id: id(20),
    account__full_name: 'ممرض تجريبي',
    kind: 'nurse_male',
    account__governorate: 'النجف',
  },
  {
    account_id: id(21),
    account__full_name: 'ممرضة تجريبية',
    kind: 'nurse_female',
    account__governorate: 'النجف',
  },
  {
    account_id: id(22),
    account__full_name: 'مختبر تجريبي',
    kind: 'lab',
    account__governorate: 'النجف',
  },
];
export function createPatientDemo(): PatientDemo {
  let serial = 100;
  const next = () => ++serial;
  let history: Row = { chronic_conditions: '', current_complaints: '' };
  const bookings: Booking[] = [
    {
      id: id(30),
      day: day(),
      status: 'confirmed',
      time: day() + 'T16:00:00+03:00',
      kind: 'doctor',
      provider: 'طبيب تجريبي ١',
    },
  ];
  const bookingKeys = new Map<string, string>([[id(30), id(11) + day()]]);
  const notices: Notice[] = [
    { id: 31, title: 'مرحباً بك في حاضر', body: 'هذا إشعار وهمي لمعاينة التصميم.', read: false },
    { id: 32, title: 'موعد تجريبي', body: 'تم تأكيد الموعد النموذجي.', read: false },
  ];
  const queue: Queue[] = [
    { id: 33, provider: 'طبيب تجريبي ١', number: 4, ahead: 2, status: 'waiting' },
  ];
  const reports: Row[] = [
    { id: id(40), title: 'تقرير طبي تجريبي', created_at: day(), file_name: 'sample.pdf' },
  ];
  const requests: Row[] = [
    {
      id: 41,
      provider_name: 'مختبر تجريبي',
      provider_kind: 'lab',
      status: 'results_ready',
      arrival: 'موعد وهمي',
      result: 'نتيجة نموذجية للعرض فقط، ليست نتيجة طبية.',
    },
  ];
  const homeFiles = new Map<number, Row[]>();
  const tickets: Row[] = [];
  function notice(title: string, body: string) {
    notices.unshift({ id: next(), title, body, read: false });
  }
  return {
    patient: {
      async doctors(q = '', centerId?: string) {
        return page(
          doctors.filter(
            (d) =>
              (!centerId || d.centerId === centerId) &&
              (!q || [d.name, d.specialty].some((v) => v.includes(q))),
          ),
        );
      },
      async centers(q = '') {
        return page([center].filter((c) => !q || c.name.includes(q) || c.address.includes(q)));
      },
      async bookings() {
        return page(bookings);
      },
      async notices() {
        return page(notices);
      },
      async queue() {
        return page(queue);
      },
      async book(d: Doctor, date: string) {
        const key = d.id + date;
        if ([...bookingKeys.values()].includes(key)) throw new Error('Duplicate demo booking');
        const pk = id(next());
        bookingKeys.set(pk, key);
        bookings.unshift({
          id: pk,
          day: date,
          status: 'pending',
          time: '',
          kind: d.centerId ? 'center' : 'doctor',
          provider: d.name,
        });
        notice('طلب حجز تجريبي', 'تمت إضافة طلب محلي لدى ' + d.name);
        return pk;
      },
      async nearby() {
        return doctors
          .filter((d) => !d.centerId)
          .map((d, i) => ({ ...d, distanceKm: [0.8, 2.4][i] ?? 3 }));
      },
      async cancel(b, reason) {
        const r = bookings.find((x) => x.id === b.id);
        if (!r || !['pending', 'confirmed'].includes(r.status))
          throw new Error('Invalid cancellation');
        r.status = 'cancelled';
        r.cancellationReason = reason;
        bookingKeys.delete(r.id);
        if (r.id === id(30)) {
          for (const q of queue) {
            q.status = 'cancelled';
            q.ahead = 0;
          }
        }
        notice('إلغاء حجز تجريبي', 'تم إلغاء الموعد محلياً.');
        return null;
      },
      async markRead(n: number) {
        const row = notices.find((x) => x.id === n);
        if (row) row.read = true;
        return null;
      },
    },
    care: {
      async history() {
        return { ...history };
      },
      async saveHistory(chronic_conditions, current_complaints) {
        history = { chronic_conditions, current_complaints };
        return { data: { ...history } };
      },
      async records() {
        return page(reports);
      },
      async uploadRecord(form) {
        reports.unshift({
          id: id(next()),
          title: String(field(form, 'title') ?? 'تقرير تجريبي'),
          created_at: String(field(form, 'record_date') ?? day()),
          file_name: 'sample.pdf',
        });
        return {};
      },
      async providers() {
        return page(providers);
      },
      async requests() {
        return page(requests);
      },
      async requestHome(provider, description, address) {
        const p = providers.find((x) => x.account_id === provider);
        if (!p) throw new Error('Unknown provider');
        const pk = next();
        requests.unshift({
          id: pk,
          provider_name: p.account__full_name,
          provider_kind: p.kind,
          status: 'pending',
          description,
          address,
          arrival: 'بانتظار الموعد التجريبي',
          result: '',
        });
        notice('طلب رعاية منزلية', 'أضيف طلب محلي للمعاينة فقط.');
        return { id: pk };
      },
      async homeDecision(n, status, reason) {
        const r = requests.find((x) => x.id === n);
        if (!r) throw new Error('Unknown request');
        r.status = status;
        if (reason !== undefined) r.cancellation_reason = reason;
        return null;
      },
      async homeFiles(n) {
        return (
          homeFiles.get(n) ??
          (n === 41 ? [{ id: id(42), name: 'sample-result.pdf', kind: 'result' }] : [])
        ).map((x) => ({ ...x }));
      },
      async uploadHome(n) {
        const r = homeFiles.get(n) ?? [];
        r.push({ id: id(next()), name: 'sample-prescription.pdf', kind: 'prescription' });
        homeFiles.set(n, r);
        return {};
      },
      async offers(audience) {
        return page([
          {
            id: audience === 'doctor' ? 51 : 52,
            body:
              audience === 'doctor'
                ? 'عرض طبيب تجريبي — مثال توضيحي فقط'
                : 'عرض مركز تجريبي — مثال توضيحي فقط',
          },
        ]);
      },
      async tickets() {
        return page(tickets);
      },
      async ticket(subject, body) {
        const pk = next();
        tickets.unshift({ id: pk, subject, body, reply: 'طلب محلي للمعاينة، لم يُرسل إلى الدعم.' });
        return { id: pk };
      },
    },
  };
}
