import {resolveBackendOrigin} from "../mobile-shared/src/api/backend-origin";
import {test} from 'node:test';
import {resolvePushProjectId} from '../mobile-shared/src/api/push-project';
import assert from 'node:assert/strict';
import {createTransport,ApiError} from '../mobile-shared/src/api/transport';
import {stageSession} from '../mobile-shared/src/api/session';
import {readPrivateDocument} from '../mobile-shared/src/api/private-document';
import {patientApi} from '../mobile-shared/src/api/patient';
import {doctorTalkApi} from '../mobile-shared/src/api/doctor-talk';
import {careApi} from '../mobile-shared/src/api/care';
import {portalsFor} from '../mobile-shared/src/audience';
const origin='https://stage.invalid';
const uid='11111111-1111-4111-8111-111111111111', other='22222222-2222-4222-8222-222222222222';
const who=(role:string,id=uid)=>({csrfToken:'csrf-verified',role,account:{id,full_name:'Synthetic'}});
const anonymous={csrfToken:'csrf-anon',role:null,account:null};
function json(v:unknown,status=200){return status===204?new Response(null,{status}):new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json'}})}
type Step={path:string;method?:string;body?:unknown;response:unknown;status?:number};
async function scenario(steps:Step[],fn:()=>Promise<unknown>){
 const original=globalThis.fetch;let index=0;
 globalThis.fetch=async(input,init)=>{
  const expected=steps[index++];assert.ok(expected,'unexpected request');
  const url=new URL(String(input));assert.equal(url.origin,origin);assert.equal(url.pathname+url.search,expected.path);assert.equal(init?.method,expected.method??'GET');assert.equal(init?.credentials,'include');assert.equal(init?.redirect,'error');
  if(expected.method&&expected.method!=='GET'){assert.ok(new Headers(init?.headers).get('X-CSRFToken'));assert.equal(new Headers(init?.headers).get('Origin'),origin);if(expected.body!==undefined)assert.deepEqual(JSON.parse(String(init?.body)),expected.body)}
  return json(expected.response,expected.status??200)
 };
 try{await fn();assert.equal(index,steps.length,'all expected requests must run')}finally{globalThis.fetch=original}
}
const session=(role='patient',id=uid):Step=>({path:'/v2/session',response:who(role,id)});
const page=(results:unknown[])=>({results,next:null,previous:null});
test('patient and pro portals are disjoint and complete',()=>{assert.deepEqual(portalsFor('patient').map(p=>p.id),['patient']);assert.deepEqual(portalsFor('pro').map(p=>p.id),['home-provider','doctor','representative','center']);assert.ok(portalsFor('pro').every(p=>!portalsFor('patient').some(q=>q.id===p.id)))});
test('transport rejects insecure and malformed origins',()=>{for(const url of ['http://stage.invalid','https://user:pw@stage.invalid','https://stage.invalid/path','https://stage.invalid?x=1'])assert.throws(()=>createTransport(url))});
test('transport rejects external, non API and encoded paths before fetch',async()=>{await scenario([],async()=>{const request=createTransport(origin);for(const p of ['https://other.invalid/v2/session','/admin','/v2/%2fadmin','/v2/session#secret','https://u:p@stage.invalid/v2/session'])await assert.rejects(request(p,v=>v))})});
test('write without CSRF fails before network',async()=>scenario([],async()=>{await assert.rejects(createTransport(origin)('/v2/session',v=>v,{method:'POST',body:{}}))}));
test('HTTP error does not expose response body',async()=>scenario([{path:'/v2/bookings',response:{detail:'private'},status:403}],async()=>{await assert.rejects(createTransport(origin)('/v2/bookings',v=>v),e=>e instanceof ApiError&&e.status===403&&!e.message.includes('private'))}));
test('patient registration uses real endpoint and exact payload',async()=>{const body={full_name:'Synthetic',phone:'07700000002',age:24,governorate:'Najaf',password:'Synthetic-only-21!'};await scenario([{path:'/v2/session',response:anonymous},{path:'/v2/patients',method:'POST',body,response:null,status:201}],()=>stageSession(origin,['patient']).register(body))});
test('login verifies cookie-backed identity with second GET',async()=>scenario([{path:'/v2/session',response:anonymous},{path:'/v2/session',response:anonymous},{path:'/v2/session',method:'POST',body:{identifier:'Synthetic',password:'synthetic'},response:who('patient')},session()],async()=>{assert.equal((await stageSession(origin,['patient']).login(' Synthetic ','synthetic')).id,uid)}));
test('wrong-role login invalidates server session',async()=>scenario([{path:'/v2/session',response:anonymous},{path:'/v2/session',response:anonymous},{path:'/v2/session',method:'POST',response:who('doctor')},session('doctor'),session('doctor'),{path:'/v2/session',method:'DELETE',response:null,status:204},{path:'/v2/session',response:anonymous}],async()=>{await assert.rejects(stageSession(origin,['patient']).login('Synthetic','synthetic'))}));
test('foreground identity mismatch denied',async()=>scenario([session('patient',other)],async()=>{await assert.rejects(stageSession(origin,['patient']).verify(uid))}));
test('catalog decoding and encoding Arabic query',async()=>scenario([session(),{path:'/v2/catalog/doctors?q='+encodeURIComponent('طبيب'),response:page([{doctor_id:other,doctor__full_name:'Synthetic Doctor',center_id:null,specialty_name:'General'}])},session()],async()=>{const p=await patientApi(origin,uid).doctors('طبيب');assert.equal(p.items[0]?.id,other);assert.equal(p.more,false)}));
test('doctor appointment sends doctor identifier',async()=>scenario([session(),{path:'/v2/bookings',method:'POST',body:{kind:'doctor',doctor_id:other,requested_date:'2026-12-03'},response:{id:uid},status:201},session()],async()=>{assert.equal(await patientApi(origin,uid).book({id:other,name:'Synthetic',specialty:'',centerId:null},'2026-12-03'),uid)}));
test('center appointment sends center identifier',async()=>scenario([session(),{path:'/v2/bookings',method:'POST',body:{kind:'center',doctor_id:other,center_id:uid,requested_date:'2026-12-03'},response:{id:uid},status:201},session()],()=>patientApi(origin,uid).book({id:other,name:'Synthetic',specialty:'',centerId:uid},'2026-12-03')));
test('wrong account blocks protected reads',async()=>scenario([session('patient',other)],async()=>{await assert.rejects(patientApi(origin,uid).bookings())}));
test('session changes after response prevent data display',async()=>scenario([session(),{path:'/v2/bookings',response:page([])},session('patient',other)],async()=>{await assert.rejects(patientApi(origin,uid).bookings())}));
test('malformed list rejected',async()=>scenario([session(),{path:'/v2/bookings',response:{results:'bad'}}],async()=>{await assert.rejects(patientApi(origin,uid).bookings())}));
test('medical history save uses PUT',async()=>scenario([session(),{path:'/v2/medical/history',method:'PUT',body:{chronic_conditions:'fixture',current_complaints:''},response:{data:{}}},session()],()=>careApi(origin,uid,['patient']).saveHistory('fixture','')));
test('home request accepts manual visit address',async()=>scenario([session(),{path:'/v2/home/requests',method:'POST',body:{provider:other,description:'fixture',address:'test address',contact_phone:'07000000000',selected_services:['fixture service']},response:{id:1},status:201},session()],()=>careApi(origin,uid,['patient']).requestHome(other,'fixture','test address',undefined,'07000000000',['fixture service'])));
test('doctor confirms appointment with actual decision contract',async()=>scenario([session('doctor'),{path:'/v2/bookings/decision',method:'POST',body:{appointment_id:other,kind:'doctor',action:'confirm',appointment_at:'2026-12-03T14:00:00+03:00'},response:{}},session('doctor')],()=>careApi(origin,uid,['doctor']).decision(other,'doctor','confirm','2026-12-03T14:00:00+03:00')));
test('representative visit and provider arrival payloads',async()=>scenario([session('representative'),{path:'/v2/representatives/visits',method:'POST',body:{slot:1},response:{id:2},status:201},session('representative'),session('home_service_provider'),{path:'/v2/home/requests/1',method:'PATCH',body:{status:'accepted',arrival:'2026-12-03T14:00:00+03:00'},response:null,status:204},session('home_service_provider')],async()=>{await careApi(origin,uid,['representative']).visit(1);await careApi(origin,uid,['home_service_provider']).progress(1,{status:'accepted',arrival:'2026-12-03T14:00:00+03:00'})}));
test("clinic reschedule and home quote use existing Django actions", async () => {
  const arrival = "2026-12-05T14:00:00+03:00";
  await scenario([
    session("center_doctor"),
    {path:"/v2/bookings/decision", method:"POST",
     body:{appointment_id:other, kind:"center", action:"reschedule", appointment_at:arrival}, response:{}},
    session("center_doctor"),
    session("home_service_provider"),
    {path:"/v2/home/requests/1", method:"PATCH", body:{status:"quoted", arrival, quoted_price:12000},
     response:null, status:204},
    session("home_service_provider"),
    session(),
    {path:"/v2/home/requests/1/decision", method:"POST", body:{status:"cancelled"}, response:null, status:204},
    session(),
  ], async () => {
    await careApi(origin,uid,["center_doctor"]).decision(other,"center","reschedule",arrival);
    await careApi(origin,uid,["home_service_provider"]).progress(1,{status:"quoted",arrival,quoted_price:12000});
    await careApi(origin,uid,["patient"]).homeDecision(1,"cancelled");
  });
});
test('retired emergency role cannot restore or verify an app session',async()=>scenario([session('emergency_doctor'),session('emergency_doctor')],async()=>{const client=stageSession(origin,['doctor','center_doctor','medical_center','representative','home_service_provider']);assert.equal(await client.restore(),null);await assert.rejects(client.verify(uid),/Session changed/)}));
test('retired chat operations are absent from the shared app client',()=>{const api=careApi(origin,uid,['patient']);for(const key of ['chats','createChat','messages','send','claim','close','image','uploadImage'])assert.equal(Object.hasOwn(api,key),false)});
test('push register and unregister are scoped to authenticated account',async()=>{const expo='ExpoPushToken[synthetic_fixture]';await scenario([session(),{path:'/v2/notifications/devices',method:'PUT',body:{expo},response:null,status:204},session(),session(),{path:'/v2/notifications/devices',method:'DELETE',body:{expo},response:null,status:204},session()],async()=>{const a=careApi(origin,uid,['patient']);await a.registerDevice(expo);await a.unregisterDevice(expo)})});
test('support deletion request is not represented as account deletion',async()=>scenario([session(),{path:'/v2/support',method:'POST',body:{subject:'طلب حذف الحساب',body:'fixture'},response:{id:1},status:201},session()],()=>careApi(origin,uid,['patient']).ticket('طلب حذف الحساب','fixture')));

test('nearest doctors request is scoped, filters centers and sorts distance',async()=>scenario([session(),{path:'/v2/providers/nearby?kind=doctors',method:'POST',body:{latitude:32,longitude:44},response:[{account_id:uid,account__full_name:'Far',account__role:'doctor',distance_km:3},{account_id:other,account__full_name:'Near',account__role:'doctor',distance_km:1},{account__role:'medical_center'}]},session()],async()=>{assert.deepEqual((await patientApi(origin,uid).nearby(32,44)).map(x=>x.distanceKm),[1,3])}));
test('cancel sends correct booking kind and verifies response',async()=>scenario([session(),{path:'/v2/bookings/decision',method:'POST',body:{kind:'center',appointment_id:other,action:'cancel'},response:{id:other,status:'cancelled'}},session()],async()=>{assert.equal(await patientApi(origin,uid).cancel({id:other,day:'2026-12-03',status:'confirmed',time:'',kind:'center',provider:'Synthetic'}),null)}));
test('completed booking cannot be cancelled',async()=>scenario([],async()=>{await assert.rejects(async()=>patientApi(origin,uid).cancel({id:other,day:'2026-12-03',status:'completed',time:'',kind:'doctor',provider:'Synthetic'}))}));
test('wrong owner session blocks cancellation',async()=>scenario([session('patient',other)],async()=>{await assert.rejects(patientApi(origin,uid).cancel({id:other,day:'2026-12-03',status:'pending',time:'',kind:'doctor',provider:'Synthetic'}))}));

test('cancellation must return matching booking and cancelled state',async()=>scenario([session(),{path:'/v2/bookings/decision',method:'POST',response:{id:other,status:'confirmed'}}],async()=>{await assert.rejects(patientApi(origin,uid).cancel({id:other,day:'2026-12-03',status:'pending',time:'',kind:'doctor',provider:'Synthetic'}))}));
test('invalid location never reaches network',async()=>scenario([],async()=>{assert.throws(()=>patientApi(origin,uid).nearby(91,44));assert.throws(()=>patientApi(origin,uid).nearby(NaN,44))}));
test('invalid booking kind fails closed',async()=>scenario([session(),{path:'/v2/bookings',response:page([{id:uid,requested_date:'2026-12-03',status:'pending',kind:'invalid'}])}],async()=>{await assert.rejects(patientApi(origin,uid).bookings())}));
test('doctor role changing to center doctor blocks exact role verification',async()=>scenario([session('center_doctor')],async()=>{await assert.rejects(stageSession(origin,['doctor']).verify(uid))}));
test('medical image redirect rejected even for same origin',async()=>{const original=globalThis.fetch;let n=0;globalThis.fetch=async()=>{if(++n===1)return json(who('patient'));const response=new Response(new Blob(['fake'],{type:'image/png'}),{headers:{'content-type':'image/png'}});Object.defineProperty(response,'url',{value:origin+'/v2/unexpected'});return response};try{await assert.rejects(careApi(origin,uid,['patient']).recordFile(other,'image/png'));assert.equal(n,2)}finally{globalThis.fetch=original}});


test('restore reads existing Django session and scopes it to the selected portal',async()=>{
 await scenario([session('patient'),session('center_doctor'),session('representative'),
                 {path:'/v2/session',response:anonymous}],async()=>{
  assert.equal((await stageSession(origin,['patient']).restore())?.id,uid);
  assert.equal((await stageSession(origin,['doctor','center_doctor']).restore())?.role,'center_doctor');
  assert.equal(await stageSession(origin,['doctor']).restore(),null);
  assert.equal(await stageSession(origin,['patient']).restore(),null);
 });
});

const documentType = 'application/pdf';
const pdfBytes = '%PDF-1.4\n% synthetic contract fixture';
function documentResponse(bytes=pdfBytes) {
  return new Response(bytes, {headers:{'Content-Type':'application/octet-stream',
    'Content-Length':String(Buffer.byteLength(bytes))}});
}

async function documentScenario(fn: () => Promise<unknown>) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'FileReader');
  class PortableReader {
    result: string | null = null;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    readAsDataURL(blob: Blob) {
      void blob.arrayBuffer().then(bytes => {
        this.result = 'data:application/octet-stream;base64,' + Buffer.from(bytes).toString('base64');
        this.onload?.();
      }, () => this.onerror?.());
    }
  }
  Object.defineProperty(globalThis, 'FileReader', {configurable: true, value: PortableReader});
  try {await fn()} finally {
    if (saved) Object.defineProperty(globalThis, 'FileReader', saved);
    else Reflect.deleteProperty(globalThis, 'FileReader');
  }
}

