import { View, Text } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import {
  MedicalIcon,
  ServiceCard,
  SectionHeading,
  PatientAction as Action,
} from '@hader/mobile-shared/design';
import { names, icons, descriptions, type Mode } from '../features/dashboard-config';
import { dashboardStyles as s } from '../styles/dashboard.styles';

export function ProfessionalHome({
  account,
  busy,
  go,
  tabs,
}: {
  account: { full_name: string };
  busy: boolean;
  go: (mode: Mode) => void;
  tabs: Mode[];
}) {
  return (
    <>
      <LinearGradient colors={['#0b737e', '#073b4c']} style={s.hero}>
        <View style={s.heroIcon}>
          <MedicalIcon name="pulse" color="#c7f6e8" size={30} />
        </View>
        <Text style={s.heroKicker}>لوحة العمل</Text>
        <Text style={s.heroTitle}>{account.full_name}</Text>
        <Text style={s.heroText}>تابع عملك اليومي من مكان واحد.</Text>
      </LinearGradient>
      <View style={s.shortcuts}>
        <View style={s.shortcut}>
          <Action
            label="الإشعارات"
            icon="notices"
            secondary
            disabled={busy}
            onPress={() => go('notices')}
          />
        </View>
        <View style={s.shortcut}>
          <Action
            label="الدعم"
            icon="support"
            secondary
            disabled={busy}
            onPress={() => go('support')}
          />
        </View>
      </View>
      <SectionHeading title="إدارة العمل" subtitle="الخدمات المتاحة حسب صلاحيات حسابك" />
      {tabs
        .filter((t) => t !== 'notices' && t !== 'support')
        .map((t) => (
          <ServiceCard
            key={t}
            title={names[t]}
            description={descriptions[t]}
            icon={icons[t]}
            disabled={busy}
            onPress={() => go(t)}
          />
        ))}
    </>
  );
}
