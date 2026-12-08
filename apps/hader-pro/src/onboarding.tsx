import { styles as s } from './styles/onboarding.styles';
import { isOnboardingEmail } from '@hader/mobile-shared/email-validation';
import { useRef, useState } from 'react';
import {
  TextInput,
  View,
  Keyboard,
  Platform,
  InputAccessoryView,
  Pressable,
  Text,
} from 'react-native';
import {
  colors,
  PatientAction,
  PatientPanel,
  PatientLine,
  SectionHeading,
} from '@hader/mobile-shared/design';
import { stageSession, ApiError, type RepresentativeSignup } from '@hader/mobile-shared/session';

type Fields = {
  name: string;
  phone: string;
  governorate: string;
  employer: string;
  email: string;
  password: string;
  confirmation: string;
};
const empty = (): Fields => ({
  name: '',
  phone: '',
  governorate: '',
  employer: '',
  email: '',
  password: '',
  confirmation: '',
});
function digits(value: string) {
  return value.replace(/[٠-٩۰-۹]/g, (c) =>
    String(c.charCodeAt(0) - (c.charCodeAt(0) >= 1776 ? 1776 : 1632)),
  );
}
export function ProOnboarding({ origin, disabled }: { origin: string; disabled: boolean }) {
  const [open, setOpen] = useState(false),
    [fields, setFields] = useState<Fields>(empty);
  const [kind, setKind] = useState<RepresentativeSignup['employer_type']>('company');
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const pending = useRef(false),
    locked = disabled || busy;
  function select(next: boolean) {
    Keyboard.dismiss();
    if (locked || pending.current) return;
    setFields(empty());
    setKind('company');
    setMessage('');
    setOpen(next);
  }
  function field(key: keyof Fields, label: string, secret = false) {
    const keyboardTypes: Partial<Record<keyof Fields, 'phone-pad' | 'email-address'>> = {
      phone: 'phone-pad',
      email: 'email-address',
    };
    const maxLengths: Partial<Record<keyof Fields, number>> = {
      phone: 11,
      password: 128,
      confirmation: 128,
      employer: 180,
      governorate: 80,
    };
    return (
      <TextInput
        key={key}
        accessibilityLabel={label}
        placeholder={label}
        placeholderTextColor="#718b93"
        value={fields[key]}
        onChangeText={(value) =>
          setFields((previous) => ({
            ...previous,
            [key]:
              key === 'phone'
                ? digits(value)
                    .replace(/[^0-9]/g, '')
                    .slice(0, 11)
                : value,
          }))
        }
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry={secret}
        keyboardType={keyboardTypes[key] ?? 'default'}
        returnKeyType="done"
        onSubmitEditing={Keyboard.dismiss}
        inputAccessoryViewID={
          Platform.OS === 'ios' && key === 'phone' ? 'pro-numeric-done' : undefined
        }
        maxLength={maxLengths[key] ?? 150}
        editable={!locked}
        style={s.input}
      />
    );
  }
  async function submit() {
    Keyboard.dismiss();
    if (!open || locked || pending.current) return;
    const name = fields.name.trim(),
      phone = fields.phone.trim(),
      email = fields.email.trim().toLowerCase();
    const validations = {
      name: [() => name.split(/\s+/).length < 3, 'أدخل الاسم الثلاثي كاملاً.'],
      phone: [() => !/^07[0-9]{9}$/.test(phone), 'أدخل رقم هاتف عراقي من 11 رقماً يبدأ بـ07.'],
      employer: [
        () => !fields.governorate.trim() || fields.employer.trim().length < 2,
        'أدخل المحافظة واسم الشركة أو المكتب العلمي.',
      ],
      email: [() => !isOnboardingEmail(email), 'أدخل عنوان بريد إلكتروني صالحاً لاستخدامه في تسجيل الدخول.'],
      password: [
        () => fields.password.length < 8 || fields.password !== fields.confirmation,
        'أدخل كلمة مرور قوية من 8 أحرف على الأقل وتأكد من تطابقها.',
      ],
    } as const;
    const error = Object.values(validations).find(([invalid]) => invalid())?.[1];
    if (error) {
      setMessage(error);
      return;
    }
    pending.current = true;
    setBusy(true);
    setMessage('');
    try {
      await stageSession(origin, ['representative']).registerRepresentative({
        full_name: name,
        phone,
        governorate: fields.governorate.trim(),
        employer_type: kind,
        employer_name: fields.employer.trim(),
        email,
        password: fields.password,
      });
      setFields(empty());
      setOpen(false);
      setMessage(
        'تم إرسال الطلب. إذا كانت البيانات جديدة فسيظهر لدى الإدارة. انتظر الموافقة قبل تسجيل الدخول.',
      );
    } catch (error) {
      setFields((previous) => ({ ...previous, password: '', confirmation: '' }));
      setMessage(
        error instanceof ApiError && error.status === 400
          ? 'تحقق من بيانات الحساب واختر كلمة مرور أقوى غير شائعة.'
          : error instanceof ApiError && error.status === 429
            ? 'محاولات كثيرة. حاول بعد دقيقة.'
            : 'تعذر إكمال التسجيل. تحقق من اتصال الخادم وعدم وجود جلسة أخرى مفتوحة.',
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <PatientPanel>
      <SectionHeading title="حساب المندوب" />
      {!open && (
        <PatientAction
          label="إنشاء حساب مندوب"
          secondary
          disabled={locked}
          onPress={() => select(true)}
        />
      )}
      {open && (
        <View style={s.form}>
          <PatientLine>أرسل بياناتك إلى الإدارة وانتظر الموافقة على الحساب.</PatientLine>
          {field('name', 'الاسم الثلاثي')}
          {field('phone', 'رقم الهاتف')}
          {field('governorate', 'المحافظة')}
          <PatientLine>نوع الجهة: {kind === 'company' ? 'شركة' : 'مكتب علمي'}</PatientLine>
          <PatientAction
            label="شركة"
            secondary
            disabled={locked}
            onPress={() => setKind('company')}
          />
          <PatientAction
            label="مكتب علمي"
            secondary
            disabled={locked}
            onPress={() => setKind('scientific_office')}
          />
          {field('employer', 'اسم الجهة')}
          {field('email', 'البريد الإلكتروني')}
          {field('password', 'كلمة المرور', true)}
          {field('confirmation', 'تأكيد كلمة المرور', true)}
          <PatientAction
            label={busy ? 'جاري الإرسال...' : 'إرسال طلب التسجيل'}
            disabled={locked}
            onPress={() => void submit()}
          />
          <PatientAction label="إلغاء" secondary disabled={locked} onPress={() => select(false)} />
        </View>
      )}
      {Platform.OS === 'ios' && (
        <InputAccessoryView nativeID="pro-numeric-done">
          <View style={{ backgroundColor: '#f3f8f8', padding: 10, flexDirection: 'row-reverse' }}>
            <Pressable onPress={Keyboard.dismiss} accessibilityRole="button">
              <Text style={{ color: colors.ink, fontWeight: '700' }}>تم</Text>
            </Pressable>
          </View>
        </InputAccessoryView>
      )}
      {!!message && <PatientLine>{message}</PatientLine>}
    </PatientPanel>
  );
}
