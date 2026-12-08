import { txt, num } from '@hader/mobile-shared/care';
import {
  PatientAction as Action,
  PatientPanel as Card,
  PatientLine as Line,
  PatientField as Field,
} from '@hader/mobile-shared/design';
import type { useProDashboard } from '../hooks/useProDashboard';

type SectionProps = Pick<
  ReturnType<typeof useProDashboard>,
  'mode' | 'a' | 'setA' | 'b' | 'setB' | 'rows' | 'busy' | 'action' | 'api'
> & { portal: string };

export function RepresentativeSlots({
  mode,
  a,
  setA,
  b,
  setB,
  rows,
  busy,
  action,
  api,
  portal,
}: SectionProps) {
  return (
    <>
      {mode === 'slots' && (
        <>
          {portal === 'doctor' && (
            <>
              <Field label="بداية الاستقبال HH:mm" value={a} onChange={setA} disabled={busy} />
              <Field label="نهاية الاستقبال HH:mm" value={b} onChange={setB} disabled={busy} />
              <Action
                label="إضافة فترة (سعة زيارة واحدة)"
                disabled={busy || !a || !b}
                onPress={() => action(() => api.createSlot(a, b, 1), 'slots')}
              />
            </>
          )}
          {rows.map((r) => (
            <Card key={txt(r.id)}>
              <Line>
                {txt(r.doctor_name)} — {txt(r.starts)} - {txt(r.ends)}
              </Line>
              {portal === 'representative' && (
                <Action
                  label="طلب زيارة"
                  disabled={busy}
                  onPress={() => action(() => api.visit(num(r.id)), 'slots')}
                />
              )}
            </Card>
          ))}
        </>
      )}
    </>
  );
}
