import { test } from 'node:test';
import { requireFixtureCredential } from './staging-credentials.mts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

declare class HaderNativeTransport {
  constructor(origin: string);
  request(path: string, method?: 'GET' | 'POST', body?: unknown): Promise<unknown>;
}
const root = path.resolve(import.meta.dirname, '../..');
const origin = 'https://localhost:18443';
const HADER_CI_OFFERS_ADMIN_PASSWORD = requireFixtureCredential('HADER_CI_OFFERS_ADMIN_PASSWORD');
const HADER_CI_OFFERS_PATIENT_PASSWORD = requireFixtureCredential(
  'HADER_CI_OFFERS_PATIENT_PASSWORD',
);

async function main() {
  const browser = await chromium.launch();
  try {
    async function open(
      identifier: string,
      password: string,
      canPublish: boolean,
      audience: 'medical_center',
    ) {
      const context = await browser.newContext({ ignoreHTTPSErrors: true });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname.startsWith('/v2/')) return route.continue();
        if (url.pathname === '/offer-test.html')
          return route.fulfill({
            contentType: 'text/html',
            body: '<!doctype html><html lang="ar" dir="rtl"><body><script src="/assets/js/api/native-session.js"></script></body></html>',
          });
        const file = path.resolve(root, '.' + url.pathname);
        if (file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile())
          return route.fulfill({ path: file });
        return route.abort();
      });
      await page.goto(origin + '/offer-test.html');
      await page.evaluate(
        async ({ identifier, password, canPublish, audience }) => {
          Object.assign(window, { HADER_SUPABASE_CONFIG: { nativeOffers: true } });
          const transport = new HaderNativeTransport(location.origin);
          await transport.request('/v2/session');
          await transport.request('/v2/session', 'POST', { identifier, password });
          const modulePath: string = '/visual/portal-offers.js';
          const { createOffersDialog } = (await import(modulePath)) as {
            createOffersDialog(
              client: unknown,
              publish: boolean,
              audience: 'medical_center',
            ): () => void;
          };
          const forbidden = new Proxy(
            {},
            {
              get() {
                throw Error('Legacy access during native offer test');
              },
            },
          );
          createOffersDialog(forbidden, canPublish, audience)();
        },
        { identifier, password, canPublish, audience },
      );
      return { page, context, errors };
    }
    const admin = await open(
      'offers-admin@staging.invalid',
      HADER_CI_OFFERS_ADMIN_PASSWORD,
      true,
      'medical_center',
    );
    await admin.page.locator('dialog textarea').fill('عرض مركز اصطناعي');
    const posted = admin.page.waitForResponse(
      (r) => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v2/offers',
    );
    await admin.page.getByRole('button', { name: 'نشر العرض', exact: true }).click();
    assert.equal((await posted).status(), 201);
    await admin.page
      .locator('dialog article')
      .getByText('عرض مركز اصطناعي', { exact: true })
      .waitFor();
    assert.deepEqual(admin.errors, []);
    await admin.context.close();
    const patient = await open(
      '07700000133',
      HADER_CI_OFFERS_PATIENT_PASSWORD,
      false,
      'medical_center',
    );
    await patient.page
      .locator('dialog article')
      .getByText('عرض مركز اصطناعي', { exact: true })
      .waitFor();
    assert.equal(
      await patient.page.getByRole('button', { name: 'نشر العرض', exact: true }).count(),
      0,
    );
    const notices = await patient.page.evaluate(async () => {
      const t = new HaderNativeTransport(location.origin);
      return (await t.request('/v2/notifications')) as { results: { body: string }[] };
    });
    assert(notices.results.some((n) => n.body === 'عرض مركز اصطناعي'));
    assert.deepEqual(patient.errors, []);
    await patient.context.close();
    console.log(
      'PASS: original offer dialog publishes through Django and the patient receives the native notice.',
    );
  } finally {
    await browser.close();
  }
}
await test('Offers and patient notifications', main);
