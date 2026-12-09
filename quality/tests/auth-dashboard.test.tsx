import { afterEach, expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { PatientAuth } from '../../apps/hader-patient/src/auth';
import { ProAuth } from '../../apps/hader-pro/src/auth';
import { PatientDashboard } from '../../apps/hader-patient/src/dashboard';
import { ProDashboard } from '../../apps/hader-pro/src/dashboard';
import { PatientAction } from '../../apps/mobile-shared/src/design';
import { origin, account, anonymous, accountId, scenario } from './api-fixtures';

jest.mock('@hader/mobile-shared/backend-build', () => ({
  get backendOrigin() { return (globalThis as typeof globalThis & { fixtureOrigin?: string }).fixtureOrigin; },
  pushProjectId: undefined,
}));
jest.mock('@hader/mobile-shared/device-lock', () => ({ DeviceLockSetting: () => null }));
jest.mock('@hader/mobile-shared/notifications', () => ({
  StageNotifications: () => null,
  removeStagePush: jest.fn(async () => undefined),
}));
jest.mock('@hader/mobile-shared/files', () => ({ pickAndUpload: jest.fn(async () => false) }));
jest.mock('@hader/mobile-shared/medical-viewer', () => ({ MedicalViewer: () => null }));
jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted: false })),
  hasServicesEnabledAsync: jest.fn(async () => false),
  getCurrentPositionAsync: jest.fn(),
  Accuracy: { Balanced: 3 },
}), { virtual: true });

const globals = globalThis as typeof globalThis & { __DEV__: boolean; fixtureOrigin?: string };
Object.assign(globals, { IS_REACT_ACT_ENVIRONMENT: true, __DEV__: true });
const mounted: ReactTestRenderer[] = [];
async function render(element: React.ReactElement) {
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(element); mounted.push(renderer); });
  return renderer;
}
afterEach(async () => {
  await act(async () => { for (const r of mounted.splice(0)) r.unmount(); });
  delete globals.fixtureOrigin;
  globals.__DEV__ = true;
  jest.restoreAllMocks();
});
function host(r: ReactTestRenderer, type: string) {
  return r.root.findAll(n => n.type === (type as unknown));
}
function text(r: ReactTestRenderer, value: string) {
  return host(r, 'Text').some(n => String(JSON.stringify(n.props.children)).includes(value));
}
function nativeButton(r: ReactTestRenderer, label: string) {
  const node = host(r, 'Pressable').find(n =>
    n.props.accessibilityLabel === label ||
    n.findAll(child => child.type === ('Text' as unknown)).some(child => child.props.children === label));
  expect(node).toBeDefined();
  return node!;
}
async function tap(r: ReactTestRenderer, label: string) {
  const node = nativeButton(r, label);
  expect(node.props.disabled).toBeFalsy();
  await act(async () => { node.props.onPress(); });
}
async function input(r: ReactTestRenderer, label: string, value: string) {
  const node = host(r, 'TextInput').find(n => n.props.accessibilityLabel === label)!;
  expect(node).toBeDefined();
  await act(async () => { node.props.onChangeText(value); });
}
async function action(r: ReactTestRenderer, label: string) {
  const node = r.root.findAllByType(PatientAction).find(n => n.props.label === label)!;
  expect(node).toBeDefined();
  expect(node.props.disabled).toBeFalsy();
  await act(async () => { node.props.onPress(); });
}
test('patient has no demo or local registration when the backend is absent', async () => {
  const fetch = jest.spyOn(globalThis, 'fetch');
  const r = await render(<PatientAuth />);
  expect(text(r, 'الخادم غير مهيأ')).toBe(true);
  expect(text(r, 'دخول تجريبي')).toBe(false);
  expect(text(r, 'تجربة إنشاء حساب وهمي')).toBe(false);
  expect(nativeButton(r, 'إنشاء الحساب').props.disabled).toBe(true);
  expect(r.root.findAllByType(PatientDashboard)).toHaveLength(0);
  expect(fetch).not.toHaveBeenCalled();
});

test('patient registration rejects incomplete data then sends only validated fields', async () => {
  globals.fixtureOrigin = origin;
  let r!: ReactTestRenderer;
  await scenario([{ path: '/v2/session', response: anonymous }], async () => {
    r = await render(<PatientAuth />);
  });
  await tap(r, 'إنشاء الحساب');
  expect(text(r, 'تعذر إكمال')).toBe(true);
  const password = 'Synthetic-' + accountId;
  await input(r, 'الاسم الكامل', ' Synthetic Test ');
  await input(r, 'رقم الهاتف', '07812345678abc');
  await input(r, 'العمر', '121');
  await input(r, 'كلمة المرور', password);
  await tap(r, 'اختر المحافظة');
  await tap(r, 'النجف');
  await tap(r, 'إنشاء الحساب');
  expect(text(r, 'تعذر إكمال')).toBe(true);
  await input(r, 'العمر', '25');
  await input(r, 'كلمة المرور', password);
  await scenario([
    { path: '/v2/session', response: anonymous },
    { path: '/v2/patients', method: 'POST', status: 204, response: null, body: {
      full_name: 'Synthetic Test', phone: '07812345678', age: 25, governorate: 'النجف', password,
    } },
  ], async () => { await tap(r, 'إنشاء الحساب'); });
  expect(text(r, 'تم إنشاء حسابك')).toBe(true);
  expect(host(r, 'TextInput').find(n => n.props.accessibilityLabel === 'كلمة المرور')?.props.value).toBe('');
});

test('professional authentication never exposes synthetic login without a backend', async () => {
  const fetch = jest.spyOn(globalThis, 'fetch');
  const r = await render(<ProAuth portal="doctor" />);
  expect(text(r, 'الخادم غير مهيأ')).toBe(true);
  expect(r.root.findAllByType(ProDashboard)).toHaveLength(0);
  expect(r.root.findAllByType(PatientAction).map(n => n.props.label)).not.toContain('دخول تجريبي');
  expect(r.root.findByType(PatientAction).props.disabled).toBe(true);
  await act(async () => { r.update(<ProAuth portal="home-provider" />); });
  expect(r.root.findAllByType(PatientAction).map(n => n.props.label)).not.toContain('معاينة المختبر');
  expect(fetch).not.toHaveBeenCalled();
});

test('professional login verifies the selected role and normalized identifier', async () => {
  globals.fixtureOrigin = origin;
  let r!: ReactTestRenderer;
  await scenario([{ path: '/v2/session', response: anonymous }], async () => {
    r = await render(<ProAuth portal="doctor" />);
  });
  const password = 'Synthetic-' + accountId;
  await input(r, 'البريد الإلكتروني أو اسم المستخدم', ' TEST@example.invalid ');
  await input(r, 'كلمة المرور', password);
  const doctor = account('doctor');
  await scenario([
    { path: '/v2/session', response: anonymous },
    { path: '/v2/session', response: anonymous },
    { path: '/v2/session', method: 'POST', body: { identifier: 'test@example.invalid', password }, response: doctor },
    { path: '/v2/session', response: doctor },
    { path: '/v2/session', response: doctor },
  ], async () => { await action(r, 'تسجيل الدخول'); });
  expect(r.root.findByType(ProDashboard).props.account.role).toBe('doctor');
});
