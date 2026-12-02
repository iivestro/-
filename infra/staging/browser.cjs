// Load the original public emergency portal against the real staging HTTPS API.
// Only static assets are supplied by the fixture. API requests go through Nginx.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("../../web/portals/node_modules/playwright-core");
const root = path.resolve(__dirname, "../..");
const origin = "https://localhost:18443";

async function main() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ ignoreHTTPSErrors: true });
    const responses = [];
    const requests = [];
    page.on("response", (response) => {
      if (response.url() === origin + "/functions/v1/emergency-chat")
        responses.push(response.status());
    });
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/functions/v1/emergency-chat") {
        const headers = route.request().headers();
        requests.push(headers);
        assert(!headers.apikey && !headers.authorization && !headers.cookie);
        return route.continue();
      }
      if (url.pathname === "/assets/js/supabase-config.js")
        return route.fulfill({ contentType:"application/javascript",
          body:`window.HADER_SUPABASE_CONFIG={url:"https://legacy.invalid",publishableKey:"synthetic-legacy-key",nativeEmergency:true};` });
      const resource = path.resolve(root, "." + url.pathname);
      if (resource.startsWith(root + path.sep) && fs.existsSync(resource) && fs.statSync(resource).isFile())
        return route.fulfill({ path:resource });
      return route.abort();
    });
    await page.addInitScript(() => {
      if (!sessionStorage.getItem("patient_emergency_chat"))
        sessionStorage.setItem("patient_emergency_chat",JSON.stringify({chat_id:"legacy-chat",access_token:"legacy-token",visitor_name:"Legacy"}));
    });
    await page.goto(origin + "/emergency-chat.html");
    await page.locator("#visitorName").fill("مراجع التجربة");
    await page.locator("#startButton").click();
    await page.locator("#messageInput").fill("رسالة اختبار محلية");
    await page.locator("#sendButton").click();
    await page.locator("#messages").getByText("رسالة اختبار محلية").waitFor();
    await page.reload();
    await page.locator("#messages").getByText("رسالة اختبار محلية").waitFor();
    assert(responses.length >= 4 && responses.every(status => status === 200));
    assert(requests.length >= 4);
    const stored = await page.evaluate(() => ({
      legacy:JSON.parse(sessionStorage.getItem("patient_emergency_chat")),
      native:JSON.parse(sessionStorage.getItem("hader_native_guest_chat"))
    }));
    assert.equal(stored.legacy.chat_id,"legacy-chat");
    assert.equal(stored.legacy.access_token,"legacy-token");
    assert(stored.native.chat_id && stored.native.access_token !== "legacy-token");
    console.log("Public portal created, sent, read and resumed a real independent chat.");
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
