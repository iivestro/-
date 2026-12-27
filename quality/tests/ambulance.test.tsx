import { afterEach, expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Ambulance } from '../../apps/hader-patient/src/features/Ambulance';
import { HospitalRequests } from '../../apps/hader-pro/src/features/HospitalRequests';
import { PatientAction, PatientField, ServiceCard } from '../../apps/mobile-shared/src/design';
import { Alert, nativeVisitMaps } from './native-shim';
import { account, accountId, origin, otherId, scenario } from './api-fixtures';

jest.mock('@hader/mobile-shared/notifications', () => ({StageNotifications: () => null}));
jest.mock('@hader/mobile-shared/backend-build', () => ({pushProjectId: undefined}));
jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  getCurrentPositionAsync: jest.fn(async () => ({ coords: { latitude: 32, longitude: 44 } })),
  Accuracy: { High: 4 },
}), {virtual: true});
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
const mounted:ReactTestRenderer[]=[];
const person={id:accountId,full_name:'Fixture name'};
const session=(role='patient')=>({path:'/v2/session',response:account(role)});
const hospitals=[{account_id:otherId,account__full_name:'Fixture hospital'}];
const list=(role:string,path:string,response:unknown)=>[session(role),{path,response},session(role)];
const location=()=>jest.requireMock<{
  requestForegroundPermissionsAsync:jest.Mock<()=>Promise<{status:string}>>;
  getCurrentPositionAsync:jest.Mock<()=>Promise<{coords:{latitude:number;longitude:number}}>>;
}>('expo-location');
async function show(element:React.ReactElement){
  let r!:ReactTestRenderer;
  await act(async()=>{r=create(element);mounted.push(r)});
  return r;
}
async function press(r:ReactTestRenderer,label:string){
  const button=r.root.findAllByType(PatientAction).find(n=>n.props.label===label);
  expect(button).toBeDefined();expect(button?.props.disabled).toBeFalsy();
  await act(async()=>button?.props.onPress());
}
function text(r:ReactTestRenderer,value:string){return JSON.stringify(r.toJSON()).includes(value)}
afterEach(async()=>{await act(async()=>{for(const r of mounted.splice(0))r.unmount()});jest.restoreAllMocks()});

test('patient chooses provider, consents, sends location and dials the returned verified number',async()=>{
  const onBack=jest.fn();const alert=jest.spyOn(Alert,'alert');const dial=jest.spyOn(nativeVisitMaps,'dialPatient');
  let r!:ReactTestRenderer;
  await scenario(list('patient','/v2/ambulance/hospitals',hospitals),async()=>{r=await show(<Ambulance origin={origin} account={person} onBack={onBack}/>)});
  await act(async()=>r.root.findAllByType(ServiceCard)[0]?.props.onPress());
  await act(async()=>r.root.findByType(PatientField).props.onChange('Updated fixture'));
  await press(r,'إرسال موقعي وطلب الإسعاف');
  expect(location().getCurrentPositionAsync).not.toHaveBeenCalled();
  const actions=alert.mock.calls[0]?.[2] as {onPress?:()=>void}[];
  const send=actions[1]?.onPress;
  expect(send).toBeDefined();
  await scenario([session(),{path:'/v2/ambulance/requests',method:'POST',body:{hospital:otherId,name:'Updated fixture',latitude:'32.000000',longitude:'44.000000',consent:true},response:{id:otherId,phone:'07000000000'},status:201},session()],async()=>{await act(async()=>send?.())});
  expect(text(r,'07000000000')).toBe(true);
  await scenario([session()],()=>press(r,'الاتصال بالإسعاف'));
  expect(dial).toHaveBeenCalledWith('07000000000');
  await press(r,'العودة إلى الرئيسية');expect(onBack).toHaveBeenCalledTimes(1);
});
test('refused location permission never sends an ambulance request',async()=>{
  const alert=jest.spyOn(Alert,'alert');location().requestForegroundPermissionsAsync.mockResolvedValueOnce({status:'denied'});
  let r!:ReactTestRenderer;
  await scenario(list('patient','/v2/ambulance/hospitals',hospitals),async()=>{r=await show(<Ambulance origin={origin} account={person} onBack={()=>undefined}/>)});
  await press(r,'إرسال موقعي وطلب الإسعاف');
  const actions=alert.mock.calls[0]?.[2] as {onPress?:()=>void}[];
  await scenario([],async()=>{await act(async()=>actions[1]?.onPress?.())});
  expect(text(r,'تعذر إكمال العملية')).toBe(true);
});
test('hospital sees its request, opens both maps and acknowledges and closes it',async()=>{
  const row={id:otherId,name:'Fixture patient',latitude:'32',longitude:'44',status:'pending',created_at:'2026-12-26'};
  const rowsPath='/v2/ambulance/requests', decisionPath=rowsPath+'/'+otherId+'/decision';
  const google=jest.spyOn(nativeVisitMaps,'openVisit'),waze=jest.spyOn(nativeVisitMaps,'openVisitWaze'),logout=jest.fn();
  let r!:ReactTestRenderer;
  await scenario(list('hospital',rowsPath,[row]),async()=>{r=await show(<HospitalRequests origin={origin} account={person} logout={logout}/>)});
  expect(text(r,'Fixture patient')).toBe(true);
  await scenario([session('hospital')],()=>press(r,'خرائط Google'));
  await scenario([session('hospital')],()=>press(r,'Waze'));
  expect(google).toHaveBeenCalledWith(32,44);expect(waze).toHaveBeenCalledWith(32,44);
  await scenario([session('hospital'),{path:decisionPath,method:'POST',body:{action:'acknowledged'},response:null,status:204},session('hospital'),...list('hospital',rowsPath,[{...row,status:'acknowledged'}])],()=>press(r,'تأكيد استلام الطلب'));
  await scenario([session('hospital'),{path:decisionPath,method:'POST',body:{action:'completed'},response:null,status:204},session('hospital'),...list('hospital',rowsPath,[])],()=>press(r,'إغلاق الطلب'));
  expect(text(r,'لا توجد طلبات إسعاف حالياً')).toBe(true);
  await scenario(list('hospital',rowsPath,[]),()=>press(r,'تحديث طلبات الإسعاف'));
  await press(r,'تسجيل الخروج');expect(logout).toHaveBeenCalledTimes(1);
});
