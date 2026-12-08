import { View, Modal } from 'react-native';
import {
  ServiceCard,
  SectionHeading,
  PatientAction,
  ProfileRow,
} from '@hader/mobile-shared/design';
import { baghdadDay } from './dashboard-config';
import { dashboardStyles as s } from '../styles/dashboard.styles';
import type { usePatientDashboard } from '../hooks/usePatientDashboard';

type SectionProps = Pick<
  ReturnType<typeof usePatientDashboard>,
  'doctor' | 'busy' | 'setDoctor' | 'run' | 'api' | 'load' | 'setMessage'
> & { demo: boolean };

export function PatientBookingDialog({
  doctor,
  busy,
  setDoctor,
  run,
  api,
  load,
  setMessage,
  demo,
}: SectionProps) {
  return (
    <>
      <Modal
        visible={doctor !== null}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!busy) setDoctor(null);
        }}
      >
        <View style={s.modalBackdrop}>
          <View style={s.sheet}>
            <View style={s.handle} />
            <SectionHeading title="اختر موعدك" subtitle="أرسل طلب الحجز للطبيب" />
            {doctor && (
              <>
                <ProfileRow title={doctor.name} subtitle={doctor.specialty} />
                {[0, 1].map((offset) => (
                  <ServiceCard
                    key={offset}
                    title={offset === 0 ? 'اليوم' : 'غداً'}
                    description={baghdadDay(offset)}
                    icon="bookings"
                    disabled={busy}
                    onPress={() =>
                      void run(async () => {
                        await api.book(doctor, baghdadDay(offset));
                        await load('bookings');
                        setMessage(demo ? 'أُضيف حجز وهمي محلياً.' : 'تم إرسال طلب الحجز.');
                      })
                    }
                  />
                ))}
              </>
            )}
            <PatientAction
              label="إلغاء"
              secondary
              disabled={busy}
              onPress={() => setDoctor(null)}
            />
          </View>
        </View>
      </Modal>
    </>
  );
}
