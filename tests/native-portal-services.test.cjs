const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("../web/portals/node_modules/typescript");
const source = fs.readFileSync(path.join(__dirname,"../src/shared/api/native-portal-services.ts"),"utf8");
const compiled = ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
function setup() {
  const calls=[];
  const context=vm.createContext({URLSearchParams});
  vm.runInContext(compiled+"\nglobalThis.Services=HaderNativeServices;",context);
  return {calls, services:new context.Services({request:async(...args)=>{calls.push(JSON.parse(JSON.stringify(args)));return null;}})};
}
const id="12345678-1234-1234-1234-123456789abc";
test("explicit native service routes for all portal roles",async()=>{
  const {services:s,calls}=setup();
  await s.login("synthetic","test");
  await s.createBooking({kind:"doctor",doctor_id:id,requested_date:"2027-01-01"});
  await s.schedules(id);
  await s.clinicalRecords(id);
  await s.bookRepresentativeVisit(3);
  await s.decideRepresentativeVisit(4,{status:"approved",entry_time:"10:00"});
  await s.createHomeRequest({provider:id,description:"synthetic",address:"test"});
  await s.updateHomeRequest(5,{status:"results_ready",result:"test"});
  await s.decideHomeRequest(5,"confirmed");
  await s.sendChat(6,"test");
  await s.closeChat(6);
  await s.publishOffer("center","test");
  await s.markNoticeRead(7);
  await s.renew(id,"2027-01-01","2027-02-01");
  await s.updatePhone(id,"07700000000");
  assert.deepEqual(calls.map(([url,method])=>[url,method||"GET"]),[
    ["/v2/session","POST"],["/v2/bookings","POST"],["/v2/clinics/"+id+"/schedule","GET"],
    ["/v2/clinical/patients/"+id+"/records","GET"],["/v2/representatives/visits","POST"],
    ["/v2/representatives/visits/4","PATCH"],["/v2/home/requests","POST"],["/v2/home/requests/5","PATCH"],
    ["/v2/home/requests/5/decision","POST"],["/v2/emergency/chats/6/messages","POST"],
    ["/v2/emergency/chats/6/messages","DELETE"],["/v2/offers","POST"],
    ["/v2/notifications/7/read","PUT"],["/v2/admin/subscriptions/"+id,"PUT"],["/v2/admin/profiles/"+id+"/phone","PUT"]
  ]);
  assert.deepEqual(calls[4][2],{slot:3});
  assert.deepEqual(calls[8][2],{status:"confirmed"});
});
test("path identifiers cannot inject routes",()=>{
  const {services:s,calls}=setup();
  assert.throws(()=>s.schedules("../session"),/Invalid native UUID/);
  assert.throws(()=>s.chatMessages(-1),/Invalid native numeric ID/);
  assert.throws(()=>s.markNoticeRead(1.2),/Invalid native numeric ID/);
  assert.equal(calls.length,0);
});
