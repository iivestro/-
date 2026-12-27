import { afterEach, expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { PatientAuthPreview } from '../../apps/hader-patient/src/auth-preview';
import { ProAuth } from '../../apps/hader-pro/src/auth';
import { PatientDashboard } from '../../apps/hader-patient/src/dashboard';
import { ProDashboard } from '../../apps/hader-pro/src/dashboard';
import { PatientAction, ServiceCard } from '../../apps/mobile-shared/src/design';
import { origin, account, anonymous, accountId, otherId, scenario, policyStep, policyFixture } from './api-fixtures';

jest.mock('@hader/mobile-shared/backend-build', () => ({
  get backendOrigin() { return (globalThis as typeof globalThis & { fixtureOrigin?: string }).fixtureOrigin; },
  productionBuild: false,
  pushProjectId: undefined,
}));
jest.mock('@hader/mobile-shared/device-lock', () => ({ DeviceLockSetting: () => null }));
jest.mock('@hader/mobile-shared/notifications', () => ({
  StageNotifications: () => null,
  removeStagePush: jest.fn(async () => undefined),
}));
jest.mock('@hader/mobile-shared/files', () => ({ pickAndUpload: jest.fn(async () => false) }));
jest.mock('@hader/mobile-shared/medical-viewer', () => ({ MedicalViewer: () => null }));
jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted: false })),
  hasServicesEnabledAsync: jest.fn(async () => false),
  getCurrentPositionAsync: jest.fn(),
  Accuracy: { Balanced: 3 },
}), { virtual: true });

const globals = globalThis as typeof globalThis & { __DEV__: boolean; fixtureOrigin?: string };
Object.assign(globals, { IS_REACT_ACT_ENVIRONMENT: true, __DEV__: true });
const mounted: ReactTestRenderer[] = [];
async function render(element: React.ReactElement) {
  let renderer!: ReactTestRenderer;
  await act(async () => { renderer = create(element); mounted.push(renderer); });
  return renderer;
}
afterEach(async () => {
  await act(async () => { for (const r of mounted.splice(0)) r.unmount(); });
  delete globals.fixtureOrigin;
  globals.__DEV__ = true;
  jest.restoreAllMocks();
});
function host(r: ReactTestRenderer, type: string) {
  return r.root.findAll(n => n.type === (type as unknown));
}
function text(r: ReactTestRenderer, value: string) {
  return host(r, 'Text').some(n => String(JSON.stringify(n.props.children)).includes(value));
}
function nativeButton(r: ReactTestRenderer, label: string) {
  const node = host(r, 'Pressable').find(n =>
    n.props.accessibilityLabel === label ||
    n.findAll(child => child.type === ('Text' as unknown)).some(child => child.props.children === label));
  expect(node).toBeDefined();
  return node!;
}
async function tap(r: ReactTestRenderer, label: string) {
  const node = nativeButton(r, label);
  expect(node.props.disabled).toBeFalsy();
  await act(async () => { node.props.onPress(); });
}
async function input(r: ReactTestRenderer, label: string, value: string) {
  const node = host(r, 'TextInput').find(n => n.props.accessibilityLabel === label)!;
  expect(node).toBeDefined();
  await act(async () => { node.props.onChangeText(value); });
}
async function action(r: ReactTestRenderer, label: string) {
  const node = r.root.findAllByType(PatientAction).find(n => n.props.label === label)!;
  expect(node).toBeDefined();
  expect(node.props.disabled).toBeFalsy();
  await act(async () => { node.props.onPress(); });
}
test('patient cannot sign in or enter a demo without a configured backend', async () => {
  const fetch = jest.spyOn(globalThis, 'fetch');
  const r = await render(<PatientAuthPreview />);
  expect(text(r, 'الخادم غير مهيأ')).toBe(true);
  expect(nativeButton(r, 'إنشاء الحساب').props.disabled).toBe(true);
  expect(r.root.findAllByType(PatientDashboard)).toHaveLength(0);
  expect(text(r, 'دخول تجريبي')).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});

