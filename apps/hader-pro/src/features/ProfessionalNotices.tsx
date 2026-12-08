import { txt, num } from '@hader/mobile-shared/care';
import {
  PatientAction as Action,
  PatientPanel as Card,
  ProfileRow,
} from '@hader/mobile-shared/design';
import type { useProDashboard } from '../hooks/useProDashboard';

type SectionProps = Pick<
  ReturnType<typeof useProDashboard>,
  'mode' | 'rows' | 'busy' | 'action' | 'api'
>;

export function ProfessionalNotices({ mode, rows, busy, action, api }: SectionProps) {
  return (
    <>
      {mode === 'notices' &&
        rows.map((r) => (
          <Card key={txt(r.id)}>
            <ProfileRow title={txt(r.title) || 'إشعار'} subtitle={txt(r.body)} icon="notices" />
            {r.is_read !== true && (
              <Action
                label="تحديد كمقروء"
                disabled={busy}
                onPress={() => action(() => api.markRead(num(r.id)), 'notices')}
              />
            )}
          </Card>
        ))}
    </>
  );
}
