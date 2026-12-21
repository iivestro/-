import { expect, test } from '@jest/globals';
import { stageSession } from '../../apps/mobile-shared/src/api/session';
import { decodeSession, verifiedAccount } from '../../apps/mobile-shared/src/api/session-model';
import { account, accountId, anonymous, origin, otherId, scenario } from './api-fixtures';

test.each([null, [], {}, { ...anonymous, csrfToken: '' }, { ...anonymous, account: {} }])(
  'session decoder fails closed on malformed response %#',
  (input) => expect(() => decodeSession(input)).toThrow(),
);

test('identity requires string fields and a permitted role', () => {
  expect(() => decodeSession({ ...account(), account: { id: 1, full_name: 'Synthetic' } }))
    .toThrow('Invalid identity');
  expect(verifiedAccount(decodeSession(account('doctor')), ['patient'])).toBeNull();
  expect(verifiedAccount(decodeSession(anonymous), ['patient'])).toBeNull();
  expect(verifiedAccount(decodeSession(account()), ['patient'])).toEqual({
    id: accountId, full_name: 'Synthetic', role: 'patient',
  });
});

test('restore and verification do not trust a changed account', async () => {
  const session = stageSession(origin, ['patient']);
  await scenario([
    { path: '/v2/session', response: account() },
    { path: '/v2/session', response: account('patient', otherId) },
  ], async () => {
    expect(await session.restore()).toMatchObject({ id: accountId, role: 'patient' });
    await expect(session.verify(accountId)).rejects.toThrow('Session changed');
  });
});

test('login confirms role and identity with the server after the write', async () => {
  await scenario([
    { path: '/v2/session', response: anonymous },
    { path: '/v2/session', response: anonymous },
    { path: '/v2/session', method: 'POST', body: { identifier: 'Synthetic', password: 'fixture' }, response: account() },
    { path: '/v2/session', response: account() },
  ], async () => {
    expect(await stageSession(origin, ['patient']).login(' Synthetic ', 'fixture'))
      .toMatchObject({ id: accountId, role: 'patient' });
  });
});

test('role mismatch triggers verified logout and denies the login', async () => {
  await scenario([
    { path: '/v2/session', response: anonymous },
    { path: '/v2/session', response: anonymous },
    { path: '/v2/session', method: 'POST', response: account('doctor') },
    { path: '/v2/session', response: account('doctor') },
    { path: '/v2/session', response: account('doctor') },
    { path: '/v2/session', method: 'DELETE', response: null, status: 204 },
    { path: '/v2/session', response: anonymous },
  ], async () => {
    await expect(stageSession(origin, ['patient']).login('Synthetic', 'fixture'))
      .rejects.toThrow('Session or role mismatch');
  });
});

test('logout is not reported successful when the server retains the account', async () => {
  await scenario([
    { path: '/v2/session', response: account() },
    { path: '/v2/session', method: 'DELETE', response: null, status: 204 },
    { path: '/v2/session', response: account() },
  ], async () => {
    await expect(stageSession(origin, ['patient']).signOut()).rejects.toThrow('Logout not verified');
  });
});

test('successful logout prevents the previous account from being restored', async () => {
  await scenario([
    { path: '/v2/session', response: account() },
    { path: '/v2/session', method: 'DELETE', response: null, status: 204 },
    { path: '/v2/session', response: anonymous },
    { path: '/v2/session', response: anonymous },
  ], async () => {
    const session=stageSession(origin,['patient']);
    await session.signOut();
    expect(await session.restore()).toBeNull();
  });
});
