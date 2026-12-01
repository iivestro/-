"use strict";
// Opt-in after the new backend is deployed and verified. Never retry through RPC after a gateway call.
async function haderServiceRpc(client, rpc, args={}) {
 const routes={patient_visit_action:"/v1/visit-services",home_service_directory:"/v1/home-services/directory"};
 if(!Object.hasOwn(routes,rpc))return {data:null,error:{code:"22023",message:"تعذر تنفيذ الطلب."}};
 const configured=globalThis.HADER_SUPABASE_CONFIG?.servicesApiUrl;
 if(!configured)return client.rpc(rpc,args);
 try {
  const base=new URL(configured);
  if(base.protocol!=="https:"||base.username||base.password||base.search||base.hash||base.pathname!=="/")throw Error("invalid_gateway");
  const {data:{session},error}=await client.auth.getSession();
  if(error||!session?.access_token)return {data:null,error:{code:"42501",message:"انتهت جلسة الدخول."}};
  const payload=rpc==="patient_visit_action"?{action:args.p_action,data:args.p_data}:args;
  const response=await fetch(new URL(routes[rpc],base),{method:"POST",redirect:"error",cache:"no-store",credentials:"omit",headers:{"Authorization":"Bearer "+session.access_token,"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(30000)});
  if(!response.ok)return {data:null,error:{code:[401,403].includes(response.status)?"42501":[400,409,422,429].includes(response.status)?"22023":"unavailable",message:"تعذر تنفيذ الطلب. تحقق من حسابك وحالة الطلب."}};
  const result=await response.json();
  if(result?.success!==true||!Object.hasOwn(result,"data"))throw Error("invalid_response");
  return {data:result.data,error:null};
 }catch{return {data:null,error:{code:"unavailable",message:"تعذر تأكيد العملية. حدّث القائمة قبل إعادة المحاولة."}};}
}
