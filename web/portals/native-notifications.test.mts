import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {chromium} from "playwright-core";

const origin = "https://localhost:18443";
const root = path.resolve(import.meta.dirname, "../..");
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ignoreHTTPSErrors: true});
  const {csrfToken} = await (await context.request.get(origin + "/v2/session")).json() as {csrfToken: string};
  const login = await context.request.post(origin + "/v2/session", {
    headers: {Origin: origin, "X-CSRFToken": csrfToken},
    data: {identifier: "07700000002", password: "staging-fixture-A21"},
  });
  assert.equal(login.status(), 200);
  const page = await context.newPage();
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith("/v2/")) return route.continue();
    if (url.pathname === "/assets/js/supabase-config.js")
      return route.fulfill({contentType:"application/javascript", body:"window.HADER_SUPABASE_CONFIG={nativeNotifications:true};"});
    const file = path.resolve(root, "." + url.pathname);
    if (file.startsWith(root + path.sep) && (await fs.stat(file).catch(() => null))?.isFile())
      return route.fulfill({path: file});
    return route.abort();
  });
  await page.addInitScript(() => {
    // Stub only the browser's push provider. All account and subscription API calls go to Django.
    let subscription: {toJSON(): unknown; unsubscribe(): Promise<boolean>} | null = null;
    const pushManager = {
      getSubscription: async () => subscription,
      subscribe: async (options: {applicationServerKey: Uint8Array}) => {
        const key = btoa(String.fromCharCode(...options.applicationServerKey))
          .replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
        subscription = {
          toJSON: () => ({
            endpoint: "https://fcm.googleapis.com/fcm/send/hader-stage-notification",
            keys: {auth:"YWFhYWFhYWFhYWFhYWFhYQ", p256dh:key},
          }),
          unsubscribe: async () => { subscription = null; return true; },
        };
        return subscription;
      },
    };
    Object.defineProperty(navigator.serviceWorker, "register", {
      value: async () => ({active: true, pushManager}),
    });
    Object.defineProperty(Notification, "requestPermission", {value: async () => "granted"});
  });
  await page.goto(origin + "/notifications.html");
  const enable = page.getByRole("button", {name: "تفعيل إشعارات الهاتف"});
  const put = page.waitForResponse(res => res.url().endsWith("/v2/notifications/devices") && res.request().method() === "PUT");
  await enable.click();
  assert.equal((await put).status(), 204);
  const remove = page.waitForResponse(res => res.url().endsWith("/v2/notifications/devices") && res.request().method() === "DELETE");
  await page.getByRole("button", {name: "إيقاف إشعارات هذا الهاتف"}).click();
  assert.equal((await remove).status(), 204);
  await page.getByText("توقفت إشعارات هذا الهاتف.", {exact:true}).waitFor();
  console.log("PASS original notification UI: VAPID key, Django device registration and revocation");
} finally {
  await browser.close();
}
