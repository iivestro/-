// Load the original public emergency portal against the real staging HTTPS API.
// Only static assets are supplied by the fixture. API requests go through Nginx.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {chromium} from "playwright-core";
const root = path.resolve(import.meta.dirname, "../..");
const origin = "https://localhost:18443";

async function main() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ ignoreHTTPSErrors: true });
    const responses: number[] = [];
    const requests: Record<string, string>[] = [];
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
    const stored = await page.evaluate(() => {
      type Chat = {chat_id: string; access_token: string};
      function read(key: string) {
        const value = sessionStorage.getItem(key);
        if (!value) throw new Error("Missing chat in session storage");
        return JSON.parse(value) as Chat;
      }
      return {legacy: read("patient_emergency_chat"), native: read("hader_native_guest_chat")};
    });
    assert.equal(stored.legacy.chat_id,"legacy-chat");
    assert.equal(stored.legacy.access_token,"legacy-token");
    assert(stored.native.chat_id && stored.native.access_token !== "legacy-token");
    console.log("Public portal created, sent, read and resumed a real independent chat.");
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
