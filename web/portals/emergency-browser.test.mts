import {test} from "node:test";
import assert from "node:assert/strict";
import {chromium} from "playwright-core";

const origin = "https://localhost:18443";
await test("Retired public emergency entry points have no forms or scripts", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ignoreHTTPSErrors: true});
    const apiCalls: string[] = [];
    page.on("request", request => {
      const pathname = new URL(request.url()).pathname;
      if (pathname.startsWith("/v2/emergency/") || pathname === "/functions/v1/emergency-chat")
        apiCalls.push(pathname);
    });
    await page.goto(origin);
    assert.equal(await page.locator('a[href="emergency.html"],a[href="emergency-chat.html"]').count(), 0);
    for (const path of ["/emergency.html", "/emergency-chat.html"]) {
      const response = await page.goto(origin + path);
      assert.equal(response?.status(), 200);
      assert.match(response?.headers()["content-security-policy"] ?? "", /script-src 'none'/);
      await page.getByRole("heading", {name: "تم إيقاف خدمة طبيب الطوارئ نهائياً"}).waitFor();
      assert.equal(await page.locator("form,input,textarea,script").count(), 0);
    }
    assert.deepEqual(apiCalls, []);
    for (const path of ["/functions/v1/emergency-chat", "/v2/emergency/chats", "/v2/emergency/guest", "/portal/emergency"]) {
      const response = await page.request.get(origin + path);
      assert.equal(response.status(), 404, path);
    }
  } finally { await browser.close(); }
});
