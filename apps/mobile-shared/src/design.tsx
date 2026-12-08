import { Pressable, StyleSheet, Text, View, TextInput } from 'react-native';
import type { ReactNode } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path } from 'react-native-svg';
export const colors = {
  ink: '#103b49',
  muted: '#52707b',
  navy: '#073b4c',
  teal: '#087e87',
  bg: '#f2f8f9',
  border: '#dcebed',
  pale: '#e2f5f3',
  white: '#ffffff',
} as const;
export const glyphs = {
  doctors:
    'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2M12 16v5M9.5 18.5h5',
  centers: 'M3 21h18M5 21V5h14v16M9 21v-4h6v4M12 7v6M9 10h6',
  home: 'M3 10l9-7 9 7M5 9v12h14V9M12 11v7M8.5 14.5h7',
  bookings:
    'M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2M7 2v4M17 2v4M3 10h18M8 15l3 3 5-5',
  queue: 'M5 5h14M5 12h10M5 19h6M18 15v6M15 18h6',
  notices: 'M18 8a6 6 0 0 0-12 0c0 8-3 8-3 10h18c0-2-3-2-3-10M10 21h4',
  history: 'M6 3h8l4 4v14H6zM14 3v5h4M9 12h6M9 16h6',
  chat: 'M20 11a8 8 0 0 1-8 8H8l-5 3 1-6a8 8 0 1 1 16-5M12 7v8M8 11h8',
  offers: 'M3 3h8l10 10-8 8L3 11zM7 7h.01',
  support: 'M4 13v-2a8 8 0 0 1 16 0v2M4 12h3v6H4zM17 12h3v6h-3zM20 18v2h-7',
  main: 'M3 11l9-8 9 8M5 10v11h5v-7h4v7h5V10',
  arrow: 'M15 6l-6 6 6 6',
  pulse: 'M2 12h5l3-7 4 14 3-7h5',
  lab: 'M9 3h6M10 3v7L4 20a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1l-6-10V3M7 15h10',
  search: 'M10.5 3a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15M16 16l5 5',
  refresh: 'M20 8a8 8 0 1 0 1 7M20 3v5h-5',
  exit: 'M10 3H4v18h6M9 12h12M17 8l4 4-4 4',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  check: 'M5 12l4 4L19 6',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M12 6v6l4 2',
  pin: 'M12 21s7-6 7-12a7 7 0 1 0-14 0c0 6 7 12 7 12M12 9h.01',
} as const;
export type Glyph = keyof typeof glyphs;
export function MedicalIcon({
  name,
  path,
  size = 26,
  color = colors.teal,
}: {
  name?: Glyph;
  path?: string;
  size?: number;
  color?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d={path ?? glyphs[name ?? 'pulse']}
        stroke={color}
        strokeWidth={1.7}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
export function ServiceCard({
  title,
  description,
  icon,
  path,
  onPress,
  disabled = false,
  urgent = false,
}: {
  title: string;
  description: string;
  icon?: Glyph;
  path?: string;
  onPress: () => void;
  disabled?: boolean;
  urgent?: boolean;
}) {
  const variants = {
    normal: {
      tint: colors.teal,
      gradient: ['#e8f9f6', '#d3efed'] as [string, string],
      card: undefined,
      title: undefined,
    },
    urgent: {
      tint: '#9c3039',
      gradient: ['#fff3f2', '#f9dedd'] as [string, string],
      card: s.urgentCard,
      title: { color: '#9c3039' },
    },
  };
  const variant = variants[urgent ? 'urgent' : 'normal'];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={description || undefined}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.card,
        variant.card,
        pressed && s.pressed,
        disabled && { opacity: 0.55 },
      ]}
    >
      <LinearGradient
        colors={variant.gradient}
        style={s.icon}
      >
        <MedicalIcon name={icon} path={path} color={variant.tint} />
      </LinearGradient>
      <View style={s.copy}>
        <Text style={[s.title, variant.title]}>{title}</Text>
        {description ? <Text style={s.description}>{description}</Text> : null}
      </View>
      <View style={s.arrow}>
        <MedicalIcon name="arrow" size={18} color={variant.tint} />
      </View>
    </Pressable>
  );
}
export function SectionHeading({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <View style={s.headingWrap}>
      <View style={s.accent} />
      <View style={{ flex: 1 }}>
        <Text style={s.heading}>{title}</Text>
        {subtitle && <Text style={s.subheading}>{subtitle}</Text>}
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  card: {
    minHeight: 82,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    backgroundColor: colors.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
  },
  urgentCard: { borderColor: '#eac8c8', backgroundColor: '#fffafa' },
  pressed: { opacity: 0.82, transform: [{ scale: 0.985 }] },
  icon: { width: 50, height: 50, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, gap: 4 },
  title: { fontSize: 17, fontWeight: '800', color: colors.ink, textAlign: 'right' },
  description: { fontSize: 13, color: colors.muted, textAlign: 'right', lineHeight: 21 },
  arrow: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#f2f8f8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headingWrap: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 9,
    marginTop: 10,
    marginBottom: 5,
  },
  accent: { width: 4, height: 28, borderRadius: 3, backgroundColor: '#13a49b' },
  heading: { fontSize: 20, fontWeight: '800', textAlign: 'right', color: colors.ink },
  subheading: {
    fontSize: 12,
    textAlign: 'right',
    color: colors.muted,
    marginTop: 3,
    lineHeight: 19,
  },
});

