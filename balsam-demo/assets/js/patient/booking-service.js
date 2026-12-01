"use strict";
// Data access only: retain the authenticated database contracts in both environments.
async function haderLoadBookingSchedules(client, target) {
 const center=target.kind==="center";
 if(globalThis.HADER_SUPABASE_CONFIG?.readApiUrl){
  const result=await haderReadGateway(client,"schedules",{kind:target.kind,doctor_id:target.id});
  if(result.error)throw new Error(result.error.message);
  return result.data;
 }
 const {data,error}=await client.from(center?"center_doctor_schedules":"doctor_schedules")
  .select("day_of_week,start_time,end_time,is_available,unlimited_daily,max_daily_patients")
  .eq(center?"center_doctor_id":"doctor_id",target.id);
 if(error)throw new Error("schedule_unavailable");
 return data||[];
}
async function haderSubmitBooking(client,target,date,notes) {
 if(await haderBookingGateway(client,"/v1/bookings",{kind:target.kind,doctor_id:target.id,...(target.kind==="center"?{center_id:target.centerId}:{}),requested_date:date,notes:notes||null}))return;
 const {data:{user},error:authError}=await client.auth.getUser();
 if(authError||!user)throw new Error("unauthorized");
 if(target.kind==="center"){
  const {error}=await client.from("center_appointments").insert({
   patient_id:user.id,center_id:target.centerId,center_doctor_id:target.id,
   requested_date:date,appointment_at:null,status:"pending",notes:notes||null
  });
  if(error)throw new Error("booking_failed");
 }else{
  const {data,error}=await client.rpc("patient_request_doctor_appointment",{p_doctor_id:target.id,p_requested_date:date,p_notes:notes||null});
  if(error||data?.success!==true)throw new Error("booking_failed");
 }
}
// The gateway is opt-in per environment and never falls back after an attempted write.
async function haderBookingGateway(client,path,payload) {
 const configured=globalThis.HADER_SUPABASE_CONFIG?.bookingApiUrl;
 if(!configured)return false;
 const base=new URL(configured);
 if(base.protocol!=="https:"||base.username||base.password||base.search||base.hash||base.pathname!=="/")throw new Error("invalid_gateway");
 const {data:{session},error}=await client.auth.getSession();
 if(error||!session?.access_token)throw new Error("unauthorized");
 const response=await fetch(new URL(path,base),{method:"POST",redirect:"error",cache:"no-store",credentials:"omit",headers:{"Authorization":"Bearer "+session.access_token,"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(30000)});
 if(!response.ok)throw new Error("booking_failed");
 const result=await response.json();
 if(result?.success!==true)throw new Error("booking_failed");
 return true;
}

async function haderDecideBooking(client,kind,args) {
 try{
  if(await haderBookingGateway(client,"/v1/bookings/decision",{kind,appointment_id:args.p_appointment_id,action:args.p_action,appointment_at:args.p_appointment_at,rejection_reason:args.p_rejection_reason}))return {data:{success:true},error:null};
  return await client.rpc(kind==="center"?"center_decide_appointment":"doctor_decide_appointment",args);
 }catch{return {data:null,error:{message:"تعذر تأكيد العملية. حدّث الحجوزات قبل إعادة المحاولة."}};}
}

async function haderReadGateway(client,resource,payload){
 try{
  if(!["schedules","appointments"].includes(resource))throw Error("invalid_resource");
  const base=new URL(globalThis.HADER_SUPABASE_CONFIG?.readApiUrl);
  if(base.protocol!=="https:"||base.username||base.password||base.search||base.hash||base.pathname!=="/")throw Error("invalid_gateway");
  const {data:{session},error}=await client.auth.getSession();
  if(error||!session?.access_token)throw Error("unauthorized");
  const response=await fetch(new URL("/v1/read/"+resource,base),{method:"POST",redirect:"error",cache:"no-store",credentials:"omit",headers:{"Authorization":"Bearer "+session.access_token,"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw Error("read_failed");
  const result=await response.json();
  if(result?.success!==true||!Array.isArray(result.data))throw Error("invalid_response");
  return {data:result.data,error:null};
 }catch{return {data:null,error:{message:"تعذر تحميل البيانات. حاول التحديث مرة أخرى."}};}
}
async function haderLoadAppointmentDashboard(client,kind){
 if(!["doctor","center"].includes(kind))return {data:null,error:{message:"نوع الخدمة غير صالح."}};
 if(globalThis.HADER_SUPABASE_CONFIG?.readApiUrl)return haderReadGateway(client,"appointments",{kind});
 return client.rpc(kind==="center"?"center_appointment_dashboard_data":"independent_doctor_appointment_dashboard_data");
}
