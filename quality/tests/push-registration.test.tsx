import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import * as Notifications from 'expo-notifications';
import { StageNotifications, removeStagePush } from '../../apps/mobile-shared/src/notifications';
import { Action, Card, Field, Line } from '../../apps/mobile-shared/src/ui';
import { portalsFor } from '../../apps/mobile-shared/src/audience';
import { origin, account, accountId, otherId, scenario } from './api-fixtures';

jest.mock('expo-constants', () => ({ __esModule: true, default: { appOwnership: 'standalone' } }), { virtual: true });
jest.mock('../../apps/mobile-shared/src/backend-build', () => ({ backendOrigin: 'https://stage.invalid' }));
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'private',
  getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn(),
}), { virtual: true });
jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 3 },
  setNotificationChannelAsync: jest.fn(), getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(), getExpoPushTokenAsync: jest.fn(),
}), { virtual: true });

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const token = 'ExpoPushToken[synthetic_token_123]';
const oldToken = 'ExponentPushToken[previous_token_456]';
const key = 'hader.stage.push.token';
const store = new Map<string,string>();
const mounted: ReactTestRenderer[] = [];
const session = { path: '/v2/session', response: account() };
function device(method: 'PUT' | 'DELETE', expo: string) {
  return [session, {path:'/v2/notifications/devices',method,body:{expo},response:null,status:204}, session];
}
beforeEach(() => {
  Platform.OS = 'ios';
  store.clear();
  jest.clearAllMocks();
  jest.mocked(SecureStore.getItemAsync).mockImplementation(async k => store.get(k) ?? null);
  jest.mocked(SecureStore.setItemAsync).mockImplementation(async (k,v) => { store.set(k,v); });
  jest.mocked(SecureStore.deleteItemAsync).mockImplementation(async k => { store.delete(k); });
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({granted:true} as Awaited<ReturnType<typeof Notifications.getPermissionsAsync>>);
  jest.mocked(Notifications.requestPermissionsAsync).mockResolvedValue({granted:true} as Awaited<ReturnType<typeof Notifications.requestPermissionsAsync>>);
  jest.mocked(Notifications.getExpoPushTokenAsync).mockResolvedValue({type:'expo',data:token});
  jest.mocked(Notifications.setNotificationChannelAsync).mockResolvedValue(null);
});
afterEach(async () => {
  await act(async () => { for (const r of mounted.splice(0)) r.unmount(); });
  Platform.OS = 'ios';
  jest.restoreAllMocks();
});
async function render(element: React.ReactElement) {
  let r!: ReactTestRenderer;
  await act(async () => { r = create(element); mounted.push(r); });
  return r;
}
const panel = (projectId: string | undefined = otherId, disabled = false) =>
  <StageNotifications origin={origin} accountId={accountId} roles={['patient']} projectId={projectId} disabled={disabled}/>;
function button(r: ReactTestRenderer,label: string) {
  const node = r.root.findAllByType(Action).find(n => n.props.label === label);
  expect(node).toBeDefined();
  return node!;
}
async function press(r: ReactTestRenderer,label: string) {
  const node = button(r,label);
  expect(node.props.disabled).toBeFalsy();
  await act(async () => { node.props.onPress(); });
}
function message(r: ReactTestRenderer,value: string) {
  return r.root.findAllByType(Line).some(n => JSON.stringify(n.props.children).includes(value));
}
const enable = 'تفعيل إشعارات الجهاز';
const disable = 'إيقاف تسجيل الإشعارات';

test('registers the device through the authenticated HTTPS API and removes the token on opt out', async () => {
  const r = await render(panel());
  await scenario(device('PUT',token), () => press(r,enable));
  expect(store.get(key)).toBe(token);
  expect(Notifications.getExpoPushTokenAsync).toHaveBeenCalledWith({projectId:otherId});
  expect(SecureStore.setItemAsync).toHaveBeenCalledWith(key,token,{keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY});
  expect(message(r,'تم تسجيل الجهاز')).toBe(true);
  await scenario(device('DELETE',token), () => press(r,disable));
  expect(store.has(key)).toBe(false);
  expect(message(r,'تم إلغاء تسجيل الجهاز')).toBe(true);
  await scenario([], () => press(r,disable));
});

