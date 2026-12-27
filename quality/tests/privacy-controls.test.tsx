import {afterEach,expect,jest,test} from '@jest/globals';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {AccountDeletion,RegistrationConsent} from '../../apps/mobile-shared/src/privacy-controls';
import {LegalLinks} from '../../apps/mobile-shared/src/legal-links';
import {PatientAction,PatientLine} from '../../apps/mobile-shared/src/design';
import {account,accountId,otherId,origin,policyFixture,policyStep,scenario} from './api-fixtures';

Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
const mounted:ReactTestRenderer[]=[];
async function render(element:React.ReactElement){
  let r!:ReactTestRenderer;
  await act(async()=>{r=create(element);mounted.push(r)});
  return r;
}
afterEach(async()=>{
  await act(async()=>{for(const r of mounted.splice(0))r.unmount()});
  jest.restoreAllMocks();
});
function button(r:ReactTestRenderer,label:string){
  return r.root.findAllByType(PatientAction).find(n=>n.props.label===label)!;
}
async function press(r:ReactTestRenderer,label:string){
  const item=button(r,label);expect(item).toBeDefined();
  expect(item.props.disabled).toBeFalsy();
  await act(async()=>{item.props.onPress()});
}
function message(r:ReactTestRenderer,value:string){
  return r.root.findAllByType(PatientLine).some(n=>JSON.stringify(n.props.children).includes(value));
}
function checkbox(r:ReactTestRenderer){
  return r.root.findAll(n=>n.type===('Pressable' as unknown)&&n.props.accessibilityRole==='checkbox')[0]!;
}
async function password(r:ReactTestRenderer,value:string){
  const input=r.root.findAll(n=>n.type===('TextInput' as unknown)&&n.props.accessibilityLabel==='كلمة المرور لتأكيد الحذف')[0]!;
  expect(input.props.secureTextEntry).toBe(true);
  await act(async()=>{input.props.onChangeText(value)});
}

test('registration shows the actual policy text and records and withdraws exact acceptance',async()=>{
  const onAccept=jest.fn();
  const r=await scenario([policyStep],()=>render(<RegistrationConsent origin={origin} onAccept={onAccept}/>));
  expect(onAccept).toHaveBeenLastCalledWith(null);
  expect(checkbox(r).props.accessibilityState.checked).toBe(false);
  await press(r,'قراءة سياسة الخصوصية وشروط الاستخدام');
  expect(message(r,'من عمر 21')).toBe(true);
  expect(message(r,policyFixture.privacy)).toBe(true);
  expect(message(r,policyFixture.terms)).toBe(true);
  await press(r,'إخفاء الوثائق');
  expect(message(r,policyFixture.privacy)).toBe(false);
  await act(async()=>{checkbox(r).props.onPress()});
  expect(onAccept).toHaveBeenLastCalledWith(policyFixture.version);
  await act(async()=>{checkbox(r).props.onPress()});
  expect(onAccept).toHaveBeenLastCalledWith(null);
  await act(async()=>{r.update(<RegistrationConsent origin={origin} onAccept={onAccept} disabled/>)});
  expect(checkbox(r).props.disabled).toBe(true);
  await act(async()=>{checkbox(r).props.onPress()});
  expect(onAccept).toHaveBeenLastCalledWith(null);
});

test('unavailable or malformed policy blocks acceptance and can be retried',async()=>{
  const onAccept=jest.fn();
  const r=await scenario([{...policyStep,status:503,response:{}}],()=>render(<RegistrationConsent origin={origin} onAccept={onAccept}/>));
  expect(message(r,'تعذر تحميل')).toBe(true);
  for(const invalid of [null,{}, ...[0,126,2.5,"bad"].map(minimumAge=>({...policyFixture,minimumAge})), {...policyFixture,privacy:123},{...policyFixture,terms:123},{...policyFixture,version:123},{...policyFixture,version:'bad'}]){
    await scenario([{...policyStep,response:invalid}],()=>press(r,'إعادة المحاولة'));
    expect(message(r,'تعذر تحميل')).toBe(true);
    expect(onAccept).toHaveBeenLastCalledWith(null);
  }
  await scenario([policyStep],()=>press(r,'إعادة المحاولة'));
  expect(checkbox(r)).toBeDefined();
});

