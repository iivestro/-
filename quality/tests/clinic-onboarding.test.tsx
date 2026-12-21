import { afterEach, expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ClinicHours } from '../../apps/hader-pro/src/clinic-hours';
import { ProOnboarding } from '../../apps/hader-pro/src/onboarding';
import { PatientAction, PatientField, ServiceCard, PatientLine } from '../../apps/mobile-shared/src/design';
import { accountId, otherId, origin, anonymous, scenario, policyStep, policyFixture } from './api-fixtures';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const mounted: ReactTestRenderer[] = [];
async function render(element: React.ReactElement) {
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(element); mounted.push(renderer); });
  return renderer;
}
afterEach(async () => {
  await act(async () => { for (const renderer of mounted.splice(0)) renderer.unmount(); });
  jest.restoreAllMocks();
});
function buttons(r: ReactTestRenderer, label: string) {
  return r.root.findAllByType(PatientAction).filter((n) => n.props.label === label);
}
async function press(r: ReactTestRenderer, label: string, index = 0) {
  const button = buttons(r, label)[index]!;
  expect(button).toBeDefined();
  expect(button.props.disabled).toBeFalsy();
  await act(async () => { button.props.onPress(); });
}
async function field(r: ReactTestRenderer, label: string, value: string) {
  const node = r.root.findAllByType(PatientField).find((n) => n.props.label === label)!;
  expect(node).toBeDefined();
  await act(async () => { node.props.onChange(value); });
}
async function time(r: ReactTestRenderer, label: string, value: string) {
  async function tap(name: string) {
    const node = r.root.findAll(n => n.type === ('Pressable' as unknown) && n.props.accessibilityLabel === name)[0]!;
    expect(node).toBeDefined();
    expect(node.props.disabled).toBeFalsy();
    await act(async () => { node.props.onPress(); });
  }
  await tap(label);
  await tap('ساعة '+value.slice(0,2));
  await tap('دقيقة '+value.slice(3));
}
async function input(r: ReactTestRenderer, label: string, value: string) {
  const node = r.root.findAll(n => n.type === ('TextInput' as unknown) && n.props.accessibilityLabel === label)[0]!;
  expect(node).toBeDefined();
  await act(async () => { node.props.onChangeText(value); });
}
function message(r: ReactTestRenderer, text: string) {
  return r.root.findAllByType(PatientLine).some(n => JSON.stringify(n.props.children).includes(text));
}

test('clinic pagination deduplicates clinics and saves validated schedule edits', async () => {
  const first = { id: accountId, name: 'Synthetic A' };
  const second = { id: otherId, name: 'Synthetic B' };
  const managedClinics = jest.fn(async (cursor?: string) => cursor
    ? { items: [first, second], nextCursor: null }
    : { items: [first], nextCursor: 'fixture' });
  const clinicSchedule = jest.fn(async () => ({ daily_limit: 20, shifts: [
    { weekday: 0, starts: '08:00', ends: '10:00', is_available: true, daily_limit: null },
  ] }));
  const saveClinicSchedule = jest.fn(async () => undefined);
  const r = await render(<ClinicHours api={{ managedClinics, clinicSchedule, saveClinicSchedule }} />);
  await press(r, 'تحميل المزيد');
  expect(managedClinics).toHaveBeenCalledWith('fixture');
  expect(r.root.findAllByType(ServiceCard)).toHaveLength(2);
  await act(async () => { r.root.findAllByType(ServiceCard)[0]?.props.onPress(); });
  expect(clinicSchedule).toHaveBeenCalledWith(accountId);
  await field(r, 'السعة اليومية الافتراضية', '1001');
  await press(r, 'حفظ الدوام');
  expect(saveClinicSchedule).not.toHaveBeenCalled();
  expect(message(r, 'السعة اليومية')).toBe(true);
  await field(r, 'السعة اليومية الافتراضية', '30');
  await time(r, 'بداية الدوام', '09:00');
  await time(r, 'نهاية الدوام', '11:00');
  await field(r, 'سعة هذه الفترة (اختياري)', '5');
  const toggle = r.root.findAll(n => n.type === ('Switch' as unknown))[0]!;
  await act(async () => { toggle.props.onValueChange(false); });
  await press(r, 'حفظ الدوام');
  expect(saveClinicSchedule).toHaveBeenCalledWith(accountId, { daily_limit: 30, shifts: [
    { weekday: 0, starts: '09:00', ends: '11:00', is_available: false, daily_limit: 5 },
  ] });
  expect(message(r, 'تم حفظ')).toBe(true);
  await press(r, 'حذف الفترة');
  await press(r, 'إضافة فترة', 1);
  await press(r, 'حفظ الدوام');
  expect(saveClinicSchedule).toHaveBeenCalledTimes(1);
  await time(r, 'بداية الدوام', '12:00');
  await time(r, 'نهاية الدوام', '13:00');
  await press(r, 'حفظ الدوام');
  expect(saveClinicSchedule).toHaveBeenLastCalledWith(accountId, { daily_limit: 30, shifts: [
    { weekday: 1, starts: '12:00', ends: '13:00', is_available: true, daily_limit: null },
  ] });
  await press(r, 'العودة إلى العيادات');
  await press(r, 'تحديث العيادات');
  expect(r.root.findAllByType(ServiceCard)).toHaveLength(1);
});

