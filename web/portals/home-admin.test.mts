import { test } from 'node:test';
import { requireFixtureCredential } from './staging-credentials.mts';
import { stagingPatientPassword } from './staging-patient-fixture.mts';
import { traceIndependentControls } from './independent-control-trace.mts';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const origin = 'https://localhost:18443';
await test('Home services and representative administration', async () => {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    await traceIndependentControls(context, 'home-admin');
    const session = await context.request.get(origin + '/v2/session');
    assert.equal(session.status(), 200);
    const csrf = ((await session.json()) as { csrfToken: string }).csrfToken;
    const login = await context.request.post(origin + '/v2/session', {
      headers: { Origin: origin, 'X-CSRFToken': csrf },
      data: {
        identifier: 'offers-admin@staging.invalid',
        password: requireFixtureCredential('HADER_CI_OFFERS_ADMIN_PASSWORD'),
      },
    });
    assert.equal(login.status(), 200);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const external: string[] = [];
    await context.route('**/*', (route) => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      external.push(route.request().url());
      return route.abort();
    });
    await page.goto(origin + '/home-admin.html');
    assert.equal(await page.locator('html').getAttribute('data-hader-engine'), 'django');
    await page.locator('#name').fill('Synthetic Admin Nurse');
    await page.locator('#providerEmail').fill('new-nurse@staging.invalid');
    await page.locator('#providerPassword').fill('Synthetic-Admin-Nurse-782!');
    await page.locator('#phone').fill('07700000099');
    await page.locator('#governorate').fill('Najaf');
    await page.locator('#kind').selectOption('female');
    await page.locator('#add button').click();
    const card = page.locator('#providers form').filter({ hasText: 'Synthetic Admin Nurse' });
    const approved = card.getByRole('checkbox');
    await approved.waitFor();
    assert.equal(await approved.isChecked(), false);
    await approved.check();
    await card.getByRole('button', { name: 'حفظ حالة الاعتماد' }).click();
    await page.getByText('تم حفظ حالة الاعتماد', { exact: true }).waitFor();
    page.once('dialog', (d) => d.accept());
    await card.getByRole('button', { name: 'تجديد الاشتراك' }).click();
    await page.getByText('تم تجديد الاشتراك لمدة 30 يوماً.', { exact: true }).waitFor();
    await page.reload();
    await approved.waitFor();
    assert.equal(await approved.isChecked(), true);
    assert.doesNotMatch(await card.locator('p').innerText(), /غير محدد/);
    assert.deepEqual(errors, []);
    console.log('PASS original home admin: create, list, approve, renew, reload');

    await page.goto(origin + '/visit-services.html');
    assert.equal(await page.locator('html').getAttribute('data-hader-engine'), 'django');
    await page.getByRole('button', { name: 'تحديد مواقع العيادات والمراكز' }).click();
    const clinic = page.locator('#results .item').filter({ hasText: 'طبيب الحجز التجريبي' });
    await clinic.getByLabel('خط العرض').fill('32');
    await clinic.getByLabel('خط الطول').fill('44.3');
    await clinic.getByRole('button', { name: 'حفظ موقع العيادة' }).click();
    await page.getByText('تم التحديث.', { exact: true }).waitFor();
    assert.equal(await clinic.getByLabel('خط العرض').inputValue(), '32');
    assert.equal(await clinic.getByLabel('خط الطول').inputValue(), '44.3');

    await page.goto(origin + '/');
    await page.getByRole('link', { name: 'إدارة المندوبين', exact: true }).click();
    assert.equal(new URL(page.url()).pathname, '/admin-representatives.html');
    const waiting = page.locator('#list article').filter({ hasText: 'Synthetic Directory Rep 1' });
    await waiting.getByText('بانتظار تأكيد البريد', { exact: true }).waitFor();
    assert.equal(await waiting.getByRole('button').count(), 0);
    const search = page.locator('#search');
    await search.fill('07700000350');
    const rep = page.locator('#list article').filter({ hasText: 'Synthetic Directory Rep 0' });
    await rep.getByText(/Synthetic <office>/).waitFor();
    assert.equal(await page.locator('#list article').count(), 1);
    for (const [button, status] of [
      ['قبول المندوب', 'معتمد'],
      ['تعليق الحساب', 'موقوف'],
      ['إعادة تفعيل الحساب', 'معتمد'],
      ['تعليق الحساب', 'موقوف'],
      ['رفض الحساب', 'مرفوض'],
    ] as const) {
      page.once('dialog', (d) => d.accept());
      const request = page.waitForResponse(
        (response) =>
          response.request().method() === 'PUT' &&
          /\/v2\/admin\/representatives\/[^/]+\/status$/.test(response.url()),
      );
      await rep.getByRole('button', { name: button, exact: true }).click();
      assert.equal((await request).status(), 204);
      await rep.getByText(status, { exact: true }).waitFor();
      if (button === 'قبول المندوب') {
        page.once('dialog', (dialog) => dialog.accept());
        const renewal = page.waitForResponse(
          (response) =>
            response.request().method() === 'POST' &&
            /\/v2\/admin\/representatives\/[^/]+\/renew$/.test(response.url()),
        );
        await rep.getByRole('button', { name: 'تجديد الاشتراك 30 يوماً', exact: true }).click();
        assert.equal((await renewal).status(), 204);
        await page.getByText('تم تجديد اشتراك المندوب.', { exact: true }).waitFor();
        await rep.getByText(/نهاية الاشتراك: \d{4}-\d{2}-\d{2}/).waitFor();
      }
    }
    await page.reload();
    await rep.getByText('مرفوض', { exact: true }).waitFor();
    console.log(
      'PASS original representative admin served by Django: phone search, verification gate and enabled, suspended and rejected states persist',
    );

    const patientContext = await browser.newContext({
      ignoreHTTPSErrors: true,
      permissions: ['geolocation'],
      geolocation: { latitude: 32, longitude: 44.3 },
    });
    await patientContext.route('**/*', (route) => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      external.push(route.request().url());
      return route.abort();
    });
    const patient = await patientContext.newPage();
    await patient.goto(origin + '/patients.html');
    await patient.locator('#identifier').fill('07700000002');
    await patient.getByLabel('كلمة المرور').fill(stagingPatientPassword());
    const patientLogin = patient.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/patients.html' &&
        response.request().method() === 'POST',
    );
    await patient.getByRole('button', { name: 'تسجيل الدخول' }).click();
    const loginResponse = await patientLogin;
    assert.ok(
      loginResponse.status() >= 200 && loginResponse.status() < 400,
      `Patient portal login failed: HTTP ${loginResponse.status()}`,
    );
    await patient.getByRole('link', { name: 'خدمات حاضر', exact: true }).click();
    await patient.getByRole('button', { name: 'الأطباء والمراكز بالقرب مني' }).click();
    await patient.getByRole('button', { name: 'استخدام موقعي والبحث' }).click();
    await patient
      .locator('#results')
      .getByText(/طبيب الحجز التجريبي/)
      .waitFor();
    assert.equal(
      await patient.getByRole('button', { name: 'تحديد مواقع العيادات والمراكز' }).count(),
      0,
    );
    assert.equal((await patientContext.request.get(origin + '/home-admin.html')).status(), 403);
    assert.equal(
      (await patientContext.request.get(origin + '/admin-representatives.html')).status(),
      403,
    );
    assert.equal(
      (await patientContext.request.get(origin + '/v2/admin/representatives')).status(),
      403,
    );
    await patient.getByRole('button', { name: 'إرسال طلب دعم فني' }).click();
    await patient.getByLabel('عنوان المشكلة').fill('Synthetic visit support');
    await patient.getByLabel('تفاصيل المشكلة').fill('Safe synthetic support text.');
    await patient.getByRole('button', { name: 'إرسال طلب الدعم' }).click();
    await patient
      .locator('#results')
      .getByText(/Synthetic visit support/)
      .waitFor();
    await patientContext.close();
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    console.log(
      'PASS original visit services from Django: admin saves location, patient finds nearby clinician and files a support ticket, zero external requests',
    );
  } finally {
    await browser.close();
  }
});
