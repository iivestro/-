import { afterEach, expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { usePatientDashboard } from '../../apps/hader-patient/src/hooks/usePatientDashboard';
import { usePatientCare } from '../../apps/hader-patient/src/hooks/usePatientCare';
import { useProDashboard } from '../../apps/hader-pro/src/hooks/useProDashboard';
import { createPatientDemo, demoAccount } from '../../apps/tests/fixtures/patient-demo';
import { createProDemo } from '../../apps/tests/fixtures/pro-demo';
import { Alert } from 'react-native';
import { accountId } from './api-fixtures';
import { ApiError } from '@hader/mobile-shared/session';

jest.mock('@hader/mobile-shared/notifications', () => ({
  removeStagePush: jest.fn(async () => undefined),
}));
jest.mock('@hader/mobile-shared/files', () => ({
  pickAndUpload: jest.fn(async () => false),
}));
jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted: false })),
  hasServicesEnabledAsync: jest.fn(async () => false),
  getCurrentPositionAsync: jest.fn(async () => ({ coords: { latitude: 32, longitude: 44 } })),
  Accuracy: { Balanced: 3 },
}), { virtual: true });

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const mounted: ReactTestRenderer[] = [];
async function renderHook<T>(hook: () => T) {
  let current!: T;
  function Harness() {
    current = hook();
    return null;
  }
  await act(async () => { mounted.push(create(<Harness />)); });
  return () => current;
}
afterEach(async () => {
  await act(async () => { for (const renderer of mounted.splice(0)) renderer.unmount(); });
  jest.restoreAllMocks();
});

test('patient navigation loads all supported lists and keeps preview location local', async () => {
  const demo = createPatientDemo();
  const onLogout = jest.fn(async () => undefined);
  const state = await renderHook(() => usePatientDashboard({ account: demoAccount, demo, onLogout }));
  expect(state().tab).toBe('home');
  for (const tab of ['doctors', 'centers', 'bookings', 'notices', 'queue'] as const) {
    await act(async () => { state().go(tab); });
    expect(state().data?.kind).toBe(tab);
    expect(state().busy).toBe(false);
  }
  await act(async () => { state().findNearby(); });
  expect(state().data?.kind).toBe('nearby');
  await act(async () => { state().go('history'); });
  expect(state().data).toBeNull();
  await act(async () => { state().go('more'); });
  expect(state().directory).toBe(false);
  await act(async () => { state().logout(); });
  expect(onLogout).toHaveBeenCalledTimes(1);
});

test('patient cancellation requires a reason and explicit confirmation; failed loads clear private data', async () => {
  const demo = createPatientDemo();
  const state = await renderHook(() => usePatientDashboard({
    account: demoAccount, demo, onLogout: async () => undefined,
  }));
  const booking = (await demo.patient.bookings()).items[0]!;
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await act(async () => { state().cancelBooking(booking); });
  expect(alert).not.toHaveBeenCalled();
  await act(async () => { state().setCancelReasons({ [booking.id]: ' fixture ' }); });
  await act(async () => { state().cancelBooking(booking); });
  const confirm = alert.mock.calls[0]?.[2]?.find((button) => button.style === 'destructive');
  expect(confirm).toBeDefined();
  await act(async () => { confirm?.onPress?.(); });
  expect((await demo.patient.bookings()).items[0]?.status).toBe('cancelled');
  expect(state().cancelReasons).toEqual({});
  expect(state().message).toContain('أُلغي');
  await act(async () => { await state().run(async () => { throw new Error('fixture'); }); });
  expect(state().data).toBeNull();
  expect(state().doctor).toBeNull();
  expect(state().busy).toBe(false);
  expect(state().message).toContain('تعذر');
});

