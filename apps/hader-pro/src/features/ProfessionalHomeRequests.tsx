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
  | 'mode'
  | 'a'
  | 'setA'
  | 'b'
  | 'setB'
  | 'quote'
  | 'setQuote'
  | 'rows'
  | 'busy'
  | 'clinical'
  | 'run'
  | 'setAttachments'
  | 'action'
  | 'api'
  | 'quotePrice'
  | 'validQuote'
  | 'attach'
  | 'setMessage'
> & { demo: boolean };

export function ProfessionalHomeRequests({
  mode,
  a,
  setA,
  b,
  setB,
  quote,
  setQuote,
  rows,
  busy,
  clinical,
  run,
  setAttachments,
  action,
  api,
  quotePrice,
  validQuote,
  attach,
  setMessage,
  demo,
}: SectionProps) {
  return (
    <>
      {mode === 'home' && (
        <>
          <Field label="وقت الوصول ISO مع +03:00" value={a} onChange={setA} disabled={busy} />
          {rows.some((r) => r.status === 'pending') && (
            <Field
              label="سعر العرض بالدينار"
              value={quote}
              onChange={setQuote}
              maxLength={10}
              disabled={busy}
            />
          )}
          <Field
            label="النتيجة النصية للمختبر"
            value={b}
            onChange={setB}
            multiline
            maxLength={8000}
            disabled={busy}
          />
          {rows.map((r) => (
            <Card key={txt(r.id)}>
              <ProfileRow title={txt(r.patient_name)} icon="home" />
              <PatientStatus status={txt(r.status)} />
              <Line>{txt(r.description)}</Line>
              <Line>
                {txt(r.address)} — {txt(r.contact_phone)}
              </Line>
              {typeof r.quoted_price === 'number' && <Line>السعر {r.quoted_price} د.ع</Line>}
              {clinical && r.provider_kind === 'lab' && (
                <Action
                  label="مرفقات الطلب"
                  disabled={busy}
                  secondary
                  onPress={() =>
                    void run(async () => {
                      const visit = num(r.id);
                      setAttachments({
                        key: 'visit:' + visit,
                        rows: await clinical.homeFiles(visit),
                        load: (row) => clinical.homeFile(visit, txt(row.id), txt(row.mime)),
                      });
                    })
                  }
                />
              )}
              {r.status === 'pending' && (
                <>
                  <Action
                    label="إرسال عرض السعر"
                    disabled={busy || !validQuote}
                    onPress={() => {
                      if (quotePrice !== null && validQuote)
                        action(
                          () =>
                            api.progress(num(r.id), {
                              status: 'quoted',
                              arrival: a.trim(),
                              quoted_price: quotePrice,
                            }),
                          'home',
                        );
                    }}
                  />
                  <Action
                    label="قبول الطلب"
                    disabled={busy || !a}
                    onPress={() =>
                      action(
                        () => api.progress(num(r.id), { status: 'accepted', arrival: a }),
                        'home',
                      )
                    }
                  />
                  <Action
                    label="رفض الطلب"
                    disabled={busy}
                    onPress={() =>
                      action(() => api.progress(num(r.id), { status: 'rejected' }), 'home')
                    }
                  />
                </>
              )}
              {r.status === 'confirmed' && (
                <Action
                  label="في الطريق"
                  disabled={busy}
                  onPress={() =>
                    action(() => api.progress(num(r.id), { status: 'en_route' }), 'home')
                  }
                />
              )}
              {r.status === 'en_route' && (
                <Action
                  label="تم الوصول"
                  disabled={busy}
                  onPress={() =>
                    action(() => api.progress(num(r.id), { status: 'arrived' }), 'home')
                  }
                />
              )}
              {(r.status === 'accepted' || r.status === 'arrived') && (
                <Action
                  label="إكمال الخدمة"
                  disabled={busy}
                  onPress={() =>
                    action(
                      () =>
                        api.progress(num(r.id), {
                          status: 'completed',
                          ...(b ? { result: b } : {}),
                        }),
                      'home',
                    )
                  }
                />
              )}
              {r.status === 'completed' && r.provider_kind === 'lab' && (
                <>
                  <Action
                    label={demo ? 'إضافة نتيجة نموذجية' : 'رفع ملف النتيجة'}
                    disabled={busy}
                    onPress={() =>
                      void run(async () => {
                        if (
                          await attach('document', 'file', {}, (f) => api.uploadHome(num(r.id), f))
                        )
                          setMessage('تم رفع الملف، انشر النتيجة عند اكتمالها');
                      })
                    }
                  />
                  <Action
                    label="نشر النتيجة"
                    disabled={busy}
                    onPress={() =>
                      action(
                        () =>
                          api.progress(num(r.id), {
                            status: 'results_ready',
                            ...(b ? { result: b } : {}),
                          }),
                        'home',
                      )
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
