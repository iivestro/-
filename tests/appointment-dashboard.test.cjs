const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const path=require("node:path");
(async()=>{
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage();
  await page.setContent('<div id="cards"></div><table><tbody id="admin"></tbody></table>');
  for(const lib of ["react","react-dom"])await page.addScriptTag({path:path.join(path.dirname(require.resolve(lib+"/package.json")),"umd",lib+".production.min.js")});
  await page.addScriptTag({path:path.resolve(__dirname,"../assets/js/pages/appointment-dashboard.js")});
  await page.evaluate(()=>{
   window.calls=[];
   const row={id:"booking-test",patientId:"synthetic",name:"<img src=x onerror=alert(1)>",dateLabel:"غداً",notes:"<script>bad()</script>",status:"pending",statusLabel:"قيد الانتظار",canComplete:false};
   haderRenderAppointmentCards(document.getElementById("cards"),[row],async(id,action)=>{window.calls.push([id,action]);await new Promise(r=>setTimeout(r,150));},(node,id)=>{node.textContent="سجل "+id;});
   haderRenderAdminAppointmentTable(document.getElementById("admin"),[{id:"admin-test",patient:"<img src=x>",phone:"000",doctor:"طبيب",specialty:"عام",dateLabel:"غداً",status:"pending",statusLabel:"قيد الانتظار"}]);
  });
  await page.getByRole("button",{name:"تأكيد وتحديد الساعة"}).waitFor();
  assert.equal(await page.locator("#cards img,#cards script,#admin img").count(),0);
  await page.locator("#admin tr").waitFor();
  assert.match(await page.locator("#cards").innerText(),/سجل synthetic/);
  await page.evaluate(()=>{const b=document.querySelector("#cards button");b.click();b.click();});
  await page.waitForFunction(()=>document.querySelector("#cards button")?.disabled===false);
  assert.deepEqual(await page.evaluate(()=>window.calls),[["booking-test","confirm"]]);
  await page.getByRole("button",{name:"رفض الحجز"}).click();
  await page.waitForFunction(()=>document.querySelector("#cards button")?.disabled===false);
  assert.deepEqual(await page.evaluate(()=>window.calls),[["booking-test","confirm"],["booking-test","reject"]]);
  await page.evaluate(()=>{
   haderRenderAppointmentCards(document.getElementById("cards"),[{id:"booking-test",name:"مراجع",dateLabel:"أمس",notes:"لا توجد",status:"confirmed",statusLabel:"مؤكد",canComplete:true}],async(id,action)=>{window.calls.push([id,action]);},undefined,true);
  });
  await page.getByRole("button",{name:"تسجيل الزيارة مكتملة"}).click();
  assert.deepEqual((await page.evaluate(()=>window.calls)).at(-1),["booking-test","complete"]);
  await page.evaluate(()=>{
   haderRenderPatientBookings(document.getElementById("cards"),[{key:"doctor:one",id:"one",kind:"doctor",title:"طبيب",dateLabel:"غداً",statusLabel:"قيد الانتظار",queue:"دورك رقم 2",canCancel:true},{key:"home:one",id:"one",kind:"home",title:"مختبر منزلي",dateLabel:"غداً",statusLabel:"مؤكد",canCancel:false}],"",async(row)=>{window.calls.push([row.kind,row.id]);});
  });
  await page.getByRole("button",{name:"إلغاء الطلب"}).click();
  assert.deepEqual((await page.evaluate(()=>window.calls)).at(-1),["doctor","one"]);
  assert.match(await page.locator("#cards").innerText(),/دورك رقم 2/);
  assert.match(await page.locator("#cards").innerText(),/مختبر منزلي/);
  await page.evaluate(()=>haderClearAppointmentRoots(document.body));
  assert.equal(await page.locator("#cards .appointment,#admin tr").count(),0);
  console.log("PASS: clinician and admin appointment components in Chromium, safe text rendering and decision callbacks");
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
