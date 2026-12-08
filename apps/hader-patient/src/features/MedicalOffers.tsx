import { txt } from '@hader/mobile-shared/care';
import {
  PatientPanel as Card,
  ProfileRow,
  EmptyState,
  SectionHeading,
} from '@hader/mobile-shared/design';
import type { usePatientCare } from '../hooks/usePatientCare';

type SectionProps = Pick<ReturnType<typeof usePatientCare>, 'mode' | 'rows' | 'other' | 'busy'>;

export function MedicalOffers({ mode, rows, other, busy }: SectionProps) {
  return (
    <>
      {new Map([
        ['offers', (
          <>
            <SectionHeading title="عروض الأطباء" />
            {rows.map((r) => (
              <Card key={txt(r.id)}>
                <ProfileRow icon="offers" title="عرض طبي" subtitle={txt(r.body)} />
              </Card>
            ))}
            {new Map([[false, new Map([[0, <EmptyState text="لا توجد عروض أطباء حالياً." />]]).get(rows.length)]]).get(Boolean(busy))}
            <SectionHeading title="عروض المراكز الطبية" />
            {other.map((r) => (
              <Card key={txt(r.id)}>
                <ProfileRow icon="offers" title="عرض مركز طبي" subtitle={txt(r.body)} />
              </Card>
            ))}
            {new Map([[false, new Map([[0, <EmptyState text="لا توجد عروض مراكز حالياً." />]]).get(other.length)]]).get(Boolean(busy))}
          </>
        )],
      ]).get(mode)}
    </>
  );
}
