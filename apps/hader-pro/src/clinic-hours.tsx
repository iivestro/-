import { useEffect, useRef, useState } from 'react';
import { Switch, View } from 'react-native';
import {
  EmptyState,
  PatientAction,
  PatientField,
  PatientLine,
  PatientPanel,
  SectionHeading,
  ServiceCard,
} from '@hader/mobile-shared/design';
import type { careApi, ClinicShift } from '@hader/mobile-shared/care';

type Api = Pick<
  ReturnType<typeof careApi>,
  'managedClinics' | 'clinicSchedule' | 'saveClinicSchedule'
>;
type Clinic = { id: string; name: string };
type DraftShift = Omit<ClinicShift, 'daily_limit'> & { key: number; limit: string };

const days = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const clockTime = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?$/;

export function ClinicHours({ api }: { api: Api }) {
  const [clinics, setClinics] = useState<Clinic[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [selected, setSelected] = useState<Clinic | null>(null);
  const [limit, setLimit] = useState('');
  const [shifts, setShifts] = useState<DraftShift[]>([]);
  const [banner, setBanner] = useState('');
  const [busy, setBusy] = useState(false);
  const sequence = useRef(0);
  const lock = useRef(false);

  async function run(task: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setBanner('');
    try {
      await task();
    } catch {
      setBanner('تعذّر تحميل الدوام أو حفظه. تحقّق من الجلسة ومن عدم تداخل الفترات.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  async function load(cursor?: string) {
    const page = await api.managedClinics(cursor);
    setClinics((previous) =>
      cursor
        ? [...previous, ...page.items.filter((item) => !previous.some((row) => row.id === item.id))]
        : page.items,
    );
    setNext(page.nextCursor);
  }

  useEffect(() => {
    void run(() => load());
  }, []);

  function open(clinic: Clinic) {
    void run(async () => {
      const schedule = await api.clinicSchedule(clinic.id);
      setLimit(String(schedule.daily_limit));
      setShifts(
        schedule.shifts.map(({ daily_limit, ...shift }) => ({
          ...shift,
          limit: daily_limit === null ? '' : String(daily_limit),
          key: sequence.current++,
        })),
      );
      setSelected(clinic);
    });
  }

  function edit(key: number, fields: Partial<DraftShift>) {
    setShifts((previous) =>
      previous.map((shift) => (shift.key === key ? { ...shift, ...fields } : shift)),
    );
  }

  function save() {
    if (!selected) return;
    const daily = Number(limit);
    if (
      !/^\d+$/.test(limit) ||
      !Number.isSafeInteger(daily) ||
      daily < 1 ||
      daily > 1000 ||
      shifts.some(
        (s) =>
          !clockTime.test(s.starts) ||
          !clockTime.test(s.ends) ||
          (s.limit !== '' &&
            (!/^\d+$/.test(s.limit) ||
              !Number.isSafeInteger(Number(s.limit)) ||
              Number(s.limit) < 1)),
      )
    ) {
      setBanner('أدخل السعة اليومية وأوقات الفترات بصيغة HH:mm.');
      return;
    }
    void run(async () => {
      await api.saveClinicSchedule(selected.id, {
        daily_limit: daily,
        shifts: shifts.map(({ key, limit: cap, ...shift }) => ({
          ...shift,
          daily_limit: cap === '' ? null : Number(cap),
        })),
      });
      setBanner('تم حفظ الدوام.');
    });
  }

  return (
    <>
      <SectionHeading title="الدوام وسعة الحجوزات" subtitle={selected?.name || 'اختر العيادة'} />
      {!!banner && <PatientLine>{banner}</PatientLine>}
      {!selected ? (
        <>
          {!busy && !clinics.length && <EmptyState text="لا توجد عيادات مدارة لهذا الحساب." />}
          {clinics.map((clinic) => (
            <ServiceCard
              key={clinic.id}
              title={clinic.name || 'العيادة'}
              description="إدارة الساعات وسعة الحجوزات"
              icon="clock"
              disabled={busy}
              onPress={() => open(clinic)}
            />
          ))}
          {next && (
            <PatientAction
              secondary
              label="تحميل المزيد"
              disabled={busy}
              onPress={() => void run(() => load(next))}
            />
          )}
          <PatientAction
            secondary
            label="تحديث العيادات"
            disabled={busy}
            onPress={() => void run(() => load())}
          />
        </>
      ) : (
        <>
          <PatientAction
            secondary
            label="العودة إلى العيادات"
            disabled={busy}
            onPress={() => {
              setSelected(null);
              setBanner('');
            }}
          />
          <PatientPanel>
            <PatientField
              label="السعة اليومية الافتراضية"
              value={limit}
              onChange={setLimit}
              maxLength={4}
              disabled={busy}
            />
          </PatientPanel>
          {days.map((day, weekday) => (
            <PatientPanel key={day}>
              <SectionHeading title={day} />
              {shifts
                .filter((shift) => shift.weekday === weekday)
                .map((shift) => (
                  <View key={shift.key} style={{ gap: 8 }}>
                    <PatientField
                      label="البداية HH:mm"
                      value={shift.starts}
                      onChange={(starts) => edit(shift.key, { starts })}
                      disabled={busy}
                    />
                    <PatientField
                      label="النهاية HH:mm"
                      value={shift.ends}
                      onChange={(ends) => edit(shift.key, { ends })}
                      disabled={busy}
                    />
                    <PatientField
                      label="سعة هذه الفترة (اختياري)"
                      value={shift.limit}
                      onChange={(cap) => edit(shift.key, { limit: cap })}
                      disabled={busy}
                    />
                    <PatientLine>متاحة للحجز</PatientLine>
                    <Switch
                      accessibilityLabel="متاحة للحجز"
                      value={shift.is_available}
                      disabled={busy}
                      onValueChange={(is_available) => edit(shift.key, { is_available })}
                    />
                    <PatientAction
                      secondary
                      label="حذف الفترة"
                      disabled={busy}
                      onPress={() =>
                        setShifts((previous) => previous.filter((row) => row.key !== shift.key))
                      }
                    />
                  </View>
                ))}
              <PatientAction
                secondary
                label="إضافة فترة"
                disabled={busy || shifts.length >= 70}
                onPress={() => {
                  const key = sequence.current++;
                  setShifts((previous) => [
                    ...previous,
                    { key, weekday, starts: '', ends: '', limit: '', is_available: true },
                  ]);
                }}
              />
            </PatientPanel>
          ))}
          <PatientAction label="حفظ الدوام" disabled={busy} onPress={save} />
        </>
      )}
    </>
  );
}
