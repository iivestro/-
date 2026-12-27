import { test } from "node:test";
import { traceIndependentControls } from "./independent-control-trace.mts";
import assert from "node:assert/strict";
import fs from "node:fs";
import {chromium} from "playwright-core";

const origin = "https://localhost:18443";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGNkaGBgYGBgYmBgYGBgAAAGKgCE5tEtPAAAAABJRU5ErkJggg==","base64");
async function main() {
  const browser = await chromium.launch();
  try {
    async function open(location = false) {
      const context = await browser.newContext({ignoreHTTPSErrors:true,acceptDownloads:true,
        ...(location ? {permissions:["geolocation"], geolocation:{latitude:32.02,longitude:44.34}} : {}),
      });
      await traceIndependentControls(context, "home-browser");
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", error=>errors.push(error.message));
      const offOrigin: string[] = [];
      await page.route("**/*", route => {
        const url = new URL(route.request().url());
        if (url.origin === origin) return route.continue();
        offOrigin.push(url.href);
        return route.abort();
      });
      return {context,page,errors,offOrigin};
    }
    const visitDay = new Date(Date.now()+3*3600000+5*86400000).toISOString().slice(0,10);
    async function acceptVisit(card: import("playwright-core").Locator, page: import("playwright-core").Page) {
      assert.equal(await card.getByLabel("السعر بالدينار").count(),0);
      await card.getByLabel("تاريخ الزيارة").fill(visitDay);
      await card.getByLabel("وقت الزيارة").fill("12:00");
      await card.getByRole("button",{name:"قبول الطلب",exact:true}).click();
      await card.getByText("تم قبول الطلب",{exact:false}).waitFor();
      await card.getByText("موعد الزيارة: "+visitDay+" — 12:00",{exact:true}).waitFor();
      assert.equal(await page.getByRole("button",{name:"إرسال العرض",exact:true}).count(),0);
    }
    async function assertScheduled(context: import("playwright-core").BrowserContext, description: string) {
      const response = await context.request.get(origin+"/v2/home/requests");
      assert.equal(response.status(),200);
      const {results} = await response.json() as {results: {description:string,status:string,arrival:string,quoted_price:number|null}[]};
      const row = results.find(r=>r.description===description);
      assert.ok(row);
      assert.equal(row.status,"accepted");
      assert.equal(new Date(row.arrival).toISOString(),new Date(visitDay+"T12:00:00+03:00").toISOString());
      assert.equal(row.quoted_price,null);
    }
    const patient = await open(true);
    const {csrfToken} = await (await patient.context.request.get(origin + "/v2/session")).json() as {csrfToken: string};
    const login = await patient.context.request.post(origin + "/v2/session", {
      headers: {Origin: origin, "X-CSRFToken": csrfToken},
      data: {identifier: "07700000181", password: "Synthetic-Home-Patient-724!"},
    });
    assert.equal(login.status(), 200);
    await patient.page.goto(origin+"/home-services.html?kind=laboratory", {waitUntil:"domcontentloaded"});
    await patient.page.locator("#provider option").filter({hasText:"Synthetic Home Lab"}).waitFor({state:"attached"});
    await patient.page.locator("#provider").selectOption({label:"Synthetic Home Lab — Najaf"});
    await patient.page.getByRole("checkbox",{name:"Synthetic lab service",exact:true}).check();
    await patient.page.locator("#description").fill("Synthetic lab visit");
    await patient.page.locator("#contactPhone").fill("07700000181");
    await patient.page.locator("#address").fill("Synthetic test address");
    await patient.page.locator("#prescription").setInputFiles({name:"prescription.png",mimeType:"image/png",buffer:png});
    await patient.page.locator("#locate").click();
    await patient.page.getByText("تم تحديد موقعك بنجاح",{exact:true}).waitFor();
    await patient.page.locator("#send").click();
    const patientCard = patient.page.locator("#requests section").filter({hasText:"Synthetic lab visit"});
    await patientCard.getByRole("button",{name:"عرض الوصفة",exact:true}).waitFor();
    const lab = await open();
    await lab.page.goto(origin+"/home-provider.html", {waitUntil:"domcontentloaded"});
    await lab.page.locator("#email").fill("lab-home@staging.invalid");
    await lab.page.locator("#password").fill("Synthetic-Home-Lab-724!");
    await lab.page.locator("#form button").click();
    const labCard = lab.page.locator("#requests article").filter({hasText:"Synthetic lab visit"});
    await labCard.getByText("Synthetic Home Patient",{exact:false}).waitFor();
    await labCard.getByText("Synthetic test address",{exact:false}).waitFor();
    const mapLink = await labCard.getByRole("link",{name:"فتح موقع الزيارة على الخريطة"}).getAttribute("href");
    assert.equal(new URL(mapLink ?? "").searchParams.get("query"), "32.02,44.34");
    await labCard.getByRole("button",{name:"عرض الوصفة",exact:true}).waitFor();
    await acceptVisit(labCard,lab.page);
    await patient.context.clearPermissions();
    await patient.page.locator("#refresh").click();
    await patientCard.getByText("تم قبول الطلب",{exact:false}).waitFor();
    assert.equal(await patientCard.getByRole("button",{name:"قبول العرض",exact:true}).count(),0);
    await patientCard.getByText("دورك رقم 2 — قبلك 1 مراجع.",{exact:true}).waitFor();
    assert.equal(await patient.page.getByText("Private preceding appointment").count(),0);
    await assertScheduled(patient.context,"Synthetic lab visit");
    await lab.page.locator("#refresh").click();
    for (const label of ["الانطلاق","تم الوصول","إكمال الزيارة"])
      await labCard.getByRole("button",{name:label,exact:true}).click();
    await labCard.getByLabel("ملف نتيجة التحليل").setInputFiles({name:"result.png",mimeType:"image/png",buffer:png});
    await labCard.getByRole("button",{name:"رفع النتيجة",exact:true}).click();
    await labCard.getByRole("button",{name:"عرض نتيجة التحليل",exact:true}).waitFor();
    await patient.page.locator("#refresh").click();
    await patientCard.getByText("مكتمل",{exact:false}).waitFor();
    assert.equal(await patientCard.getByText("دورك رقم",{exact:false}).count(),0);
    assert.equal(await patientCard.getByRole("button",{name:"عرض نتيجة التحليل",exact:true}).count(),0);
    await labCard.getByRole("button",{name:"إتاحة النتائج للمراجع",exact:true}).click();
    await labCard.getByText("النتائج جاهزة",{exact:false}).waitFor();
    await patient.page.locator("#refresh").click();
    const result = patientCard.getByRole("button",{name:"عرض نتيجة التحليل",exact:true});
    await result.waitFor();
    const download = patient.page.waitForEvent("download");
    await result.click();
    const received = await download;
    assert.deepEqual(fs.readFileSync(await received.path()),png);
    await patient.page.goto(origin+"/home-services.html?kind=male", {waitUntil:"domcontentloaded"});
    await patient.page.locator("#provider option").filter({hasText:"Synthetic Home Nurse"}).waitFor({state:"attached"});
    assert.equal(await patient.page.locator("#provider option").filter({hasText:"Synthetic Home Lab"}).count(),0);
    await patient.page.locator("#provider").selectOption({label:"Synthetic Home Nurse — Najaf"});
    await patient.page.getByRole("checkbox",{name:"Synthetic nursing service",exact:true}).check();
    await patient.page.locator("#description").fill("Synthetic nursing visit");
    await patient.page.locator("#contactPhone").fill("07700000181");
    await patient.page.locator("#address").fill("Synthetic nursing test address");
    await patient.page.locator("#send").click();
    const nursingPatientCard = patient.page.locator("#requests section").filter({hasText:"Synthetic nursing visit"});
    await nursingPatientCard.getByText("بانتظار الرد",{exact:false}).waitFor();
    await lab.page.locator("#refresh").click();
    await labCard.getByText("النتائج جاهزة",{exact:false}).waitFor();
    assert.equal(await lab.page.locator("#requests article").filter({hasText:"Synthetic nursing visit"}).count(),0);

    const nurse = await open();
    await nurse.page.goto(origin+"/home-provider.html", {waitUntil:"domcontentloaded"});
    await nurse.page.locator("#email").fill("nurse-home@staging.invalid");
    await nurse.page.locator("#password").fill("Synthetic-Home-Nurse-724!");
    await nurse.page.locator("#form button").click();
    const nurseCard = nurse.page.locator("#requests article").filter({hasText:"Synthetic nursing visit"});
    await nurseCard.getByText("Synthetic nursing test address",{exact:false}).waitFor();
    assert.equal(await nurse.page.locator("#requests article").filter({hasText:"Synthetic lab visit"}).count(),0);
    await acceptVisit(nurseCard,nurse.page);
    await patient.page.locator("#refresh").click();
    await nursingPatientCard.getByText("تم قبول الطلب",{exact:false}).waitFor();
    assert.equal(await nursingPatientCard.getByRole("button",{name:"قبول العرض",exact:true}).count(),0);
    await nursingPatientCard.getByText("دورك رقم 1 — قبلك 0 مراجع.",{exact:true}).waitFor();
    await assertScheduled(patient.context,"Synthetic nursing visit");
    await nurse.page.locator("#refresh").click();
    for (const label of ["الانطلاق","تم الوصول","إكمال الزيارة"])
      await nurseCard.getByRole("button",{name:label,exact:true}).click();
    await nurseCard.getByText("مكتمل",{exact:false}).waitFor();
    assert.equal(await nurseCard.getByLabel("ملف نتيجة التحليل").count(),0);
    await patient.page.locator("#refresh").click();
    await nursingPatientCard.getByText("مكتمل",{exact:false}).waitFor();
    assert.deepEqual(nurse.errors,[]);
    await nurse.context.close();
    assert.deepEqual(patient.errors,[]);
    assert.deepEqual(lab.errors,[]);
    assert.deepEqual([...patient.offOrigin, ...lab.offOrigin, ...nurse.offOrigin], []);
    console.log("PASS original home care pages served by Django: GPS booking, scoped providers, private lab results and nursing visits");
    await patient.context.close();
    await lab.context.close();
  } finally { await browser.close(); }
}
await test("Home nursing and laboratory journey", main);
