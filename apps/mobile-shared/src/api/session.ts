import { decodeSession, verifiedAccount, type Role } from './session-model';
import { createTransport } from './transport';

export { ApiError } from './transport';
export type { Role, SessionAccount } from './session-model';

type PolicyAcceptance = { accept_policies?: true; policy_version?: string };

export type RepresentativeSignup = PolicyAcceptance & {
  full_name: string;
  phone: string;
  governorate: string;
  employer_type: 'company' | 'scientific_office';
  employer_name: string;
  email: string;
  password: string;
};

type PatientSignup = PolicyAcceptance & {
  full_name: string;
  phone: string;
  age: number;
  governorate: string;
  password: string;
};

export function stageSession(origin: string, roles: readonly Role[]) {
  const request = createTransport(origin);
  const read = () => request('/v2/session', decodeSession);

  async function signOut() {
    const session = await read();
    await request('/v2/session', () => null, {
      method: 'DELETE',
      csrf: session.csrfToken,
    });
    if ((await read()).account !== null) throw new Error('Logout not verified');
  }

  async function anonymousWrite(path: string, body: unknown) {
    const session = await read();
    if (session.account) throw new Error('Sign out first');
    await request(path, () => null, { method: 'POST', csrf: session.csrfToken, body });
  }

  async function login(identifier: string, password: string) {
    const session = await read();
    if (session.account) await signOut();
    const fresh = await read();
    try {
      const result = await request('/v2/session', decodeSession, {
        method: 'POST',
        csrf: fresh.csrfToken,
        body: { identifier: identifier.trim(), password },
      });
      const confirmed = verifiedAccount(await read(), roles);
      const initial = verifiedAccount(result, roles);
      if (!initial || !confirmed || confirmed.id !== initial.id || confirmed.role !== initial.role) {
        throw new Error('Session or role mismatch');
      }
      return confirmed;
    } catch (error) {
      await signOut();
      throw error;
    }
  }

  return {
    async registerRepresentative(data: RepresentativeSignup) {
      if (!roles.includes('representative')) throw new Error('Representative only');
      await anonymousWrite('/v2/representatives/register', data);
    },
    async restore() {
      return verifiedAccount(await read(), roles);
    },
    async verify(accountId: string) {
      const account = verifiedAccount(await read(), roles);
      if (!account || account.id !== accountId) throw new Error('Session changed');
      return account;
    },
    login,
    signOut,
    async requestDeletion(accountId: string, password: string) {
      const session = await read();
      const account = verifiedAccount(session, roles);
      if (!account || account.id !== accountId) throw new Error('Session changed');
      return request('/v2/account/deletion-request', (value) => {
        if (!value || typeof value !== 'object' || !('status' in value) || value.status !== 'requested') throw new Error('Invalid deletion receipt');
        if (!('receipt' in value) || typeof value.receipt !== 'string' || !/^[a-f0-9]{32}$/.test(value.receipt)) throw new Error('Invalid tracking code');
        return value.receipt;
      }, {method:'POST', csrf:session.csrfToken, body:{password, confirm:true}});
    },
    async register(data: PatientSignup) {
      if (!roles.includes('patient')) throw new Error('Patient only');
      await anonymousWrite('/v2/patients', data);
    },
  };
}
