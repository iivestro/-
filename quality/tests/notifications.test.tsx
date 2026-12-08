import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Platform } from 'react-native';
import * as Store from 'expo-secure-store';
import * as Native from 'expo-notifications';
import {
  removeStagePush,
  StageNotifications,
} from '../../apps/mobile-shared/src/notifications';
import { Action, Line } from '../../apps/mobile-shared/src/ui';
import { origin, accountId } from './api-fixtures';

jest.mock('../../apps/mobile-shared/src/backend-build', () => ({
  backendOrigin: 'https://stage.invalid',
}));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { appOwnership: 'standalone' },
}), { virtual: true });
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'private',
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}), { virtual: true });
jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  setNotificationChannelAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
}), { virtual: true });
const registerDevice = jest.fn(async (_token: string) => undefined);
const unregisterDevice = jest.fn(async (_token: string) => undefined);
jest.mock('../../apps/mobile-shared/src/api/care', () => ({
  careApi: () => ({ registerDevice, unregisterDevice }),
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const token = 'ExpoPushToken[' + 'fixture_token' + ']';
const previous = 'ExpoPushToken[' + 'previous_token' + ']';
const projectId = accountId;
let renderer: ReactTestRenderer | undefined;
beforeEach(() => {
  Platform.OS = 'ios';
  jest.mocked(Store.getItemAsync).mockResolvedValue(null);
  jest.mocked(Store.setItemAsync).mockResolvedValue(undefined);
  jest.mocked(Store.deleteItemAsync).mockResolvedValue(undefined);
  jest.mocked(Native.getPermissionsAsync).mockImplementation(async () => ({ granted: true }) as Awaited<ReturnType<typeof Native.getPermissionsAsync>>);
  jest.mocked(Native.requestPermissionsAsync).mockImplementation(async () => ({ granted: false }) as Awaited<ReturnType<typeof Native.requestPermissionsAsync>>);
  jest.mocked(Native.getExpoPushTokenAsync).mockImplementation(async () => ({ data: token, type: 'expo' }));
});
afterEach(async () => {
  await act(async () => { renderer?.unmount(); });
  renderer = undefined;
  jest.clearAllMocks();
  Platform.OS = 'ios';
});
async function render(id: string | undefined = projectId) {
  await act(async () => {
    renderer = create(
      <StageNotifications origin={origin} accountId={accountId} roles={['patient']} projectId={id} />,
    );
  });
}
function button(label: string) {
  const item = renderer?.root.findAllByType(Action).find((node) => node.props.label === label);
  expect(item).toBeDefined();
  return item!;
}
async function press(label: string) {
  const item = button(label);
  expect(item.props.disabled).toBeFalsy();
  await act(async () => { item.props.onPress(); });
}
function message(value: string) {
  return renderer?.root.findAllByType(Line).some((node) => JSON.stringify(node.props.children).includes(value));
}
test('push registration replaces the previous token and stores the new token privately', async () => {
  Platform.OS = 'android';
  jest.mocked(Store.getItemAsync).mockResolvedValue(previous);
  await render();
  await press('تفعيل إشعارات الجهاز');
  expect(Native.setNotificationChannelAsync).toHaveBeenCalled();
  expect(unregisterDevice).toHaveBeenCalledWith(previous);
  expect(Store.deleteItemAsync).toHaveBeenCalled();
  expect(Store.setItemAsync).toHaveBeenCalledWith('hader.stage.push.token', token, {
    keychainAccessible: Store.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  expect(registerDevice).toHaveBeenCalledWith(token);
  expect(message('تم تسجيل الجهاز')).toBe(true);
});
test('push enrollment respects denied permission and invalid tokens', async () => {
  jest.mocked(Native.getPermissionsAsync).mockImplementation(async () => ({ granted: false }) as Awaited<ReturnType<typeof Native.getPermissionsAsync>>);
  await render();
  await press('تفعيل إشعارات الجهاز');
  expect(Native.requestPermissionsAsync).toHaveBeenCalled();
  expect(registerDevice).not.toHaveBeenCalled();
  expect(message('لم يتم منح إذن')).toBe(true);
  jest.mocked(Native.getPermissionsAsync).mockImplementation(async () => ({ granted: true }) as Awaited<ReturnType<typeof Native.getPermissionsAsync>>);
  jest.mocked(Native.getExpoPushTokenAsync).mockResolvedValue({ data: 'invalid', type: 'expo' });
  await press('تفعيل إشعارات الجهاز');
  expect(registerDevice).not.toHaveBeenCalled();
  expect(message('تعذر تعديل')).toBe(true);
});
test('push removal does not transmit malformed tokens and disables unconfigured enrollment', async () => {
  await render('invalid');
  expect(button('تفعيل إشعارات الجهاز').props.disabled).toBe(true);
  jest.mocked(Store.getItemAsync).mockResolvedValue('invalid');
  await expect(removeStagePush({ registerDevice, unregisterDevice })).rejects.toThrow('Invalid stored token');
  expect(unregisterDevice).not.toHaveBeenCalled();
  jest.mocked(Store.getItemAsync).mockResolvedValue(token);
  await press('إيقاف تسجيل الإشعارات');
  expect(unregisterDevice).toHaveBeenCalledWith(token);
  expect(message('تم إلغاء تسجيل الجهاز')).toBe(true);
});
