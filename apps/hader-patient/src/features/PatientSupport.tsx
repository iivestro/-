import { txt } from '@hader/mobile-shared/care';
import {
  PatientAction as Action,
  PatientPanel as Card,
  PatientLine as Line,
  PatientField as Field,
  SectionHeading,
} from '@hader/mobile-shared/design';
import type { usePatientCare } from '../hooks/usePatientCare';

type SectionProps = Pick<
  ReturnType<typeof usePatientCare>,
  | 'mode'
  | 'api'
  | 'demo'
  | 'rows'
  | 'busy'
  | 'a'
  | 'setA'
  | 'b'
  | 'setB'
  | 'run'
  | 'load'
  | 'setMessage'
>;

export function PatientSupport({
  mode,
  api,
  demo,
  rows,
  busy,
  a,
  setA,
  b,
  setB,
  run,
  load,
  setMessage,
}: SectionProps) {
  return (
    <>
      {mode === 'support' && (
        <>
          <Card>
            <SectionHeading title="تواصل معنا" />
            <Line>
              {demo
                ? 'هذه معاينة محلية، لا ترسل أي طلبات حقيقية.'
                : 'هذه نسخة اختبار. لا تستخدم معلومات طبية حقيقية. طلب حذف الحساب يرسل إلى الدعم للمراجعة، ولا يحذف الحساب تلقائياً.'}
            </Line>
            <Field label="الموضوع" value={a} onChange={setA} maxLength={120} disabled={busy} />
            <Field
              label="الرسالة"
              value={b}
              onChange={setB}
              multiline
              maxLength={2000}
              disabled={busy}
            />
            <Action
              label="إرسال إلى الدعم"
              disabled={busy || !a.trim() || !b.trim()}
              onPress={() =>
                void run(async () => {
                  await api.ticket(a, b);
                  await load('support');
                  setMessage('تم إرسال الطلب');
                })
              }
            />
            <Action
              label="طلب حذف الحساب"
              disabled={busy}
              onPress={() => {
                setA('طلب حذف الحساب');
                setB('أطلب مراجعة حذف حسابي والبيانات المرتبطة به.');
              }}
            />
          </Card>
          <SectionHeading title="طلباتي" />
          {rows.map((r) => (
            <Card key={txt(r.id)}>
              <Line>{txt(r.subject)}</Line>
              <Line>{txt(r.reply) || 'بانتظار الرد'}</Line>
            </Card>
          ))}
        </>
      )}
    </>
  );
}
