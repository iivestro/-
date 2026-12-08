import { View } from 'react-native';
import { MedicalViewer } from '@hader/mobile-shared/medical-viewer';
import { txt } from '@hader/mobile-shared/care';
import {
  PatientAction as Action,
  PatientPanel as Card,
  ProfileRow,
  SectionHeading,
  EmptyState,
} from '@hader/mobile-shared/design';
import type { useProDashboard } from '../hooks/useProDashboard';

type SectionProps = Pick<
  ReturnType<typeof useProDashboard>,
  'clinical' | 'attachments' | 'busy' | 'setAttachments'
>;

export function ProfessionalAttachments({
  clinical,
  attachments,
  busy,
  setAttachments,
}: SectionProps) {
  return (
    <>
      {clinical && attachments && (
        <Card key={attachments.key}>
          <SectionHeading title="المرفقات الطبية" />
          {attachments.rows.length === 0 && <EmptyState text="لا توجد مرفقات متاحة." />}
          {attachments.rows.map((row) => (
            <View key={txt(row.id)}>
              <ProfileRow
                title={txt(row.title) || txt(row.name)}
                subtitle={txt(row.file_name)}
                icon="history"
              />
              {(!!row.mime_type || !!row.mime) && (
                <MedicalViewer
                  mime={txt(row.mime_type ?? row.mime)}
                  load={() => attachments.load(row)}
                  disabled={busy}
                  assertSession={clinical.assertSession}
                />
              )}
            </View>
          ))}
          <Action
            label="إغلاق المرفقات"
            secondary
            disabled={busy}
            onPress={() => setAttachments(null)}
          />
        </Card>
      )}
    </>
  );
}
