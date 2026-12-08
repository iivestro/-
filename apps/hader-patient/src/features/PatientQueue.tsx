import { View, Text } from 'react-native';
import { PatientPanel, PatientLine, PatientStatus, ProfileRow } from '@hader/mobile-shared/design';
import { dashboardStyles as s } from '../styles/dashboard.styles';
import type { usePatientDashboard } from '../hooks/usePatientDashboard';

type SectionProps = Pick<ReturnType<typeof usePatientDashboard>, 'data'>;

export function PatientQueue({ data }: SectionProps) {
  return (
    <>
      {data?.kind === 'queue' &&
        data.items.map((q) => (
          <PatientPanel key={q.id}>
            <ProfileRow icon="queue" title={q.provider || 'الدور الإلكتروني'} />
            <PatientStatus status={q.status} />
            <View style={s.queueGrid}>
              <View style={s.queueTile}>
                <Text style={s.queueValue}>{q.number}</Text>
                <PatientLine>رقم دورك</PatientLine>
              </View>
              <View style={s.queueTile}>
                <Text style={s.queueValue}>{q.ahead}</Text>
                <PatientLine>أمامك</PatientLine>
              </View>
            </View>
          </PatientPanel>
        ))}
    </>
  );
}
