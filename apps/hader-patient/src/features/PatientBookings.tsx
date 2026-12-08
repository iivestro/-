import { Text, Pressable, TextInput } from 'react-native';
import { canCancel } from '@hader/mobile-shared/patient';
import {
  colors,
  SectionHeading,
  PatientPanel,
  PatientLine,
  PatientStatus,
  ProfileRow,
} from '@hader/mobile-shared/design';
import type { usePatientDashboard } from '../hooks/usePatientDashboard';

type SectionProps = Pick<
  ReturnType<typeof usePatientDashboard>,
  'data' | 'busy' | 'cancelReasons' | 'setCancelReasons' | 'cancelBooking'
>;

export function PatientBookings({
  data,
  busy,
  cancelReasons,
  setCancelReasons,
  cancelBooking,
}: SectionProps) {
  return (
    <>
      {data?.kind === 'bookings' && (
        <>
          <SectionHeading title="مواعيدي الطبية" />
          {data.items.map((b) => (
            <PatientPanel key={b.id}>
              <ProfileRow icon="bookings" title={b.provider || 'موعد طبي'} subtitle={b.day} />
              <PatientStatus status={b.status} />
              {!!b.time && (
                <PatientLine>
                  {new Date(b.time).toLocaleString('ar-IQ', { timeZone: 'Asia/Baghdad' })}
                </PatientLine>
              )}
              {b.patientsAhead !== undefined && (
                <PatientLine>
                  ترتيب موعدك {b.patientsAhead + 1} — قبلك {b.patientsAhead} مواعيد.
                </PatientLine>
              )}
              {b.cancellationReason && (
                <PatientLine>سبب الإلغاء: {b.cancellationReason}</PatientLine>
              )}
              {canCancel(b) && (
                <>
                  <TextInput
                    accessibilityLabel="سبب إلغاء الحجز"
                    placeholder="اكتب سبب الإلغاء"
                    placeholderTextColor="#62828d"
                    value={cancelReasons[b.id] ?? ''}
                    onChangeText={(v) =>
                      setCancelReasons((previous) => ({ ...previous, [b.id]: v }))
                    }
                    editable={!busy}
                    maxLength={1000}
                    multiline
                    style={{
                      textAlign: 'right',
                      color: colors.ink,
                      borderWidth: 1,
                      borderColor: colors.border,
                      borderRadius: 12,
                      padding: 12,
                      minHeight: 52,
                    }}
                  />
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy || !cancelReasons[b.id]?.trim()}
                    onPress={() => cancelBooking(b)}
                    style={{
                      backgroundColor: '#fcebec',
                      padding: 13,
                      borderRadius: 14,
                      minHeight: 48,
                      justifyContent: 'center',
                      opacity: busy || !cancelReasons[b.id]?.trim() ? 0.5 : 1,
                    }}
                  >
                    <Text style={{ color: '#a13b42', fontWeight: '800', textAlign: 'center' }}>
                      إلغاء الحجز
                    </Text>
                  </Pressable>
                </>
              )}
            </PatientPanel>
          ))}
        </>
      )}
    </>
  );
}
