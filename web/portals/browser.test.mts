import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";
const packaged = process.env.HADER_TEST_PUBLIC_PACKAGE === "1";
const root = path.resolve(import.meta.dirname, packaged ? "../../_site" : "../..");
const origin = "https://hader.test";
const sdk = path.join(
  import.meta.dirname,
  "node_modules/@supabase/supabase-js/dist/umd/supabase.js",
);
const mime: Record<string, string> = {
  ".html": "text/html",
  ".js": "application/javascript",
  ".css": "text/css",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
};
const tracePath = process.env.HADER_CONTROL_TRACE;
const instrumentedPages = new Map<string, string>();
const actions = new Map<string, Set<string>>();
let browser: import("playwright-core").Browser;
before(async () => {
  browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH ? {executablePath: process.env.CHROMIUM_PATH} : {}),
  });
});
after(async () => {
  await browser?.close();
  if (tracePath) fs.writeFileSync(tracePath,
    JSON.stringify(Object.fromEntries([...actions].sort().map(([id, tests]) => [id, [...tests].sort()])), null, 2));
});

type RequestEntry = {path: string; method: string; body: Record<string, string>};
declare function showSection(section: string): void;
declare function refreshAll(): void;
async function fixture(t: import("node:test").TestContext, { role, respond, variant = "" }: {
  role?: string; respond?: (request: RequestEntry, url: URL) => unknown; variant?: string;
} = {}) {
  const config = fs.readFileSync(
    path.join(root, variant, "assets/js/supabase-config.js"),
    "utf8",
  );
  const database = new URL(config.match(/url:\s*"([^"]+)"/)![1]!);

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    serviceWorkers: "block",
  });
  if (tracePath && !variant) {
    await context.exposeBinding("recordHaderControl", ({frame}, id: unknown) => {
      const url = new URL(frame.url());
      if (url.origin !== origin || !/^\/[a-z-]+\.html$/.test(url.pathname) ||
        typeof id !== "string" || !/^\d+$/.test(id)) return;
      const key = url.pathname.slice(1) + ":" + id;
      const exercised = actions.get(key) ?? new Set<string>();
      exercised.add(t.name);
      actions.set(key, exercised);
    });
    await context.addInitScript(() => {
      const note = (event: Event) => {
        if (!event.isTrusted || !(event.target instanceof Element)) return;
        const control = event.target.closest("[data-hader-test-control]");
        if (!control || event.type === "click" && control.tagName === "FORM") return;
        const ordinal = control.getAttribute("data-hader-test-control");
        if (ordinal) {
          const target = window as Window & {recordHaderControl?: (id: string) => Promise<void>};
          void target.recordHaderControl?.(ordinal).catch(() => {});
        }
      };
      for (const event of ["click", "input", "change", "submit"]) document.addEventListener(event, note, true);
    });
  }
  const page = await context.newPage();
  const errors: string[] = [],
    requests: RequestEntry[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  if (packaged) {
    page.on("console", (message) => {
      if (message.type() === "error" && /Content Security Policy|integrity attribute/i.test(message.text()))
        errors.push(message.text());
    });
  }
  const user = {
    id: "00000000-0000-4000-8000-000000000001",
    aud: "authenticated",
    role: "authenticated",
    email: "fixture@example.invalid",
    app_metadata: {},
    user_metadata: {},
  };
  if (role) {
    const now = Math.floor(Date.now() / 1000);
    const encode = (object: unknown) =>
      Buffer.from(JSON.stringify(object)).toString("base64url");
    const jwt = [
      encode({ alg: "HS256", typ: "JWT" }),
      encode({
        sub: user.id,
        role: "authenticated",
        aud: "authenticated",
        iat: now,
        exp: now + 3600,
      }),
      "Zml4dHVyZQ",
    ].join(".");
    await context.addInitScript(
      ({ key, session }) => localStorage.setItem(key, JSON.stringify(session)),
      {
        key: "sb-" + database.hostname.split(".")[0] + "-auth-token",
        session: {
          access_token: jwt,
          token_type: "bearer",
          refresh_token: "local-fixture",
          expires_in: 3600,
          expires_at: now + 3600,
          user,
        },
      },
    );
  }
  await context.routeWebSocket("**/*", (ws) => ws.close());
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (
      url.hostname === "cdn.jsdelivr.net" &&
      url.pathname.includes("@supabase/supabase-js@")
    ) {
      return route.fulfill({
        path: sdk,
        contentType: "application/javascript",
        headers: { "access-control-allow-origin": "*" },
      });
    }
    const reactAsset =
      /^\/npm\/(react(?:-dom)?)@18\.3\.1\/umd\/(react(?:-dom)?\.production\.min\.js)$/.exec(
        url.pathname,
      );
    if (url.hostname === "cdn.jsdelivr.net" && reactAsset) {
      const file = path.join(
        import.meta.dirname,
        "node_modules",
        reactAsset[1]!,
        "umd",
        reactAsset[2]!,
      );
      return route.fulfill({
        path: file,
        contentType: "application/javascript",
        headers: { "access-control-allow-origin": "*" },
      });
    }
    if (url.origin === origin) {
      const file = path.resolve(root, "." + url.pathname);
      if (
        !file.startsWith(root + path.sep) ||
        !fs.existsSync(file) ||
        !fs.statSync(file).isFile()
      ) {
        errors.push("Missing local asset " + url.pathname);
        return route.fulfill({ status: 404, body: "" });
      }
      if (tracePath && !variant && path.dirname(file) === root && file.endsWith(".html")) {
        const name = path.basename(file);
        let body = instrumentedPages.get(name);
        if (!body) {
          body = execFileSync("python3", [path.join(root, "infra/staging/portal_controls.py"), "--instrument", name],
            {encoding: "utf8"});
          instrumentedPages.set(name, body);
        }
        return route.fulfill({body, contentType:"text/html; charset=utf-8"});
      }
      return route.fulfill({
        path: file,
        contentType: mime[path.extname(file)] || "application/octet-stream",
      });
    }
    if (url.origin === database.origin) {
      const req = route.request();
      const entry = {
        path: url.pathname,
        method: req.method(),
        body: req.postDataJSON(),
      };
      requests.push(entry);
      let data = respond?.(entry, url);
      if (data === undefined) {
        if (url.pathname === "/auth/v1/user") data = user;
        else if (url.pathname === "/rest/v1/profiles" && role)
          data = [
            {
              id: user.id,
              full_name: "حساب تجريبي",
              role,
              approval_status: "approved",
            },
          ];
        else if (url.pathname === "/rest/v1/rpc/is_admin")
          data = role === "admin";
        else data = [];
      }
      if (
        req.headers().accept?.includes("vnd.pgrst.object") &&
        Array.isArray(data)
      )
        data = data[0] || null;
      return route.fulfill({
        status: 200,
        json: data,
        headers: { "content-range": "0-0/1" },
      });
    }
    // All requests are intercepted, including fonts and third-party images.
    return route.abort();
  });
  page.setDefaultTimeout(7000);
  t.after(async () => {
    await context.close();
    assert.deepEqual(errors, []);
  });
  return {
    page,
    requests,
    open: (name: string) =>
      page.goto([origin, variant, name].filter(Boolean).join("/")),
  };
}