test('private record and visit PDF use only scoped same-origin URLs', async () => documentScenario(async () => {
  const original = globalThis.fetch;
  const paths: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, origin);
    if (url.pathname === '/v2/session') return json(who('patient'));
    paths.push(url.pathname);
    assert.equal(init?.credentials, 'include');
    assert.equal(init?.cache, 'no-store');
    assert.equal(init?.redirect, 'error');
    return documentResponse();
  };
  try {
    const api = careApi(origin, uid, ['patient']);
    const expected = {mime: documentType, base64: Buffer.from(pdfBytes).toString('base64')};
    assert.deepEqual(await api.recordFile(other, documentType), expected);
    assert.deepEqual(await api.homeFile(15, other, documentType), expected);
    await assert.rejects(async()=>api.recordFile('../../elsewhere', documentType));
    assert.deepEqual(paths, ['/v2/medical/records/'+other, '/v2/home/requests/15/files/'+other]);
  } finally {globalThis.fetch = original;}
}));

test('clinical chart keeps the patient and file scoped and rejects a changed clinician session', async () => documentScenario(async () => {
  const original = globalThis.fetch;
  let sessions = 0;
  let downloaded = false;
  globalThis.fetch = async input => {
    const url = new URL(String(input));
    if (url.pathname === '/v2/session') return json(who('doctor', ++sessions >= 4 ? other : uid));
    if (url.pathname === '/v2/clinical/patients/'+other+'/records') return json(page([{id:uid}]));
    assert.equal(url.pathname, '/v2/clinical/patients/'+other+'/records/'+uid);
    downloaded = true;
    return documentResponse();
  };
  try {
    const api = careApi(origin, uid, ['doctor']);
    assert.equal((await api.clinicalFiles(other)).items[0]?.id, uid);
    await assert.rejects(api.clinicalFile(other, uid, documentType), /Session changed/);
    assert.equal(downloaded, true);
  } finally {globalThis.fetch = original;}
}));

