import { test } from 'node:test';
import { stagingPatientPassword } from './staging-patient-fixture.mts';
import { traceIndependentControls } from './independent-control-trace.mts';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const origin = 'https://localhost:18443';
const fingerprint = process.env.HADER_STAGE_TLS_SPKI;
await test('Notification enrollment and revocation', async () => {
  assert.match(
    fingerprint ?? '',
    /^[A-Za-z0-9+/]{43}=$/,
    'Provide the disposable staging TLS fingerprint.',
  );
  const browser = await chromium.launch({
    args: ['--ignore-certificate-errors-spki-list=' + fingerprint],
  });
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    await traceIndependentControls(context, 'native-notifications');
    const { csrfToken } = (await (await context.request.get(origin + '/v2/session')).json()) as {
      csrfToken: string;
    };
    const login = await context.request.post(origin + '/v2/session', {
      headers: { Origin: origin, 'X-CSRFToken': csrfToken },
      data: { identifier: '07700000002', password: stagingPatientPassword() },
    });
    assert.equal(login.status(), 200);
    const page = await context.newPage();
    const offOrigin: string[] = [];
    const errors: string[] = [];
    context.on('request', (request) => {
      const url = request.url();
      if (new URL(url).origin !== origin) offOrigin.push(url);
    });
    page.on('pageerror', (error) => errors.push(error.message));
    await context.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
    );
    await page.addInitScript(() => {
      // Stub only the browser's push provider. All account and subscription API calls go to Django.
      let subscription: { toJSON(): unknown; unsubscribe(): Promise<boolean> } | null = null;
      const pushManager = {
        getSubscription: async () => subscription,
        subscribe: async (options: { applicationServerKey: Uint8Array }) => {
          const key = btoa(String.fromCharCode(...options.applicationServerKey))
            .replace(/=/g, '')
            .replace(/\+/g, '-')
            .replace(/\//g, '_');
          subscription = {
            toJSON: () => ({
              endpoint: 'https://fcm.googleapis.com/fcm/send/hader-stage-notification',
              keys: { auth: 'YWFhYWFhYWFhYWFhYWFhYQ', p256dh: key },
            }),
            unsubscribe: async () => {
              subscription = null;
              return true;
            },
          };
          return subscription;
        },
      };
      const register = navigator.serviceWorker.register.bind(navigator.serviceWorker);
      Object.defineProperty(navigator.serviceWorker, 'register', {
        value: async (script: string) => {
          await register(script);
          return { active: true, pushManager };
        },
      });
      Object.defineProperty(Notification, 'requestPermission', { value: async () => 'granted' });
    });
    const shell = await page.goto(origin + '/notifications.html?from=patient');
    assert.equal(shell?.status(), 200);
    assert.match(shell?.headers()['content-security-policy'] ?? '', /worker-src 'self'/);
    assert.equal(
      await page.locator('#haderNotificationBack').getAttribute('href'),
      './patients.html',
    );
    const more = page.getByRole('button', { name: 'عرض المزيد' });
    await more.click();
    const oldest = page.locator('#list article').filter({ hasText: 'تنبيه الاختبار الأول' });
    await oldest.waitFor();
    assert.equal(
      await page
        .locator('#list article')
        .filter({ hasText: /تنبيه الاختبار الأول|تنبيه اصطناعي/ })
        .count(),
      51,
    );
    assert.equal(await page.getByText('تنبيه خاص بحساب آخر', { exact: true }).count(), 0);
    const marked = page.waitForResponse(
      (res) =>
        /\/v2\/notifications\/\d+\/read$/.test(res.url()) && res.request().method() === 'PUT',
    );
    await oldest.getByRole('button', { name: 'تحديد كمقروء' }).click();
    assert.equal((await marked).status(), 204);
    await oldest.waitFor({ state: 'detached' });
    await more.click();
    await oldest.waitFor();
    assert.equal(await oldest.getByRole('button', { name: 'تحديد كمقروء' }).count(), 0);

    const enable = page.getByRole('button', { name: 'تفعيل إشعارات الهاتف' });
    const put = page.waitForResponse(
      (res) => res.url().endsWith('/v2/notifications/devices') && res.request().method() === 'PUT',
    );
    await enable.click();
    assert.equal((await put).status(), 204);
    const remove = page.waitForResponse(
      (res) =>
        res.url().endsWith('/v2/notifications/devices') && res.request().method() === 'DELETE',
    );
    await page.getByRole('button', { name: 'إيقاف إشعارات هذا الهاتف' }).click();
    assert.equal((await remove).status(), 204);
    await page.getByText('توقفت إشعارات هذا الهاتف.', { exact: true }).waitFor();
    const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
    assert.equal(scope, origin + '/');
    assert.deepEqual(offOrigin, []);
    assert.deepEqual(errors, []);
    console.log(
      'PASS original notifications served by Django: pagination, per-account read state, real service worker, enrollment and revocation',
    );
  } finally {
    await browser.close();
  }
});
