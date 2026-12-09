// Apply reviewed upstream security fixes without changing package identity.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, relative, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

type LockEntry = { version?: string; integrity?: string };
type Lock = { packages: Record<string, LockEntry> };
type Fix = { version: string; integrity: string; file: string; before: string; after: string; occurrences: number };

const globBefore = "return `(${capture}(?:(?!${START_ANCHOR}${opts.dot ? DOTS_SLASH : DOT_LITERAL}).)*?)`;";
const globAfter = "return `(${capture}(?:(?!${START_ANCHOR}${opts.dot ? DOTS_SLASH : DOT_LITERAL})[\\\\s\\\\S])*?)`;";
const fixes: Record<string, readonly Fix[]> = {
  picomatch: [
    { version: '2.3.2', integrity: 'sha512-V7+vQEJ06Z+c5tSye8S+nHUfI51xoXIXjHQ99cQtKUkQqqO1kO/KCJUfZXuB47h/YBlDhah2H3hdUGXn8ie0oA==', file: 'lib/parse.js', before: globBefore, after: globAfter, occurrences: 2 },
    { version: '4.0.7', integrity: 'sha512-qcJu88Q2IWqJsDD529JKMdwGm/dvInW4HvQnRwiH9JtihJvzGOscDtHE3x1pBKeUOTysQ8kVmLnJ2kJu7yhcGA==', file: 'lib/parse.js', before: globBefore, after: globAfter, occurrences: 2 },
  ],
  xml2js: [
    { version: '0.6.2', integrity: 'sha512-T4rieHaC1EXcES0Kxxj4JWgaUQHDk+qwHcYOCFHfiwKz7tOVPLq7Hjq9dM1WCMhylqMEfP7hMcOIChvotiZegA==', file: 'lib/builder.js', before: "return entry.replace(']]>', ']]]]><![CDATA[>');", after: "return entry.replace(/]]>/g, ']]]]><![CDATA[>');", occurrences: 1 },
  ],
};

const workspace = process.argv[2];
if (workspace !== 'apps' && workspace !== 'quality') {
  throw new Error('Expected the apps or quality workspace');
}
const root = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '../..', workspace));
const lock = JSON.parse(readFileSync(resolve(root, 'package-lock.json'), 'utf8')) as Lock;
const targets = Object.entries(lock.packages).filter(([path]) => {
  const name = path.split('/').at(-1);
  return name === 'picomatch' || name === 'xml2js';
});
assert.ok(targets.some(([path]) => path.endsWith('/picomatch')), 'No picomatch targets');
if (workspace === 'apps') {
  assert.ok(targets.some(([path]) => path.endsWith('/xml2js')), 'No xml2js targets');
}

function withinRoot(path: string): string {
  const actual = realpathSync(resolve(root, path));
  const rel = relative(root, actual);
  if (rel === '..' || rel.startsWith('../') || rel.startsWith('..\\') || isAbsolute(rel)) {
    throw new Error('Dependency path escapes the workspace');
  }
  return actual;
}

for (const [path, entry] of targets) {
  const name = path.split('/').at(-1) as string;
  const fix = fixes[name]?.find((item) => item.version === entry.version && item.integrity === entry.integrity);
  if (!fix || !path.startsWith('node_modules/')) throw new Error('Unreviewed dependency: ' + path);
  const manifest = withinRoot(path + '/package.json');
  const installed = JSON.parse(readFileSync(manifest, 'utf8')) as { name: string; version: string };
  assert.equal(installed.name, name);
  assert.equal(installed.version, fix.version);
  const target = withinRoot(path + '/' + fix.file);
  const source = readFileSync(target, 'utf8');
  const oldCount = source.split(fix.before).length - 1;
  const newCount = source.split(fix.after).length - 1;
  if (oldCount === fix.occurrences && newCount === 0) {
    writeFileSync(target, source.split(fix.before).join(fix.after), 'utf8');
  } else if (oldCount !== 0 || newCount !== fix.occurrences) {
    throw new Error('Unexpected upstream code: ' + path);
  }
  const require = createRequire(manifest);
  if (name === 'picomatch') {
    const match = require('./') as (pattern: string) => (value: string) => boolean;
    assert.equal(match('**')('hello\nworld'), true);
    assert.equal(match('**/*')('foo/hello\nworld'), true);
    assert.equal(match('**/bar')('foo\nbar/bar'), true);
    assert.equal(match('**/*.png')('docs/report.pdf'), false);
  } else {
    const xml = require('./') as {
      Builder: new (options: { cdata: boolean }) => { buildObject(value: Record<string, string>): string };
      parseStringPromise(value: string): Promise<{ r: string }>;
    };
    const value = 'a ]]> b ]]> c';
    const result = await xml.parseStringPromise(new xml.Builder({ cdata: true }).buildObject({ r: value }));
    assert.equal(result.r, value);
  }
  console.log('Verified security backport:', workspace, path, fix.version);
}