test('clinical PDF rejects a mismatched signature, excess length and a redirect', async () => documentScenario(async () => {
  const original = globalThis.fetch;
  const oversized = documentResponse();
  oversized.headers.set('content-length', String(11 * 1024 * 1024));
  const redirected = documentResponse();
  Object.defineProperty(redirected, 'url', {value: origin+'/v2/incorrect'});
  try {
    for (const reply of [documentResponse('not a pdf'), oversized, redirected, new Response('', {status:404})]) {
      globalThis.fetch = async input => String(input).endsWith('/v2/session') ? json(who('patient')) : reply;
      await assert.rejects(careApi(origin, uid, ['patient']).recordFile(other, documentType));
    }
  } finally {globalThis.fetch = original;}
}));

test('managed clinics follow only local validated cursors', async () => {
  const rows = [{doctor_id:other,doctor__full_name:'Synthetic clinician'}];
  await scenario([session('medical_center'),
    {path:'/v2/clinics/managed',response:{results:rows,next:origin+'/v2/clinics/managed?cursor=fake%3D%3D'}},
    session('medical_center'),session('medical_center'),
    {path:'/v2/clinics/managed?cursor=fake%3D%3D',response:{results:[],next:null}},session('medical_center')],
    async () => {
      const client = careApi(origin,uid,['medical_center']);
      const first = await client.managedClinics();
      assert.deepEqual(first,{items:[{id:other,name:'Synthetic clinician'}],nextCursor:'fake=='});
      assert.deepEqual(await client.managedClinics(first.nextCursor??undefined),{items:[],nextCursor:null});
    });
});