test('patient registration rejects incomplete data then sends only validated fields', async () => {
  globals.fixtureOrigin = origin;
  let r!: ReactTestRenderer;
  await scenario([{ path: '/v2/session', response: anonymous }, policyStep], async () => {
    r = await render(<PatientAuthPreview />);
  });
  await tap(r, 'إنشاء الحساب');
  expect(text(r, 'تعذر إكمال')).toBe(true);
  const password = 'Synthetic-' + accountId;
  await input(r, 'الاسم الكامل', ' Synthetic Test ');
  await input(r, 'رقم الهاتف', '07812345678abc');
  await input(r, 'العمر', '121');
  await input(r, 'كلمة المرور', password);
  await tap(r, 'اختر المحافظة');
  await tap(r, 'النجف');
  await tap(r, 'إنشاء الحساب');
  expect(text(r, 'تعذر إكمال')).toBe(true);
  await input(r, 'العمر', '25');
  await input(r, 'كلمة المرور', password);
  await tap(r, 'إنشاء الحساب');
  expect(text(r, 'تعذر إكمال')).toBe(true);
  await input(r, 'كلمة المرور', password);
  await input(r, 'تأكيد الرمز', 'different');
  const consent = host(r, 'Pressable').find(n => n.props.accessibilityRole === 'checkbox')!;
  expect(consent.props.accessibilityState.checked).toBe(false);
  await act(async () => { consent.props.onPress(); });
  await tap(r, 'إنشاء الحساب');
  expect(text(r, 'الرمزان غير متطابقين')).toBe(true);
  await input(r, 'كلمة المرور', password);
  await input(r, 'تأكيد الرمز', password);
  await scenario([
    { path: '/v2/session', response: anonymous },
    { path: '/v2/patients', method: 'POST', status: 204, response: null, body: {
      full_name: 'Synthetic Test', phone: '07812345678', age: 25, governorate: 'النجف', password, accept_policies: true, policy_version: policyFixture.version,
    } },
  ], async () => { await tap(r, 'إنشاء الحساب'); });
  expect(text(r, 'تم إنشاء حسابك')).toBe(true);
  expect(host(r, 'TextInput').find(n => n.props.accessibilityLabel === 'كلمة المرور')?.props.value).toBe('');
});

test('professional cannot enter any demo without a configured backend', async () => {
  const fetch = jest.spyOn(globalThis, 'fetch');
  for (const portal of ['doctor', 'center', 'representative', 'home-provider']) {
    const r = await render(<ProAuth portal={portal} />);
    expect(text(r, 'الخادم غير مهيأ')).toBe(true);
    expect(r.root.findAllByType(ProDashboard)).toHaveLength(0);
    expect(r.root.findAllByType(PatientAction).find(n => n.props.label === 'تسجيل الدخول')?.props.disabled).toBe(true);
    expect(text(r, 'دخول تجريبي')).toBe(false);
  }
  expect(fetch).not.toHaveBeenCalled();
});

test('professional login verifies the selected role and normalized identifier', async () => {
  globals.fixtureOrigin = origin;
  let r!: ReactTestRenderer;
  await scenario([{ path: '/v2/session', response: anonymous }], async () => {
    r = await render(<ProAuth portal="doctor" />);
  });
  const password = 'Synthetic-' + accountId;
  await input(r, 'البريد الإلكتروني أو اسم المستخدم', ' TEST@example.invalid ');
  await input(r, 'كلمة المرور', password);
  const doctor = account('doctor');
  await scenario([
    { path: '/v2/session', response: anonymous },
    { path: '/v2/session', response: anonymous },
    { path: '/v2/session', method: 'POST', body: { identifier: 'test@example.invalid', password }, response: doctor },
    { path: '/v2/session', response: doctor },
    { path: '/v2/session', response: doctor },
    ...scoped('doctor','/v2/clinics/managed?summary=1',page([{doctor_id:accountId,doctor__full_name:'Synthetic doctor',today_patients:4,pending_count:2,completed_today:1,consultation_fee:15000}])),
  ], async () => { await action(r, 'تسجيل الدخول'); });
  expect(r.root.findByType(ProDashboard).props.account.role).toBe('doctor');
  expect(text(r,'مراجعو اليوم')).toBe(true);
  expect(text(r,'15000')).toBe(true);
});


