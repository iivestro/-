import { styles as s } from './styles/auth.styles';
import { backendOrigin, productionBuild } from '@hader/mobile-shared/backend-build';
import { ProDashboard } from './dashboard';
import { ProOnboarding } from './onboarding';
import { createProDemo, type ProApi } from './demo';
import { LinearGradient } from 'expo-linear-gradient';
import {
  colors,
  MedicalIcon,
  PatientAction,
  PatientPanel,
  PatientLine,
  SectionHeading,
} from '@hader/mobile-shared/design';
import { useCallback, useRef, useState, type ComponentRef } from 'react';
import { useRestoreSession, useSessionGuard } from '@hader/mobile-shared/session-guard';
import {
  View,
  Text,
  TextInput,
  ScrollView,
  ActivityIndicator,
  Keyboard,
  Platform,
} from 'react-native';
import { stageSession, type Role } from '@hader/mobile-shared/session';
const roleMap = {
  doctor: ['doctor', 'center_doctor'],
  center: ['medical_center'],
  representative: ['representative'],
  'home-provider': ['home_service_provider'],
} as const;
export function ProAuth({ portal }: { portal: string }) {
  const origin = backendOrigin;
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
  const roles = Object.hasOwn(roleMap, portal)
    ? roleMap[portal as keyof typeof roleMap]
    : undefined;
  const [demo, setDemo] = useState<{ api: ProApi; role: string; name: string } | null>(null);
  const [identifier, setIdentifier] = useState(''),
    [password, setPassword] = useState(''),
    [busy, setBusy] = useState(false),
    [account, setAccount] = useState<{ id: string; full_name: string; role: string } | null>(null),
    [message, setMessage] = useState('');
  const invalidate = useCallback(() => {
    setAccount(null);
    setPassword('');
    setMessage('انتهت الجلسة أو تعذر التحقق منها. سجل الدخول مجدداً.');
  }, []);
  const activeRoles =
    account && roles?.some((r) => r === account.role) ? [account.role as Role] : undefined;
  const verified = useSessionGuard(origin, account?.id, activeRoles, invalidate);
  const restoring = useRestoreSession(origin, roles, setAccount, invalidate);
  async function submit() {
    Keyboard.dismiss();
    if (!origin || !roles || [busy, restoring].some(Boolean)) return;
    setBusy(true);
    setMessage('');
    try {
      const api = stageSession(origin, roles);
      const actions = {
        true: async () => {
          await api.signOut();
          setAccount(null);
        },
        false: async () => {
          const a = await api.login(identifier.trim().toLowerCase(), password);
          setAccount(a);
          setMessage('تم تسجيل الدخول.');
        },
      };
      await actions[String(Boolean(account)) as 'true' | 'false']();
    } catch {
      setMessage('تعذر تسجيل الدخول أو التحقق من الصلاحية.');
    } finally {
      setBusy(false);
      setPassword('');
    }
  }
  function preview(role: string, kind: 'lab' | 'nurse_male' | 'nurse_female' = 'lab') {
    if (!__DEV__ || origin || !roles?.some((r) => r === role)) return;
    const roleNames = new Map([
      ['doctor', 'طبيب تجريبي'],
      ['center_doctor', 'طبيب مركز تجريبي'],
      ['medical_center', 'مركز طبي تجريبي'],
      ['representative', 'مندوب تجريبي'],
    ]);
    const kindNames = new Map([
      ['lab', 'مختبر تجريبي'],
      ['nurse_male', 'ممرض تجريبي'],
      ['nurse_female', 'ممرضة تجريبية'],
    ]);
    const name = roleNames.get(role) ?? kindNames.get(kind) ?? 'ممرضة تجريبية';
    setDemo({ api: createProDemo(portal, kind), role, name });
  }
  if (demo && __DEV__ && !origin && roles)
    return (
      <ProDashboard
        demo={demo.api}
        roles={roles}
        account={{
          id: '00000000-0000-4000-8000-000000000099',
          full_name: demo.name,
          role: demo.role,
        }}
        portal={portal}
        onLogout={async () => setDemo(null)}
      />
    );
  if (restoring || (account && origin && roles && !verified))
    return (
      <View
        style={{ flex: 1, padding: 24, alignItems: 'center', justifyContent: 'center', gap: 14 }}
      >
        <ActivityIndicator size="large" color={colors.teal} />
        <Text style={{ color: colors.ink, textAlign: 'center' }}>جاري التحقق من الجلسة...</Text>
        <Text style={{ color: colors.muted, textAlign: 'center' }}>
          إذا تعذر الاتصال، ستظهر صفحة الدخول مجدداً.
        </Text>
      </View>
    );
  if (account && origin && activeRoles && verified)
    return (
      <ProDashboard
        origin={origin}
        roles={activeRoles}
        account={account}
        portal={portal}
        onLogout={async () => {
          await stageSession(origin, activeRoles).signOut();
          setAccount(null);
          setIdentifier('');
          setPassword('');
          setMessage('');
        }}
      />
    );
  return (
    <ScrollView
      keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
      automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={s.content}
    >
      <LinearGradient colors={['#0b737e', '#073b4c']} style={s.hero}>
        <View
          style={{
            alignSelf: 'flex-end',
            backgroundColor: '#ffffff20',
            padding: 12,
            borderRadius: 16,
          }}
        >
          <MedicalIcon name="doctors" color="#d1f7ec" size={28} />
        </View>
        <Text style={s.title}>أهلاً بك في حاضر برو</Text>
        <Text style={s.heroText}>مساحة عمل خاصة بمقدمي الرعاية الصحية.</Text>
      </LinearGradient>
      <PatientPanel>
        <SectionHeading title="تسجيل الدخول" />
        {(!productionBuild || !origin) && (
          <PatientLine>
            {origin ? 'بيئة اختبار فقط. استخدم بيانات وهمية.' : 'الخادم غير مهيأ.'}
          </PatientLine>
        )}
        <TextInput
          accessibilityLabel="البريد الإلكتروني أو اسم المستخدم"
          placeholder="البريد الإلكتروني أو اسم المستخدم"
          placeholderTextColor="#718b93"
          value={identifier}
          onChangeText={setIdentifier}
          editable={!!origin && !busy && !account}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => passwordRef.current?.focus()}
          style={s.input}
        />
        <TextInput
          ref={passwordRef}
          accessibilityLabel="كلمة المرور"
          placeholder="كلمة المرور"
          placeholderTextColor="#718b93"
          value={password}
          onChangeText={setPassword}
          editable={!!origin && !busy && !account}
          secureTextEntry
          returnKeyType="done"
          onSubmitEditing={() => void submit()}
          style={s.input}
        />
        {!!message && <PatientLine>{message}</PatientLine>}
        <PatientAction
          label={busy ? 'جاري التحقق...' : 'تسجيل الدخول'}
          disabled={!origin || !roles || busy}
          onPress={() => void submit()}
        />
      </PatientPanel>
      {origin && roles && portal === 'representative' && (
        <ProOnboarding origin={origin} disabled={busy || restoring} />
      )}
      {__DEV__ && !origin && roles && (
        <PatientPanel>
          <SectionHeading title="معاينة بوابة العمل" />
          <PatientLine>بيانات وهمية محلية. لا تُرسل أي طلبات أو رسائل أو ملفات حقيقية.</PatientLine>
          {portal === 'home-provider' ? (
            <>
              <PatientAction
                label="معاينة المختبر"
                onPress={() => preview('home_service_provider', 'lab')}
              />
              <PatientAction
                label="معاينة الممرض"
                secondary
                onPress={() => preview('home_service_provider', 'nurse_male')}
              />
              <PatientAction
                label="معاينة الممرضة"
                secondary
                onPress={() => preview('home_service_provider', 'nurse_female')}
              />
            </>
          ) : (
            <>
              <PatientAction
                label="دخول تجريبي"
                onPress={() => {
                  const role = roles[0];
                  if (role) preview(role);
                }}
              />
              {portal === 'doctor' && (
                <PatientAction
                  label="معاينة طبيب مركز طبي"
                  secondary
                  onPress={() => preview('center_doctor')}
                />
              )}
            </>
          )}
        </PatientPanel>
      )}
    </ScrollView>
  );
}
