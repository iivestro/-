import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { DeviceLockGate, DeviceLockSetting } from '../../apps/mobile-shared/src/device-lock';
import { MedicalViewer } from '../../apps/mobile-shared/src/medical-viewer';
import { WelcomeGate } from '../../apps/mobile-shared/src/welcome';
import { PatientAction, PatientLine } from '../../apps/mobile-shared/src/design';
import { AccessibilityInfo, Alert, AppState, Platform, Text } from 'react-native';
import * as Store from 'expo-secure-store';
import * as FS from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

jest.mock('expo-constants', () => ({ __esModule: true, default: { appOwnership: 'standalone' } }), {
  virtual: true,
});
jest.mock(
  'expo-secure-store',
  () => ({
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'private',
    getItemAsync: jest.fn(),
    setItemAsync: jest.fn(),
    deleteItemAsync: jest.fn(),
    canUseBiometricAuthentication: jest.fn(() => true),
  }),
  { virtual: true },
);
jest.mock(
  'expo-file-system/legacy',
  () => ({
    cacheDirectory: 'file:///synthetic/',
    EncodingType: { Base64: 'base64' },
    makeDirectoryAsync: jest.fn(async () => undefined),
    writeAsStringAsync: jest.fn(async () => undefined),
    deleteAsync: jest.fn(async () => undefined),
  }),
  { virtual: true },
);
jest.mock(
  'expo-sharing',
  () => ({
    isAvailableAsync: jest.fn(async () => true),
    shareAsync: jest.fn(async () => undefined),
  }),
  { virtual: true },
);

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __DEV__: false });
const mounted: ReactTestRenderer[] = [];
const storage = new Map<string, string>();
const listeners = new Map<string, Set<(state: string) => void>>();
const flag = 'hader.device.lock.enabled';
const marker = 'hader.device.lock.proof';
const proof = 'hader-local-device-lock-v1';
beforeEach(() => {
  storage.clear();
  listeners.clear();
  AppState.currentState = 'active';
  jest.mocked(Store.getItemAsync).mockImplementation(async (key) => storage.get(key) ?? null);
  jest.mocked(Store.setItemAsync).mockImplementation(async (key, value) => {
    storage.set(key, value);
  });
  jest.mocked(Store.deleteItemAsync).mockImplementation(async (key) => {
    storage.delete(key);
  });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((name, callback) => {
    const set = listeners.get(name) ?? new Set();
    set.add(callback);
    listeners.set(name, set);
    return {
      remove: () => {
        set.delete(callback);
      },
    };
  });
});
afterEach(async () => {
  await act(async () => {
    for (const r of mounted.splice(0)) r.unmount();
  });
  AppState.currentState = 'active';
  jest.restoreAllMocks();
  jest.clearAllMocks();
  jest.useRealTimers();
});
async function render(element: React.ReactElement) {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(element);
    mounted.push(r);
  });
  return r;
}
async function event(name: string, state = AppState.currentState) {
  await act(async () => {
    if (name === 'change') AppState.currentState = state;
    for (const callback of listeners.get(name) ?? []) callback(state);
  });
}
function button(r: ReactTestRenderer, label: string) {
  return r.root.findAllByType(PatientAction).find((n) => n.props.label === label);
}
async function press(r: ReactTestRenderer, label: string) {
  const item = button(r, label);
  expect(item).toBeDefined();
  expect(item?.props.disabled).toBeFalsy();
  await act(async () => {
    item?.props.onPress();
  });
}
function hidden(r: ReactTestRenderer) {
  return (
    r.root.findAll(
      (n) => n.type === ('View' as unknown) && n.props.accessibilityElementsHidden === true,
    ).length > 0
  );
}
function error(r: ReactTestRenderer) {
  return r.root
    .findAllByType(PatientLine)
    .some((n) => JSON.stringify(n.props.children).includes('تعذر'));
}

