import {test} from 'node:test';
import assert from 'node:assert/strict';
import {welcomeCopy,welcomeMode,welcomeTiming as t} from '../mobile-shared/src/welcome-plan';

test('launch animation is brief and never exceeds its fail-safe deadline',()=>{
  assert.ok(t.reveal+t.pulse+t.settle+t.hold+t.exit<t.deadline);
  assert.ok(t.deadline<=2000);
  assert.ok(t.staticHold<=300);
});
test('reduced motion and screen reader preferences take precedence',()=>{
  assert.equal(welcomeMode(false,false),'animate');
  assert.equal(welcomeMode(true,false),'static');
  assert.equal(welcomeMode(false,true),'skip');
  assert.equal(welcomeMode(true,true),'skip');
});
test('each app retains its distinct Arabic welcome copy',()=>{
  assert.equal(welcomeCopy(false).title,'حاضر');
  assert.equal(welcomeCopy(true).title,'حاضر برو');
  assert.notEqual(welcomeCopy(false).subtitle,welcomeCopy(true).subtitle);
});