test('clinic load error is shown and a subsequent refresh can recover', async () => {
  const managedClinics = jest.fn<() => Promise<{items: {id: string; name: string}[]; nextCursor: null}>>()
    .mockRejectedValueOnce(new Error('fixture')).mockResolvedValueOnce({ items: [], nextCursor: null });
  const r = await render(<ClinicHours api={{ managedClinics, clinicSchedule: jest.fn(), saveClinicSchedule: jest.fn() }} />);
  expect(message(r, 'تعذّر تحميل')).toBe(true);
  await press(r, 'تحديث العيادات');
  expect(message(r, 'تعذّر تحميل')).toBe(false);
});

test('representative signup validates fields and sends normalized data only after confirmation', async () => {
  const r = await render(<ProOnboarding origin={origin} disabled={false} />);
  await scenario([policyStep], async () => { await press(r, 'إنشاء حساب مندوب'); });
  await press(r, 'إرسال طلب التسجيل');
  expect(message(r, 'الاسم الثلاثي')).toBe(true);
  await input(r, 'الاسم الثلاثي', 'Synthetic Test Person');
  await press(r, 'إرسال طلب التسجيل');
  expect(message(r, 'رقم هاتف عراقي')).toBe(true);
  await input(r, 'رقم الهاتف', '٠٧٨١٢٣٤٥٦٧٨');
  await press(r, 'إرسال طلب التسجيل');
  expect(message(r, 'المحافظة')).toBe(true);
  await input(r, 'المحافظة', 'fixture');
  await input(r, 'اسم الجهة', 'fixture');
  await press(r, 'مكتب علمي');
  await press(r, 'إرسال طلب التسجيل');
  expect(message(r, 'بريد إلكتروني صالح')).toBe(true);
  await input(r, 'البريد الإلكتروني', 'TEST@example.invalid');
  await press(r, 'إرسال طلب التسجيل');
  expect(message(r, 'كلمة مرور قوية')).toBe(true);
  const password = 'Synthetic-' + accountId;
  await input(r, 'كلمة المرور', password);
  await input(r, 'تأكيد كلمة المرور', password);
  await press(r, 'إرسال طلب التسجيل');
  expect(message(r, 'وافق عليها')).toBe(true);
  const consent = r.root.findAll(n => n.type === ('Pressable' as unknown) && n.props.accessibilityRole === 'checkbox')[0]!;
  await act(async () => { consent.props.onPress(); });
  await scenario([
    { path: '/v2/session', response: anonymous },
    { path: '/v2/representatives/register', method: 'POST', status: 204, response: null, body: {
      full_name: 'Synthetic Test Person', phone: '07812345678', governorate: 'fixture',
      employer_type: 'scientific_office', employer_name: 'fixture', email: 'test@example.invalid', password, accept_policies: true, policy_version: policyFixture.version,
    } },
  ], async () => { await press(r, 'إرسال طلب التسجيل'); });
  expect(message(r, 'تم إرسال الطلب')).toBe(true);
  expect(buttons(r, 'إنشاء حساب مندوب')).toHaveLength(1);
});
