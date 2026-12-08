import { styles as s } from './styles/auth-preview.styles';
import { backendOrigin, productionBuild } from '@hader/mobile-shared/backend-build';
import { useCallback, useRef, useState, type ComponentRef, type Ref } from 'react';
import { useRestoreSession, useSessionGuard } from '@hader/mobile-shared/session-guard';
import { PatientDashboard } from './dashboard';
import { createPatientDemo, demoAccount, type PatientDemo } from './demo';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, MedicalIcon } from './design';
import { stageSession } from '@hader/mobile-shared/session';
import {
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  ActivityIndicator,
  Keyboard,
  InputAccessoryView,
  Platform,
} from 'react-native';
const provinces = [
  'بغداد',
  'نينوى',
  'البصرة',
  'النجف',
  'كربلاء',
  'بابل',
  'القادسية',
  'المثنى',
  'ذي قار',
  'ميسان',
  'واسط',
  'ديالى',
  'صلاح الدين',
  'كركوك',
  'الأنبار',
  'أربيل',
  'السليمانية',
  'دهوك',
  'حلبجة',
] as const;
type Mode = 'signup' | 'login';
export function PatientAuthPreview({ initialMode = 'signup' }: { initialMode?: Mode }) {
  const origin = backendOrigin;
  const phoneRef = useRef<ComponentRef<typeof TextInput>>(null),
    ageRef = useRef<ComponentRef<typeof TextInput>>(null),
    passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [mode, setMode] = useState<Mode>(initialMode);
  const [demo, setDemo] = useState<PatientDemo | null>(null);
  const [province, setProvince] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [name, setName] = useState(''),
    [phone, setPhone] = useState(''),
    [age, setAge] = useState(''),
    [password, setPassword] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [account, setAccount] = useState<{ id: string; full_name: string } | null>(null);
  const invalidate = useCallback(() => {
    setAccount(null);
    setPassword('');
    setMessage('انتهت الجلسة أو تعذر التحقق منها. سجل الدخول مجدداً.');
  }, []);
  const verified = useSessionGuard(origin, account?.id, ['patient'], invalidate);
  const restoring = useRestoreSession(origin, ['patient'], setAccount, invalidate);
  async function submit() {
    Keyboard.dismiss();
    if (!origin || busy || restoring) return;
    setBusy(true);
    setMessage('');
    try {
      const api = stageSession(origin, ['patient']);
      if (account) {
        await api.signOut();
        setAccount(null);
        return;
      }
      const missingCredentials = {
        signup: () => !name.trim(),
        login: () => !phone.trim(),
      };
      if (!password || missingCredentials[mode]())
        throw new Error('Missing credentials');
      const actions = {
        signup: async () => {
          const invalidFields = [
            () => !/^07[0-9]{9}$/.test(phone.trim()),
            () => !province,
            () => !/^\d{1,3}$/.test(age),
            () => Number(age) < 1,
            () => Number(age) > 120,
            () => password.length < 8,
          ];
          if (invalidFields.some(isInvalid => isInvalid()))
            throw new Error('Invalid form');
          await api.register({
            full_name: name.trim(),
            phone: phone.trim(),
            age: Number(age),
            governorate: province,
            password,
          });
          setMode('login');
          setMessage('تم إنشاء حسابك. سجّل الدخول.');
        },
        login: async () => {
          const a = await api.login(phone, password);
          setAccount(a);
          setMessage('تم تسجيل الدخول.');
        },
      };
      await actions[mode]();
    } catch {
      setMessage('تعذر إكمال الطلب. تحقق من البيانات واتصال الخادم.');
    } finally {
      setPassword('');
      setBusy(false);
    }
  }

  if (demo && __DEV__ && !origin)
    return (
      <PatientDashboard
        demo={demo}
        account={demoAccount}
        onLogout={async () => {
          setDemo(null);
          setMode('login');
          setMessage('');
        }}
      />
    );
  if (restoring || (account && origin && !verified))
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
  if (account && origin && verified)
    return (
      <PatientDashboard
        origin={origin}
        account={account}
        onLogout={async () => {
          await stageSession(origin, ['patient']).signOut();
          setAccount(null);
          setName('');
          setPhone('');
          setAge('');
          setProvince('');
          setMessage('');
          setMode('login');
        }}
      />
    );
  return (
    <ScrollView
      keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
      automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={s.body}
    >
      <LinearGradient colors={['#0b737e', '#073b4c']} style={s.hero}>
        <View
          style={{
            alignSelf: 'flex-end',
            backgroundColor: '#ffffff25',
            borderRadius: 17,
            padding: 12,
          }}
        >
          <MedicalIcon name="doctors" color="#d1f7ec" size={30} />
        </View>
        <Text style={s.heroTitle}>أهلاً بك في حاضر</Text>
        <Text style={s.heroText}>رعايتك الطبية تبدأ من هنا</Text>
        <Text style={s.heroText}>اكتشف الأطباء والمراكز الطبية واحجز موعدك بسهولة.</Text>
      </LinearGradient>
      <View style={s.card}>
        <Text style={s.heading}>
          {mode === 'signup' ? 'إنشاء حساب مراجع جديد' : 'تسجيل الدخول'}
        </Text>
        {(!productionBuild || !origin) && (
          <Text style={s.notice}>
            {origin ? 'بيئة اختبار فقط. استخدم بيانات وهمية.' : 'الخادم غير مهيأ.'}
          </Text>
        )}
        {__DEV__ && !origin && (
          <View style={{ backgroundColor: '#e4f3f2', padding: 14, borderRadius: 16, gap: 10 }}>
            <Text style={s.label}>معاينة التطبيق دون استضافة</Text>
            <Text style={s.notice}>
              جميع البيانات محلية ووهمية. لا يتم إنشاء حساب حقيقي أو إرسال حجوزات أو معلومات طبية.
            </Text>
            {mode === 'signup' && (
              <Pressable
                accessibilityRole="button"
                style={[s.disabled, s.selected]}
                onPress={() => {
                  setName('مراجع تجريبي');
                  setPhone('07700000000');
                  setAge('25');
                  setProvince('النجف');
                  setMode('login');
                  setMessage('تمت محاكاة إنشاء حساب وهمي فقط. اضغط دخول تجريبي.');
                }}
              >
                <Text style={s.white}>تجربة إنشاء حساب وهمي</Text>
              </Pressable>
            )}
            <Pressable
              accessibilityRole="button"
              style={[s.disabled, s.selected]}
              onPress={() => {
                setPassword('');
                setDemo(createPatientDemo());
              }}
            >
              <Text style={s.white}>دخول تجريبي واستعراض جميع الخدمات</Text>
            </Pressable>
          </View>
        )}
        {mode === 'signup' && (
          <Field
            enabled={!!origin && !busy && !account}
            value={name}
            onChange={setName}
            label="الاسم الكامل"
            placeholder="الاسم الكامل"
            onNext={() => phoneRef.current?.focus()}
          />
        )}
        <Field
          enabled={!!origin && !busy && !account}
          value={phone}
          onChange={(v) => setPhone(v.replace(/[^0-9]/g, '').slice(0, 11))}
          label="رقم الهاتف"
          placeholder="07xxxxxxxxx"
          phoneKeyboard
          inputRef={phoneRef}
          onNext={() =>
            mode === 'signup' ? ageRef.current?.focus() : passwordRef.current?.focus()
          }
        />
        {mode === 'signup' && (
          <>
            <Field
              enabled={!!origin && !busy && !account}
              value={age}
              onChange={(v) => setAge(v.replace(/[^0-9]/g, '').slice(0, 3))}
              label="العمر"
              placeholder="العمر"
              numeric
              inputRef={ageRef}
            />
            <Text style={s.label}>المحافظة</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              style={s.input}
              onPress={() => {
                Keyboard.dismiss();
                setExpanded((v) => !v);
              }}
            >
              <Text style={s.label}>{province || 'اختر المحافظة'}</Text>
            </Pressable>
            {expanded && (
              <View style={s.provinces}>
                {provinces.map((p) => (
                  <Pressable
                    key={p}
                    accessibilityRole="button"
                    style={s.province}
                    onPress={() => {
                      setProvince(p);
                      setExpanded(false);
                    }}
                  >
                    <Text style={s.label}>{p}</Text>
                  </Pressable>
                ))}
              </View>
            )}
          </>
        )}
        <Field
          enabled={!!origin && !busy && !account}
          value={password}
          onChange={setPassword}
          label="كلمة المرور"
          placeholder={mode === 'signup' ? '8 أحرف على الأقل' : 'كلمة المرور'}
          secret
          inputRef={passwordRef}
          onDone={() => void submit()}
        />
        {mode === 'signup' && (
          <Text style={s.notice}>يُستخدم رقم الهاتف وكلمة المرور لتسجيل الدخول إلى حسابك.</Text>
        )}
        <Text accessibilityLiveRegion="polite" style={s.notice}>
          {message}
        </Text>
        <Pressable
          disabled={!origin || busy}
          onPress={() => void submit()}
          accessibilityRole="button"
          accessibilityState={{ disabled: !origin || busy }}
          style={[s.disabled, origin && !busy && s.selected]}
        >
          <Text style={s.white}>
            {busy
              ? 'جاري التحقق...'
              : account
                ? 'تسجيل الخروج'
                : mode === 'signup'
                  ? 'إنشاء الحساب'
                  : 'تسجيل الدخول'}
          </Text>
        </Pressable>
      </View>
      {Platform.OS === 'ios' && (
        <InputAccessoryView nativeID="patient-numeric-done">
          <View style={{ backgroundColor: '#f3f8f8', padding: 10, flexDirection: 'row-reverse' }}>
            <Pressable accessibilityRole="button" onPress={() => Keyboard.dismiss()}>
              <Text style={s.label}>تم</Text>
            </Pressable>
          </View>
        </InputAccessoryView>
      )}
    </ScrollView>
  );
}
function Field({
  label,
  placeholder,
  secret = false,
  phoneKeyboard = false,
  numeric = false,
  enabled,
  value,
  onChange,
  inputRef,
  onNext,
  onDone,
}: {
  label: string;
  placeholder: string;
  secret?: boolean;
  phoneKeyboard?: boolean;
  numeric?: boolean;
  enabled: boolean;
  value: string;
  onChange: (v: string) => void;
  inputRef?: Ref<ComponentRef<typeof TextInput>>;
  onNext?: () => void;
  onDone?: () => void;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        ref={inputRef}
        accessibilityLabel={label}
        editable={enabled}
        value={value}
        onChangeText={onChange}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType={phoneKeyboard ? 'phone-pad' : numeric ? 'number-pad' : 'default'}
        inputAccessoryViewID={
          Platform.OS === 'ios' && (phoneKeyboard || numeric) ? 'patient-numeric-done' : undefined
        }
        returnKeyType={onNext ? 'next' : 'done'}
        submitBehavior={onNext ? 'submit' : 'blurAndSubmit'}
        onSubmitEditing={onNext ?? onDone ?? Keyboard.dismiss}
        placeholder={placeholder}
        placeholderTextColor="#62828d"
        secureTextEntry={secret}
        style={s.input}
      />
    </View>
  );
}
