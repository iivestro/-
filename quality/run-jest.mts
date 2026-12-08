import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCLI } from 'jest';

// Resolve from the tracked file, not the caller's working directory.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const config: Record<string, unknown> = JSON.parse(
  readFileSync(resolve(root, 'quality/jest.config.json'), 'utf8'),
);
config.rootDir = root;
const { results } = await runCLI(
  { _: [], $0: 'jest', config: JSON.stringify(config), coverage: true, ci: true },
  [root],
);
if (!results.success || results.numTotalTests === 0) {
  process.exitCode = 1;
}