test('unified professional login rejects malformed email locally and opens the verified role', async () => {
  globals.fixtureOrigin = origin;
  let r!: ReactTestRenderer;
  await scenario([{ path: '/v2/session', response: anonymous }], async () => {
    r = await render(<ProAuth portal="auto" />);
  });
  const password = 'Synthetic-' + accountId;
  await input(r, 'كلمة المرور', password);
  for (const bad of ['a@b', 'a@@b.co', 'a@' + 'x'.repeat(20000)]) {
    await input(r, 'البريد الإلكتروني', bad);
    await scenario([], () => action(r, 'تسجيل الدخول'));
    expect(text(r, 'أدخل بريداً إلكترونياً صحيحاً.')).toBe(true);
  }
  await input(r, 'البريد الإلكتروني', ' TEST@example.invalid ');
  const doctor = account('doctor');
  await scenario([
    { path: '/v2/session', response: anonymous },
    { path: '/v2/session', response: anonymous },
    { path: '/v2/session', method: 'POST', body: {identifier: 'test@example.invalid', password}, response: doctor },
    { path: '/v2/session', response: doctor },
    { path: '/v2/session', response: doctor },
    ...scoped('doctor','/v2/clinics/managed?summary=1',page()),
  ], () => action(r, 'تسجيل الدخول'));
  expect(r.root.findByType(ProDashboard).props.portal).toBe('doctor');
});

// Exercise the real authenticated adapters rather than the retired preview sign-in.
const sessionStep = (role: string) => ({ path: '/v2/session', response: account(role) });
function scoped(role: string, path: string, response: unknown, method = 'GET', body?: unknown) {
  return [sessionStep(role), {path,response,method,...(body === undefined ? {} : {body})}, sessionStep(role)];
}
const page = (results: unknown[] = []) => ({results,next:null});
async function service(r: ReactTestRenderer, title: string) {
  const node = r.root.findAllByType(ServiceCard).find(n => n.props.title === title);
  expect(node).toBeDefined();
  await act(async () => { node!.props.onPress(); });
}