for (const variant of [""]) {
  for (const file of fs
    .readdirSync(path.join(root, variant))
    .filter((name) => name.endsWith(".html"))) {
    test(
      "loads signed-out portal " + [variant, file].filter(Boolean).join("/"),
      async (t) => {
        const { page, open } = await fixture(t, { variant });
        await open(file);
        assert.equal(await page.locator("html").getAttribute("dir"), "rtl");
        await page.waitForLoadState("networkidle");
        assert.ok(await page.title());
      },
    );
  }
}

test("packaged CSP blocks parser-injected inline and same-origin scripts", { skip: !packaged }, async () => {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    // strict-dynamic delegates trust to programmatically loaded scripts.
    // Test untrusted parser-inserted markup, not code executed by the test runner.
    await page.addInitScript(() => {
      const found: string[] = [];
      Object.defineProperty(window, "__haderCspViolations", { value: found });
      document.addEventListener("securitypolicyviolation", (event) => {
        if (event.effectiveDirective.startsWith("script-src")) found.push(event.blockedURI);
      });
    });
    const source = fs.readFileSync(path.join(root, "index.html"), "utf8");
    const body = source.replace("</body>",
      '<script>document.documentElement.dataset.cspUntrusted = "executed"</script>' +
      '<script src="./untrusted-fixture.js"></script></body>');
    assert.notEqual(body, source);
    await context.route("**/*", async route => {
      const url = new URL(route.request().url());
      if (url.origin === origin && url.pathname === "/index.html") {
        return route.fulfill({ body, contentType: "text/html" });
      }
      if (url.origin === origin && url.pathname === "/untrusted-fixture.js") {
        return route.fulfill({ body: 'document.documentElement.dataset.cspExternal = "executed"',
          contentType: "application/javascript" });
      }
      const file = path.resolve(root, "." + url.pathname);
      if (url.origin === origin && file.startsWith(root + path.sep) &&
          fs.existsSync(file) && fs.statSync(file).isFile()) {
        return route.fulfill({ path: file, contentType: mime[path.extname(file)] || "application/octet-stream" });
      }
      return route.abort();
    });
    await page.goto(origin + "/index.html");
    await page.waitForFunction(() => {
      const found = Reflect.get(window, "__haderCspViolations") as string[];
      return found.includes("inline") && found.some(value => value.endsWith("/untrusted-fixture.js"));
    });
    assert.equal(await page.locator("html").getAttribute("data-csp-untrusted"), null);
    assert.equal(await page.locator("html").getAttribute("data-csp-external"), null);
  } finally {
    await context.close();
  }
});

