import { useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { careApi } from './api/care';
import { Action, Line } from './ui';
import { backendOrigin } from './backend-build';
import { resolvePushProjectId } from './api/push-project';
const key = 'hader.stage.push.token';
type DeviceApi = Pick<ReturnType<typeof careApi>, 'registerDevice' | 'unregisterDevice'>;
function valid(token: string) {
  return /^(Exponent|Expo)PushToken\[[a-zA-Z0-9_-]{8,200}\]$/.test(token);
}
export async function removeStagePush(api: DeviceApi) {
  const token = await SecureStore.getItemAsync(key);
  if (token) {
    if (!valid(token)) throw new Error('Invalid stored token');
    await api.unregisterDevice(token);
    await SecureStore.deleteItemAsync(key);
  }
}
async function registerStagePush(
  api: DeviceApi,
  projectId: string | undefined,
  ready: boolean,
  setMessage: (message: string) => void,
) {
  if (!ready || !projectId) throw new Error('Native build and EAS project required');
  const N = await import('expo-notifications');
  if (Platform.OS === 'android')
    await N.setNotificationChannelAsync('hader', {
      name: 'حاضر',
      importance: N.AndroidImportance.DEFAULT,
    });
  let p = await N.getPermissionsAsync();
  if (!p.granted) p = await N.requestPermissionsAsync();
  if (!p.granted) {
    setMessage('لم يتم منح إذن الإشعارات');
    return;
  }
  const token = (await N.getExpoPushTokenAsync({ projectId })).data;
  if (!valid(token)) throw new Error('Invalid token');
  const old = await SecureStore.getItemAsync(key);
  if (old && old !== token) await removeStagePush(api);
  await SecureStore.setItemAsync(key, token, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  await api.registerDevice(token);
  setMessage('تم تسجيل الجهاز للإشعارات.');
}
export function StageNotifications({
  origin,
  accountId,
  roles,
  projectId,
  disabled = false,
}: {
  origin: string;
  accountId: string;
  roles: readonly string[];
  projectId: string | undefined;
  disabled?: boolean;
}) {
  const [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const api = careApi(origin, accountId, roles);
  const ready =
    backendOrigin === origin &&
    !!resolvePushProjectId(projectId) &&
    Constants.appOwnership !== 'expo' &&
    ['ios', 'android'].includes(Platform.OS);
  async function change(enable: boolean) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    try {
      const actions = {
        false: async () => {
          await removeStagePush(api);
          setMessage('تم إلغاء تسجيل الجهاز');
        },
        true: () => registerStagePush(api, projectId, ready, setMessage),
      };
      await actions[String(enable) as 'true' | 'false']();
    } catch {
      setMessage('تعذر تعديل تسجيل الإشعارات. تحقق من إعدادات التطبيق.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: 8 }}>
      <Line>
        الإشعارات لا تعرض تفاصيل طبية على شاشة القفل.{' '}
        {ready ? 'التفعيل اختياري.' : 'يتطلب التفعيل نسخة أصلية ومعرّف مشروع Expo مهيأ.'}
      </Line>
      <Action
        label="تفعيل إشعارات الجهاز"
        disabled={disabled || busy || !ready}
        onPress={() => void change(true)}
      />
      <Action
        label="إيقاف تسجيل الإشعارات"
        disabled={disabled || busy}
        onPress={() => void change(false)}
      />
      <Line>{message}</Line>
    </View>
  );
}
