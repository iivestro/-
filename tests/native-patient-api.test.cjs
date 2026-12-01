const test=require('node:test');
const assert=require('node:assert/strict');
const {createPatientApi}=require('../expo-preview/patient-api.cjs');
const uid='12345678-1234-1234-1234-123456789abc';
const reply=(data,status=200)=>({ok:status>=200&&status<300,status,text:async()=>JSON.stringify(data)});
test('requires explicit environment and publishable key',()=>{
 assert.equal(createPatientApi('other','sb_publishable_test'),null);
 assert.equal(createPatientApi('staging','sb_secret_test'),null);
});
test('staging login and three bounded patient booking queries use only staging',async()=>{
 const calls=[];
 const api=createPatientApi('staging','sb_publishable_test',async(url,init)=>{
  calls.push([url,init]);
  if(url.includes('patient-username-auth'))return reply({login_email:'synthetic@example.invalid'});
  if(url.includes('/auth/v1/token'))return reply({access_token:'synthetic'});
  if(url.endsWith('/auth/v1/user'))return reply({id:uid});
  if(url.includes('/profiles?'))return reply([{role:'patient',approval_status:'approved'}]);
  return reply([{id:'one',status:'pending'}]);
 });
 const session=await api.login('Synthetic Patient','synthetic-password');
 const result=await api.bookings(session,1);
 assert.equal(result.rows.length,3);
 assert.equal(result.hasMore,false);
 assert.ok(calls.every(([url])=>url.startsWith('https://sfaatbfiwwbvobpvhwxo.supabase.co/')));
 assert.ok(calls.slice(-3).every(([url,init])=>url.includes('patient_id=eq.'+uid)&&url.includes('limit=25&offset=25')&&init.headers.Authorization==='Bearer synthetic'));
 assert.deepEqual(result.rows.map(row=>row.id),['doctor:one','center:one','home:one']);
});
test('production rejects a nonpatient profile',async()=>{
 const api=createPatientApi('production','sb_publishable_test',async(url)=>{
  if(url.includes('patient-auth'))return reply({session:{access_token:'synthetic'}});
  if(url.endsWith('/auth/v1/user'))return reply({id:uid});
  return reply([{role:'doctor',approval_status:'approved'}]);
 });
 await assert.rejects(api.login('Synthetic','test'),/forbidden/);
});

test('native request and cancellation preserve user token and never write another patient',async()=>{
 const doc='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',center='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', calls=[];
 const api=createPatientApi('staging','sb_publishable_test',async(url,init)=>{calls.push([url,init]);return reply({success:true});});
 const session={token:'synthetic',userId:uid};
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Baghdad',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 await api.submitBooking(session,{kind:'doctor',id:doc},day,'note');
 await api.submitBooking(session,{kind:'center',id:doc,centerId:center},day);
 await api.cancelBooking(session,{kind:'center',bookingId:doc,status:'pending'});
 assert.equal(calls.length,3);
 assert.equal(JSON.parse(calls[1][1].body).patient_id,uid);
 assert.equal(JSON.parse(calls[2][1].body).p_action,'cancel');
 assert.ok(calls.every(([,init])=>init.headers.Authorization==='Bearer synthetic'));
 await assert.rejects(api.submitBooking(session,{kind:'doctor',id:doc},'2000-01-01'),/invalid_booking/);
 assert.equal(calls.length,3);
});
