const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("../../web/portals/node_modules/playwright-core");
const root = path.resolve(__dirname, "../..");
const origin = "https://localhost:18443";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRZsAAAAASUVORK5CYII=","base64");
async function main() {
  const browser = await chromium.launch();
  try {
    async function open() {
      const context = await browser.newContext({ignoreHTTPSErrors:true,acceptDownloads:true});
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", error=>errors.push(error.message));
      await page.route("**/*", async route => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname.startsWith("/v2/")) return route.continue();
        if (url.pathname === "/assets/js/supabase-config.js")
          return route.fulfill({contentType:"application/javascript",body:'window.HADER_SUPABASE_CONFIG={url:"https://legacy.invalid",publishableKey:"synthetic",nativeHome:true};'});
        if (url.pathname === "/home-test.html")
          return route.fulfill({contentType:"text/html",body:'<!doctype html><script src="/assets/js/api/native-session.js"></script>'});
        const file = path.resolve(root, "." + url.pathname);
        if (file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile())
          return route.fulfill({path:file});
        return route.abort();
      });
      return {context,page,errors};
    }
    const patient = await open();
    await patient.page.goto(origin+"/home-test.html");
    await patient.page.evaluate(async()=> {
      const transport = new HaderNativeTransport(location.origin);
      await transport.request("/v2/session");
      await transport.request("/v2/session","POST",{identifier:"07700000181",password:"Synthetic-Home-Patient-724!"});
    });
    await patient.page.goto(origin+"/home-services.html?kind=laboratory");
    await patient.page.locator("#provider option").filter({hasText:"Synthetic Home Lab"}).waitFor({state:"attached"});
    await patient.page.locator("#provider").selectOption({label:"Synthetic Home Lab — Najaf"});
    await patient.page.locator("#description").fill("Synthetic lab visit");
    await patient.page.locator("#contactPhone").fill("07700000181");
    await patient.page.locator("#address").fill("Synthetic test address");
    await patient.page.locator("#prescription").setInputFiles({name:"prescription.png",mimeType:"image/png",buffer:png});
    await patient.page.locator("#send").click();
    const patientCard = patient.page.locator("#requests section").filter({hasText:"Synthetic lab visit"});
    await patientCard.getByRole("button",{name:"عرض الوصفة",exact:true}).waitFor();
    const lab = await open();
    await lab.page.goto(origin+"/home-provider.html");
    await lab.page.locator("#email").fill("lab-home@staging.invalid");
    await lab.page.locator("#password").fill("Synthetic-Home-Lab-724!");
    await lab.page.locator("#form button").click();
    const labCard = lab.page.locator("#requests article").filter({hasText:"Synthetic lab visit"});
    await labCard.getByText("Synthetic Home Patient",{exact:false}).waitFor();
    await labCard.getByText("Synthetic test address",{exact:false}).waitFor();
    await labCard.getByRole("button",{name:"عرض الوصفة",exact:true}).waitFor();
    await labCard.getByLabel("السعر بالدينار").fill("1000");
    await labCard.getByLabel("وقت الوصول").fill("12:00");
    await labCard.getByRole("button",{name:"إرسال العرض",exact:true}).click();
    await labCard.getByText("بانتظار قبول المراجع",{exact:false}).waitFor();
    await patient.page.locator("#refresh").click();
    patient.page.once("dialog",dialog=>dialog.accept());
    await patientCard.getByRole("button",{name:"قبول العرض",exact:true}).click();
    await patientCard.getByText("مؤكد",{exact:false}).waitFor();
    await lab.page.locator("#refresh").click();
    for (const label of ["الانطلاق","تم الوصول","إكمال الزيارة"])
      await labCard.getByRole("button",{name:label,exact:true}).click();
    await labCard.getByLabel("ملف نتيجة التحليل").setInputFiles({name:"result.png",mimeType:"image/png",buffer:png});
    await labCard.getByRole("button",{name:"رفع النتيجة",exact:true}).click();
    await labCard.getByRole("button",{name:"عرض نتيجة التحليل",exact:true}).waitFor();
    await patient.page.locator("#refresh").click();
    await patientCard.getByText("مكتمل",{exact:false}).waitFor();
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
    assert.deepEqual(patient.errors,[]);
    assert.deepEqual(lab.errors,[]);
    console.log("PASS: original home care pages book, share contact, quote, accept, upload and release a private result.");
    await patient.context.close();
    await lab.context.close();
  } finally { await browser.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