test('HADER Pro reads and updates quota without dropping weekday overrides', async () => {
  const path = '/v2/clinics/'+other+'/schedule';
  const payload = {daily_limit:4,shifts:[{weekday:0,starts:'08:00:00',ends:'13:00:00',daily_limit:2,is_available:true}]};
  await scenario([session('doctor'),{path,response:payload},session('doctor'),session('doctor'),
    {path,method:'PUT',body:{...payload,daily_limit:6},status:204,response:null},session('doctor')],
    async () => {
      const client = careApi(origin,uid,['doctor']);
      const loaded = await client.clinicSchedule(other);
      assert.deepEqual(loaded,payload);
      await client.saveClinicSchedule(other,{...loaded,daily_limit:6});
    });
});

test("packaged builds select only an explicitly configured HTTPS production origin", () => {
  const production = "https://hader.invalid";
  assert.equal(resolveBackendOrigin(production + "/"), production);
  assert.equal(resolveBackendOrigin(production), production);
  for (const invalid of [undefined, "http://hader.invalid", production + "/api",
    production + "?secret=1", "https://user@hader.invalid", {origin: production}, null, ""]) {
    assert.equal(resolveBackendOrigin(invalid), undefined);
  }
});

test('representative registration submits directly for admin approval using CSRF',async()=>{
 const signup={full_name:'Synthetic Rep Name',phone:'07700000002',governorate:'Najaf',employer_type:'company' as const,employer_name:'Synthetic',email:'rep@stage.invalid',password:'Synthetic-only-21!'};
 await scenario([{path:'/v2/session',response:anonymous},{path:'/v2/representatives/register',method:'POST',body:signup,response:null,status:202}],()=>stageSession(origin,['representative']).registerRepresentative(signup));
 await scenario([],async()=>{await assert.rejects(stageSession(origin,['patient']).registerRepresentative(signup));await assert.rejects(stageSession(origin,['doctor']).registerRepresentative(signup))});
 await scenario([session('doctor')],async()=>{await assert.rejects(stageSession(origin,['representative']).registerRepresentative(signup))});
 assert.equal(Object.hasOwn(stageSession(origin,['representative']),'verifyRepresentative'),false);
 assert.equal(Object.hasOwn(stageSession(origin,['doctor']),'activateInvitation'),false);
});

