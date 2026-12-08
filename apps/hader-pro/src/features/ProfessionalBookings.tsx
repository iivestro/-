import { txt } from '@hader/mobile-shared/care';
import {
  PatientAction as Action,
  PatientPanel as Card,
  PatientField as Field,
  PatientStatus,
  ProfileRow,
} from '@hader/mobile-shared/design';
import type { Props } from './dashboard-config';
import type { useProDashboard } from '../hooks/useProDashboard';

type SectionProps = Pick<
  ReturnType<typeof useProDashboard>,
  | 'mode'
  | 'a'
  | 'setA'
  | 'b'
  | 'setB'
  | 'rows'
  | 'busy'
  | 'clinical'
  | 'run'
  | 'setAttachments'
  | 'action'
  | 'api'
  | 'kind'
> & { account: Props['account'] };

export function ProfessionalBookings({
  mode,
  a,
  setA,
  b,
  setB,
  rows,
  busy,
  clinical,
  run,
  setAttachments,
  action,
  api,
  kind,
  account,
}: SectionProps) {
  return (
    <>
      {mode === 'bookings' && (
        <>
          <Field label="موعد الحجز بصيغة ISO مع +03:00" value={a} onChange={setA} disabled={busy} />
          <Field label="سبب الرفض" value={b} onChange={setB} disabled={busy} />
          {rows.map((r) => (
            <Card key={txt(r.id)}>
              <ProfileRow
                title={txt(r.patient_name)}
                subtitle={txt(r.requested_date)}
                icon="bookings"
              />
              <PatientStatus status={txt(r.status)} />
              {clinical &&
                ['doctor', 'center_doctor'].includes(account.role ?? '') &&
                !!r.patient_id &&
                ['pending', 'confirmed', 'completed'].includes(txt(r.status)) && (
                  <Action
                    label="تقارير المراجع"
                    disabled={busy}
                    secondary
                    onPress={() =>
                      void run(async () => {
                        const patient = txt(r.patient_id);
                        setAttachments({
                          key: 'chart:' + patient,
                          rows: (await clinical.clinicalFiles(patient)).items,
                          load: (row) =>
                            clinical.clinicalFile(patient, txt(row.id), txt(row.mime_type)),
                        });
                      })
                    }
                  />
                )}
              {r.status === 'pending' && (
                <>
                  <Action
                    label="تأكيد الموعد"
                    disabled={busy || !a.trim()}
                    onPress={() =>
                      action(() => api.decision(txt(r.id), kind, 'confirm', a), 'bookings')
                    }
                  />
                  <Action
                    label="رفض"
                    disabled={busy || !b.trim()}
                    onPress={() =>
                      action(() => api.decision(txt(r.id), kind, 'reject', b), 'bookings')
                    }
                  />
                </>
              )}
              {r.status === 'confirmed' && (
                <>
                  <Action
                    label="تعديل الموعد"
                    disabled={busy || !a.trim()}
                    onPress={() =>
                      action(
                        () => api.decision(txt(r.id), kind, 'reschedule', a.trim()),
                        'bookings',
                      )
                    }
                  />
                  <Action
                    label="إدخال إلى الدور"
                    disabled={busy}
                    onPress={() => action(() => api.checkin(txt(r.id)), 'bookings')}
                  />
                  <Action
                    label="إكمال الموعد"
                    disabled={busy}
                    onPress={() =>
                      action(() => api.decision(txt(r.id), kind, 'complete'), 'bookings')
                    }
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
