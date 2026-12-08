import { test } from 'node:test';
import { traceIndependentControls } from './independent-control-trace.mts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from 'playwright-core';

const origin = 'https://localhost:18443';
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGNkaGBgYGBgYmBgYGBgAAAGKgCE5tEtPAAAAABJRU5ErkJggg==',
  'base64',
);
function fixturePassword(role: 'PATIENT' | 'LAB' | 'NURSE'): string {
  const value = process.env['HADER_CI_HOME_' + role + '_PASSWORD'];
  if (!value || value.length < 16) throw new Error('Missing generated home-care credential');
  return value;
}

async function main() {
  const patientPassword = fixturePassword('PATIENT');
  const labPassword = fixturePassword('LAB');
  const nursePassword = fixturePassword('NURSE');
  const browser = await chromium.launch();
  try {
    async function open(location = false) {
      const context = await browser.newContext({
        ignoreHTTPSErrors: true,
        acceptDownloads: true,
        ...(location
          ? { permissions: ['geolocation'], geolocation: { latitude: 32.02, longitude: 44.34 } }
          : {}),
      });
      await traceIndependentControls(context, 'home-browser');
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      const offOrigin: string[] = [];
      await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.origin === origin) return route.continue();
        offOrigin.push(url.href);
        return route.abort();
      });
      return { context, page, errors, offOrigin };
    }
    const patient = await open(true);
    const { csrfToken } = (await (
      await patient.context.request.get(origin + '/v2/session')
    ).json()) as { csrfToken: string };
    const login = await patient.context.request.post(origin + '/v2/session', {
      headers: { Origin: origin, 'X-CSRFToken': csrfToken },
      data: { identifier: '07700000181', password: patientPassword },
    });
    assert.equal(login.status(), 200);
    await patient.page.goto(origin + '/home-services.html?kind=laboratory', {
      waitUntil: 'domcontentloaded',
    });
    await patient.page
      .locator('#provider option')
      .filter({ hasText: 'Synthetic Home Lab' })
      .waitFor({ state: 'attached' });
    await patient.page.locator('#provider').selectOption({ label: 'Synthetic Home Lab — Najaf' });
    await patient.page.locator('#description').fill('Synthetic lab visit');
    await patient.page.locator('#contactPhone').fill('07700000181');
    await patient.page.locator('#address').fill('Synthetic test address');
    await patient.page
      .locator('#prescription')
      .setInputFiles({ name: 'prescription.png', mimeType: 'image/png', buffer: png });
    await patient.page.locator('#locate').click();
    await patient.page.getByText('تم تحديد موقعك بنجاح', { exact: true }).waitFor();
    await patient.page.locator('#send').click();
    const patientCard = patient.page
      .locator('#requests section')
      .filter({ hasText: 'Synthetic lab visit' });
    await patientCard.getByRole('button', { name: 'عرض الوصفة', exact: true }).waitFor();
    const lab = await open();
    await lab.page.goto(origin + '/home-provider.html', { waitUntil: 'domcontentloaded' });
    await lab.page.locator('#email').fill('lab-home@staging.invalid');
    await lab.page.locator('#password').fill(labPassword);
    await lab.page.locator('#form button').click();
    const labCard = lab.page
      .locator('#requests article')
      .filter({ hasText: 'Synthetic lab visit' });
    await labCard.getByText('Synthetic Home Patient', { exact: false }).waitFor();
    await labCard.getByText('Synthetic test address', { exact: false }).waitFor();
    const mapLink = await labCard
      .getByRole('link', { name: 'فتح موقع الزيارة على الخريطة' })
      .getAttribute('href');
    assert.equal(new URL(mapLink ?? '').searchParams.get('query'), '32.02,44.34');
    await labCard.getByRole('button', { name: 'عرض الوصفة', exact: true }).waitFor();
    await labCard.getByLabel('السعر بالدينار').fill('1000');
    await labCard.getByLabel('وقت الوصول').fill('12:00');
    await labCard.getByRole('button', { name: 'إرسال العرض', exact: true }).click();
    await labCard.getByText('بانتظار قبول المراجع', { exact: false }).waitFor();
    await patient.context.clearPermissions();
    await patient.page.locator('#refresh').click();
    patient.page.once('dialog', (dialog) => dialog.accept());
    await patientCard.getByRole('button', { name: 'قبول العرض', exact: true }).click();
    await patientCard.getByText('مؤكد', { exact: false }).waitFor();
    await patientCard.getByText('دورك رقم 2 — قبلك 1 مراجع.', { exact: true }).waitFor();
    assert.equal(await patient.page.getByText('Private preceding appointment').count(), 0);
    await lab.page.locator('#refresh').click();
    for (const label of ['الانطلاق', 'تم الوصول', 'إكمال الزيارة'])
      await labCard.getByRole('button', { name: label, exact: true }).click();
    await labCard
      .getByLabel('ملف نتيجة التحليل')
      .setInputFiles({ name: 'result.png', mimeType: 'image/png', buffer: png });
    await labCard.getByRole('button', { name: 'رفع النتيجة', exact: true }).click();
    await labCard.getByRole('button', { name: 'عرض نتيجة التحليل', exact: true }).waitFor();
    await patient.page.locator('#refresh').click();
    await patientCard.getByText('مكتمل', { exact: false }).waitFor();
    assert.equal(await patientCard.getByText('دورك رقم', { exact: false }).count(), 0);
    assert.equal(
      await patientCard.getByRole('button', { name: 'عرض نتيجة التحليل', exact: true }).count(),
      0,
    );
    await labCard.getByRole('button', { name: 'إتاحة النتائج للمراجع', exact: true }).click();
    await labCard.getByText('النتائج جاهزة', { exact: false }).waitFor();
    await patient.page.locator('#refresh').click();
    const result = patientCard.getByRole('button', { name: 'عرض نتيجة التحليل', exact: true });
    await result.waitFor();
    const download = patient.page.waitForEvent('download');
    await result.click();
    const received = await download;
    assert.deepEqual(fs.readFileSync(await received.path()), png);
    await patient.page.goto(origin + '/home-services.html?kind=male', {
      waitUntil: 'domcontentloaded',
    });
    await patient.page
      .locator('#provider option')
      .filter({ hasText: 'Synthetic Home Nurse' })
      .waitFor({ state: 'attached' });
    assert.equal(
      await patient.page
        .locator('#provider option')
        .filter({ hasText: 'Synthetic Home Lab' })
        .count(),
      0,
    );
    await patient.page.locator('#provider').selectOption({ label: 'Synthetic Home Nurse — Najaf' });
    await patient.page.locator('#description').fill('Synthetic nursing visit');
    await patient.page.locator('#contactPhone').fill('07700000181');
    await patient.page.locator('#address').fill('Synthetic nursing test address');
    await patient.page.locator('#send').click();
    const nursingPatientCard = patient.page
      .locator('#requests section')
      .filter({ hasText: 'Synthetic nursing visit' });
    await nursingPatientCard.getByText('بانتظار الرد', { exact: false }).waitFor();
    await lab.page.locator('#refresh').click();
    await labCard.getByText('النتائج جاهزة', { exact: false }).waitFor();
    assert.equal(
      await lab.page
        .locator('#requests article')
        .filter({ hasText: 'Synthetic nursing visit' })
        .count(),
      0,
    );

    const nurse = await open();
    await nurse.page.goto(origin + '/home-provider.html', { waitUntil: 'domcontentloaded' });
    await nurse.page.locator('#email').fill('nurse-home@staging.invalid');
    await nurse.page.locator('#password').fill(nursePassword);
    await nurse.page.locator('#form button').click();
    const nurseCard = nurse.page
      .locator('#requests article')
      .filter({ hasText: 'Synthetic nursing visit' });
    await nurseCard.getByText('Synthetic nursing test address', { exact: false }).waitFor();
    assert.equal(
      await nurse.page
        .locator('#requests article')
        .filter({ hasText: 'Synthetic lab visit' })
        .count(),
      0,
    );
    await nurseCard.getByLabel('السعر بالدينار').fill('1000');
    await nurseCard.getByLabel('وقت الوصول').fill('12:00');
    await nurseCard.getByRole('button', { name: 'إرسال العرض', exact: true }).click();
    await nurseCard.getByText('بانتظار قبول المراجع', { exact: false }).waitFor();
    await patient.page.locator('#refresh').click();
    patient.page.once('dialog', (dialog) => dialog.accept());
    await nursingPatientCard.getByRole('button', { name: 'قبول العرض', exact: true }).click();
    await nursingPatientCard.getByText('مؤكد', { exact: false }).waitFor();
    await nursingPatientCard.getByText('دورك رقم 1 — قبلك 0 مراجع.', { exact: true }).waitFor();
    await nurse.page.locator('#refresh').click();
    for (const label of ['الانطلاق', 'تم الوصول', 'إكمال الزيارة'])
      await nurseCard.getByRole('button', { name: label, exact: true }).click();
    await nurseCard.getByText('مكتمل', { exact: false }).waitFor();
    assert.equal(await nurseCard.getByLabel('ملف نتيجة التحليل').count(), 0);
    await patient.page.locator('#refresh').click();
    await nursingPatientCard.getByText('مكتمل', { exact: false }).waitFor();
    assert.deepEqual(nurse.errors, []);
    await nurse.context.close();
    assert.deepEqual(patient.errors, []);
    assert.deepEqual(lab.errors, []);
    assert.deepEqual([...patient.offOrigin, ...lab.offOrigin, ...nurse.offOrigin], []);
    console.log(
      'PASS original home care pages served by Django: GPS booking, scoped providers, private lab results and nursing visits',
    );
    await patient.context.close();
    await lab.context.close();
  } finally {
    await browser.close();
  }
}
await test('Home nursing and laboratory journey', main);
