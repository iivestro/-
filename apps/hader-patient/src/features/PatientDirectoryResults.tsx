import { PatientAction, PatientPanel, ProfileRow } from '@hader/mobile-shared/design';
import type { usePatientDashboard } from '../hooks/usePatientDashboard';

type SectionProps = Pick<
  ReturnType<typeof usePatientDashboard>,
  'data' | 'busy' | 'setDoctor' | 'setQuery' | 'run' | 'load'
>;

export function PatientDirectoryResults({
  data,
  busy,
  setDoctor,
  setQuery,
  run,
  load,
}: SectionProps) {
  return (
    <>
      {data?.kind === 'doctors' &&
        data.items.map((d) => (
          <PatientPanel key={d.id}>
            <ProfileRow title={d.name} subtitle={d.specialty || 'التخصص غير محدد'} />
            <PatientAction
              label="حجز موعد"
              icon="bookings"
              disabled={busy}
              onPress={() => setDoctor(d)}
            />
          </PatientPanel>
        ))}
      {data?.kind === 'centers' &&
        data.items.map((c) => (
          <PatientPanel key={c.id}>
            <ProfileRow icon="centers" title={c.name} subtitle={c.address} />
            <PatientAction
              label="عرض أطباء المركز"
              secondary
              disabled={busy}
              onPress={() => {
                setQuery('');
                void run(() => load('doctors', '', c.id));
              }}
            />
          </PatientPanel>
        ))}
    </>
  );
}