test('verified deletion sends only current account credentials and reports request not completed',async()=>{
  const r=await render(<AccountDeletion origin={origin} accountId={accountId} roles={['patient']}/>);
  await press(r,'طلب حذف الحساب والبيانات');
  expect(button(r,'تأكيد إرسال طلب الحذف').props.disabled).toBe(true);
  await password(r,'Synthetic-'+accountId);
  await scenario([
    {path:'/v2/session',response:account()},
    {path:'/v2/account/deletion-request',method:'POST',status:202,response:{id:1,status:'requested',receipt:'a'.repeat(32)},body:{password:'Synthetic-'+accountId,confirm:true}},
  ],()=>press(r,'تأكيد إرسال طلب الحذف'));
  expect(message(r,'لم يُحذف الحساب بعد')).toBe(true);
  expect(button(r,'تأكيد إرسال طلب الحذف')).toBeUndefined();
});

test('hospital account can request permanent erasure and receives a tracking code',async()=>{
  const r=await render(<AccountDeletion origin={origin} accountId={accountId} roles={['hospital']}/>);
  await press(r,'طلب حذف الحساب والبيانات');
  await password(r,'Synthetic-'+accountId);
  await scenario([
    {path:'/v2/session',response:account('hospital')},
    {path:'/v2/account/deletion-request',method:'POST',status:202,response:{id:1,status:'requested',receipt:'a'.repeat(32)},body:{password:'Synthetic-'+accountId,confirm:true}},
  ],()=>press(r,'تأكيد إرسال طلب الحذف'));
  expect(message(r,'إشعار الإدارة')).toBe(true);
  expect(message(r,'لم يُحذف الحساب بعد')).toBe(true);
});

test('deletion rejects unknown roles, other identities, bad password and invalid receipt',async()=>{
  const r=await render(<AccountDeletion origin={origin} accountId={accountId} roles={['unknown']}/>);
  await press(r,'طلب حذف الحساب والبيانات');
  await password(r,'Synthetic-'+accountId);
  await scenario([],()=>press(r,'تأكيد إرسال طلب الحذف'));
  expect(message(r,'تعذر تسجيل الطلب')).toBe(true);
  await act(async()=>{r.update(<AccountDeletion origin={origin} accountId={accountId} roles={['doctor']}/>)});
  await password(r,'Synthetic-'+accountId);
  await scenario([{path:'/v2/session',response:account('doctor',otherId)}],()=>press(r,'تأكيد إرسال طلب الحذف'));
  expect(message(r,'تعذر تسجيل الطلب')).toBe(true);
  for(const receipt of [{status:'completed'},{status:'requested'},{status:'requested',receipt:3},{status:'requested',receipt:'bad'},null,{}]){
    await password(r,'Synthetic-'+accountId);
    await scenario([{path:'/v2/session',response:account('doctor')},{path:'/v2/account/deletion-request',method:'POST',response:receipt}],()=>press(r,'تأكيد إرسال طلب الحذف'));
    expect(message(r,'تعذر تسجيل الطلب')).toBe(true);
    expect(button(r,'تأكيد إرسال طلب الحذف').props.disabled).toBe(true);
  }
  await password(r,'Synthetic-'+accountId);
  await scenario([{path:'/v2/session',response:account('doctor')},{path:'/v2/account/deletion-request',method:'POST',status:403,response:{}}],()=>press(r,'تأكيد إرسال طلب الحذف'));
  expect(message(r,'تعذر تسجيل الطلب')).toBe(true);
  await password(r,'Synthetic-'+accountId);
  await press(r,'إلغاء');
  await press(r,'طلب حذف الحساب والبيانات');
  expect(button(r,'تأكيد إرسال طلب الحذف').props.disabled).toBe(true);
});

test('legal documents load within the app from the configured HTTPS origin',async()=>{
  const r=await render(<LegalLinks origin={origin}/>);
  for(const [label,path] of [['سياسة الخصوصية','privacy'],['شروط الاستخدام','terms'],['معلومات التواصل والدعم','support']]){
    await scenario([{path:'/v2/legal/document/'+path,response:{body:'Synthetic '+path}}],()=>press(r,label!));
    expect(message(r,'Synthetic '+path)).toBe(true);
    await press(r,'إغلاق الوثيقة');
    expect(message(r,'Synthetic '+path)).toBe(false);
  }
  for(const invalid of [null,{}, {body:5},{body:' '}]){
    await scenario([{path:'/v2/legal/document/privacy',response:invalid}],()=>press(r,'سياسة الخصوصية'));
    expect(message(r,'تعذر فتح الوثيقة')).toBe(true);
  }
  await scenario([{path:'/v2/legal/document/privacy',status:503,response:{}}],()=>press(r,'سياسة الخصوصية'));
  expect(message(r,'تعذر فتح الوثيقة')).toBe(true);
  await act(async()=>{r.update(<LegalLinks origin="http://insecure.invalid"/>)});
  expect(r.root.findAllByType(PatientAction)).toHaveLength(0);
});
