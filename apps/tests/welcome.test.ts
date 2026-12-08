import { test } from 'node:test';
import assert from 'node:assert/strict';
import { welcomeCopy, welcomeMode, welcomeTiming as t } from '../mobile-shared/src/welcome-plan';

test('launch animation is brief and never exceeds its fail-safe deadline', () => {
  assert.ok(t.reveal + t.pulse + t.settle + t.hold + t.exit < t.deadline);
  assert.ok(t.deadline <= 2000);
  assert.ok(t.staticHold <= 300);
});
test('reduced motion and screen reader preferences take precedence', () => {
  assert.equal(welcomeMode(false, false), 'animate');
  assert.equal(welcomeMode(true, false), 'static');
  assert.equal(welcomeMode(false, true), 'skip');
  assert.equal(welcomeMode(true, true), 'skip');
});
test('each app retains its distinct Arabic welcome copy', () => {
  assert.equal(welcomeCopy(false).title, 'حاضر');
  assert.equal(welcomeCopy(true).title, 'حاضر برو');
  assert.notEqual(welcomeCopy(false).subtitle, welcomeCopy(true).subtitle);
});

import { withSessionDeadline } from '../mobile-shared/src/session-deadline';
test('session deadline releases a stuck request without accepting a late result', async () => {
  let release: (value: string) => void = () => undefined;
  const pending = new Promise<string>((resolve) => {
    release = resolve;
  });
  const result = withSessionDeadline(() => pending, 15);
  await assert.rejects(result, /timed out/);
  release('late identity');
  await assert.rejects(result, /timed out/);
});
test('session deadline preserves verified success and rejection', async () => {
  assert.equal(await withSessionDeadline(async () => 'verified', 100), 'verified');
  await assert.rejects(
    withSessionDeadline(async () => {
      throw new Error('denied');
    }, 100),
    /denied/,
  );
});
