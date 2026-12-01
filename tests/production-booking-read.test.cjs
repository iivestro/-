const test=require("node:test");
const assert=require("node:assert/strict");
const vm=require("node:vm");
const fs=require("node:fs");
const path=require("node:path");
const source=fs.readFileSync(path.join(__dirname,"../assets/js/api/booking-read.js"),"utf8");
function setup(config,fail=false){
 const calls=[];
 const ctx=vm.createContext({URL,AbortSignal,HADER_SUPABASE_CONFIG:config,fetch:async(url,init)=>{
  calls.push(["fetch",String(url),JSON.parse(init.body)]);
  return {ok:!fail,json:async()=>({success:true,data:[{is_available:true},{is_available:false}]})};
 }});
 vm.runInContext(source,ctx);
 const result={data:[],error:null};
 const query={select(fields){calls.push(["select",fields]);return this;},eq(field,value){calls.push(["eq",field,value]);return this;},then(resolve){resolve(result);}};
 const client={auth:{getSession:async()=>({data:{session:{access_token:"synthetic-token"}}})},from(name){calls.push(["table",name]);return query;},rpc:async(name)=>{calls.push(["rpc",name]);return result;}};
 return {ctx,client,calls};
}
test("original schedule queries preserved exactly when disabled",async()=>{
 const {ctx,client,calls}=setup({});
 await ctx.haderReadDoctorSchedules(client,"center","fixture");
 assert.equal(calls[0][1],"center_doctor_schedules");
 assert.deepEqual(calls.slice(-2),[["eq","center_doctor_id","fixture"],["eq","is_available",true]]);
 calls.length=0;
 await ctx.haderReadDoctorSchedules(client,"doctor","fixture");
 assert.deepEqual(calls.slice(-1),[["eq","doctor_id","fixture"]]);
});
test("configured read transport filters center availability",async()=>{
 const {ctx,client,calls}=setup({readApiUrl:"https://example.test/"});
 const result=await ctx.haderReadDoctorSchedules(client,"center","fixture");
 assert.equal(result.data.length,1);
 assert.equal(calls[0][1],"https://example.test/v1/read/schedules");
 await ctx.haderLoadAppointmentDashboard(client,"doctor");
 assert.equal(calls[1][1],"https://example.test/v1/read/appointments");
 assert.equal(calls.length,2);
});
test("no fallback after configured failure",async()=>{
 const {ctx,client,calls}=setup({readApiUrl:"https://example.test/"},true);
 assert.ok((await ctx.haderLoadAppointmentDashboard(client,"center")).error);
 assert.equal(calls.length,1);
});

test("invalid gateway configuration never sends a session token",async()=>{
 for(const url of ["http://example.test/","https://user:pass@example.test/","https://example.test/path","https://example.test/?x=1","https://example.test/#fragment"]){
  const {ctx,client,calls}=setup({readApiUrl:url});
  let sessionCalls=0;
  client.auth.getSession=async()=>{sessionCalls++;return {data:{session:{access_token:"synthetic-token"}}};};
  assert.ok((await ctx.haderLoadAppointmentDashboard(client,"doctor")).error);
  assert.equal(sessionCalls,0);
  assert.equal(calls.length,0);
 }
});
test("missing or expired session never contacts gateway or direct RPC",async()=>{
 const {ctx,client,calls}=setup({readApiUrl:"https://example.test/"});
 for(const session of [null,{}, {access_token:""}]){
  client.auth.getSession=async()=>({data:{session}});
  assert.ok((await ctx.haderLoadAppointmentDashboard(client,"doctor")).error);
 }
 client.auth.getSession=async()=>({data:{session:{access_token:"synthetic-token"}},error:new Error("expired")});
 assert.ok((await ctx.haderLoadAppointmentDashboard(client,"doctor")).error);
 assert.equal(calls.length,0);
});
test("legacy dashboards use the original role-specific RPC",async()=>{
 const {ctx,client,calls}=setup({});
 await ctx.haderLoadAppointmentDashboard(client,"doctor");
 await ctx.haderLoadAppointmentDashboard(client,"center");
 assert.deepEqual(calls,[["rpc","independent_doctor_appointment_dashboard_data"],["rpc","center_appointment_dashboard_data"]]);
});
test("authenticated transport forbids redirects and caches and fails closed on malformed responses",async()=>{
 const {ctx,client,calls}=setup({readApiUrl:"https://example.test/"});
 ctx.fetch=async(url,init)=>{
  calls.push([String(url),init]);
  return {ok:true,json:async()=>({success:true,data:{unexpected:true}})};
 };
 const result=await ctx.haderLoadAppointmentDashboard(client,"doctor");
 assert.ok(result.error);
 assert.equal(calls.length,1);
 const [url,init]=calls[0];
 assert.equal(url,"https://example.test/v1/read/appointments");
 assert.equal(init.headers.Authorization,"Bearer synthetic-token");
 assert.equal(init.redirect,"error");
 assert.equal(init.cache,"no-store");
 assert.equal(init.credentials,"omit");
 assert.equal(init.method,"POST");
});
