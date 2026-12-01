"use strict";
// Same-origin cookie sessions only. No Supabase, bearer token, CDN, or automatic write retry.
(() => {
 const el=id=>document.getElementById(id);
 const notice=text=>el("notice").textContent=text;
 const labels={patient:"بوابة المراجع",doctor:"بوابة الطبيب",medical_center:"بوابة المركز الطبي",representative:"بوابة المندوب",home_service_provider:"بوابة مقدم الخدمة",emergency_doctor:"بوابة طبيب الطوارئ",admin:"بوابة الإدارة"};
 const statuses={pending:"قيد الانتظار",confirmed:"مؤكد",rejected:"مرفوض",cancelled:"ملغي",completed:"مكتمل"};
 let actor=null, generation=0, selectedDecision=null;
 let sessionController=new AbortController();
 async function request(path,body){
  const signal=sessionController.signal;
  const init={credentials:"same-origin",cache:"no-store",redirect:"error",signal};
  if(body!==undefined){
   const csrf=await fetch("/v1/auth/csrf",init);
   if(!csrf.ok)throw Error("csrf");
   const token=(await csrf.json()).csrfToken;
   const response=await fetch(path,{...init,method:"POST",headers:{"Content-Type":"application/json","X-CSRFToken":token},body:JSON.stringify(body)});
   const result=await response.json();
   if(!response.ok)throw Error(result.error||"request_failed");
   return result;
  }
  const response=await fetch(path,init);
  if(!response.ok)throw Error("request_failed");
  return response.json();
 }
 function reset(){
  generation++;
  sessionController.abort();
  sessionController=new AbortController();
  actor=null;selectedDecision=null;
  unmountHaderBooking();
  haderClearAppointmentRoots(el("appointments"));
  for(const id of ["directory","booking","reports","appointments"])el(id).replaceChildren();
  el("decision").hidden=true;
  el("decision").reset();
  el("service-panel").replaceChildren();el("service-panel").hidden=true;el("booking-panel").hidden=true;
  el("password").value="";
  el("login").hidden=false;
  el("portal").hidden=true;
  el("patient").hidden=true;
 }
 function button(label,action){
  const b=document.createElement("button");b.type="button";b.textContent=label;b.onclick=action;return b;
 }
 function renderDirectory(data,stamp){
  const container=el("directory");container.replaceChildren();
  for(const target of data.rows){
   container.append(button(target.name+(target.center_name?" — "+target.center_name:""),()=>{
    if(stamp!==generation||actor?.role!=="patient")return;
    mountHaderBooking(el("booking"),{name:target.name,days:data.days,loadSchedules:async()=>target.schedules,
     submit:async(date,notes)=>{
      if(stamp!==generation)throw Error("session_changed");
      const payload={kind:target.kind,doctor_id:target.id,requested_date:date,notes:notes||null};
      if(target.kind==="center")payload.center_id=target.center_id;
      await request("/v1/bookings",payload);
      if(stamp===generation)await refresh();
     }});
   }));
  }
  if(!data.rows.length)container.textContent="لا يوجد أطباء متاحون.";
  if(data.hasMore)container.append(document.createTextNode(" — تظهر أول 50 نتيجة في هذه التجربة."));
 }
 async function refresh(){
  const stamp=generation;
  const data=(await request("/v1/bookings/list",{page:0})).data;
  if(stamp!==generation||!actor)return;
  const rows=data.rows;
  const warning=data.hasMore?"تظهر أول 50 نتيجة في هذه التجربة.":"";
  const dateLabel=row=>row.appointment_at?new Date(row.appointment_at).toLocaleString("ar-IQ",{timeZone:"Asia/Baghdad"}):row.requested_date;
  if(actor.role==="patient"){
   haderRenderPatientBookings(el("appointments"),rows.map(row=>({key:row.id,title:row.name,kind:row.kind,dateLabel:dateLabel(row),
    statusLabel:statuses[row.status],statusClass:"status-box",rejection:row.rejection_reason,canCancel:["pending","confirmed"].includes(row.status)})),warning,async row=>{
     if(stamp!==generation)throw Error("session_changed");
     await request("/v1/bookings/decision",{kind:row.kind,appointment_id:row.key,action:"cancel"});
     if(stamp===generation)await refresh();
    });
  }else{
   haderRenderAppointmentCards(el("appointments"),rows.map(row=>({id:row.id,name:row.patient_name,dateLabel:dateLabel(row),
    status:row.status,statusLabel:statuses[row.status],notes:row.notes,rejectionReason:row.rejection_reason,
    canComplete:row.appointment_at&&new Date(row.appointment_at)<=new Date()})),async(id,action)=>{
     if(stamp!==generation)throw Error("session_changed");
     const row=rows.find(item=>item.id===id);
     if(!row)throw Error("missing");
     selectedDecision={row,action,stamp};
     el("decision").reset();el("decision-title").textContent=action==="reject"?"رفض الحجز":action==="complete"?"إكمال الزيارة":"تحديد موعد الوصول";
     const needsArrival=["confirm","reschedule"].includes(action), needsReason=action==="reject";
     el("arrival").hidden=el("arrival-label").hidden=!needsArrival;
     el("arrival").required=needsArrival;
     el("reason").hidden=el("reason-label").hidden=!needsReason;
     el("reason").required=needsReason;
     el("decision").hidden=false;
    },null,actor.role==="medical_center");
  }
 }
 async function openPortal(session){
  reset();actor=session;const stamp=generation;
  if(!labels[actor.role]){notice("هذه البوابة غير مربوطة بعد.");return;}
  el("login").hidden=true;el("portal").hidden=false;el("role").textContent=labels[actor.role];
  if(actor.role==="patient"){
   el("patient").hidden=false;
   const [directory,reports]=await Promise.all([request("/v1/bookings/directory",{page:0}),request("/v1/private/reports")]);
   if(stamp!==generation)return;
   renderDirectory(directory.data,stamp);
   for(const row of reports.rows){
    const a=document.createElement("a");a.href="/v1/private/reports/"+encodeURIComponent(row.id);a.textContent=row.title;
    const p=document.createElement("p");p.append(a);el("reports").append(p);
   }
  }
  if(stamp===generation){
   const bookingRole=["patient","doctor","medical_center"].includes(actor.role);
   el("booking-panel").hidden=!bookingRole;
   if(bookingRole)await refresh();
   if(stamp===generation&&actor.role!=="medical_center"){
    el("service-panel").hidden=false;
    await mountIndependentServices(el("service-panel"),actor.role,async(action,data)=>{
     if(stamp!==generation)throw Error("session_changed");
     const path=INDEPENDENT_SERVICE_ROUTES[action];
     if(!Object.hasOwn(INDEPENDENT_SERVICE_ROUTES,action))throw Error("unknown_service");
     const result=await request(path,data);
     if(stamp!==generation)throw Error("session_changed");
     return result.data;
    },()=>stamp===generation);
   }
  }
 }
 el("login").addEventListener("submit",async event=>{
  event.preventDefault();const submit=event.submitter;if(submit?.disabled)return;if(submit)submit.disabled=true;
  try{
   const session=await request("/v1/auth/login",{username:el("username").value,password:el("password").value});
   el("password").value="";notice("");await openPortal(session);
  }catch{notice("تعذر تسجيل الدخول أو تحميل البوابة.");}
  finally{el("password").value="";if(submit)submit.disabled=false;}
 });
 el("logout").onclick=async()=>{
  try{await request("/v1/auth/logout",{});reset();notice("تم تسجيل الخروج.");}
  catch{notice("تعذر تأكيد تسجيل الخروج.");}
 };
 el("refresh").onclick=()=>refresh().catch(()=>notice("تعذر تحديث الحجوزات."));
 el("close-decision").onclick=()=>{selectedDecision=null;el("decision").hidden=true;};
 el("decision").addEventListener("submit",async event=>{
  event.preventDefault();const decision=selectedDecision, submit=event.submitter;
  if(!decision||decision.stamp!==generation||submit?.disabled)return;
  if(submit)submit.disabled=true;
  const payload={kind:decision.row.kind,appointment_id:decision.row.id,action:decision.action};
  if(["confirm","reschedule"].includes(decision.action))payload.appointment_at=el("arrival").value+":00+03:00";
  if(decision.action==="reject")payload.rejection_reason=el("reason").value;
  try{await request("/v1/bookings/decision",payload);if(decision.stamp===generation){selectedDecision=null;el("decision").hidden=true;await refresh();}}
  catch{notice("تعذر تأكيد العملية. حدّث الحجوزات قبل إعادة المحاولة.");}
  finally{if(submit)submit.disabled=false;}
 });
 request("/v1/auth/session").then(openPortal).catch(()=>{});
})();
