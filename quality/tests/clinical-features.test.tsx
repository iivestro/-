import { afterEach, expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import * as Location from 'expo-location';
import {nativeVisitMaps} from './native-shim';
import {openVisitMap} from '../../apps/hader-pro/src/features/visit-maps';
import {careApi} from '../../apps/mobile-shared/src/api/care';
import { PatientBookingDialog } from '../../apps/hader-patient/src/features/PatientBookingDialog';
import { PatientSupport } from '../../apps/hader-patient/src/features/PatientSupport';
import { MedicalOffers } from '../../apps/hader-patient/src/features/MedicalOffers';
import { MedicalHistory } from '../../apps/hader-patient/src/features/MedicalHistory';
import { HomeCareRequests } from '../../apps/hader-patient/src/features/HomeCareRequests';
import { ProfessionalBookings } from '../../apps/hader-pro/src/features/ProfessionalBookings';
import { ProfessionalHomeRequests } from '../../apps/hader-pro/src/features/ProfessionalHomeRequests';
import { RepresentativeSlots } from '../../apps/hader-pro/src/features/RepresentativeSlots';
import { RepresentativeVisits } from '../../apps/hader-pro/src/features/RepresentativeVisits';
import { ProfessionalSupport } from '../../apps/hader-pro/src/features/ProfessionalSupport';
import { PatientAction, ServiceCard, EmptyState, PatientStatus } from '../../apps/mobile-shared/src/design';
import { createPatientDemo, demoForm } from '../../apps/tests/fixtures/patient-demo';
import { createProDemo } from '../../apps/tests/fixtures/pro-demo';
import { accountId, origin } from './api-fixtures';
jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted: true })),
  hasServicesEnabledAsync: jest.fn(async () => true),
  getCurrentPositionAsync: jest.fn(async () => ({ coords: { latitude: 32.1, longitude: 44.2 } })),
  Accuracy: { High: 4 },
}), { virtual: true });