test('patient run lock prevents duplicate concurrent operations', async () => {
  const demo = createPatientDemo();
  const state = await renderHook(() => usePatientDashboard({
    account: demoAccount, demo, onLogout: async () => undefined,
  }));
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const duplicate = jest.fn(async () => undefined);
  let first!: Promise<void>;
  await act(async () => { first = state().run(() => pending); });
  expect(state().busy).toBe(true);
  await act(async () => { await state().run(duplicate); });
  expect(duplicate).not.toHaveBeenCalled();
  await act(async () => { release(); await first; });
  expect(state().busy).toBe(false);
});

test('patient care loads history, separates lab and nursing, and clears stale state on failure', async () => {
  const { care } = createPatientDemo();
  await care.saveHistory('synthetic history', 'synthetic complaint');
  const state = await renderHook(() => usePatientCare({
    api: care, clinical: null, demo: true, section: 'history',
  }));
  expect(state().a).toBe('synthetic history');
  expect(state().b).toBe('synthetic complaint');
  await act(async () => { state().select('lab'); });
  expect(state().rows.every((row) => row.kind === 'lab')).toBe(true);
  expect(state().rows).toHaveLength(1);
  await act(async () => { state().select('nursing'); });
  expect(state().rows).toHaveLength(2);
  expect(state().rows.every((row) => String(row.kind).startsWith('nurse_'))).toBe(true);
  await act(async () => { state().select('offers'); });
  expect(state().rows).toHaveLength(1);
  expect(state().other).toHaveLength(1);
  await act(async () => { state().select('support'); });
  expect(state().rows).toEqual([]);
  await act(async () => {
    await state().attach('document', 'file', { title: 'synthetic report' }, care.uploadRecord);
  });
  expect((await care.records()).items[0]?.title).toBe('synthetic report');
  await act(async () => { await state().run(async () => { throw new Error('fixture'); }); });
  expect(state().files).toBeNull();
  expect(state().other).toEqual([]);
  expect(state().message).toContain('تعذر');
});

test.each([
  ['doctor', 'doctor', ['bookings', 'queue', 'slots', 'visits', 'notices', 'support'], 'doctor'],
  ['doctor', 'center_doctor', ['bookings', 'queue', 'notices', 'support'], 'center'],
  ['center', 'medical_center', ['bookings', 'queue', 'notices', 'support'], 'center'],
  ['representative', 'representative', ['slots', 'visits', 'notices', 'support'], 'doctor'],
  ['home-provider', 'home_service_provider', ['home', 'notices', 'support'], 'doctor'],
  ['unknown', 'unknown', ['notices', 'support'], 'doctor'],
] as const)('professional portal %s/%s has the correct navigation', async (portal, role, tabs, kind) => {
  const demo = createProDemo(portal);
  const roles = [role];
  const state = await renderHook(() => useProDashboard({
    account: { id: accountId, full_name: 'Synthetic', role }, portal, roles, demo,
    onLogout: async () => undefined,
  }));
  expect(state().tabs).toEqual(tabs);
  expect(state().kind).toBe(kind);
  expect(state().primary).toEqual(tabs.filter((tab) => tab !== 'notices' && tab !== 'support').slice(0, 2));
});

test('professional dashboard reloads after actions and validates quote boundaries', async () => {
  const demo = createProDemo('home-provider');
  const roles = ['home_service_provider'];
  const logout = jest.fn(async () => undefined);
  const state = await renderHook(() => useProDashboard({
    account: { id: accountId, full_name: 'Synthetic', role: roles[0] },
    portal: 'home-provider', roles, demo, onLogout: logout,
  }));
  await act(async () => { state().go('home'); });
  expect(state().rows).toHaveLength(2);
  await act(async () => { state().setA('2027-01-01T09:00:00+03:00'); state().setQuote('2147483647'); });
  expect(state().validQuote).toBe(true);
  await act(async () => { state().setQuote('2147483648'); });
  expect(state().validQuote).toBe(false);
  await act(async () => { state().setQuote('-1'); });
  expect(state().quotePrice).toBeNull();
  const id = Number(state().rows[0]?.id);
  await act(async () => {
    state().action(() => demo.progress(id, { status: 'accepted', arrival: 'fixture' }), 'home');
  });
  expect(state().rows[0]?.status).toBe('accepted');
  expect(state().message).toBe('تم تنفيذ الطلب');
  await act(async () => { state().go('support'); });
  expect(state().rows).toEqual([]);
  await act(async () => { await state().run(async () => { throw new Error('fixture'); }); });
  expect(state().message).toContain('تعذر');
  await act(async () => { state().home(); });
  expect(state().mode).toBeNull();
  await act(async () => { state().logout(); });
  expect(logout).toHaveBeenCalledTimes(1);
});