test('Expo push project requires a valid UUID and consistent linked identity',()=>{
 const a='12345678-1234-4234-8234-123456789abc', b='12345678-1234-4234-8234-123456789abd';
 assert.equal(resolvePushProjectId(a,undefined),a);
 assert.equal(resolvePushProjectId(a.toUpperCase(),a),a);
 assert.equal(resolvePushProjectId(undefined,null,''),undefined);
 for(const bad of ['project-name','https://example.invalid','00000000-0000-0000-0000-000000000000',42])assert.equal(resolvePushProjectId(bad),undefined);
 assert.equal(resolvePushProjectId(a,b),undefined);
});

test('patient booking cancellation forwards the reason',async()=>scenario([session(),{path:'/v2/bookings/decision',method:'POST',body:{kind:'center',appointment_id:other,action:'cancel',cancellation_reason:'fixture reason'},response:{id:other,status:'cancelled',cancellation_reason:'fixture reason'}},session()],async()=>{assert.equal(await patientApi(origin,uid).cancel({id:other,day:'2026-12-03',status:'confirmed',time:'',kind:'center',provider:'Synthetic'},' fixture reason '),null)}));
test('patient home cancellation forwards the reason',async()=>scenario([session(),{path:'/v2/home/requests/1/decision',method:'POST',body:{status:'cancelled',cancellation_reason:'fixture reason'},response:null,status:204},session()],()=>careApi(origin,uid,['patient']).homeDecision(1,'cancelled',' fixture reason ')));


