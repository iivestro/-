import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {createRequire} from "node:module";
import {request} from "playwright-core";

const origin = "https://localhost:18443";
const root = path.resolve(import.meta.dirname, "../..");
const target = fs.mkdtempSync(path.join(os.tmpdir(), "hader-mobile-django-"));
const realFetch = globalThis.fetch;
try {
  execFileSync(process.execPath, [
    path.join(import.meta.dirname, "node_modules/typescript/bin/tsc"),
    "--strict", "--skipLibCheck", "--target", "ES2022", "--module", "commonjs",
    "--outDir", target, path.join(root, "apps/mobile-shared/src/api/session.ts"),
  ]);
  const {stageSession} = createRequire(import.meta.url)(path.join(target, "session.js")) as
    Pick<typeof import("../../apps/mobile-shared/src/api/session.ts"), "stageSession">;

  async function check(
    role: "patient" | "doctor", identifier: string, password: string, detailRoute: string,
  ) {
    const cookies = await request.newContext({ignoreHTTPSErrors: true});
    try {
      // Only provide a cookie store for the Node runner. The shared mobile client
      // still chooses its own URLs, CSRF, headers, request bodies and verbs.
      globalThis.fetch = async (input, init) => {
        const url = new URL(String(input));
        assert.equal(url.origin, origin);
        const response = await cookies.fetch(url.href, {
          method: init?.method ?? "GET",
          headers: Object.fromEntries(new Headers(init?.headers)),
          ...(typeof init?.body === "string" ? {data: init.body} : {}),
          maxRedirects: 0,
        });
        return new Response(response.status() === 204 ? null : await response.text(), {
          status: response.status(),
        });
      };
      const api = stageSession(origin, [role]);
      const account = await api.login(identifier, password);
      assert.equal(account.role, role);
      assert.equal((await stageSession(origin, [role]).restore())?.id, account.id);
      assert.equal(await stageSession(origin, [role === "patient" ? "doctor" : "patient"]).restore(), null);
      const detail = await cookies.get(origin + detailRoute);
      assert.equal(detail.status(), 200);
      await api.signOut();
    } finally {
      await cookies.dispose();
    }
  }

  await check("patient", "07700000002", "staging-fixture-A21", "/v2/medical/history");
  await check("doctor", "booking-browser@staging.invalid", "Synthetic-Stage-Clinician-724!", "/v2/bookings");
  console.log("PASS patient and pro session transport: HTTPS, cookies, CSRF, role, restored session and logout");
} finally {
  globalThis.fetch = realFetch;
  fs.rmSync(target, {recursive: true, force: true});
}
