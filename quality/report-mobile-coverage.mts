import { readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

type Metric = { total: number; covered: number; skipped: number; pct: number };
type Metrics = Record<'lines' | 'statements' | 'functions' | 'branches', Metric>;
const root = resolve('.');
const input = JSON.parse(
  readFileSync('quality/reports/mobile-coverage/coverage-summary.json', 'utf8'),
) as Record<string, Metrics>;
const names = ['hader-patient', 'hader-pro', 'mobile-shared'] as const;
const metrics = ['lines', 'statements', 'functions', 'branches'] as const;
const report = Object.fromEntries(
  names.map((name) => {
    const prefix = 'apps/' + name + '/src/';
    const entries = Object.entries(input).filter(
      ([file]) =>
        file !== 'total' && relative(root, resolve(file)).split('\\').join('/').startsWith(prefix),
    );
    if (!entries.length) throw new Error('Missing coverage files for ' + name);
    const totals = Object.fromEntries(
      metrics.map((metric) => {
        const total = entries.reduce((n, [, row]) => n + row[metric].total, 0);
        const covered = entries.reduce((n, [, row]) => n + row[metric].covered, 0);
        if (!total) throw new Error('No measurable ' + metric + ' for ' + name);
        return [metric, { total, covered, pct: Math.floor((covered / total) * 10000) / 100 }];
      }),
    );
    return [name, totals];
  }),
);
console.log(JSON.stringify(report, null, 2));
writeFileSync(
  'quality/reports/mobile-coverage/by-package.json',
  JSON.stringify(report, null, 2) + '\n',
);

const lineFloor = 90;
for (const [name, totals] of Object.entries(report)) {
  if (totals.lines.pct < lineFloor) {
    throw new Error(name + ' line coverage below ' + lineFloor + '%');
  }
}
