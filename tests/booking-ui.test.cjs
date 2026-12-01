const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
(async()=>{
 const browser=await chromium.launch({headless:true});
 try {
  const page=await browser.newPage();
  await page.setContent('<div id="booking"></div>');
  await page.addScriptTag({path:path.join(path.dirname(require.resolve("react/package.json")),"umd/react.production.min.js")});
  await page.addScriptTag({path:path.join(path.dirname(require.resolve("react-dom/package.json")),"umd/react-dom.production.min.js")});
  await page.addScriptTag({path:path.resolve(__dirname,"../assets/js/patient/booking-form.js")});
  await page.addScriptTag({path:path.resolve(__dirname,"../assets/js/patient/booking-service.js")});
  await page.evaluate(()=>{
   window.calls=[];
   const client={auth:{getUser:async()=>({data:{user:{id:"patient-test"}}})},rpc:async(name,args)=>{window.calls.push({name,args});await new Promise(r=>setTimeout(r,150));return {data:{success:true}};}};
   mountHaderBooking(document.getElementById("booking"),{name:"طبيب تجريبي",days:[{label:"اليوم",value:"2026-12-01"},{label:"غداً",value:"2026-12-02"}],loadSchedules:async()=>[{day_of_week:3,start_time:"09:00",end_time:"12:00",is_available:true,unlimited_daily:true,max_daily_patients:null}],submit:(date,notes)=>haderSubmitBooking(client,{kind:"doctor",id:"doctor-test"},date,notes)});
  });
  await page.waitForFunction(()=>document.querySelector("#appointmentDate")?.value==="2026-12-02"&&!document.querySelector("#bookButton").disabled);
  await page.selectOption("#appointmentDate","2026-12-01");
  assert.equal(await page.locator("#bookButton").isDisabled(),true);
  await page.selectOption("#appointmentDate","2026-12-02");
  await page.fill("#appointmentNotes","  ملاحظة اختبار  ");
  await page.evaluate(()=>{const form=document.querySelector("#booking form");form.requestSubmit();form.requestSubmit();});
  await page.waitForFunction(()=>document.querySelector("#bookingMessage")?.textContent.includes("تم إرسال طلبك"));
  const calls=await page.evaluate(()=>window.calls);
  assert.deepEqual(calls,[{name:"patient_request_doctor_appointment",args:{p_doctor_id:"doctor-test",p_requested_date:"2026-12-02",p_notes:"ملاحظة اختبار"}}]);
  assert.equal(await page.locator("#bookButton").isDisabled(),true);
  await page.evaluate(()=>{
   const client={auth:{getUser:async()=>({data:{user:{id:"patient-test"}}})},from:table=>({insert:async row=>{window.calls.push({table,row});return {error:null};}})};
   mountHaderBooking(document.getElementById("booking"),{name:"طبيب مركز",days:[{label:"اليوم",value:"2026-12-01"}],loadSchedules:async()=>[{day_of_week:2,start_time:"09:00",end_time:"12:00",is_available:true,unlimited_daily:true}],submit:(date,notes)=>haderSubmitBooking(client,{kind:"center",id:"center-doctor",centerId:"center-test"},date,notes)});
  });
  await page.waitForFunction(()=>!document.querySelector("#bookButton")?.disabled);
  await page.click("#bookButton");
  await page.waitForFunction(()=>document.querySelector("#bookingMessage")?.textContent.includes("تم إرسال طلبك"));
  assert.deepEqual((await page.evaluate(()=>window.calls))[1],{table:"center_appointments",row:{patient_id:"patient-test",center_id:"center-test",center_doctor_id:"center-doctor",requested_date:"2026-12-01",appointment_at:null,status:"pending",notes:null}});
  await page.evaluate(()=>{
   const client={auth:{getUser:async()=>({data:{user:null},error:{message:"expired"}})},rpc:async()=>{throw Error("unexpected RPC");}};
   mountHaderBooking(document.getElementById("booking"),{name:"جلسة منتهية",days:[{label:"اليوم",value:"2026-12-01"}],loadSchedules:async()=>[{day_of_week:2,start_time:"09:00",end_time:"12:00",is_available:true,unlimited_daily:true}],submit:(date,notes)=>haderSubmitBooking(client,{kind:"doctor",id:"doctor-test"},date,notes)});
  });
  await page.waitForFunction(()=>document.querySelector("#booking h3")?.textContent.includes("جلسة منتهية")&&!document.querySelector("#bookButton").disabled);
  await page.click("#bookButton");
  await page.waitForFunction(()=>document.querySelector("#bookingMessage")?.textContent.includes("تعذر تأكيد"));
  assert.equal((await page.evaluate(()=>window.calls)).length,2);
  // A configured gateway must never fall back to direct writes after a failed response.
  await page.evaluate(async()=>{
   window.HADER_SUPABASE_CONFIG={bookingApiUrl:"https://booking.example/"};
   const original=window.fetch;
   try {
    window.fetch=async(url,init)=>{window.gatewayCall={url:String(url),payload:JSON.parse(init.body),authorization:init.headers.Authorization};return {ok:true,json:async()=>({success:true})};};
    const client={auth:{getSession:async()=>({data:{session:{access_token:"synthetic-token"}}})},rpc:async()=>{throw Error("unexpected fallback");},from:()=>{throw Error("unexpected fallback");}};
    await haderSubmitBooking(client,{kind:"doctor",id:"doctor-test"},"2026-12-01","note");
    window.gatewayCreate=window.gatewayCall;
    const decision=await haderDecideBooking(client,"doctor",{p_appointment_id:"booking-test",p_action:"cancel",p_appointment_at:null,p_rejection_reason:null});
    if(!decision.data?.success)throw Error("decision failed");
    window.gatewayDecision=window.gatewayCall;
    window.fetch=async()=>({ok:false});
    let failed=false;try{await haderSubmitBooking(client,{kind:"doctor",id:"doctor-test"},"2026-12-01","note");}catch{failed=true;}
    if(!failed)throw Error("expected write failure");
   } finally {window.fetch=original;delete window.HADER_SUPABASE_CONFIG;}
  });
  const gateway=await page.evaluate(()=>({create:window.gatewayCreate,decision:window.gatewayDecision}));
  assert.equal(gateway.create.url,"https://booking.example/v1/bookings");
  assert.equal(gateway.create.payload.doctor_id,"doctor-test");
  assert.equal(gateway.create.authorization,"Bearer synthetic-token");
  assert.equal(gateway.decision.url,"https://booking.example/v1/bookings/decision");
  assert.equal(gateway.decision.payload.action,"cancel");
  // The inbox PR also needs a real browser click test.
  await page.setContent('<div id="list"></div>');
  await page.addScriptTag({path:path.resolve(__dirname,"../assets/js/pages/notification-list.js")});
  await page.evaluate(()=>{
   window.noticeCalls=[];
   renderNotificationList([{id:"notice-test",title:"تنبيه تجريبي",message:"رسالة اختبار",is_read:false,created_at:"2026-12-01T00:00:00Z"}],async id=>{
    window.noticeCalls.push(id);
    renderNotificationList([{id,title:"تنبيه تجريبي",message:"رسالة اختبار",is_read:true,created_at:"2026-12-01T00:00:00Z"}],async()=>{});
   });
  });
  await page.getByRole("button",{name:"تحديد كمقروء"}).click();
  await page.waitForFunction(()=>document.querySelector("#list button")===null);
  assert.deepEqual(await page.evaluate(()=>window.noticeCalls),["notice-test"]);
  console.log("PASS: real Chromium booking and notification components with mocked authenticated transport");
 } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
