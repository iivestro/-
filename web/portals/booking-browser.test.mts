import { traceIndependentControls } from "./independent-control-trace.mts";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

// Never run this fixture against an external host or a production deployment.
const origin = "https://localhost:18443";
function requireFixtureCredential(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error("Missing disposable fixture credential: " + name);
  return value;
}
const HADER_CI_CLINICIAN_PASSWORD = requireFixtureCredential("HADER_CI_CLINICIAN_PASSWORD");
const HADER_CI_EMERGENCY_PASSWORD = requireFixtureCredential("HADER_CI_EMERGENCY_PASSWORD");
const local = new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Baghdad", year:"numeric",month:"2-digit",
  day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
function parts(time: number | Date) {
  return Object.fromEntries(local.formatToParts(time).map(({type,value})=>[type,value]));
}
function appointmentTime() {
  const p = parts(Date.now() + 90_000);
  return p.year+"-"+p.month+"-"+p.day+"T"+p.hour+":"+p.minute;
}
async function sameDay() {
  let p=parts(new Date());
  while (p.hour==="23" && Number(p.minute)>=57) {
    await new Promise(resolve=>setTimeout(resolve,5_000));
    p=parts(new Date());
  }
}

async function main() {
  await sameDay();
  const browser=await chromium.launch();
  const calls: [string, string, number][]=[];
  async function page(path: "doctor" | "patients") {
    const context=await browser.newContext({ignoreHTTPSErrors:true});
    await traceIndependentControls(context, "booking-browser");
    const current=await context.newPage();
    // No stubbing: same-origin requests go directly to the running Django service.
    await context.route("**/*",route=>new URL(route.request().url()).origin===origin ? route.continue() : route.abort());
    current.on("response",r=>{
      const url=new URL(r.url());
      if(url.pathname.startsWith("/v2/")) {
        const hit: [string, string, number] = [r.request().method(), url.pathname, r.status()];
        calls.push(hit);
        if(r.status() >= 400) console.error("Django browser request failed:", ...hit,
          "retry-after:", r.headers()["retry-after"] || "-");
      }
    });
    await Promise.all([current.waitForResponse(r=>r.url()===origin+"/v2/session"),
      current.goto(origin+"/stage/"+path+".html")]);
    return current;
  }
  const doctor=await page("doctor"), patients: import("playwright-core").Page[]=[];
  try {
    const visit = await doctor.context().newPage();
    await doctor.locator('#login [name="identifier"]').fill("booking-browser@staging.invalid");
    await doctor.locator('#login [name="password"]').fill(HADER_CI_CLINICIAN_PASSWORD);
    await doctor.getByRole("button",{name:"دخول الطبيب"}).click();
    await doctor.locator("#bookings").getByText("لا توجد حجوزات.").waitFor();
    for (const number of [1,2]) {
      const patient=await page("patients");
      patients.push(patient);
      await patient.getByText("إنشاء حساب تجريبي",{exact:true}).click();
      await patient.locator('#register [name="full_name"]').fill("مراجع تجريبي "+number);
      await patient.locator('#register [name="governorate"]').fill("النجف");
      await patient.locator('#register [name="age"]').fill("28");
      await patient.locator('#register [name="phone"]').fill("0770000012"+number);
      await patient.locator('#register [name="password"]').fill("Synthetic-Stage-Patient-908!");
      await patient.getByRole("button",{name:"إنشاء حساب",exact:true}).click();
      await patient.getByText("تم إنشاء الحساب. سجّل الدخول بالهاتف.",{exact:true}).waitFor();
      await patient.locator('#login [name="password"]').fill("Synthetic-Stage-Patient-908!");
      await patient.getByRole("button",{name:"دخول المراجع"}).click();
      await patient.locator("#doctors option").filter({hasText:"طبيب الحجز التجريبي"}).waitFor({state:"attached"});
      await patient.locator("#doctors").selectOption({label:"طبيب الحجز التجريبي"});
      await patient.getByRole("button",{name:"إرسال الحجز"}).click();
      await patient.locator("#bookings").getByText("قيد المراجعة",{exact:false}).waitFor();
      await doctor.getByRole("button",{name:"تحديث البيانات"}).click();
      const pending=doctor.locator("#bookings article").filter({hasText:"قيد المراجعة"});
      const slot=appointmentTime();
      await pending.locator('input[type="datetime-local"]').fill(slot);
      await pending.getByRole("button",{name:"قبول وتحديد الموعد"}).click();
      await doctor.getByText("تم تأكيد الحجز.",{exact:true}).waitFor();
      await patient.getByRole("button",{name:"تحديث البيانات"}).click();
      const expected=new Intl.DateTimeFormat("ar-IQ",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Baghdad"})
        .format(new Date(slot+":00+03:00"));
      await patient.locator("#bookings").getByText("مؤكد • "+expected,{exact:true}).waitFor();
      await patient.locator("#inbox").getByText("تم تأكيد موعدك",{exact:true}).waitFor();
      if (number === 1) {
        const reminders = await patient.context().newPage();
        await reminders.goto(origin + "/visit-services.html");
        await reminders.getByRole("button",{name:"تذكير المواعيد",exact:true}).click();
        await reminders.locator("#results").getByText("مقدم الخدمة: طبيب الحجز التجريبي",{exact:true}).waitFor();
        await reminders.close();
      }
      await visit.goto(origin + "/visit-services.html");
      await visit.getByRole("button",{name:"تسجيل حضور المراجعين",exact:true}).click();
      const candidate = visit.locator("#results .item").filter({hasText:"مراجع تجريبي "+number});
      await candidate.getByRole("button",{name:"تسجيل الحضور وإصدار الدور"}).click();
      await visit.locator("#results").getByText("رقم الدور: "+number,{exact:true}).waitFor();
      await visit.getByRole("button",{name:"تسجيل حضور المراجعين",exact:true}).click();
      await visit.getByText("لا توجد نتائج حالياً.",{exact:true}).waitFor();
      await patient.getByRole("button",{name:"تحديث البيانات"}).click();
      await patient.locator("#queue").getByText("رقم الدور: "+number,{exact:true}).waitFor();
      await patient.locator("#queue").getByText("أمامك: "+(number-1),{exact:true}).waitFor();
      assert.equal(await patient.locator("#queue article").count(),1);
    }
    await visit.getByRole("button",{name:"إدارة الدور اليوم",exact:true}).click();
    const first=visit.locator("#results .item").filter({hasText:"رقم الدور: 1"});
    await first.getByRole("button",{name:"نداء المراجع"}).click();
    await first.getByRole("button",{name:"إنهاء الدور"}).waitFor();
    await patients[0]!.getByRole("button",{name:"تحديث البيانات"}).click();
    await patients[0]!.locator("#inbox").getByText("حان دورك",{exact:true}).waitFor();
    await first.getByRole("button",{name:"إنهاء الدور"}).click();
    await first.getByText("الحالة: مكتمل",{exact:true}).waitFor();
    await patients[1]!.getByRole("button",{name:"تحديث البيانات"}).click();
    await patients[1]!.locator("#queue").getByText("أمامك: 0",{exact:true}).waitFor();
    assert(calls.some(([m,p,s])=>m==="POST"&&p==="/v2/bookings"&&s===201));
    assert(calls.some(([m,p,s])=>m==="POST"&&p==="/v2/bookings/decision"&&s===200));
    assert(calls.some(([m,p,s])=>m==="GET"&&p==="/v2/queue"&&s===200));
    // Reuse the authenticated native patient context and load the original inbox.
    const inbox = await patients[0]!.context().newPage();
    const errors: string[] = [];
    inbox.on("pageerror", error => errors.push(error.message));
    inbox.on("response", r => {
      const url = new URL(r.url());
      if (url.pathname.startsWith("/v2/") && r.status() >= 400)
        console.error("Original page API failure:", r.request().method(), url.pathname, r.status());
    });
    await inbox.goto(origin + "/notifications.html");
    const notice = inbox.locator("#list article").filter({hasText:"حان دورك"});
    await notice.getByRole("button",{name:"تحديد كمقروء"}).waitFor();
    const updated = inbox.waitForResponse(r=>r.request().method()==="PUT" && /\/v2\/notifications\/\d+\/read$/.test(new URL(r.url()).pathname));
    await notice.getByRole("button",{name:"تحديد كمقروء"}).click();
    assert.equal((await updated).status(),204);
    await notice.getByRole("button",{name:"تحديد كمقروء"}).waitFor({state:"detached"});
    // Let the previous refresh complete and avoid a shared reverse-proxy login burst.
    await inbox.waitForTimeout(1500);
    const reloaded = inbox.waitForResponse(r=>r.request().method()==="GET" && new URL(r.url()).pathname==="/v2/notifications");
    await inbox.reload();
    assert.equal((await reloaded).status(),200);
    await notice.getByText("حان دورك",{exact:true}).waitFor();
    assert.equal(await notice.getByRole("button",{name:"تحديد كمقروء"}).count(),0);
    assert.deepEqual(errors,[]);
    await inbox.goto(origin + "/visit-services.html");
    await inbox.getByRole("button",{name:"الإشعارات",exact:true}).click();
    await inbox.locator("#results").getByText("التفاصيل: حان دورك",{exact:true}).waitFor();
    await inbox.getByRole("button",{name:"دوري الإلكتروني",exact:true}).click();
    await inbox.locator("#results").getByText("رقم الدور: 1",{exact:true}).waitFor();
    await inbox.getByRole("button",{name:"إرسال طلب دعم فني",exact:true}).click();
    await inbox.getByLabel("عنوان المشكلة").fill("عنوان اختبار الدعم");
    await inbox.getByLabel("تفاصيل المشكلة").fill("تذكرة اصطناعية");
    const support = inbox.waitForResponse(r=>r.request().method()==="POST" && new URL(r.url()).pathname==="/v2/support");
    await inbox.getByRole("button",{name:"إرسال طلب الدعم",exact:true}).click();
    assert.equal((await support).status(),201);
    await inbox.locator("#results").getByText("عنوان الطلب: عنوان اختبار الدعم",{exact:true}).waitFor();
    assert.deepEqual(errors,[]);
    await inbox.close();
    // Stop prior polling contexts before testing another role.
    await doctor.context().close();
    for (const patient of patients) await patient.context().close();
    await new Promise(resolve => setTimeout(resolve, 2000));
    const emergencyContext = await browser.newContext({ignoreHTTPSErrors:true});
    await traceIndependentControls(emergencyContext, "booking-browser emergency");
    const emergency = await emergencyContext.newPage();
    const emergencyErrors: string[] = [];
    emergency.on("pageerror", error=>emergencyErrors.push(error.message));
    const emergencyOffOrigin: string[] = [];
    await emergency.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      emergencyOffOrigin.push(url.href);
      return route.abort();
    });
    await emergency.goto(origin+"/emergency.html");
    await emergency.locator("#email").fill("emergency-browser@staging.invalid");
    await emergency.locator("#password").fill(HADER_CI_EMERGENCY_PASSWORD);
    await emergency.locator("#loginBtn").click();
    await emergency.locator("#doctorName").getByText("طبيب الطوارئ التجريبي",{exact:true}).waitFor();
    const fixtureChat = emergency.locator("#chatList .chat-item").filter({hasText:"محادثة طوارئ اصطناعية"});
    const claimed = emergency.waitForResponse(r=>r.request().method()==="PUT" && /\/v2\/emergency\/chats\/\d+\/messages$/.test(new URL(r.url()).pathname));
    await fixtureChat.click();
    assert.equal((await claimed).status(),204);
    await emergency.locator("#messages").getByText("رسالة طوارئ اصطناعية",{exact:true}).waitFor();
    const picture = emergency.locator("#messages img");
    await picture.waitFor();
    await picture.evaluate(img=>(img as HTMLImageElement).decode());
    assert.equal(await picture.evaluate(img=>(img as HTMLImageElement).naturalWidth),2);
    await emergency.locator("#messageInput").fill("رد الطبيب الاصطناعي");
    await emergency.locator("#sendBtn").click();
    await emergency.locator("#messages").getByText("رد الطبيب الاصطناعي",{exact:true}).waitFor();
    emergency.once("dialog", dialog=>dialog.accept());
    const closed = emergency.waitForResponse(r=>r.request().method()==="DELETE" && /\/v2\/emergency\/chats\/\d+\/messages$/.test(new URL(r.url()).pathname));
    await emergency.getByRole("button",{name:"إنهاء المحادثة وحذفها",exact:true}).click();
    assert.equal((await closed).status(),204);
    await fixtureChat.waitFor({state:"detached"});
    assert.deepEqual(emergencyErrors,[]);
    assert.deepEqual(emergencyOffOrigin,[]);
    await emergencyContext.close();
    assert(calls.every(([, ,status])=>status<400),JSON.stringify(calls));
    console.log("PASS: two patient browsers booked against Django; doctor confirmed, checked in, called and completed; ahead changed from 1 to 0.");
  } finally { await browser.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
