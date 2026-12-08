import { test } from 'node:test';
import { requireFixtureCredential } from './staging-credentials.mts';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const origin = 'https://localhost:18443';
await test('Public registration and medical history', async () => {
  const browser = await chromium.launch(
    process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  );
  try {
    const context = await browser.newContext({ ignoreHTTPSErrors: true });
    const page = await context.newPage();
    const outsideOrigins: string[] = [];
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      outsideOrigins.push(url.origin);
      return route.abort();
    });

    await page.goto(origin);
    const portals = page.getByRole('navigation', { name: 'بوابات المنصة' });
    assert.deepEqual(
      await portals
        .getByRole('link')
        .evaluateAll((links) =>
          links.map((link) => new URL((link as HTMLAnchorElement).href).pathname),
        ),
      [
        '/patients.html',
        '/home-provider.html',
        '/doctor.html',
        '/representatives.html',
        '/medical-center.html',
      ],
    );
    await page.locator('.portal-grid').waitFor();
    await portals.getByRole('link', { name: /بوابة المراجع/ }).click();
    await page.waitForURL(origin + '/patients.html');
    await page.getByRole('link', { name: 'إنشاء حساب مراجع' }).click();
    await page.getByLabel('الاسم الكامل').fill('Synthetic patient registration');
    await page.getByLabel('رقم الهاتف').fill('07700000623');
    await page.getByLabel('المحافظة').fill('النجف');
    await page.getByLabel('العمر').fill('30');
    const password = 'Synthetic-Registration-205!';
    await page.getByLabel('كلمة المرور').fill(password);
    await page.getByRole('button', { name: 'إنشاء حساب مراجع' }).click();
    await page.getByText('أُنشئ حسابك. سجّل الدخول برقم الهاتف.').waitFor();

    await page.locator('#identifier').fill('07700000623');
    await page.getByLabel('كلمة المرور').fill(password);
    await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
    await page.getByRole('link', { name: 'التاريخ الطبي' }).click();
    await page.getByLabel('الأمراض المزمنة').fill('Synthetic record');
    await page.getByRole('button', { name: 'تحديث التاريخ الطبي' }).click();
    await page.getByText('Synthetic record').waitFor();
    await page.getByRole('link', { name: 'العودة إلى البوابة' }).click();
    await page.getByRole('button', { name: 'تسجيل الخروج' }).click();
    await page.locator('.portal-grid').waitFor();
    await page.goto(origin + '/admin.html');
    await page.locator('#identifier').fill('offers-admin@staging.invalid');
    await page
      .getByLabel('كلمة المرور')
      .fill(requireFixtureCredential('HADER_CI_OFFERS_ADMIN_PASSWORD'));
    await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
    await page
      .getByRole('navigation', { name: 'أقسام البوابة' })
      .getByRole('link', { name: 'الحسابات والاشتراكات', exact: true })
      .click();
    await page.locator('#q').fill('07700000623');
    await page.getByRole('button', { name: 'بحث', exact: true }).click();
    await page.getByRole('link', { name: 'عرض أو تعديل رقم الهاتف' }).click();
    assert.equal(await page.locator('#phone').inputValue(), '+9647700000623');
    await page.locator('#phone').fill('07700000627');
    await page.getByRole('button', { name: 'حفظ رقم الهاتف' }).click();
    await page.getByText('تم حفظ رقم الهاتف.').waitFor();
    assert.equal(await page.locator('#phone').inputValue(), '+9647700000627');
    await page.getByRole('link', { name: 'إدارة الحسابات' }).click();
    await page.locator('#role').selectOption('medical_center');
    await page.locator('#q').fill('Synthetic directory center');
    await page.getByRole('button', { name: 'بحث', exact: true }).click();
    await page.getByRole('link', { name: 'تعديل بيانات المركز' }).click();
    await page.getByLabel('اسم المركز في الدليل').fill('مركز تجريبي في الدليل');
    await page.getByLabel('المدينة').fill('النجف');
    await page.getByLabel('العنوان').fill('شارع تجريبي');
    await page.getByLabel('رابط الموقع على الخريطة').fill('https://maps.example.invalid/center');
    await page.getByRole('button', { name: 'حفظ بيانات المركز' }).click();
    await page.getByText('تم حفظ بيانات المركز.').waitFor();
    await page.getByRole('link', { name: 'إدارة حسابات المراكز' }).click();
    await page.getByRole('link', { name: 'بوابة الإدارة' }).click();
    await page.getByRole('button', { name: 'تسجيل الخروج' }).click();
    await page.goto(origin + '/patients.html');
    await page.locator('#identifier').fill('07700000627');
    await page.getByLabel('كلمة المرور').fill(password);
    await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
    await page.getByRole('link', { name: 'التاريخ الطبي' }).click();
    await page.getByText('Synthetic record').waitFor();
    await page.getByRole('link', { name: 'العودة إلى البوابة' }).click();
    await page.getByRole('link', { name: 'دليل المراكز الطبية' }).click();
    await page.getByText('مركز تجريبي في الدليل', { exact: true }).waitFor();
    await page.getByText('شارع تجريبي', { exact: true }).waitFor();
    console.log(
      'PASS independent admin: find and update registered patient phone; identity and medical history preserved',
    );
    assert.deepEqual(outsideOrigins, []);
    console.log(
      'PASS independent HTML: register, authenticate, write/reload private history, logout, zero off-origin requests',
    );
  } finally {
    await browser.close();
  }
});
