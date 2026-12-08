import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { chromium } from 'playwright-core';

test('private records are signed in batches, matched by path, and rendered in source order', async () => {
  const browser = await chromium.launch(
    process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  );
  try {
    const page = await browser.newPage();
    await page.setContent('<div id="medicalRecordsList"></div>');
    const controller = await readFile(
      new URL('../../assets/js/patient/30-records-navigation.js', import.meta.url),
      'utf8',
    );
    // Extract only the compiled declaration; the page bootstrap requires unrelated portal controls.
    const start = controller.indexOf('async function loadMedicalRecords()');
    const end = controller.indexOf('async function uploadMedicalRecord()', start);
    assert.ok(start >= 0 && end > start);
    const run = await page.evaluate(
      async (source) => {
        const rows = Array.from({ length: 101 }, (_, i) => ({
          id: String(i),
          title: 'Report ' + i,
          file_name: 'r.pdf',
          record_date: '2026-12-01',
          file_path: 'patient/' + i,
        }));
        const calls: number[] = [];
        const query = {
          select() {
            return this;
          },
          eq() {
            return this;
          },
          order() {
            return this;
          },
          data: rows,
        };
        const db = {
          auth: {
            async getUser() {
              return { data: { user: { id: 'patient' } } };
            },
          },
          from: () => query,
          storage: {
            from: () => ({
              async createSignedUrls(paths: string[], ttl: number) {
                if (ttl !== 300) throw Error('Unexpected expiry');
                calls.push(paths.length);
                return {
                  data: [...paths].reverse().map((path) => ({
                    path,
                    signedUrl: path === 'patient/2' ? null : 'https://storage.invalid/' + path,
                  })),
                };
              },
            }),
          },
        };
        const render = new Function('db', 'el', source + ';return loadMedicalRecords();');
        await render(db, (id: string) => document.getElementById(id));
        return {
          calls,
          cards: [...document.querySelectorAll('article')].map((card) => ({
            title: card.querySelector('strong')?.textContent,
            href: card.querySelector('a')?.getAttribute('href'),
          })),
        };
      },
      controller.slice(start, end),
    );
    assert.deepEqual(run.calls, [100, 1]);
    assert.equal(run.cards.length, 101);
    assert.equal(run.cards[0]?.href, 'https://storage.invalid/patient/0');
    assert.equal(run.cards[2]?.href, undefined);
    assert.equal(run.cards[100]?.title, 'Report 100');
  } finally {
    await browser.close();
  }
});
