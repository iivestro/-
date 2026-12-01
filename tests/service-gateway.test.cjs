const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync("assets/js/pages/service-gateway.js","utf8");
function setup(url,fetcher) {
 let calls=0;
 const client={rpc:async()=>{calls++;return {data:[],error:null}},auth:{getSession:async()=>({data:{session:{access_token:"synthetic"}}})}};
 const sandbox={HADER_SUPABASE_CONFIG:{servicesApiUrl:url},URL,AbortSignal,fetch:fetcher};
 vm.runInNewContext(source,sandbox);
 return {client,rpc:sandbox.haderServiceRpc,calls:()=>calls};
}
test("unconfigured candidate preserves current RPC behavior",async()=>{
 const t=setup(undefined,()=>{throw Error("unexpected")});
 const r=await t.rpc(t.client,"patient_visit_action",{p_action:"queue_my",p_data:{}});
 assert.equal(r.error,null);assert.equal(t.calls(),1);
});
test("configured request uses fixed path and scoped token",async()=>{
 const t=setup("https://example.invalid/",async(url,options)=>{
  assert.equal(url.pathname,"/v1/visit-services");
  assert.equal(options.headers.Authorization,"Bearer synthetic");
  assert.deepEqual(JSON.parse(options.body),{action:"queue_my",data:{}});
  assert.equal(options.redirect,"error");assert.equal(options.cache,"no-store");
  return {ok:true,json:async()=>({success:true,data:[]})};
 });
 const r=await t.rpc(t.client,"patient_visit_action",{p_action:"queue_my",p_data:{}});
 assert.equal(r.error,null);assert.equal(t.calls(),0);
});
test("failed write never falls back",async()=>{
 const t=setup("https://example.invalid/",async()=>{throw Error("network")});
 const r=await t.rpc(t.client,"patient_visit_action",{p_action:"support_create",p_data:{}});
 assert.equal(r.error.code,"unavailable");assert.equal(t.calls(),0);
});
test("unknown routes and insecure origins are rejected",async()=>{
 const t=setup("http://example.invalid/",()=>{throw Error("unexpected")});
 assert.equal((await t.rpc(t.client,"unknown")).error.code,"22023");
 assert.equal((await t.rpc(t.client,"home_service_directory")).error.code,"unavailable");
 assert.equal(t.calls(),0);
});
test("production and staging scripts match; new gateway disabled until verified",()=>{
 for(const path of ["service-gateway.js","home-services-inline-01.js","visit-services-inline-01.js"]){
  assert.equal(fs.readFileSync("assets/js/pages/"+path,"utf8"),fs.readFileSync("balsam-demo/assets/js/pages/"+path,"utf8"));
 }
 for(const path of ["assets/js/supabase-config.js","balsam-demo/assets/js/supabase-config.js"]){
  assert.ok(!fs.readFileSync(path,"utf8").includes("servicesApiUrl"));
 }
});

test("representative action envelope",async()=>{
 const t=setup("https://example.invalid/",async(url,options)=>{
  assert.equal(url.pathname,"/v1/representatives");
  assert.deepEqual(JSON.parse(options.body),{action:"book_rep_visit",data:{p_slot_id:"synthetic",p_notes:null}});
  return {ok:true,json:async()=>({success:true,data:"synthetic"})};
 });
 assert.equal((await t.rpc(t.client,"book_rep_visit",{p_slot_id:"synthetic",p_notes:null})).data,"synthetic");
 assert.equal(t.calls(),0);
});
test("private services never use direct RPC fallback",async()=>{
 const t=setup(undefined,()=>{throw Error("unexpected")});
 for(const name of ["medical_history","medical_records","emergency_doctor"])assert.equal((await t.rpc(t.client,name)).error.code,"22023");
 assert.equal(t.calls(),0);
});

test("home care uses separate rollout configuration and exact envelope",async()=>{
 const client={rpc:async()=>({data:"direct",error:null}),auth:{getSession:async()=>({data:{session:{access_token:"synthetic"}}})}};
 const paths=[];
 const sandbox={HADER_SUPABASE_CONFIG:{servicesApiUrl:"https://example.invalid/",homeApiUrl:"https://home.example.invalid/"},URL,AbortSignal,fetch:async(url,options)=>{
  paths.push(url.href);
  assert.deepEqual(JSON.parse(options.body),{action:"home_service_accept_saved",data:{p_request:"synthetic"}});
  return {ok:true,json:async()=>({success:true,data:null})};
 }};
 vm.runInNewContext(source,sandbox);
 const result=await sandbox.haderServiceRpc(client,"home_service_accept_saved",{p_request:"synthetic"});
 assert.equal(result.error,null);
 assert.deepEqual(paths,["https://home.example.invalid/v1/home-services/patient"]);
 delete sandbox.HADER_SUPABASE_CONFIG.homeApiUrl;
 assert.equal((await sandbox.haderServiceRpc(client,"home_service_accept_saved",{p_request:"synthetic"})).data,"direct");
});
test("home gateway stays disabled in both configs",()=>{
 for(const path of ["assets/js/supabase-config.js","balsam-demo/assets/js/supabase-config.js"])
  assert.ok(!fs.readFileSync(path,"utf8").includes("homeApiUrl"));
});