export function PatientPanel({ children }: { children: ReactNode }) {
  return <View style={u.panel}>{children}</View>;
}
export function PatientLine({ children }: { children: ReactNode }) {
  return <Text style={u.line}>{children}</Text>;
}
export function PatientAction({
  label,
  onPress,
  disabled = false,
  secondary = false,
  icon,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
  icon?: Glyph;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        u.action,
        secondary && u.secondary,
        (pressed || disabled) && { opacity: 0.6 },
      ]}
    >
      {icon && <MedicalIcon name={icon} size={19} color={secondary ? colors.teal : 'white'} />}
      <Text style={[u.actionText, secondary && { color: colors.teal }]}>{label}</Text>
    </Pressable>
  );
}
export function PatientField({
  label,
  value,
  onChange,
  multiline = false,
  maxLength = 500,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  multiline?: boolean;
  maxLength?: number;
  disabled?: boolean;
}) {
  return (
    <View style={{ gap: 7 }}>
      <Text style={u.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        editable={!disabled}
        multiline={multiline}
        maxLength={maxLength}
        style={[u.input, multiline && { minHeight: 92, textAlignVertical: 'top' }]}
      />
    </View>
  );
}
const states: Record<string, string> = {
  pending: 'بانتظار الموافقة',
  confirmed: 'مؤكد',
  approved: 'مقبول',
  accepted: 'مقبول',
  rejected: 'مرفوض',
  cancelled: 'ملغى',
  completed: 'مكتمل',
  waiting: 'في الانتظار',
  called: 'حان دورك',
  quoted: 'بانتظار موافقتك',
  en_route: 'في الطريق',
  arrived: 'تم الوصول',
  results_ready: 'النتائج جاهزة',
};
export function PatientStatus({ status }: { status: string }) {
  const good = { backgroundColor: '#e1f4e9', color: '#22664b' },
    bad = { backgroundColor: '#fae8e8', color: '#9c3a3a' },
    colors = new Map([
      ['confirmed', good],
      ['approved', good],
      ['accepted', good],
      ['completed', good],
      ['results_ready', good],
      ['called', good],
      ['rejected', bad],
      ['cancelled', bad],
    ]),
    { backgroundColor, color } = colors.get(status) ?? { backgroundColor: '#fff1d8', color: '#805911' };
  return (
    <View style={[u.status, { backgroundColor }]}>
      <Text
        style={{
          fontSize: 12,
          fontWeight: '700',
          color,
        }}
      >
        {states[status] ?? status}
      </Text>
    </View>
  );
}
export function ProfileRow({
  title,
  subtitle,
  icon = 'doctors',
}: {
  title: string;
  subtitle?: string;
  icon?: Glyph;
}) {
  return (
    <View style={u.profile}>
      <View style={u.profileIcon}>
        <MedicalIcon name={icon} size={27} />
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={u.profileTitle}>{title}</Text>
        {!!subtitle && <Text style={u.line}>{subtitle}</Text>}
      </View>
    </View>
  );
}
export function EmptyState({ text }: { text: string }) {
  return (
    <PatientPanel>
      <View style={{ alignItems: 'center', padding: 12, gap: 12 }}>
        <View style={u.profileIcon}>
          <MedicalIcon name="history" />
        </View>
        <Text style={{ color: colors.muted, textAlign: 'center', lineHeight: 22 }}>{text}</Text>
      </View>
    </PatientPanel>
  );
}
const u = StyleSheet.create({
  panel: {
    padding: 16,
    gap: 12,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: 'white',
  },
  line: { fontSize: 14, color: colors.muted, textAlign: 'right', lineHeight: 23 },
  label: { fontSize: 14, fontWeight: '700', color: colors.ink, textAlign: 'right' },
  input: {
    minHeight: 52,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#f6fafb',
    borderRadius: 14,
    padding: 13,
    textAlign: 'right',
    color: colors.ink,
  },
  action: {
    minHeight: 48,
    backgroundColor: colors.teal,
    padding: 12,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row-reverse',
    gap: 8,
  },
  secondary: { backgroundColor: '#eaf5f4', borderWidth: 1, borderColor: '#d6eae7' },
  actionText: {
    color: 'white',
    fontWeight: '700',
    fontSize: 14,
    textAlign: 'center',
    flexShrink: 1,
  },
  status: { alignSelf: 'flex-end', paddingVertical: 7, paddingHorizontal: 12, borderRadius: 20 },
  profile: { flexDirection: 'row-reverse', alignItems: 'center', gap: 12 },
  profileIcon: {
    width: 55,
    height: 55,
    borderRadius: 18,
    backgroundColor: colors.pale,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileTitle: { fontSize: 17, fontWeight: '800', color: colors.ink, textAlign: 'right' },
});