jest.mock('@hader/mobile-shared/medical-viewer', () => ({
  MedicalViewer: () => null,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const mounted: ReactTestRenderer[] = [];
const run = async (fn: () => Promise<void>) => fn();
const action = async (fn: () => Promise<unknown>) => { await fn(); };
async function render(element: React.ReactElement) {
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(element); mounted.push(renderer); });
  return renderer;
}
function button(renderer: ReactTestRenderer, label: string) {
  const item = renderer.root.findAllByType(PatientAction).find((node) => node.props.label === label);
  expect(item).toBeDefined();
  return item!;
}
async function press(renderer: ReactTestRenderer, label: string) {
  const item = button(renderer, label);
  expect(item.props.disabled).toBeFalsy();
  await act(async () => { item.props.onPress(); });
}
async function fillField(renderer: ReactTestRenderer, label: string, value: string) {
  const field = renderer.root.findAll(node =>
    typeof node.type === 'string' &&
    node.type === 'TextInput' &&
    node.props.accessibilityLabel === label
  )[0];
  expect(field).toBeDefined();
  await act(async () => { field!.props.onChangeText(value); });
}

async function fillHomeRequest(renderer: ReactTestRenderer) {
  await fillField(renderer, 'رقم هاتف التواصل', '07000000000');
  await press(renderer, 'fixture service');
}

afterEach(async () => {
  await act(async () => { for (const renderer of mounted.splice(0)) renderer.unmount(); });
  jest.restoreAllMocks();
});

test('patient booking dialog submits chosen day and refreshes bookings', async () => {
  const { patient: api } = createPatientDemo();
  const doctor = (await api.doctors('الأطفال')).items[0]!;
  const setDoctor = jest.fn();
  const load = jest.fn(async () => undefined);
  const setMessage = jest.fn();
  const renderer = await render(<PatientBookingDialog doctor={doctor} busy={false} setDoctor={setDoctor}
    run={run} api={api} load={load} setMessage={setMessage} demo />);
  const tomorrow = renderer.root.findAllByType(ServiceCard).find((item) => item.props.title === 'غداً')!;
  const date = tomorrow.props.description;
  await act(async () => { tomorrow.props.onPress(); });
  expect((await api.bookings()).items[0]?.day).toBe(date);
  expect(load).toHaveBeenCalledWith('bookings');
  expect(setMessage).toHaveBeenCalled();
  await press(renderer, 'إلغاء');
  expect(setDoctor).toHaveBeenCalledWith(null);
});

test('patient support submits a patient complaint and does not expose unverified account deletion', async () => {
  const { care: api } = createPatientDemo();
  const setA = jest.fn();
  const setB = jest.fn();
  const load = jest.fn(async () => undefined);
  const props = { mode: 'support' as const, api, demo: true, rows: [], busy: false, setA, setB, run, load, setMessage: jest.fn(), attach: async () => false };
  const renderer = await render(<PatientSupport {...props} a="" b="" />);
  expect(button(renderer, 'إرسال البلاغ').props.disabled).toBe(true);
  expect(renderer.root.findAllByType(PatientAction).some(node => node.props.label === 'طلب حذف الحساب')).toBe(false);
  expect(setA).not.toHaveBeenCalled();
  expect(setB).not.toHaveBeenCalled();
  await act(async () => { renderer.update(<PatientSupport {...props} a="problem" b="fixture" />); });
  await press(renderer, 'إرسال البلاغ');
  expect((await api.complaints()).items[0]?.body).toBe('fixture');
  expect(load).toHaveBeenCalledWith('support');
});

test('patient history saves text and uploads a synthetic report via the provided adapter', async () => {
  const { care: api } = createPatientDemo();
  const setRows = jest.fn();
  const setTitle = jest.fn();
  const setMessage = jest.fn();
  const attach = async (_kind: string, _field: string, extra: Record<string, string>, upload: (form: FormData) => Promise<unknown>) => {
    await upload(demoForm(extra)); return true;
  };
  const renderer = await render(<MedicalHistory mode="history" api={api} clinical={null} demo rows={[]}
    setRows={setRows} busy={false} a="fixture" setA={jest.fn()} b="fixture" setB={jest.fn()}
    title=" synthetic report " setTitle={setTitle} run={run} attach={attach} setMessage={setMessage} />);
  expect(renderer.root.findAllByType(EmptyState)).toHaveLength(1);
  await press(renderer, 'حفظ معلومات السجل الطبي');
  expect(await api.history()).toEqual({ chronic_conditions: 'fixture', current_complaints: 'fixture' });
  await press(renderer, 'إضافة تقرير نموذجي');
  expect((await api.records()).items[0]?.title).toBe('synthetic report');
  expect(setTitle).toHaveBeenCalledWith('');
  expect(setRows).toHaveBeenCalled();
});

test('medical offers distinguish empty and populated lists', async () => {
  const renderer = await render(<MedicalOffers mode="offers" rows={[]} other={[]} busy={false} />);
  expect(renderer.root.findAllByType(EmptyState)).toHaveLength(2);
  await act(async () => { renderer.update(<MedicalOffers mode="offers" rows={[{ id: 1, body: 'fixture' }]} other={[{ id: 2, body: 'fixture' }]} busy={false} />); });
  expect(renderer.root.findAllByType(EmptyState)).toHaveLength(0);
});

test('home care selection and lab files call only the selected provider and visit', async () => {
  const { care: api } = createPatientDemo();
  const provider = (await api.providers()).items.find((row) => row.kind === 'lab')!;
  const setProvider = jest.fn();
  const setFiles = jest.fn();
  const load = jest.fn(async () => undefined);
  const props = { mode: 'lab' as const, api, clinical: null, demo: true, rows: [provider], other: [], busy: false,
    a: 'fixture', setA: jest.fn(), b: 'fixture', setB: jest.fn(), setProvider, run, load,
    attach: async () => false, setMessage: jest.fn(), cancelReasons: {}, setCancelReasons: jest.fn(),
    files: null, setFiles };
  const renderer = await render(<HomeCareRequests {...props} provider="" />);
  await press(renderer, 'اختيار مقدم الخدمة');
  expect(setProvider).toHaveBeenCalledWith(provider.account_id);
  await act(async () => { renderer.update(<HomeCareRequests {...props} provider={String(provider.account_id)} />); });
  expect(button(renderer, 'إرسال الطلب').props.disabled).toBe(true);
  await fillHomeRequest(renderer);
  await press(renderer, 'إرسال الطلب');
  const request = (await api.requests()).items[0]!;
  expect(request.status).toBe('pending');
  expect(request.contact_phone).toBe('07000000000');
  expect(request.selected_services).toEqual(['fixture service']);
  expect(load).toHaveBeenCalledWith('lab');
  await act(async () => { renderer.update(<HomeCareRequests {...props} provider="" other={[request]} />); });
  await press(renderer, 'عرض قائمة الملفات');
  expect(setFiles).toHaveBeenCalledWith({ visit: request.id, rows: [] });
});

test('professional booking actions follow pending and confirmed state', async () => {
  const api = createProDemo('doctor');
  const row = (await api.bookings()).items[0]!;
  const props = { mode: 'bookings' as const, a: '2027-01-01T09:00:00+03:00', setA: jest.fn(),
    b: 'fixture', setB: jest.fn(), busy: false, clinical: null, run, setAttachments: jest.fn(),
    action, api, kind: 'doctor' as const, account: { id: accountId, full_name: 'Synthetic', role: 'doctor' } };
  const renderer = await render(<ProfessionalBookings {...props} rows={[row]} />);
  await press(renderer, 'تأكيد الموعد');
  const confirmed = (await api.bookings()).items[0]!;
  expect(confirmed.status).toBe('confirmed');
  await act(async () => { renderer.update(<ProfessionalBookings {...props} rows={[confirmed]} />); });
  await press(renderer, 'تعديل الموعد');
  await press(renderer, 'إدخال إلى الدور');
  const checkedIn = (await api.bookings()).items[0]!;
  expect(checkedIn.queue_status).toBe('waiting');
  await act(async () => { renderer.update(<ProfessionalBookings {...props} rows={[checkedIn]} />); });
  expect(renderer.root.findAllByType(PatientAction).some((node) => node.props.label === 'إدخال إلى الدور')).toBe(false);
  await press(renderer, 'إكمال الموعد');
  expect((await api.bookings()).items[0]?.status).toBe('completed');
  expect((await api.queue()).items.find((q) => q.appointment_id === checkedIn.id)?.status).toBe('completed');
});

test('professional home service acceptance, arrival, completion and result actions use matching request', async () => {
  const api = createProDemo('home-provider');
  const row = (await api.requests()).items[0]!;
  const props = { mode: 'home' as const, a: 'fixture', setA: jest.fn(), b: 'fixture', setB: jest.fn(),
    quote: '1000', setQuote: jest.fn(), busy: false, clinical: null, run, setAttachments: jest.fn(),
    action, api, quotePrice: 1000, validQuote: true, attach: async () => true, setMessage: jest.fn(), demo: true };
  const renderer = await render(<ProfessionalHomeRequests {...props} rows={[row]} />);
  expect(button(renderer, 'قبول الطلب').props.disabled).toBe(true);
  const arrival = new Date(Date.now()+86400000+3*3600000).toISOString().slice(0,10)+' 10:00';
  await fillField(renderer, 'موعد الزيارة بتوقيت بغداد (YYYY-MM-DD HH:mm)', arrival);
  await press(renderer, 'قبول الطلب');
  expect((await api.requests()).items[0]?.status).toBe('accepted');
  expect((await api.requests()).items[0]?.arrival).toBe(arrival.replace(' ','T')+':00+03:00');
  expect((await api.requests()).items[0]?.quoted_price).toBeUndefined();
  for (const [status, label, expected] of [
    ['accepted', 'في الطريق', 'en_route'],
    ['en_route', 'بدء الخدمة', 'arrived'],
    ['arrived', 'إكمال الخدمة', 'completed'],
    ['completed', 'نشر النتيجة', 'results_ready'],
  ] as const) {
    await act(async () => { renderer.update(<ProfessionalHomeRequests {...props} rows={[{ ...row, status }]} />); });
    expect(renderer.root.findByType(PatientStatus).props.status).toBe(status);
    if(status==='completed') {
      await fillField(renderer, 'النتيجة النصية للمختبر', 'synthetic result');
    }
    await press(renderer, label);
    expect((await api.requests()).items[0]?.status).toBe(expected);
  }
});

test('representative visits expose different actions to doctors and representatives', async () => {
  const api = createProDemo('doctor');
  const common = { a: '10:00', setA: jest.fn(), busy: false, action, api };
  const renderer = await render(<RepresentativeSlots {...common} mode="slots" portal="doctor" b="11:00" setB={jest.fn()} rows={[]} />);
  await press(renderer, 'إضافة فترة (سعة زيارة واحدة)');
  const slot = (await api.slots()).items.at(-1)!;
  await act(async () => { renderer.update(<RepresentativeSlots {...common} mode="slots" portal="representative" b="" setB={jest.fn()} rows={[slot]} />); });
  await press(renderer, 'طلب زيارة');
  const visit = (await api.visits()).items[0]!;
  await act(async () => { renderer.update(<RepresentativeVisits {...common} mode="visits" portal="representative" rows={[visit]} />); });
  expect(renderer.root.findAllByType(PatientAction)).toHaveLength(0);
  await act(async () => { renderer.update(<RepresentativeVisits {...common} mode="visits" portal="doctor" rows={[visit]} />); });
  await press(renderer, 'قبول الزيارة');
  expect((await api.visits()).items[0]?.status).toBe('approved');
});

test('professional support submits a ticket only when required fields exist', async () => {
  const api = createProDemo('doctor');
  const props = { mode: 'support' as const, setA: jest.fn(), setB: jest.fn(), rows: [], busy: false, action, api };
  const renderer = await render(<ProfessionalSupport {...props} a="" b="" />);
  expect(button(renderer, 'إرسال طلب الدعم').props.disabled).toBe(true);
  await act(async () => { renderer.update(<ProfessionalSupport {...props} a="fixture" b="fixture" />); });
  await press(renderer, 'إرسال طلب الدعم');
  expect((await api.tickets()).items[0]?.subject).toBe('fixture');
});

test('patient report chooses category and sends an optional image only when selected', async () => {
  const {care:api}=createPatientDemo();
  const setA=jest.fn(), setMessage=jest.fn(), load=jest.fn(async()=>undefined);
  const props={mode:'support' as const,api,demo:false,rows:[{id:1,kind:'problem',body:'fixture',created_at:'2026-12-20'},{id:2,kind:'complaint',body:'fixture'}],busy:false,a:'',b:'fixture',setA,setB:jest.fn(),run,load,setMessage};
  const renderer=await render(<PatientSupport {...props} attach={async()=>false}/>);
  await press(renderer,'شكوى'); expect(setA).toHaveBeenCalledWith('complaint');
  await press(renderer,'مشكلة'); expect(setA).toHaveBeenCalledWith('problem');
  await press(renderer,'إرفاق صورة وإرسال البلاغ'); expect(load).not.toHaveBeenCalled();
  const attach=async (_kind:string,_field:string,extra:Record<string,string>,upload:(data:FormData)=>Promise<unknown>)=>{await upload(demoForm(extra));return true};
  await act(async()=>renderer.update(<PatientSupport {...props} attach={attach}/>));
  await press(renderer,'إرفاق صورة وإرسال البلاغ');
  expect((await api.complaints()).items[0]?.kind).toBe('complaint');
  expect(setMessage).toHaveBeenCalledWith('تم إرسال البلاغ');
});

test('each home service requires a written address and shares optional GPS only on submit',async()=>{
 const {care:api}=createPatientDemo();
 for(const provider of (await api.providers()).items){
  const send=jest.spyOn(api,'requestHome');
  const props={mode:(provider.kind==='lab'?'lab':'nursing') as 'lab'|'nursing',api,clinical:null,demo:false,
    rows:[provider],other:[],busy:false,a:'fixture',setA:jest.fn(),b:'',setB:jest.fn(),provider:String(provider.account_id),
    setProvider:jest.fn(),run,load:jest.fn(async()=>undefined),attach:async()=>false,setMessage:jest.fn(),
    cancelReasons:{},setCancelReasons:jest.fn(),files:null,setFiles:jest.fn()};
  const renderer=await render(<HomeCareRequests {...props}/>);
  expect(button(renderer,'إرسال الطلب').props.disabled).toBe(true);
  await press(renderer,'تحديد موقعي الحالي GPS');
  expect(send).not.toHaveBeenCalled();
  await fillHomeRequest(renderer);
  expect(button(renderer,'إرسال الطلب').props.disabled).toBe(true);
  await act(async()=>renderer.update(<HomeCareRequests {...props} b="written address"/>));
  await press(renderer,'إرسال الطلب');
  expect(send).toHaveBeenCalledWith(provider.account_id,'fixture','written address',{latitude:32.1,longitude:44.2},'07000000000',['fixture service']);
  send.mockRestore();
 }
});
test('denied location keeps manual home address available',async()=>{
 const {care:api}=createPatientDemo();
 const provider=(await api.providers()).items[0]!;
 const send=jest.spyOn(api,'requestHome');
 jest.mocked(Location.requestForegroundPermissionsAsync).mockResolvedValueOnce({granted:false} as Awaited<ReturnType<typeof Location.requestForegroundPermissionsAsync>>);
 const message=jest.fn();
 const renderer=await render(<HomeCareRequests mode="nursing" api={api} clinical={null} demo={false} rows={[provider]} other={[]} busy={false}
   a="fixture" setA={jest.fn()} b="written address" setB={jest.fn()} provider={String(provider.account_id)} setProvider={jest.fn()}
   run={run} load={jest.fn(async()=>undefined)} attach={async()=>false} setMessage={message}
   cancelReasons={{}} setCancelReasons={jest.fn()} files={null} setFiles={jest.fn()}/>);
 await press(renderer,'تحديد موقعي الحالي GPS');
 expect(message).toHaveBeenCalledWith(expect.stringContaining('لم يُمنح'));
 await fillHomeRequest(renderer);
 await press(renderer,'إرسال الطلب');
 expect(send).toHaveBeenCalledWith(provider.account_id,'fixture','written address',undefined,'07000000000',['fixture service']);
});
test('professional opens only a valid active visit location after session verification',async()=>{
 const api=createProDemo('home-provider');
 const clinical=careApi(origin,accountId,['home_service_provider']);
 const verify=jest.spyOn(clinical,'assertSession').mockResolvedValue(undefined);
 const open=jest.spyOn(nativeVisitMaps,'openVisit').mockResolvedValue(undefined);
 const row={...(await api.requests()).items[0]!,latitude:'32.100000',longitude:'44.200000',status:'confirmed'};
 const props={mode:'home' as const,a:'',setA:jest.fn(),b:'',setB:jest.fn(),quote:'',setQuote:jest.fn(),busy:false,
   clinical,run,setAttachments:jest.fn(),action,api,quotePrice:null,validQuote:false,attach:async()=>false,setMessage:jest.fn(),demo:false};
 const renderer=await render(<ProfessionalHomeRequests {...props} rows={[row]}/>);
 await press(renderer,'فتح موقع المراجع في خرائط Google');
 expect(verify).toHaveBeenCalledTimes(1);
 expect(open).toHaveBeenCalledWith(32.1,44.2);
 verify.mockRejectedValueOnce(new Error('Session changed'));
 await press(renderer,'فتح موقع المراجع في خرائط Google');
 expect(open).toHaveBeenCalledTimes(1);
 expect(props.setMessage).toHaveBeenCalledWith('تعذر فتح الموقع. تحقق من الجلسة أو استخدم عنوان الزيارة.');
 await act(async()=>renderer.update(<ProfessionalHomeRequests {...props} rows={[{...row,latitude:null},{...row,id:999,status:'cancelled'}]}/>));
 expect(renderer.root.findAllByType(PatientAction).some(node=>node.props.label==='فتح موقع المراجع في خرائط Google')).toBe(false);
});

test('native map bridge receives only finite bounded coordinates',async()=>{
 const open=jest.spyOn(nativeVisitMaps,'openVisit').mockResolvedValue(undefined);
 for(const point of [
   {latitude:NaN,longitude:44}, {latitude:91,longitude:44}, {latitude:-91,longitude:44},
   {latitude:32,longitude:Infinity}, {latitude:32,longitude:181}, {latitude:32,longitude:-181},
 ]){
   await expect(openVisitMap(point)).rejects.toThrow('Invalid visit coordinates');
 }
 expect(open).not.toHaveBeenCalled();
 await openVisitMap({latitude:0,longitude:0});
 await openVisitMap({latitude:-90,longitude:180});
 expect(open).toHaveBeenNthCalledWith(1,0,0);
 expect(open).toHaveBeenNthCalledWith(2,-90,180);
 const waze=jest.spyOn(nativeVisitMaps,'openVisitWaze').mockResolvedValue(undefined);
 await openVisitMap({latitude:32,longitude:44},'waze');
 expect(waze).toHaveBeenCalledWith(32,44);
});
