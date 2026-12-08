import { expect, test } from '@jest/globals';
import { isOnboardingEmail } from '../../apps/mobile-shared/src/api/email-validation';
import { welcomeCopy, welcomeMode } from '../../apps/mobile-shared/src/welcome-plan';

test('email shape rejects whitespace, multiple at signs, missing segments and overlong values', () => {
  expect(isOnboardingEmail('a@b.co')).toBe(true);
  expect(isOnboardingEmail('x'.repeat(145) + '@a.co')).toBe(true);
  for (const invalid of [
    '',
    '@a.co',
    'a@.co',
    'a@b.',
    'a@b',
    'a@b@c.co',
    'a @b.co',
    'a@b.c d',
    'x'.repeat(146) + '@a.co',
  ]) {
    expect(isOnboardingEmail(invalid)).toBe(false);
  }
});
test('screen reader preference overrides motion and both roles have distinct Arabic labels', () => {
  expect(welcomeMode(false, false)).toBe('animate');
  expect(welcomeMode(true, false)).toBe('static');
  expect(welcomeMode(false, true)).toBe('skip');
  expect(welcomeMode(true, true)).toBe('skip');
  expect(welcomeCopy(false)).toEqual({
    title: 'حاضر',
    welcome: 'مرحباً بك في حاضر',
    subtitle: 'بوابتك للرعاية الصحية الرقمية',
  });
  expect(welcomeCopy(true)).toEqual({
    title: 'حاضر برو',
    welcome: 'مرحباً بك في حاضر برو',
    subtitle: 'بوابتك لإدارة الرعاية الصحية',
  });
});