test('Android rotates a previous device token only after permission and unregistering the old token', async () => {
  Platform.OS = 'android';
  store.set(key,oldToken);
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({granted:false} as Awaited<ReturnType<typeof Notifications.getPermissionsAsync>>);
  const r = await render(panel());
  await scenario([...device('DELETE',oldToken),...device('PUT',token)], () => press(r,enable));
  expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledWith('hader',{name:'حاضر',importance:Notifications.AndroidImportance.DEFAULT});
  expect(Notifications.requestPermissionsAsync).toHaveBeenCalledTimes(1);
  expect(store.get(key)).toBe(token);
});

test('notification permission denial and malformed token never register a device', async () => {
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({granted:false} as Awaited<ReturnType<typeof Notifications.getPermissionsAsync>>);
  jest.mocked(Notifications.requestPermissionsAsync).mockResolvedValue({granted:false} as Awaited<ReturnType<typeof Notifications.requestPermissionsAsync>>);
  const r = await render(panel());
  await scenario([], () => press(r,enable));
  expect(message(r,'لم يتم منح إذن الإشعارات')).toBe(true);
  expect(store.has(key)).toBe(false);
  expect(Notifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({granted:true} as Awaited<ReturnType<typeof Notifications.getPermissionsAsync>>);
  jest.mocked(Notifications.getExpoPushTokenAsync).mockResolvedValue({type:'expo',data:'invalid'});
  await scenario([], () => press(r,enable));
  expect(message(r,'تعذر تعديل تسجيل الإشعارات')).toBe(true);
  expect(store.has(key)).toBe(false);
});

test('rejects an invalid saved token and keeps registration disabled without a valid project', async () => {
  const api = {registerDevice:jest.fn(async (_token:string)=>undefined),unregisterDevice:jest.fn(async (_token:string)=>undefined)};
  store.set(key,'invalid');
  await expect(removeStagePush(api)).rejects.toThrow('Invalid stored token');
  expect(api.unregisterDevice).not.toHaveBeenCalled();
  expect(store.has(key)).toBe(true);
  const r = await render(panel('invalid-project'));
  expect(button(r,enable).props.disabled).toBe(true);
  await act(async () => { r.update(panel(otherId,true)); });
  expect(button(r,enable).props.disabled).toBe(true);
  expect(button(r,disable).props.disabled).toBe(true);
});

test('shared controls preserve accessibility, editable state and callbacks', async () => {
  const onPress = jest.fn();
  const onChange = jest.fn();
  const r = await render(<Card><Line>عنوان</Line><Action label="حفظ" onPress={onPress}/><Field label="بيان" value="fixture" onChange={onChange}/></Card>);
  const pressable = () => r.root.findAll(n => n.type === ('Pressable' as unknown))[0]!;
  const field = () => r.root.findAll(n => n.type === ('TextInput' as unknown))[0]!;
  expect(pressable().props.accessibilityRole).toBe('button');
  expect(pressable().props.accessibilityState.disabled).toBe(false);
  expect(field().props.maxLength).toBe(500);
  expect(field().props.editable).toBe(true);
  await act(async () => { pressable().props.onPress(); field().props.onChangeText('updated'); });
  expect(onPress).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledWith('updated');
  await act(async () => { r.update(<Card><Action label="حفظ" onPress={onPress} disabled/><Field label="بيان" value="fixture" onChange={onChange} disabled multiline maxLength={2000}/></Card>); });
  expect(pressable().props.disabled).toBe(true);
  expect(field().props.editable).toBe(false);
  expect(field().props.multiline).toBe(true);
  expect(field().props.maxLength).toBe(2000);
});

test('public portal audiences never mix patient and professional entries', () => {
  expect(portalsFor('patient').map(p=>p.id)).toEqual(['patient']);
  expect(portalsFor('pro').map(p=>p.id)).toEqual(['home-provider','doctor','representative','center']);
});
