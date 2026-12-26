import {useEffect, useRef, useState} from 'react';
import {TimeChoice} from './features/TimeChoice';
import {Switch, View} from 'react-native';
import {
  EmptyState, PatientAction, PatientField, PatientLine, PatientPanel, SectionHeading, ServiceCard,
} from '@hader/mobile-shared/design';
import type {careApi, ClinicShift} from '@hader/mobile-shared/care';

type Api = Pick<ReturnType<typeof careApi>, 'managedClinics' | 'clinicSchedule' | 'saveClinicSchedule'>;
type Clinic = {id: string; name: string};
type DraftShift = Omit<ClinicShift, 'daily_limit'> & {key: number; limit: string};

const days = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const clockTime = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?$/;

export function ClinicHours({api,readOnly=false}: {api: Api;readOnly?:boolean}) {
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
    setClinics(previous => cursor ? [...previous, ...page.items.filter(item => !previous.some(row => row.id === item.id))]
      : page.items);
    setNext(page.nextCursor);
  }

  useEffect(() => {void run(() => load());}, []);

  function open(clinic: Clinic) {
    void run(async () => {
      const schedule = await api.clinicSchedule(clinic.id);
      setLimit(String(schedule.daily_limit));
      setShifts(schedule.shifts.map(({daily_limit, ...shift}) => ({
        ...shift, limit: daily_limit === null ? '' : String(daily_limit), key: sequence.current++,
      })));
      setSelected(clinic);
    });
  }

  function edit(key: number, fields: Partial<DraftShift>) {
    setShifts(previous => previous.map(shift => shift.key === key ? {...shift, ...fields} : shift));
  }

  function save() {
    if (!selected || readOnly) return;
    const daily = Number(limit);
    if (!/^\d+$/.test(limit) || !Number.isSafeInteger(daily) || daily < 1 || daily > 1000 ||
        shifts.some(s => !clockTime.test(s.starts) || !clockTime.test(s.ends) || s.starts.slice(0,5)>=s.ends.slice(0,5) ||
          (s.limit !== '' && (!/^\d+$/.test(s.limit) || !Number.isSafeInteger(Number(s.limit)) || Number(s.limit) < 1)))) {
      setBanner('اختر بداية ونهاية صحيحتين لكل فترة وأدخل السعة اليومية.');
      return;
    }
    void run(async () => {
      await api.saveClinicSchedule(selected.id, {daily_limit: daily, shifts: shifts.map(({key, limit: cap, ...shift}) =>
        ({...shift, daily_limit: cap === '' ? null : Number(cap)}))});
      setBanner('تم حفظ الدوام.');
    });
  }

  return <>
    <SectionHeading title="الدوام الأسبوعي" subtitle={selected?.name || 'اختر العيادة'}/>
    {!!banner && <PatientLine>{banner}</PatientLine>}
    {!selected ? <>
      {!busy && !clinics.length && <EmptyState text="لا توجد عيادات مدارة لهذا الحساب."/>}
      {clinics.map(clinic => <ServiceCard key={clinic.id} title={clinic.name || 'العيادة'}
        description="إدارة الساعات وسعة الحجوزات" icon="clock" disabled={busy} onPress={() => open(clinic)}/>)}
      {next && <PatientAction secondary label="تحميل المزيد" disabled={busy} onPress={() => void run(() => load(next))}/>}
      <PatientAction secondary label="تحديث العيادات" disabled={busy} onPress={() => void run(() => load())}/>
    </> : <>
      <PatientAction secondary label="العودة إلى العيادات" disabled={busy} onPress={() => {setSelected(null);setBanner('');}}/>
      <PatientPanel>
        <PatientField label="السعة اليومية الافتراضية" value={limit} onChange={setLimit} maxLength={4} disabled={busy||readOnly}/>
      </PatientPanel>
      {days.map((day, weekday) => <PatientPanel key={day}>
        <SectionHeading title={day} subtitle={shifts.some(shift=>shift.weekday===weekday&&shift.is_available)?'يوم عمل':'مغلق / عطلة'}/>
        {!readOnly&&shifts.some(shift=>shift.weekday===weekday)&&<PatientAction secondary label={shifts.some(shift=>shift.weekday===weekday&&shift.is_available)?'تعطيل اليوم بالكامل':'إعادة فتح اليوم'} disabled={busy} onPress={()=>setShifts(previous=>{const enabled=previous.some(row=>row.weekday===weekday&&row.is_available);return previous.map(row=>row.weekday===weekday?{...row,is_available:!enabled}:row)})}/>}
        {shifts.filter(shift => shift.weekday === weekday).map(shift => <View key={shift.key} style={{gap: 8}}>
          <TimeChoice label="بداية الدوام" value={shift.starts} onChange={starts => edit(shift.key, {starts})} disabled={busy||readOnly}/>
          <TimeChoice label="نهاية الدوام" value={shift.ends} onChange={ends => edit(shift.key, {ends})} disabled={busy||readOnly}/>
          <PatientField label="سعة هذه الفترة (اختياري)" value={shift.limit} onChange={cap => edit(shift.key, {limit: cap})} disabled={busy||readOnly}/>
          <PatientLine>متاحة للحجز</PatientLine>
          <Switch accessibilityLabel="متاحة للحجز" value={shift.is_available}
            disabled={busy||readOnly} onValueChange={is_available => edit(shift.key, {is_available})}/>
          {!readOnly&&<PatientAction secondary label="حذف الفترة" disabled={busy}
            onPress={() => setShifts(previous => previous.filter(row => row.key !== shift.key))}/>}
        </View>)}
        {!readOnly&&<PatientAction secondary label="إضافة فترة" disabled={busy || shifts.length >= 70} onPress={() => {
          const key = sequence.current++;
          setShifts(previous => [...previous, {key, weekday, starts: '', ends: '', limit: '', is_available: true}]);
        }}/>}
      </PatientPanel>)}
      {!readOnly&&<PatientAction label="حفظ الدوام" disabled={busy} onPress={save}/>}
    </>}
  </>;
}