test('patient complaint list loads from the correct service and clears stale input', async () => {
  const {care}=createPatientDemo();
  await care.complaint({kind:'complaint',body:'synthetic report'});
  const state=await renderHook(()=>usePatientCare({api:care,clinical:null,demo:false,section:'support'}));
  expect(state().rows[0]?.body).toBe('synthetic report');
  await act(async()=>{state().setB('unsent');});
  await act(async()=>{await state().load('support');});
  expect(state().b).toBe('');
  await act(async()=>{expect(await state().attach('image','image',{kind:'complaint',body:'fixture'},care.complaint)).toBe(false);});
});

test('professional booking conflict refreshes authorized rows instead of leaving an empty screen', async () => {
  const demo = createProDemo('doctor');
  const state = await renderHook(() => useProDashboard({
    account: { id: accountId, full_name: 'Synthetic', role: 'doctor' },
    portal: 'doctor', roles: ['doctor'], demo, onLogout: async () => undefined,
  }));
  await act(async () => { state().go('bookings'); });
  await act(async () => {
    state().action(async () => { throw new ApiError(409); }, 'queue');
  });
  expect(state().mode).toBe('bookings');
  expect(state().rows).toHaveLength(2);
  expect(state().message).toContain('تم تحديث القائمة');
});

test('patient can leave a slow read without stale results or duplicate mutations', async () => {
  const demo = createPatientDemo();
  const doctors = await demo.patient.doctors();
  let finish!: (value: typeof doctors) => void;
  jest.spyOn(demo.patient, 'doctors').mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const state = await renderHook(() => usePatientDashboard({account: demoAccount, demo, onLogout: async () => undefined}));
  await act(async () => { state().go('doctors'); });
  expect(state().busy).toBe(true);
  expect(state().writing).toBe(false);
  const write = jest.fn(async () => undefined);
  await act(async () => { await state().run(write); });
  expect(write).not.toHaveBeenCalled();
  await act(async () => { state().go('bookings'); });
  expect(state().data?.kind).toBe('bookings');
  await act(async () => { finish(doctors); });
  expect(state().data?.kind).toBe('bookings');
  expect(state().busy).toBe(false);
});

test('professional can leave slow bookings and late errors cannot clear the new view', async () => {
  const demo = createProDemo('doctor');
  let reject!: (reason: Error) => void;
  jest.spyOn(demo, 'bookings').mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
  const state = await renderHook(() => useProDashboard({account:{id:accountId,full_name:'Synthetic',role:'doctor'},portal:'doctor',roles:['doctor'],demo,onLogout:async()=>undefined}));
  await act(async () => { state().go('bookings'); });
  expect(state().busy).toBe(true);
  expect(state().writing).toBe(false);
  await act(async () => { state().openMenu(); });
  expect(state().menu).toBe(true);
  expect(state().busy).toBe(false);
  await act(async () => { reject(new Error('late fixture')); });
  expect(state().menu).toBe(true);
  expect(state().message).toBe('');
  expect(state().rows).toEqual([]);
  await act(async () => { state().go('queue'); });
  expect(state().mode).toBe('queue');
  expect(state().busy).toBe(false);
});
