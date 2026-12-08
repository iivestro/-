import { txt, num } from '@hader/mobile-shared/care';
import {
  PatientAction as Action,
  PatientPanel as Card,
  PatientLine as Line,
  PatientField as Field,
  PatientStatus,
  ProfileRow,
} from '@hader/mobile-shared/design';
import type { useProDashboard } from '../hooks/useProDashboard';

type SectionProps = Pick<
  ReturnType<typeof useProDashboard>,
  'mode' | 'a' | 'setA' | 'rows' | 'busy' | 'action' | 'api'
> & { portal: string };

export function RepresentativeVisits({
  mode,
  a,
  setA,
  rows,
  busy,
  action,
  api,
  portal,
}: SectionProps) {
  return (
    <>
      {mode === 'visits' && (
        <>
          {portal === 'doctor' && (
            <Field label="وقت دخول المندوب HH:mm" value={a} onChange={setA} disabled={busy} />
          )}
          {rows.map((r) => (
            <Card key={txt(r.id)}>
              <ProfileRow
                title={txt(r.representative_name) || txt(r.doctor_name) || 'زيارة مندوب'}
                subtitle={txt(r.day) + ' ' + txt(r.entry_time)}
              />
              <PatientStatus status={txt(r.status)} />
              {portal === 'doctor' && !!r.employer_name && (
                <Line>
                  {txt(r.employer_name)} — {txt(r.governorate)}
                </Line>
              )}
              {portal === 'doctor' && r.status === 'pending' && (
                <>
                  <Action
                    label="قبول الزيارة"
                    disabled={busy || !a}
                    onPress={() =>
                      action(() => api.visitDecision(num(r.id), 'approved', a), 'visits')
                    }
                  />
                  <Action
                    label="رفض الزيارة"
                    disabled={busy}
                    onPress={() => action(() => api.visitDecision(num(r.id), 'rejected'), 'visits')}
                  />
                </>
              )}
            </Card>
          ))}
        </>
      )}
    </>
  );
}
