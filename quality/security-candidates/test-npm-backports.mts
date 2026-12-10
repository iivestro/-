import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

for (const workspace of ['apps', 'quality']) {
  const lock = JSON.parse(readFileSync(resolve(workspace, 'package-lock.json'), 'utf8'));
  for (const path of Object.keys(lock.packages)) {
    const name = path.split('/').at(-1);
    if (name !== 'picomatch' && name !== 'xml2js') continue;
    const require = createRequire(resolve(workspace, path, 'package.json'));
    if (name === 'picomatch') {
      const match = require('./') as (pattern: string) => (value: string) => boolean;
      assert.equal(match('**')('hello\nworld'), true);
      assert.equal(match('**/*')('foo/hello\nworld'), true);
      assert.equal(match('**/bar')('foo\nbar/bar'), true);
      assert.equal(match('**/*.png')('docs/report.pdf'), false);
    } else {
      const xml = require('./');
      const value = 'a ]]> b ]]> c';
      const built = new xml.Builder({ cdata: true }).buildObject({ r: value });
      const result = await xml.parseStringPromise(built);
      assert.equal(result.r, value);
    }
    console.log('Regression passed:', workspace, path);
  }
}
