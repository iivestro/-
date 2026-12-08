import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import type { BrowserContext } from 'playwright-core';

type Selector = {
  element: string;
  attribute: 'id' | 'name' | 'data-hader-action';
  value: string;
  ordinal: string;
};
type Selectors = Record<string, Selector[]>;
const origin = 'https://localhost:18443';
const helper = path.resolve(import.meta.dirname, '../../infra/staging/control_trace.py');
let selectors: Selectors | undefined;

export async function traceIndependentControls(context: BrowserContext, test: string) {
  const destination = process.env.HADER_DJANGO_CONTROL_TRACE;
  if (!destination) return;
  const catalog: Selectors = (selectors ??= JSON.parse(
    execFileSync('/usr/bin/python3', [helper, '--selectors'], { encoding: 'utf8' }),
  ));
  const allowed = new Set(Object.values(catalog).flatMap((rows) => rows.map((row) => row.ordinal)));
  await context.exposeBinding('recordIndependentControl', ({ frame }, control: unknown) => {
    const url = new URL(frame.url());
    if (
      url.origin === origin &&
      typeof control === 'string' &&
      allowed.has(control) &&
      control.startsWith(url.pathname.slice(1) + ':')
    ) {
      appendFileSync(destination, JSON.stringify({ control, test }) + '\n');
    }
  });
  await context.addInitScript(
    ({ expectedOrigin, catalog }) => {
      if (location.origin !== expectedOrigin) return;
      const rows = catalog[location.pathname.slice(1)];
      if (!rows) return;
      const note = (event: Event) => {
        if (
          !event.isTrusted ||
          document.documentElement.dataset.haderEngine !== 'django' ||
          !(event.target instanceof Element)
        )
          return;
        const control = event.target.closest(
          'a,button,form,input,select,textarea,[data-hader-action]',
        );
        if (!control || (event.type === 'click' && control.tagName === 'FORM')) return;
        for (const row of rows) {
          if (
            row.element !== control.localName ||
            control.getAttribute(row.attribute) !== row.value
          )
            continue;
          const selector = row.element + '[' + row.attribute + '="' + CSS.escape(row.value) + '"]';
          if (document.querySelectorAll(selector).length !== 1) continue;
          const target = window as Window & {
            recordIndependentControl?: (ordinal: string) => Promise<void>;
          };
          void target.recordIndependentControl?.(row.ordinal).catch(() => {});
          return;
        }
      };
      for (const event of ['click', 'input', 'change', 'submit'])
        document.addEventListener(event, note, true);
    },
    { expectedOrigin: origin, catalog },
  );
}