test('device lock enrollment, background protection, failed proof and authenticated disable', async () => {
  const r = await render(
    <DeviceLockGate>
      <DeviceLockSetting />
    </DeviceLockGate>,
  );
  expect(hidden(r)).toBe(false);
  await press(r, 'تفعيل قفل البصمة');
  expect(storage.get(flag)).toBe('1');
  expect(storage.get(marker)).toBe(proof);
  await event('change', 'background');
  expect(hidden(r)).toBe(true);
  await event('change', 'active');
  storage.set(marker, 'invalid');
  await press(r, 'فتح التطبيق بالبصمة');
  expect(hidden(r)).toBe(true);
  expect(error(r)).toBe(true);
  storage.set(marker, proof);
  await press(r, 'فتح التطبيق بالبصمة');
  expect(hidden(r)).toBe(false);
  await press(r, 'إيقاف قفل البصمة');
  expect(storage.has(flag)).toBe(false);
  expect(storage.has(marker)).toBe(false);
});

test('device lock never clears an existing enrollment when server recovery is unavailable', async () => {
  storage.set(flag, 'unexpected');
  const r = await render(
    <DeviceLockGate>
      <DeviceLockSetting />
    </DeviceLockGate>,
  );
  expect(hidden(r)).toBe(true);
  await press(r, 'تسجيل الخروج واستعادة الدخول بكلمة المرور');
  expect(storage.get(flag)).toBe('unexpected');
  expect(hidden(r)).toBe(true);
  expect(error(r)).toBe(true);
});

test('medical image is hidden on background and can only reopen after session verification', async () => {
  const load = jest.fn(async () => ({ mime: 'image/png' as const, base64: 'synthetic' }));
  const verify = jest.fn(async () => undefined);
  const r = await render(<MedicalViewer mime="image/png" load={load} assertSession={verify} />);
  await press(r, 'فتح المرفق');
  expect(r.root.findAll((n) => n.type === ('Image' as unknown))).toHaveLength(1);
  expect(verify).toHaveBeenCalledTimes(1);
  await press(r, 'إغلاق الصورة');
  expect(r.root.findAll((n) => n.type === ('Image' as unknown))).toHaveLength(0);
  await press(r, 'فتح المرفق');
  await event('change', 'background');
  expect(r.root.findAll((n) => n.type === ('Image' as unknown))).toHaveLength(0);
  await press(r, 'فتح المرفق');
  expect(load).toHaveBeenCalledTimes(2);
});

test('PDF sharing requires confirmation and removes temporary files on both success and failure', async () => {
  const alert = jest.spyOn(Alert, 'alert');
  const load = jest.fn(async () => ({ mime: 'application/pdf' as const, base64: 'synthetic' }));
  const verify = jest.fn(async () => undefined);
  const r = await render(
    <MedicalViewer mime="application/pdf" load={load} assertSession={verify} />,
  );
  await press(r, 'فتح المرفق');
  expect(load).not.toHaveBeenCalled();
  await act(async () => {
    alert.mock.calls[0]?.[2]?.[1]?.onPress?.();
  });
  expect(Sharing.shareAsync).toHaveBeenCalledTimes(1);
  expect(FS.deleteAsync).toHaveBeenCalledTimes(1);
  jest.mocked(Sharing.shareAsync).mockRejectedValueOnce(new Error('fixture'));
  await press(r, 'فتح المرفق');
  await act(async () => {
    alert.mock.calls[1]?.[2]?.[1]?.onPress?.();
  });
  expect(FS.deleteAsync).toHaveBeenCalledTimes(2);
  expect(error(r)).toBe(true);
});

test('welcome gate conceals content until dismissed and shields on background or blur', async () => {
  jest.useFakeTimers();
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
  const r = await render(
    <WelcomeGate brandSource={1}>
      <Text>Synthetic</Text>
    </WelcomeGate>,
  );
  expect(hidden(r)).toBe(false);
  await event('change', 'background');
  expect(hidden(r)).toBe(true);
  await event('change', 'active');
  expect(hidden(r)).toBe(false);
  await event('blur');
  expect(hidden(r)).toBe(true);
  await event('focus');
  expect(hidden(r)).toBe(false);
});

test('reduced motion welcome has a bounded static hold', async () => {
  jest.useFakeTimers();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  const r = await render(
    <WelcomeGate professional brandSource={1}>
      <Text>Synthetic</Text>
    </WelcomeGate>,
  );
  expect(hidden(r)).toBe(true);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(250);
  });
  expect(hidden(r)).toBe(false);
});
