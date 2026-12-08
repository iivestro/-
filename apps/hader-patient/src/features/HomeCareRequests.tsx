import { MedicalViewer } from '@hader/mobile-shared/medical-viewer';
import { View, Alert, Keyboard } from 'react-native';
import { txt, num } from '@hader/mobile-shared/care';
import {
  PatientAction as Action,
  PatientPanel as Card,
  PatientLine as Line,
  PatientField as Field,
  PatientStatus,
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
  | 'other'
  | 'busy'
  | 'a'
  | 'setA'
  | 'b'
  | 'setB'
  | 'provider'
  | 'setProvider'
  | 'run'
  | 'load'
  | 'attach'
  | 'setMessage'
  | 'cancelReasons'
  | 'setCancelReasons'
  | 'files'
  | 'setFiles'
>;

export function HomeCareRequests({
  mode,
  api,
  clinical,
  demo,
  rows,
  other,
  busy,
  a,
  setA,
  b,
  setB,
  provider,
  setProvider,
  run,
  load,
  attach,
  setMessage,
  cancelReasons,
  setCancelReasons,
  files,
  setFiles,
}: SectionProps) {
  return (
    <>
      {(mode === 'nursing' || mode === 'lab') && (
        <>
          <SectionHeading title="مقدمو الخدمة" subtitle="اختر مقدم الخدمة المناسب" />
          {rows.map((r) => (
            <Card key={txt(r.account_id)}>
              <ProfileRow
                icon={mode === 'lab' ? 'lab' : 'home'}
                title={txt(r.account__full_name)}
                subtitle={
                  (
                    { lab: 'مختبر', nurse_male: 'ممرض', nurse_female: 'ممرضة' } as Record<
                      string,
                      string
                    >
                  )[txt(r.kind)] ?? txt(r.kind)
                }
              />
              <Action
                label={provider === txt(r.account_id) ? 'تم الاختيار' : 'اختيار مقدم الخدمة'}
                secondary={provider !== txt(r.account_id)}
                disabled={busy}
                onPress={() => {
                  setProvider(txt(r.account_id));
                  setA('');
                  setB('');
                }}
              />
            </Card>
          ))}
          {!busy && rows.length === 0 && (
            <EmptyState text="لا يوجد مقدم خدمة متاح في القائمة الحالية." />
          )}
          {provider !== '' && (
            <Card>
              <SectionHeading title="تفاصيل الطلب" />
              <Line>{txt(rows.find((r) => r.account_id === provider)?.account__full_name)}</Line>
              <Field
                label="وصف الخدمة المطلوبة"
                value={a}
                onChange={setA}
                maxLength={4000}
                multiline
                disabled={busy}
              />
              <Field label="عنوان الزيارة" value={b} onChange={setB} disabled={busy} />
              <Action
                label="إرسال الطلب"
                disabled={busy || !a.trim() || !b.trim()}
                onPress={() =>
                  void run(async () => {
                    await api.requestHome(provider, a, b);
                    await load(mode);
                    setMessage(demo ? 'أضيف طلب وهمي' : 'تم إرسال الطلب');
                  })
                }
              />
            </Card>
          )}
          <SectionHeading title="طلباتي المنزلية" />
          {other.map((r) => (
            <Card key={txt(r.id)}>
              <ProfileRow title={txt(r.provider_name)} icon={mode === 'lab' ? 'lab' : 'home'} />
              <PatientStatus status={txt(r.status)} />
              <Line>
                {txt(r.arrival)} {txt(r.result)}
              </Line>
              {!!r.cancellation_reason && <Line>سبب الإلغاء: {txt(r.cancellation_reason)}</Line>}
              {typeof r.patients_ahead === 'number' && (
                <Line>
                  دورك رقم {r.patients_ahead + 1} — قبلك {r.patients_ahead} مراجع.
                </Line>
              )}
              {r.provider_kind === 'lab' && (
                <>
                  <Action
                    label="عرض قائمة الملفات"
                    disabled={busy}
                    onPress={() =>
                      void run(async () => {
                        const visit = num(r.id);
                        setFiles({ visit, rows: await api.homeFiles(visit) });
                      })
                    }
                  />
                  {['pending', 'quoted', 'confirmed'].includes(txt(r.status)) && (
                    <Action
                      label={demo ? 'إضافة مرفق نموذجي' : 'إرفاق وصفة أو طلب تحليل'}
                      disabled={busy}
                      onPress={() =>
                        void run(async () => {
                          if (
                            await attach('document', 'file', {}, (f) =>
                              api.uploadHome(num(r.id), f),
                            )
                          )
                            setMessage('تم رفع الملف');
                        })
                      }
                    />
                  )}
                </>
              )}
              {r.status === 'quoted' && (
                <Action
                  label={'قبول العرض — ' + txt(r.quoted_price)}
                  disabled={busy}
                  onPress={() =>
                    void run(async () => {
                      await api.homeDecision(num(r.id), 'confirmed');
                      await load(mode);
                    })
                  }
                />
              )}
              {['pending', 'quoted', 'confirmed', 'accepted'].includes(txt(r.status)) && (
                <>
                  <Field
                    label="سبب إلغاء الطلب"
                    value={cancelReasons[txt(r.id)] ?? ''}
                    onChange={(value) =>
                      setCancelReasons((previous) => ({ ...previous, [txt(r.id)]: value }))
                    }
                    maxLength={1000}
                    multiline
                    disabled={busy}
                  />
                  <Action
                    label="إلغاء الحجز"
                    secondary
                    disabled={busy || !cancelReasons[txt(r.id)]?.trim()}
                    onPress={() => {
                      Keyboard.dismiss();
                      Alert.alert('إلغاء الحجز', 'هل تريد إلغاء هذا الطلب؟', [
                        { text: 'رجوع', style: 'cancel' },
                        {
                          text: 'إلغاء الحجز',
                          style: 'destructive',
                          onPress: () =>
                            void run(async () => {
                              await api.homeDecision(
                                num(r.id),
                                'cancelled',
                                cancelReasons[txt(r.id)]?.trim(),
                              );
                              await load(mode);
                              setMessage('تم إلغاء الحجز');
                            }),
                        },
                      ]);
                    }}
                  />
                </>
              )}
            </Card>
          ))}
          {files && files.rows.length > 0 && (
            <Card>
              <SectionHeading title="مرفقات الطلب المحدد" />
              {files.rows.map((f) => (
                <View key={files.visit + ':' + txt(f.id)}>
                  <ProfileRow
                    title={txt(f.name)}
                    subtitle={txt(f.kind) === 'result' ? 'نتيجة' : 'مرفق'}
                    icon="history"
                  />
                  {clinical && !!f.mime && (
                    <MedicalViewer
                      mime={txt(f.mime)}
                      load={() => clinical.homeFile(files.visit, txt(f.id), txt(f.mime))}
                      disabled={busy}
                      assertSession={clinical.assertSession}
                    />
                  )}
                </View>
              ))}
            </Card>
          )}
        </>
      )}
    </>
  );
}
