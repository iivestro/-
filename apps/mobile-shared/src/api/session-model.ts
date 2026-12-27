export type Role =
  | 'patient'
  | 'doctor'
  | 'center_doctor'
  | 'talk_doctor'
  | 'medical_center'
  | 'representative'
  | 'home_service_provider'
  | 'hospital';

export type SessionAccount = { id: string; full_name: string; role: Role };

export type Session = {
  csrfToken: string;
  role: string | null;
  account: { id: string; full_name: string } | null;
};

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Invalid response');
  }
  return value as Record<string, unknown>;
}

/** Validate untrusted session payloads before exposing an account to either app. */
export function decodeSession(value: unknown): Session {
  const data = object(value);
  if (
    typeof data.csrfToken !== 'string' ||
    !data.csrfToken ||
    !(data.role === null || typeof data.role === 'string')
  ) {
    throw new Error('Invalid session');
  }
  if (data.role === null) {
    if (data.account !== null) throw new Error('Invalid account');
    return { csrfToken: data.csrfToken, role: null, account: null };
  }
  const account = object(data.account);
  if (typeof account.id !== 'string' || typeof account.full_name !== 'string') {
    throw new Error('Invalid identity');
  }
  return {
    csrfToken: data.csrfToken,
    role: data.role,
    account: { id: account.id, full_name: account.full_name },
  };
}

/** A well-formed session must also belong to a role allowed by this app. */
export function verifiedAccount(session: Session, roles: readonly Role[]): SessionAccount | null {
  const role = roles.find((allowed) => allowed === session.role);
  return session.account && role ? { ...session.account, role } : null;
}
