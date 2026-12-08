import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { backendOrigin } from './backend-build';
import { stageSession } from './api/session';
import { PatientAction, PatientPanel, PatientLine, SectionHeading, colors } from './design';

const flag = 'hader.device.lock.enabled';
const marker = 'hader.device.lock.proof';
const proof = 'hader-local-device-lock-v1';
const options = {
  requireAuthentication: true,
  authenticationPrompt: 'تحقق من هويتك لفتح حاضر',
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};
type LockState = 'loading' | 'off' | 'locked' | 'unlocked' | 'error';
type Controls = {
  enabled: boolean;
  busy: boolean;
  supported: boolean;
  message: string;
  toggle: () => void;
};
const DeviceLockContext = createContext<Controls | null>(null);

export function DeviceLockGate({ children }: { children: ReactNode }) {
  const native =
    (Platform.OS === 'android' || Platform.OS === 'ios') && Constants.appOwnership !== 'expo';
  const [state, setState] = useState<LockState>(native ? 'loading' : 'off');
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [epoch, setEpoch] = useState(0);
  const operation = useRef(false),
    generation = useRef(0);
  const enabled = state === 'locked' || state === 'unlocked';
  const supported = native && SecureStore.canUseBiometricAuthentication();
  useEffect(() => {
    if (!native) return;
    let active = true;
    SecureStore.getItemAsync(flag)
      .then((value) => {
        if (active) setState(value === null ? 'off' : value === '1' ? 'locked' : 'error');
      })
      .catch(() => {
        if (active) setState('error');
      });
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'background') {
        generation.current++;
        setState((old) => (old === 'unlocked' ? 'locked' : old));
      }
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, [native]);
  async function run(work: () => Promise<void>) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setMessage('');
    try {
      await work();
    } catch {
      setMessage('تعذر التحقق. أعد المحاولة أو سجّل الخروج للدخول بكلمة المرور.');
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }
  async function verify() {
    if ((await SecureStore.getItemAsync(marker, options)) !== proof)
      throw new Error('Biometric enrollment changed');
  }
  function unlock() {
    void run(async () => {
      const current = generation.current;
      await verify();
      if (current === generation.current && AppState.currentState !== 'background')
        setState('unlocked');
    });
  }
  function toggle() {
    void run(async () => {
      if (!supported) return;
      const actions = new Map<string, () => Promise<void>>([
        ['unlocked', async () => {
          await verify();
          await SecureStore.deleteItemAsync(flag);
          setState('off');
          await SecureStore.deleteItemAsync(marker, options);
        }],
        ['off', async () => {
          const current = generation.current;
          await SecureStore.setItemAsync(marker, proof, options);
          await verify();
          await SecureStore.setItemAsync(flag, '1', {
            keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
          });
          setState(
            current === generation.current && AppState.currentState !== 'background'
              ? 'unlocked'
              : 'locked',
          );
        }],
      ]);
      return actions.get(state)?.();
    });
  }
  function recover() {
    void run(async () => {
      if (!backendOrigin) throw new Error('Backend required');
      // No local bypass: invalidate the server session and verify logout first.
      await stageSession(backendOrigin, []).signOut();
      await SecureStore.deleteItemAsync(flag);
      await SecureStore.deleteItemAsync(marker, options);
      setEpoch((value) => value + 1);
      setState('off');
    });
  }
  const hidden = state === 'loading' || state === 'locked' || state === 'error';
  return (
    <DeviceLockContext.Provider value={{ enabled, busy, supported, message, toggle }}>
      <View style={s.root}>
        <View
          key={epoch}
          style={s.root}
          pointerEvents={hidden ? 'none' : 'auto'}
          accessibilityElementsHidden={hidden}
          importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
        >
          {children}
        </View>
        {hidden && (
          <View accessibilityViewIsModal style={s.cover}>
            <Text style={s.title}>قفل الخصوصية</Text>
            <Text style={s.text}>
              {state === 'loading'
                ? 'جاري التحقق من إعدادات الحماية…'
                : 'تحقق ببصمة الوجه أو الإصبع للوصول إلى التطبيق.'}
            </Text>
            {state !== 'loading' && (
              <>
                {state === 'locked' && (
                  <PatientAction label="فتح التطبيق بالبصمة" disabled={busy} onPress={unlock} />
                )}
                <PatientAction
                  label="تسجيل الخروج واستعادة الدخول بكلمة المرور"
                  secondary
                  disabled={busy}
                  onPress={recover}
                />
              </>
            )}
            {!!message && <PatientLine>{message}</PatientLine>}
          </View>
        )}
      </View>
    </DeviceLockContext.Provider>
  );
}
export function DeviceLockSetting() {
  const control = useContext(DeviceLockContext);
  if (!control) return null;
  return (
    <PatientPanel>
      <SectionHeading title="قفل التطبيق بالبصمة" />
      <PatientLine>
        {control.supported
          ? 'حماية محلية اختيارية، لا تستبدل تسجيل الدخول إلى الخادم.'
          : 'يتطلب جهازاً يدعم البصمة ونسخة تطبيق أصلية، وليس Expo Go.'}
      </PatientLine>
      <PatientAction
        label={control.enabled ? 'إيقاف قفل البصمة' : 'تفعيل قفل البصمة'}
        secondary
        disabled={!control.supported || control.busy}
        onPress={control.toggle}
      />
      {!!control.message && <PatientLine>{control.message}</PatientLine>}
    </PatientPanel>
  );
}
const s = StyleSheet.create({
  root: { flex: 1 },
  cover: {
    ...StyleSheet.absoluteFill,
    zIndex: 200,
    backgroundColor: colors.bg,
    padding: 24,
    justifyContent: 'center',
    gap: 14,
  },
  title: { fontSize: 25, fontWeight: '800', color: colors.ink, textAlign: 'center' },
  text: { fontSize: 14, color: colors.muted, textAlign: 'center' },
});