test('patient restores an authenticated session, uses real directory, care and queue, then logs out', async () => {
  globals.fixtureOrigin = origin;
  let r!: ReactTestRenderer;
  await scenario([sessionStep('patient'),sessionStep('patient')], async () => {
    r = await render(<PatientAuthPreview initialMode="login" />);
  });
  expect(r.root.findByType(PatientDashboard)).toBeDefined();
  await scenario([sessionStep('patient'),{path:'/v2/ambulance/hospitals',response:[]},sessionStep('patient')],()=>service(r,'اطلب إسعاف الآن'));
  expect(text(r,'لا توجد جهة إسعاف معتمدة ومتاحة في محافظتك حالياً.')).toBe(true);
  await scenario([],()=>action(r,'العودة إلى الرئيسية'));
  const doctor = {doctor_id:otherId,doctor__full_name:'Synthetic doctor',specialty_name:'Internal',center_id:null};
  await scenario(scoped('patient','/v2/catalog/doctors?q=',page([doctor])), () => service(r,'الأطباء'));
  expect(text(r,'Synthetic doctor')).toBe(true);
  await input(r,'البحث','not found');
  await scenario(scoped('patient','/v2/catalog/doctors?q=not%20found',page()), () => tap(r,'تنفيذ البحث'));
  expect(text(r,'لا توجد نتائج')).toBe(true);
  await scenario(scoped('patient','/v2/catalog/doctors?q=not%20found',page([doctor])), () => action(r,'تحديث القائمة'));
  await action(r,'أقرب طبيب إليّ');
  await scenario([],()=>action(r,'استخدم موقعي للبحث'));
  expect(text(r,'لم يُمنح إذن الموقع')).toBe(true);
  const location = jest.requireMock<{
    requestForegroundPermissionsAsync: jest.Mock<() => Promise<{granted:boolean}>>;
    hasServicesEnabledAsync: jest.Mock<() => Promise<boolean>>;
    getCurrentPositionAsync: jest.Mock<() => Promise<{coords:{latitude:number;longitude:number}}>>;
  }>('expo-location');
  expect(location.getCurrentPositionAsync).not.toHaveBeenCalled();
  location.requestForegroundPermissionsAsync.mockResolvedValueOnce({granted:true});
  await scenario([],()=>action(r,'استخدم موقعي للبحث'));
  expect(text(r,'فعّل خدمات الموقع')).toBe(true);
  location.requestForegroundPermissionsAsync.mockResolvedValueOnce({granted:true});
  location.hasServicesEnabledAsync.mockResolvedValueOnce(true);
  location.getCurrentPositionAsync.mockResolvedValueOnce({coords:{latitude:32,longitude:44}});
  const nearby = [
    {account_id:otherId,account__role:'doctor',account__full_name:'Far doctor',distance_km:4,center_id:null,specialty:'Internal',latitude:32.04,longitude:44},
    {account_id:accountId,account__role:'center_doctor',account__full_name:'Near center doctor',distance_km:1,center_id:otherId,specialty:'Pediatrics',latitude:32.01,longitude:44},
  ];
  await scenario([
    ...scoped('patient','/v2/providers/nearby?kind=doctors',nearby,'POST',{latitude:32,longitude:44}),
    ...scoped('patient','/v2/providers/nearby?kind=centers',[{account_id:otherId,name:'Nearby center',address:'Najaf',latitude:32.01,longitude:44,distance_km:1.5}],'POST',{latitude:32,longitude:44}),
  ],()=>action(r,'استخدم موقعي للبحث'), true);
  expect(text(r,'Nearby center')).toBe(true);
  expect(text(r,'Near center doctor')).toBe(true);
  expect(text(r,'Far doctor')).toBe(true);
  expect(text(r,'1.0 كم')).toBe(true);
  expect(text(r,'4.0 كم')).toBe(true);
  location.requestForegroundPermissionsAsync.mockResolvedValueOnce({granted:true});
  location.hasServicesEnabledAsync.mockResolvedValueOnce(true);
  location.getCurrentPositionAsync.mockResolvedValueOnce({coords:{latitude:32,longitude:44}});
  const offline = jest.spyOn(globalThis,'fetch').mockRejectedValue(new TypeError('Network request failed'));
  try {
    await action(r,'استخدم موقعي للبحث');
    expect(text(r,'تعذر إكمال الطلب')).toBe(true);
    expect(text(r,'Far doctor')).toBe(false);
  } finally { offline.mockRestore(); }
  await scenario(scoped('patient','/v2/catalog/doctors?q=',page([doctor])),()=>action(r,'البحث بالاسم'));
  const tomorrow = new Date(Date.now()+3*3600000+86400000).toISOString().slice(0,10);
  await scenario(scoped('patient','/v2/clinics/'+otherId+'/schedule',{daily_limit:30,shifts:[],booking_days:[{day:new Date(Date.now()+3*3600000).toISOString().slice(0,10),status:'closed'},{day:tomorrow,status:'available'},{day:new Date(Date.now()+3*3600000+2*86400000).toISOString().slice(0,10),status:'closed'}]}),()=>action(r,'حجز موعد'));
  await scenario([
    ...scoped('patient','/v2/bookings',{id:otherId},'POST',{kind:'doctor',doctor_id:otherId,requested_date:tomorrow}),
    ...scoped('patient','/v2/bookings',page([{id:otherId,kind:'doctor',requested_date:tomorrow,status:'pending'}])),
  ],()=>service(r,'غداً'));
  expect(text(r,'تم إرسال طلب الحجز')).toBe(true);
  await tap(r,'الرئيسية');
  await scenario(scoped('patient','/v2/queue',page([{id:1,number:3,ahead:2,status:'waiting'}])),()=>action(r,'الدور الإلكتروني'));
  expect(text(r,'رقم دورك')).toBe(true);
  await tap(r,'حسابي');
  await scenario([
    ...scoped('patient','/v2/medical/history',{data:{chronic_conditions:'',current_complaints:''}}),
    ...scoped('patient','/v2/medical/records',page()),
  ],()=>service(r,'السجل الطبي'), true);
  expect(text(r,'المعلومات الصحية')).toBe(true);
  await tap(r,'حسابي');
  await scenario(scoped('patient','/v2/complaints',page()),()=>service(r,'الشكاوى والمشاكل'));
  expect(text(r,'نص البلاغ')).toBe(true);
  await action(r,'مشكلة');
  await input(r,'نص البلاغ','Synthetic complaint');
  await scenario([
    ...scoped('patient','/v2/complaints',{id:1},'POST',{kind:'problem',body:'Synthetic complaint'}),
    ...scoped('patient','/v2/complaints',page([{id:1,kind:'problem',body:'Synthetic complaint'}])),
  ],()=>action(r,'إرسال البلاغ'));
  expect(text(r,'تم إرسال البلاغ')).toBe(true);
  expect(text(r,'Synthetic complaint')).toBe(true);
  await tap(r,'العودة إلى الرئيسية');
  await tap(r,'حسابي');
  await scenario([sessionStep('patient'),{path:'/v2/session',method:'DELETE',response:null,status:204},{path:'/v2/session',response:anonymous}],()=>action(r,'تسجيل الخروج'));
  expect(r.root.findAllByType(PatientDashboard)).toHaveLength(0);
});