test('transport rejects non-JSON successful responses and oversized JSON',async()=>{
 const original=globalThis.fetch;
 try{
  for(const reply of [
   new Response('{"ok":true}',{headers:{'content-type':'text/html'}}),
   new Response('{"ok":true}',{headers:{'content-type':'application/json','content-length':'2097153'}}),
   new Response(JSON.stringify('x'.repeat(2097153)),{headers:{'content-type':'application/json'}})
  ]){
   globalThis.fetch=async()=>reply;
   await assert.rejects(createTransport(origin)('/v2/session',v=>v));
  }
 }finally{globalThis.fetch=original}
});
test('private document rejects unsafe routes before checking credentials',async()=>{
 for(const url of ['http://stage.invalid/v2/file','https://u:p@stage.invalid/v2/file','https://stage.invalid/admin','https://stage.invalid/v2/file#fragment']){
  await assert.rejects(readPrivateDocument(new URL(url),'application/pdf',async()=>{assert.fail('unexpected session check')}));
 }
});
test('login rejects changed role even if both roles belong to the same portal',async()=>scenario([
 {path:'/v2/session',response:anonymous},{path:'/v2/session',response:anonymous},
 {path:'/v2/session',method:'POST',response:who('doctor')},session('center_doctor'),
 session('center_doctor'),{path:'/v2/session',method:'DELETE',response:null,status:204},
 {path:'/v2/session',response:anonymous}
],async()=>{await assert.rejects(stageSession(origin,['doctor','center_doctor']).login('Synthetic','synthetic'))}));

import {checkPlayIntegrity} from '../mobile-shared/src/api/play-integrity';
test('Play integrity adapter forwards only server challenge and opaque proof',async()=>{
 const app_id='com.hader.patient',nonce='A'.repeat(43),request_hash='B'.repeat(43);
 const calls:string[]=[];
 const provider={prepareIntegrityTokenProviderAsync:async(n:string)=>{calls.push(n)},requestIntegrityCheckAsync:async(h:string)=>{calls.push(h);return 'synthetic-proof'}};
 await scenario([
  {path:'/v2/integrity/play/challenge',method:'POST',body:{app_id},response:{nonce,request_hash,expires_in:120}},
  {path:'/v2/integrity/play/verify',method:'POST',body:{app_id,nonce,token:'synthetic-proof'},response:{verified:true}}
 ],()=>checkPlayIntegrity(origin,app_id,'123456789',async()=>'csrf-verified',provider));
 assert.deepEqual(calls,['123456789',request_hash]);
});

