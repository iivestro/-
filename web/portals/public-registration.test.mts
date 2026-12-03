import assert from "node:assert/strict";
import {chromium} from "playwright-core";

const origin = "https://localhost:18443";
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? {executablePath: process.env.CHROMIUM_PATH} : {});
try {
  const context = await browser.newContext({ignoreHTTPSErrors: true});
  const page = await context.newPage();
  const outsideOrigins: string[] = [];
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    outsideOrigins.push(url.origin);
    return route.abort();
  });

  await page.goto(origin + "/patients.html");
  await page.getByRole("link", {name: "إنشاء حساب مراجع"}).click();
  await page.getByLabel("الاسم الكامل").fill("Synthetic patient registration");
  await page.getByLabel("رقم الهاتف").fill("07700000623");
  await page.getByLabel("المحافظة").fill("النجف");
  await page.getByLabel("العمر").fill("30");
  const password = "Synthetic-Registration-205!";
  await page.getByLabel("كلمة المرور").fill(password);
  await page.getByRole("button", {name: "إنشاء حساب مراجع"}).click();
  await page.getByText("أُنشئ حسابك. سجّل الدخول برقم الهاتف.").waitFor();

  await page.locator("#identifier").fill("07700000623");
  await page.getByLabel("كلمة المرور").fill(password);
  await page.getByRole("button", {name: "تسجيل الدخول"}).click();
  await page.getByRole("link", {name: "التاريخ الطبي"}).click();
  await page.getByLabel("الأمراض المزمنة").fill("Synthetic record");
  await page.getByRole("button", {name: "تحديث التاريخ الطبي"}).click();
  await page.getByText("Synthetic record").waitFor();
  await page.getByRole("link", {name: "العودة إلى البوابة"}).click();
  await page.getByRole("button", {name: "تسجيل الخروج"}).click();
  await page.getByRole("button", {name: "تسجيل الدخول"}).waitFor();
  assert.deepEqual(outsideOrigins, []);
  console.log("PASS independent HTML: register, authenticate, write/reload private history, logout, zero off-origin requests");
} finally {
  await browser.close();
}