test('professional real session loads bookings, visits, notices and verifies logout', async () => {
  globals.fixtureOrigin = origin;
  let r!: ReactTestRenderer;
  await scenario([sessionStep('doctor'),sessionStep('doctor'),...scoped('doctor','/v2/clinics/managed?summary=1',page())],async()=>{r=await render(<ProAuth portal="doctor"/>);});
  expect(r.root.findByType(ProDashboard)).toBeDefined();
  await scenario(scoped('doctor','/v2/bookings',page([{id:otherId,patient_name:'Synthetic',requested_date:'2026-12-10',status:'pending'},{id:accountId,patient_name:'Scheduled',requested_date:'2026-12-11',status:'confirmed'}])),()=>service(r,'الحجوزات'));
  expect(text(r,'موعد الحجز')).toBe(true);
  expect(text(r,'Scheduled')).toBe(true);
  await action(r,'الطلبات بانتظار الموافقة فقط');
  expect(text(r,'Scheduled')).toBe(false);
  expect(text(r,'Synthetic')).toBe(true);
  await action(r,'عرض كل الحالات');
  expect(text(r,'Scheduled')).toBe(true);
  await tap(r,'المزيد');
  await scenario(scoped('doctor','/v2/representatives/slots',page([{id:74,starts:'10:00',ends:'13:00'}])),()=>service(r,'أوقات المندوبين'));
  expect(text(r,'بداية الاستقبال')).toBe(true);
  await tap(r,'المزيد');
  await scenario(scoped('doctor','/v2/representatives/visits',page([{id:75,status:'pending',representative_name:'Synthetic'}])),()=>service(r,'حجوزات المندوبين'));
  expect(text(r,'وقت دخول المندوب')).toBe(true);
  const notice={id:80,title:'Synthetic',body:'Fixture',is_read:false};
  await scenario(scoped('doctor','/v2/notifications',page([notice])),()=>tap(r,'الإشعارات'));
  await scenario([
    ...scoped('doctor','/v2/notifications/80/read',{} ,'PUT'),
    ...scoped('doctor','/v2/notifications',page([{...notice,is_read:true}])),
  ],()=>action(r,'تحديد كمقروء'));
  await scenario(scoped('doctor','/v2/clinics/managed?summary=1',page()),()=>tap(r,'الرئيسية'));
  await tap(r,'المزيد');
  await scenario([sessionStep('doctor'),{path:'/v2/session',method:'DELETE',response:null,status:204},{path:'/v2/session',response:anonymous}],()=>action(r,'تسجيل الخروج'));
  expect(r.root.findAllByType(ProDashboard)).toHaveLength(0);
});

test('patient reads professional details before booking against the two-day server',async()=>{
 const onLogout=jest.fn(async()=>undefined);
 const r=await render(<PatientDashboard origin={origin} account={{id:accountId,full_name:'Fixture patient'}} onLogout={onLogout}/>);
 const doctor={doctor_id:otherId,doctor__full_name:'Fixture doctor',center_id:null,specialty_name:'Internal medicine',qualification:'MD fixture',bio:'Fixture biography',consultation_fee:'15000.00'};
 await scenario(scoped('patient','/v2/catalog/doctors?q=',page([doctor])),()=>service(r,'الأطباء'));
 const today=new Date(Date.now()+3*3600000).toISOString().slice(0,10);
 const tomorrow=new Date(Date.now()+3*3600000+86400000).toISOString().slice(0,10);
 await scenario(scoped('patient','/v2/clinics/'+otherId+'/schedule',{daily_limit:20,shifts:[],booking_days:[
  {day:today,status:'available'},{day:tomorrow,status:'closed'}]}),()=>action(r,'حجز موعد'));
 expect(text(r,'معلومات الطبيب')).toBe(true);
 expect(text(r,'MD fixture')).toBe(true);
 expect(text(r,'Fixture biography')).toBe(true);
 expect(text(r,'15000.00')).toBe(true);
 expect(text(r,'الحجز لليوم الثالث غير متاح')).toBe(true);
 await scenario([...scoped('patient','/v2/bookings',{id:otherId},'POST',{kind:'doctor',doctor_id:otherId,requested_date:today}),
  ...scoped('patient','/v2/bookings',page([{id:otherId,kind:'doctor',requested_date:today,status:'pending'}]))],()=>service(r,'اليوم'));
 expect(text(r,'تم إرسال طلب الحجز')).toBe(true);
});
