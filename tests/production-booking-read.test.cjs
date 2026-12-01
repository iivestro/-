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