import {isOnboardingEmail} from '../mobile-shared/src/api/email-validation';
test('representative email shape remains compatible with existing registration rules',()=>{
 for(const value of ['a@b.c','rep+clinic@example.com','rep@sub.example.com','a@b..c','a@b.c.','a@.b.c','a'.repeat(146)+'@b.c']){
  assert.equal(isOnboardingEmail(value),true,value);
 }
 for(const value of ['','@b.c','a@.c','a@b.','a@b','a@@b.c','a@b.c@d.e','a b@c.d','a@b.c\n','a@b.\u00a0c','a'.repeat(147)+'@b.c','a@'+'x'.repeat(100000)]){
  assert.equal(isOnboardingEmail(value),false,value.slice(0,40));
 }
});

test('doctor talk requires the current consent proof and verifies the same session on completion', async () => {
 const contract = '/v2/talk-to-doctor';
 const terms = {title:'إقرار',text:'نص اصطناعي',version:'1',proof:'synthetic-signed-proof'};
 await scenario([
  {path:contract,response:{enabled:true,available:true,room:null,terms}},session(),session(),
  {path:contract+'/rooms',method:'POST',body:{agreed:true,proof:terms.proof},response:{id:other,started:false},status:201},
  session(),
 ],async()=>{
  const api=doctorTalkApi(origin,uid,false);
  const status=await api.status();
  assert.ok(status.terms);
  assert.deepEqual(status.terms,terms);
  await api.start(status.terms);
 });
});
test('doctor talk conceals a room response after the professional session changes', async () => {
 await scenario([
  {path:'/v2/talk-to-doctor',response:{enabled:true,available:false,room:{id:other,started:true},terms:null}},
  session('talk_doctor',other),
 ],async()=>{await assert.rejects(doctorTalkApi(origin,uid,true).status(),/Session changed/)});
});

test('only a dedicated chat account can receive the professional chat status', async () => {
 const status={enabled:true,available:false,room:null,terms:null};
 for(const role of ['doctor','center_doctor','talk_doctor']){
  await scenario([{path:'/v2/talk-to-doctor',response:status},session(role)],async()=>{
   const result=doctorTalkApi(origin,uid,true).status();
   if(role==='talk_doctor')assert.deepEqual(await result,status);
   else await assert.rejects(result,/Session changed/);
  });
 }
});

test('home request sends consented rounded GPS with required address',async()=>scenario([
 session(),{path:'/v2/home/requests',method:'POST',body:{provider:other,description:'fixture',address:'test address',contact_phone:'07000000000',selected_services:['fixture service'],latitude:'32.123457',longitude:'44.123457'},response:{id:1},status:201},session()
],()=>careApi(origin,uid,['patient']).requestHome(other,'fixture','test address',{latitude:32.123456789,longitude:44.123456789},'07000000000',['fixture service'])));
test('invalid home GPS and missing visit address never reach the network',async()=>scenario([],async()=>{
 const api=careApi(origin,uid,['patient']);
 const phone='07000000000';
 const services=['fixture service'];
 assert.throws(()=>api.requestHome(other,'fixture','test address',{latitude:91,longitude:44},phone,services),/Invalid|latitude|location/i);
 assert.throws(()=>api.requestHome(other,'fixture','test address',{latitude:32,longitude:NaN},phone,services),/Invalid|longitude|location/i);
 assert.throws(()=>api.requestHome(other,'fixture','',undefined,phone,services),/Visit address required/);
}));

test('home request rejects missing or invalid contact phone',async()=>scenario([],async()=>{
 const api=careApi(origin,uid,['patient']);
 assert.throws(()=>api.requestHome(other,'fixture','test address',undefined,undefined,['fixture service']),/Invalid contact phone/);
 assert.throws(()=>api.requestHome(other,'fixture','test address',undefined,'123',['fixture service']),/Invalid contact phone/);
}));

test('home request rejects missing or excessive selected services',async()=>scenario([],async()=>{
 const api=careApi(origin,uid,['patient']);
 const phone='07000000000';
 assert.throws(()=>api.requestHome(other,'fixture','test address',undefined,phone,[]),/Select home services/);
 assert.throws(()=>api.requestHome(other,'fixture','test address',undefined,phone,Array.from({length:51},(_,i)=>String(i))),/Select home services/);
}));

