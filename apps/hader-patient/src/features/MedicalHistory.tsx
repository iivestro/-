import { MedicalViewer } from '@hader/mobile-shared/medical-viewer';
import { Keyboard } from 'react-native';
import { txt } from '@hader/mobile-shared/care';
import {
  PatientAction as Action,
  PatientPanel as Card,
  PatientLine as Line,
  PatientField as Field,
  ProfileRow,
  EmptyState,
  SectionHeading,
} from '@hader/mobile-shared/design';
import type { usePatientCare } from '../hooks/usePatientCare';

type SectionProps = Pick<
  ReturnType<typeof usePatientCare>,
  | 'mode'
  | 'api'
  | 'clinical'
  | 'demo'
  | 'rows'
  | 'setRows'
  | 'busy'
  | 'a'
  | 'setA'
  | 'b'
  | 'setB'
  | 'title'
  | 'setTitle'
  | 'run'
  | 'attach'
  | 'setMessage'
>;

export function MedicalHistory({
  mode,
  api,
  clinical,
  demo,
  rows,
  setRows,
  busy,
  a,
  setA,
  b,
  setB,
  title,
  setTitle,
  run,
  attach,
  setMessage,
}: SectionProps) {
  return (
    <>
      {mode === 'history' && (
        <>
          <Card>
            <SectionHeading title="المعلومات الصحية" />
            <Line>حدّث بياناتك الصحية عند الحاجة.</Line>
            <Field
              label="الأمراض المزمنة"
              value={a}
              onChange={setA}
              multiline
              maxLength={8000}
              disabled={busy}
            />
            <Field
              label="الحالة الصحية الحالية"
              value={b}
              onChange={setB}
              multiline
              maxLength={8000}
              disabled={busy}
            />
            <Action
              label="حفظ معلومات السجل الطبي"
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  await api.saveHistory(a, b);
                  setMessage('تم الحفظ');
                })
              }
            />
          </Card>
          <SectionHeading title="التقارير والتحاليل" />
          {rows.map((r) => (
            <Card key={txt(r.id)}>
              <ProfileRow icon="history" title={txt(r.title)} subtitle={txt(r.created_at)} />
              {clinical && !!r.mime_type && (
                <MedicalViewer
                  mime={txt(r.mime_type)}
                  load={() => clinical.recordFile(txt(r.id), txt(r.mime_type))}
                  disabled={busy}
                  assertSession={clinical.assertSession}
                />
              )}
            </Card>
          ))}
          {!busy && rows.length === 0 && <EmptyState text="لا توجد تقارير محفوظة بعد." />}
          <Card>
            <SectionHeading title="إضافة تقرير" />
            <Field
              label="اسم التقرير"
              value={title}
              onChange={setTitle}
              maxLength={180}
              disabled={busy}
            />
            <Line>
              ارفع صورة JPG أو PNG أو ملف PDF (حتى 10 ميغابايت). يُسجّل تاريخ الرفع تلقائياً.
            </Line>
            <Action
              label={demo ? 'إضافة تقرير نموذجي' : 'اختيار ورفع صورة أو تقرير PDF'}
              disabled={busy || !title.trim()}
              onPress={() => {
                Keyboard.dismiss();
                void run(async () => {
                  if (await attach('document', 'file', { title: title.trim() }, api.uploadRecord)) {
                    const p = await api.records();
                    setRows(p.items);
                    setTitle('');
                    setMessage(demo ? 'تمت إضافة تقرير نموذجي' : 'تم رفع التقرير');
                  }
                });
              }}
            />
          </Card>
        </>
      )}
    </>
  );
}