test("public portal navigation opens each role entry point", async (t) => {
  const { page, open } = await fixture(t);
  const destinations = [
    "patients.html", "home-provider.html", "doctor.html", "emergency-chat.html",
    "emergency.html", "representatives.html", "medical-center.html",
  ];
  for (const destination of destinations) {
    await open("index.html");
    const link = page.getByRole("navigation", { name:"بوابات المنصة" }).locator(`a[href="${destination}"]`);
    const response = page.waitForResponse(reply => reply.url() === origin + "/" + destination && reply.request().isNavigationRequest());
    await link.click();
    assert.equal((await response).status(), 200);
    await page.waitForURL(origin + "/" + destination);
    assert.equal(await page.locator("html").getAttribute("dir"), "rtl");
  }
});

test("patient opens offers and submits one independent booking through the existing RPC", async (t) => {
  const { page, requests, open } = await fixture(t, {
    role: "patient",
    respond: (req) => {
      if (req.path === "/rest/v1/doctors")
        return [
          {
            id: "doctor-fixture",
            profiles: {
              role: "doctor",
              approval_status: "approved",
              full_name: "طبيب تجريبي",
            },
            specialties: { name_ar: "عام" },
            clinics: null,
          },
        ];
      if (req.path === "/rest/v1/portal_offers")
        return [{ body: "عرض تجريبي", published_at: "2026-01-01" }];
      if (req.path === "/rest/v1/rpc/patient_request_doctor_appointment")
        return { success: true };
    },
  });
  const diagnostics: string[] = [];
  if (packaged) {
    page.on("console", message => {
      if (["warning", "error"].includes(message.type()))
        diagnostics.push(message.text());
    });
    page.on("requestfailed", request => {
      diagnostics.push(new URL(request.url()).pathname + ": " + request.failure()?.errorText);
    });
  }
  await open("patients.html");
  if (packaged) {
    await page.waitForFunction(() => typeof Reflect.get(window, "HaderCreateOffersDialog") === "function");
    assert.match(await page.locator('script[type="module"][src*="portal-offers.js"]').getAttribute("integrity") ?? "", /^sha384-/);
  }
  await page.locator("[data-hader-action=\"haderGo-doctors\"]").first().click();
  await page.locator("#patientDoctorOffers").click();
  try {
    await page.getByText("عرض تجريبي", { exact: true }).waitFor();
  } catch (error) {
    if (packaged) {
      console.error("Synthetic offer diagnostics:", diagnostics,
        await page.locator("dialog[open]").allTextContents(),
        requests.map(request => request.path));
    }
    throw error;
  }
  await page.locator("dialog[open] button").getByText("إغلاق").click();
  await page.locator("#doctorList .doctor-toggle").click();
  await page.locator("#doctorList .doctor-details button").click();
  await page.locator("#bookButton").click();
  await page.waitForFunction(() =>
    document.getElementById("bookingMessage")?.textContent?.includes("تم إرسال"),
  );
  assert.equal(
    requests.filter((r) =>
      r.path.endsWith("/patient_request_doctor_appointment"),
    ).length,
    1,
  );
});

