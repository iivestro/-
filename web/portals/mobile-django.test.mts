import { test } from "node:test";
import { requireFixtureCredential } from "./staging-credentials.mts";
import { stagingPatientPassword } from "./staging-patient-fixture.mts";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {createRequire} from "node:module";
import {request} from "playwright-core";

const origin = "https://localhost:18443";
const root = path.resolve(import.meta.dirname, "../..");
await test("Patient and pro mobile session transport", async () => {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), "hader-mobile-django-"));
  const realFetch = globalThis.fetch;
  const originalReader = Object.getOwnPropertyDescriptor(globalThis, "FileReader");
  class BrowserlessReader {
    result: string | null = null;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    readAsDataURL(blob: Blob) {
      void blob.arrayBuffer().then(bytes => {
        this.result = "data:application/octet-stream;base64," + Buffer.from(bytes).toString("base64");
        this.onload?.();
      }, () => this.onerror?.());
    }
  }
  Object.defineProperty(globalThis, "FileReader", {configurable: true, value: BrowserlessReader});
  try {
    execFileSync(process.execPath, [
      path.join(import.meta.dirname, "node_modules/typescript/bin/tsc"),
      "--strict", "--skipLibCheck", "--target", "ES2022", "--module", "commonjs",
      "--outDir", target, path.join(root, "apps/mobile-shared/src/api/session.ts"),
      path.join(root, "apps/mobile-shared/src/api/care.ts"),
    ]);
    const {stageSession} = createRequire(import.meta.url)(path.join(target, "session.js")) as
      Pick<typeof import("../../apps/mobile-shared/src/api/session.ts"), "stageSession">;

    const {careApi} = createRequire(import.meta.url)(path.join(target, "care.js")) as
      Pick<typeof import("../../apps/mobile-shared/src/api/care.ts"), "careApi">;
    let patientId = "";
    let expectedPdf = "";

    async function check(
      role: "patient" | "doctor", identifier: string, password: string, detailRoute: string,
    ) {
      const cookies = await request.newContext({ignoreHTTPSErrors: true});
      let offline = false;
      try {
        // Only provide a cookie store for the Node runner. The shared mobile client
        // still chooses its own URLs, CSRF, headers, request bodies and verbs.
        globalThis.fetch = async (input, init) => {
          if (offline) throw new TypeError("Synthetic offline transport");
          const url = new URL(String(input));
          assert.equal(url.origin, origin);
          const response = await cookies.fetch(url.href, {
            method: init?.method ?? "GET",
            headers: Object.fromEntries(new Headers(init?.headers)),
            ...(typeof init?.body === "string" ? {data: init.body} : {}),
            maxRedirects: 0,
          });
          const encoding = response.headers()["content-encoding"];
          // Playwright owns the cookie jar. Its headers() representation joins
          // multiple Set-Cookie values with newlines, which Fetch Headers rejects.
          // Do not expose cookies to the simulated mobile Fetch response.
          const headers = new Headers();
          for (const {name, value} of response.headersArray()) {
            if (name.toLowerCase() !== "set-cookie") headers.append(name, value);
          }
          if (encoding) {
            headers.delete("content-encoding");
            headers.delete("content-length");
          }
          const result = new Response(response.status() === 204 ? null : new Uint8Array(await response.body()), {
            status: response.status(), headers,
          });
          Object.defineProperty(result, "url", {value: response.url()});
          return result;
        };
        const api = stageSession(origin, [role]);
        const account = await api.login(identifier, password);
        assert.equal(account.role, role);
        assert.equal((await stageSession(origin, [role]).restore())?.id, account.id);
        offline = true;
        await assert.rejects(stageSession(origin, [role]).restore());
        offline = false;
        assert.equal((await stageSession(origin, [role]).restore())?.id, account.id);
        assert.equal(await stageSession(origin, [role === "patient" ? "doctor" : "patient"]).restore(), null);
        const detail = await cookies.get(origin + detailRoute);
        assert.equal(detail.status(), 200);
        const clinical = careApi(origin, account.id, [role]);
        if (role === "patient") {
          patientId = account.id;
          const file = (await clinical.records()).items.find(row => row.title === "Synthetic mobile PDF");
          assert.ok(file);
          const pdf = await clinical.recordFile(String(file.id), String(file.mime_type));
          expectedPdf = pdf.base64;
          assert.match(Buffer.from(expectedPdf, "base64").toString("ascii", 0, 8), /^%PDF-/);
        } else {
          const file = (await clinical.clinicalFiles(patientId)).items.find(row => row.title === "Synthetic mobile PDF");
          assert.ok(file);
          const pdf = await clinical.clinicalFile(patientId, String(file.id), String(file.mime_type));
          assert.equal(pdf.base64, expectedPdf);
          await assert.rejects(clinical.recordFile(String(file.id), String(file.mime_type)));
          const managed = await clinical.managedClinics();
          assert.equal(managed.items.length, 1);
          const clinic = managed.items[0];
          assert.ok(clinic);
          const previous = await clinical.clinicSchedule(clinic.id);
          const newLimit = previous.daily_limit === 3 ? 4 : 3;
          await clinical.saveClinicSchedule(clinic.id, {...previous,daily_limit:newLimit});
          const reloaded = await clinical.clinicSchedule(clinic.id);
          assert.equal(reloaded.daily_limit, newLimit);
          assert.deepEqual(reloaded.shifts, previous.shifts);
          await clinical.saveClinicSchedule(clinic.id, previous);
          const booking = (await clinical.bookings()).items.find(row => row.patient_id === patientId);
          assert.ok(booking);
          // The patient selects the booking day; clinicians reschedule its time.
          // Derive a different future hour/minute from the actual fixture, even across midnight.
          assert.equal(booking.status, "confirmed");
          const original = Date.parse(String(booking.appointment_at));
          const baghdadDay = (stamp: number) => new Date(stamp + 3*3600000).toISOString().slice(0,10);
          assert.ok(Number.isFinite(original));
          assert.equal(baghdadDay(original), booking.requested_date);
          const plusFive = original + 5*60000;
          const next = baghdadDay(plusFive) === booking.requested_date ? plusFive : original - 5*60000;
          assert.ok(next > Date.now());
          assert.equal(baghdadDay(next), booking.requested_date);
          const arrival = new Date(next).toISOString();
          await clinical.decision(String(booking.id), "doctor", "reschedule", arrival);
          const moved = (await clinical.bookings()).items.find(row => row.id === booking.id);
          assert.equal(moved?.status, "confirmed");
          assert.equal(moved?.requested_date, booking.requested_date);
          assert.equal(new Date(String(moved?.appointment_at)).toISOString(), new Date(arrival).toISOString());
          console.log("PASS HADER Pro booking reschedule through authenticated HTTPS transport");
          console.log("PASS HADER Pro schedules: list owned clinics, save booking capacity, reload unchanged periods");
        }
        await api.signOut();
      } finally {
        await cookies.dispose();
      }
    }

    await check("patient", "07700000002", stagingPatientPassword(), "/v2/medical/history");
    await check("doctor", "booking-browser@staging.invalid", requireFixtureCredential("HADER_CI_CLINICIAN_PASSWORD"), "/v2/bookings");
    console.log("PASS patient and pro session transport: HTTPS, cookies, restored session, scoped private PDF and logout");
  } finally {
    globalThis.fetch = realFetch;
    if (originalReader) Object.defineProperty(globalThis, "FileReader", originalReader);
    else Reflect.deleteProperty(globalThis, "FileReader");
    fs.rmSync(target, {recursive: true, force: true});
  }
});
