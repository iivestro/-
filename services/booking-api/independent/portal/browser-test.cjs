const {chromium}=require("playwright");
const assert=require("node:assert/strict");
(async()=>{
 const origin=process.argv[2],day=process.argv[3];
 assert.match(origin,/^http:\/\/localhost:[0-9]+$/);
 const browser=await chromium.launch({headless:true});
 const context=await browser.newContext();
 const page=await context.newPage();
 const external=[];
 await context.route("**/*",route=>{
  const url=new URL(route.request().url());
  if(url.origin!==origin){external.push(url.origin);return route.abort();}
  return route.continue();
 });
 const login=async username=>{
  await page.locator("#username").fill(username);
  await page.locator("#password").fill("synthetic-fixture-only");
  await page.getByRole("button",{name:"تسجيل الدخول",exact:true}).click();
  await page.locator("#portal").waitFor({state:"visible"});
 };
 const logout=async()=>{
  await page.locator("#logout").click();
  await page.locator("#login").waitFor({state:"visible"});
 };
 try{
  await page.goto(origin);
  await login("fixture-patient");
  await page.getByRole("button",{name:"fixture-doctor",exact:true}).click();
  await page.locator("#bookButton:not([disabled])").waitFor();
  await page.locator("#appointmentDate").selectOption(day);
  await page.locator("#bookButton").click();
  await page.getByText("تم إرسال طلبك.",{exact:false}).waitFor();
  await page.locator("#appointments").getByText("قيد الانتظار",{exact:true}).waitFor();
  await logout();
  await login("fixture-doctor");
  await page.getByRole("button",{name:"تأكيد وتحديد الساعة"}).click();
  await page.locator("#arrival").fill(day+"T10:00");
  await page.getByRole("button",{name:"تنفيذ الإجراء"}).click();
  await page.locator('[data-appointment-status="confirmed"]').waitFor();
  await logout();
  await login("fixture-other");
  await page.getByText("ليس لديك حجوزات أو طلبات حالياً.",{exact:true}).waitFor();
  await logout();
  await login("fixture-patient");
  await page.locator("#appointments").getByText("مؤكد",{exact:true}).waitFor();
  await page.getByRole("button",{name:"إلغاء الطلب"}).click();
  await page.locator("#appointments").getByText("ملغي",{exact:true}).waitFor();
  await logout();
  assert.deepEqual(external,[]);
  console.log("PASS: Chromium patient booking, doctor confirmation, account isolation, patient cancellation, no external calls");
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
