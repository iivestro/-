import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const origin = "https://localhost:18443";
const email = "original-representative@staging.invalid";
const password = "Synthetic-Original-Rep-724!";
const browser = await chromium.launch();
try {
  const offOrigin: string[] = [];
  const errors: string[] = [];
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    offOrigin.push(url.origin);
    return route.abort();
  });

  if (!process.env.HADER_REP_MAIL_LINK) {
    await page.goto(origin + "/representatives.html");
    await page.locator("#fullName").fill("Synthetic Original Representative");
    await page.locator("#phone").fill("07700000462");
    await page.locator("#governorate").selectOption({label: "النجف"});
    await page.locator("#employerType").selectOption("company");
    await page.locator("#employerName").fill("Synthetic Employer");
    await page.locator("#signupEmail").fill(email);
    await page.locator("#signupPassword").fill(password);
    const created = page.waitForResponse(r => r.url() === origin + "/v2/representatives/register");
    await page.locator("#signupButton").click();
    assert.equal((await created).status(), 202);
    await page.getByText(/ستصلك رسالة تأكيد البريد/).waitFor();
    console.log("PASS original representative registration submitted to Django");
  } else {
    const link = new URL(process.env.HADER_REP_MAIL_LINK);
    assert.equal(link.origin, origin);
    assert.equal(link.pathname, "/representatives.html");
    await page.goto(link.href);
    await page.getByText(/أدخل بريد التسجيل وكلمة المرور/).waitFor();
    assert.equal(new URL(page.url()).hash, "");
    async function submit() {
      await page.locator("#loginEmail").fill(email);
      await page.locator("#loginPassword").fill(password);
      await page.locator("#loginButton").click();
    }
    await submit();
    await page.getByText(/تم تأكيد البريد الإلكتروني/).waitFor();
    await submit();
    await page.getByText(/تعذر تسجيل الدخول أو التأكيد/).waitFor();

    async function login(identifier: string, password: string) {
      const client = await browser.newContext({ignoreHTTPSErrors:true});
      const {csrfToken} = await (await client.request.get(origin + "/v2/session")).json() as {csrfToken: string};
      const res = await client.request.post(origin + "/v2/session", {
        headers:{Origin:origin,"X-CSRFToken":csrfToken}, data:{identifier,password},
      });
      assert.equal(res.status(), 200);
      const csrf = (await res.json() as {csrfToken:string}).csrfToken;
      return {request:client.request, headers:{Origin:origin, "X-CSRFToken":csrf}};
    }
    const admin = await login("offers-admin@staging.invalid", "Synthetic-Offers-Admin-72!");
    const directory = await admin.request.get(origin + "/v2/admin/representatives");
    const {results} = await directory.json() as {results: {profile_id:string;full_name:string;status:string}[]};
    const rep = results.find(account => account.full_name === "Synthetic Original Representative");
    assert.equal(rep?.status, "pending");
    assert.equal((await admin.request.put(origin + "/v2/admin/representatives/" + rep?.profile_id + "/status", {
      headers:admin.headers, data:{status:"approved"},
    })).status(), 204);

    const doctor = await login("booking-browser@staging.invalid", "Synthetic-Stage-Clinician-724!");
    assert.equal((await doctor.request.post(origin + "/v2/representatives/slots", {
      headers:doctor.headers, data:{starts:"09:00", ends:"12:00", capacity:2},
    })).status(), 201);
    await submit();
    await page.waitForURL(origin + "/representative.html");
    const card = page.locator("#doctorsList article").filter({hasText:"طبيب الحجز التجريبي"});
    await card.locator("textarea").fill("Synthetic note for the doctor");
    page.once("dialog", dialog => dialog.accept());
    const booked = page.waitForResponse(r => r.url() === origin + "/v2/representatives/visits" &&
      r.request().method() === "POST");
    await card.getByRole("button", {name:"حجز موعد الزيارة"}).click();
    const result = await booked;
    assert.equal(result.status(), 201);
    const {id} = await result.json() as {id:number};
    await page.locator("#bookingsList").getByText(/Synthetic note for the doctor/).waitFor();
    assert.equal((await doctor.request.patch(origin + "/v2/representatives/visits/" + id, {
      headers:doctor.headers, data:{status:"approved",entry_time:"10:15"},
    })).status(), 204);
    await page.reload();
    await page.locator("#repAppointmentNotice").getByText(/10:15/).waitFor();
    await page.getByRole("button", {name:"حجوزاتي",exact:true}).click();
    await page.locator("#bookingsList").getByText(/10:15/).waitFor();
    await page.getByRole("button", {name:"تسجيل الخروج",exact:true}).click();
    await page.waitForURL(origin + "/representatives.html");
    await page.goto(origin + "/representative.html");
    await page.locator("#blockedMessage").getByText(/مندوب معتمد/).waitFor();
    console.log("PASS original representative: mailbox confirmation, approval gate, booking, clinician entry time, notice and logout");
  }
  assert.deepEqual(offOrigin, []);
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