import {ambulanceApi,validAmbulancePhone} from '../mobile-shared/src/api/ambulance';
test('ambulance phone supports short, local, and international numbers without URL injection',()=>{
 for(const phone of ['1','12345','021234567','07000000000','+9647700000000','123456789012345'])assert.equal(validAmbulancePhone(phone),true);
 for(const phone of ['','+','123#','tel:123','123;45','+123\n','1234567890123456','12 34','++123'])assert.equal(validAmbulancePhone(phone),false);
});
test('ambulance request shares location only through a verified patient session', async()=>{
 for(const phone of ['07000000000','12345','021234567','+9647700000000']) await scenario([session(),{path:'/v2/ambulance/requests',method:'POST',body:{hospital:other,name:'Fixture',latitude:'32.123457',longitude:'44.000000',consent:true},response:{id:other,phone},status:201},session()],async()=>{
  const row=await ambulanceApi(origin,uid,'patient').send(other,'Fixture',32.1234567,44);
  assert.equal(row.phone,phone);
 });
});
test('hospital request list never exposes a response after a changed session',async()=>{
 await scenario([session('hospital'),{path:'/v2/ambulance/requests',response:[{id:other,name:'Fixture',latitude:'32',longitude:'44',status:'pending',created_at:'2026-12-26'}]},session('hospital',other)],async()=>{
  await assert.rejects(ambulanceApi(origin,uid,'hospital').requests(),/Session changed/);
 });
});

test('booking compatibility accepts known days on older and updated servers',async()=>{
 const doctor={id:other,name:'Fixture',specialty:'Internal',centerId:null};
 const days=[{day:'2026-12-26',status:'available'},{day:'2026-12-27',status:'closed'}];
 for(const booking_days of [days,[...days,{day:'2026-12-28',status:'available'}]]){
  await scenario([session(),{path:'/v2/clinics/'+other+'/schedule',response:{booking_days}},session()],async()=>{
   assert.deepEqual(await patientApi(origin,uid).bookingDays(doctor),booking_days);
  });
 }
 await scenario([session(),{path:'/v2/clinics/'+other+'/schedule',response:{booking_days:[days[0],days[0]]}}],async()=>{
  await assert.rejects(patientApi(origin,uid).bookingDays(doctor));
 });
});

test('directory retains public doctor details from catalog and nearby',async()=>{
 const fields={qualification:'MD',bio:'Fixture biography',experience_years:10,consultation_fee:'15000.00',practice__name:'Clinic',practice__address:'Najaf'};
 await scenario([session(),{path:'/v2/catalog/doctors?q=',response:page([{doctor_id:other,doctor__full_name:'Doctor',center_id:null,...fields}])},session()],async()=>{
  const d=(await patientApi(origin,uid).doctors()).items[0]!;
  assert.equal(d.qualification,'MD');assert.equal(d.bio,'Fixture biography');
  assert.equal(d.experience,'10');assert.equal(d.fee,'15000.00');assert.equal(d.address,'Najaf');
 });
 await scenario([session(),{path:'/v2/providers/nearby?kind=doctors',method:'POST',response:[{account_id:other,account__full_name:'Doctor',account__role:'doctor',distance_km:1,...fields}]},session()],async()=>{
  assert.equal((await patientApi(origin,uid).nearby(32,44))[0]?.qualification,'MD');
 });
});

test('professional profile and center overview are read-only and scoped',async()=>{
 const profile={name:'Fixture Center',city:'Najaf'};
 const totals={doctors:1,bookings:3,today_bookings:2,pending:1,confirmed:2};
 const doctor={id:other,name:'Fixture doctor',specialty:'Internal',bookings:3,today_bookings:2,pending:1,confirmed:2,daily_limit:20,shifts:[]};
 const client=careApi(origin,uid,['medical_center']);
 await scenario([session('medical_center'),{path:'/v2/clinics/profile',response:profile},session('medical_center'),
  session('medical_center'),{path:'/v2/clinics/center-overview',response:{profile,totals,results:[doctor],next:null}},session('medical_center')],async()=>{
  assert.deepEqual(await client.professionalProfile(),profile);
  const result=await client.centerOverview();assert.equal(result.totals.bookings,3);assert.equal(result.doctors[0]?.id,other);
 });
 await scenario([session('doctor')],async()=>{await assert.rejects(client.centerOverview())});
});
