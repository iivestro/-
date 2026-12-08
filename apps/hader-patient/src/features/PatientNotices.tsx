import { PatientAction, PatientPanel, ProfileRow } from '@hader/mobile-shared/design';
import type { usePatientDashboard } from '../hooks/usePatientDashboard';

type SectionProps = Pick<
  ReturnType<typeof usePatientDashboard>,
  'data' | 'busy' | 'api' | 'run' | 'load'
>;

export function PatientNotices({ data, busy, api, run, load }: SectionProps) {
  return (
    <>
      {data?.kind === 'notices' &&
        data.items.map((n) => (
          <PatientPanel key={n.id}>
            <ProfileRow icon="notices" title={n.title || 'إشعار'} subtitle={n.body} />
            {!n.read && (
              <PatientAction
                label="تحديد كمقروء"
                icon="check"
                secondary
                disabled={busy}
                onPress={() =>
                  void run(async () => {
                    await api.markRead(n.id);
                    await load('notices');
                  })
                }
              />
            )}
          </PatientPanel>
        ))}
    </>
  );
}