for (const variant of [""]) {
  test(
    [
      variant,
      "public emergency chat creates, sends and restores a conversation",
    ]
      .filter(Boolean)
      .join(" "),
    async (t) => {
      let text = "";
      const { page, open } = await fixture(t, {
        variant,
        respond: (req) => {
          if (req.path !== "/functions/v1/emergency-chat") return;
          if (req.body.action === "create_chat")
            return {
              access_token: "local-chat",
              chat: { id: "chat", visitor_name: "مراجع تجريبي" },
            };
          if (req.body.action === "visitor_send") {
            text = req.body.message ?? "";
            return { success: true };
          }
          return {
            messages: text
              ? [
                  {
                    id: "1",
                    sender_type: "visitor",
                    message: text,
                    created_at: "2026-01-01T12:00:00Z",
                  },
                ]
              : [],
          };
        },
      });
      await open("emergency-chat.html");
      await page.locator("#visitorName").fill("مراجع تجريبي");
      await page.locator("#startButton").click();
      await page.locator("#messageInput").fill("رسالة اختبار");
      await page.locator("#sendButton").click();
      await page.locator("#messages").getByText("رسالة اختبار").waitFor();
      await page.reload();
      await page.locator("#messages").getByText("رسالة اختبار").waitFor();
    },
  );

  test(
    [variant, "approved representative switches between visits and bookings"]
      .filter(Boolean)
      .join(" "),
    async (t) => {
      const { page, open } = await fixture(t, {
        variant,
        role: "representative",
        respond: (req) => {
          if (req.path === "/rest/v1/rep_accounts")
            return [{ status: "approved", employer_name: "شركة تجريبية" }];
        },
      });
      await open("representative.html");
      await page.locator("#app").waitFor();
      await page.locator("button[data-hader-action=\"showSection-bookings\"]").click();
      assert.ok(await page.locator("#bookingsSection").isVisible());
    },
  );

  test(
    [variant, "center sees its doctor and seven schedule rows"]
      .filter(Boolean)
      .join(" "),
    async (t) => {
      const { page, open } = await fixture(t, {
        variant,
        role: "medical_center",
        respond: (req) => {
          if (req.path === "/rest/v1/medical_centers")
            return [{ id: "c1", name: "مركز تجريبي", is_active: true }];
          if (req.path === "/rest/v1/center_doctors")
            return [
              {
                id: "d1",
                center_id: "c1",
                full_name: "طبيب تجريبي",
                is_active: true,
              },
            ];
        },
      });
      await open("medical-center.html");
      await page.locator("#doctorsContainer .schedule-row").last().waitFor();
      assert.equal(
        await page.locator("#doctorsContainer .schedule-row").count(),
        7,
      );
      assert.equal(await page.locator("#doctorsCount").textContent(), "1");
    },
  );

  test(
    [
      variant,
      "independent doctor sees a pending booking and opens the time picker",
    ]
      .filter(Boolean)
      .join(" "),
    async (t) => {
      const { page, open } = await fixture(t, {
        variant,
        role: "doctor",
        respond: (req) => {
          if (req.path === "/rest/v1/doctors")
            return [{ id: "d1", is_active: true, consultation_fee: 100 }];
          if (
            req.path.endsWith("/independent_doctor_appointment_dashboard_data")
          )
            return [
              {
                appointment_id: "a1",
                appointment_status: "pending",
                patient_id: "p1",
                patient_name: "مراجع تجريبي",
                requested_date: "2026-12-02",
              },
            ];
        },
      });
      await open("doctor.html");
      await page
        .locator("#appointmentsList button")
        .getByText("تأكيد وتحديد الساعة")
        .click();
      await page.locator("#appointmentPickerTime").waitFor();
      await page.locator(".picker-cancel").click();
      assert.equal(
        await page.locator(".appointment-picker-overlay").count(),
        0,
      );
    },
  );

  test(
    [variant, "home provider quotes one request with Baghdad arrival time"]
      .filter(Boolean)
      .join(" "),
    async (t) => {
      const { page, open, requests } = await fixture(t, {
        variant,
        role: "home_provider",
        respond: (req) => {
          if (req.path === "/rest/v1/home_service_providers")
            return [
              {
                id: "provider",
                approved: true,
                display_name: "مختبر تجريبي",
                kind: "laboratory",
                subscription_expires_at: "2099-01-01",
              },
            ];
          if (req.path.endsWith("/home_service_provider_requests_v2"))
            return [
              {
                id: "r1",
                description: "طلب تجريبي",
                patient_name: "مراجع تجريبي",
                status: "pending",
                latitude: null,
                longitude: null,
                quoted_price: null,
              },
            ];
        },
      });
      await open("home-provider.html");
      const form = page.locator("#requests form");
      await form.locator("[type=number]").fill("1000");
      await form.locator("[type=time]").fill("10:30");
      const date = await form.locator("select").inputValue();
      await form.locator("button").click();
      await page.waitForFunction(() =>
        document.getElementById("notice")?.textContent?.includes("تم تحديث"),
      );
      const writes = requests.filter((r) =>
        r.path.endsWith("/home_service_progress"),
      );
      assert.equal(writes.length, 1);
      assert.equal(
        writes[0]!.body.p_time,
        new Date(date + "T10:30:00+03:00").toISOString(),
      );
    },
  );

  test(
    [
      variant,
      "administrator searches a representative and refreshes the centers section",
    ]
      .filter(Boolean)
      .join(" "),
    async (t) => {
      const { page, open } = await fixture(t, {
        variant,
        role: "admin",
        respond: (req, url) => {
          if (req.path === "/rest/v1/rep_accounts")
            return [
              {
                profile_id: "r1",
                status: "approved",
                profiles: { full_name: "مندوب تجريبي" },
                created_at: "2026-01-01",
                subscription_expires_at: "2099-01-01",
              },
            ];
          if (req.path === "/rest/v1/medical_centers")
            return [{ id: "c1", name: "مركز تجريبي", is_active: true }];
        },
      });
      await open("admin.html");
      await page.locator("#dashboard").waitFor();
      // Invoke the same global handlers used by the sidebar and responsive menu.
      await page.evaluate(() => showSection("representativesSection"));
      await page
        .locator("#representativesTable")
        .getByText("مندوب تجريبي", { exact: true })
        .waitFor();
      await page.locator("#representativeSearch").fill("مندوب");
      await page.evaluate(() => showSection("medicalCentersAdminSection"));
      await page.waitForFunction(
        () => document.getElementById("mcTotal")?.textContent === "1",
      );
      await page.evaluate(() => refreshAll());
      assert.equal(await page.locator("#mcTotal").textContent(), "1");
    },
  );
}
