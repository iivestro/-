const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const path=require("node:path");
const source=fs.readFileSync(path.join(__dirname,"../assets/js/patient/booking-service.js"),"utf8");
function setup(config){
 const calls=[];
 const context=vm.createContext({URL,AbortSignal,HADER_SUPABASE_CONFIG:config,fetch:async(url,init)=>{
  calls.push({url:String(url),body:JSON.parse(init.body),auth:init.headers.Authorization});
  return {ok:true,json:async()=>({success:true,data:[]})};
 }});
 vm.runInContext(source,context);
 const client={auth:{getSession:async()=>({data:{session:{access_token:"synthetic-jwt"}}})},rpc:async(name)=>{calls.push({rpc:name});return {data:[],error:null};},from:()=>{throw Error("unexpected direct database access");}};
 return {context,client,calls};
}
test("configured read gateway handles schedules and dashboard",async()=>{
 const {context,client,calls}=setup({readApiUrl:"https://example.test/"});
 await context.haderLoadBookingSchedules(client,{kind:"center",id:"fixture"});
 await context.haderLoadAppointmentDashboard(client,"doctor");
 assert.equal(calls[0].url,"https://example.test/v1/read/schedules");
 assert.equal(calls[0].body.kind,"center");
 assert.equal(calls[1].url,"https://example.test/v1/read/appointments");
 assert.equal(calls[1].auth,"Bearer synthetic-jwt");
});
test("configured failure never falls back",async()=>{
 const {context,client,calls}=setup({readApiUrl:"https://example.test/"});
 context.fetch=async()=>({ok:false});
 assert.ok((await context.haderLoadAppointmentDashboard(client,"center")).error);
 assert.deepEqual(calls,[]);
});
test("unconfigured dashboard preserves existing behavior",async()=>{
 const {context,client,calls}=setup({});
 await context.haderLoadAppointmentDashboard(client,"center");
 assert.deepEqual(calls,[{rpc:"center_appointment_dashboard_data"}]);
});
