import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { stageSession, type Role, type SessionAccount } from './api/session';
import { sessionDeadline, withSessionDeadline } from './session-deadline';
export function useSessionGuard(
  origin: string | undefined,
  accountId: string | undefined,
  roles: readonly Role[] | undefined,
  onInvalid: () => void,
) {
  const [verified, setVerified] = useState<string | null>(null);
  const roleKey = roles?.join(',') ?? '';
  const identity =
    [origin, accountId, roleKey].every(Boolean) ? JSON.stringify([origin, accountId, roleKey]) : null;
  useEffect(() => {
    if (!identity) {
      setVerified(null);
      return;
    }
    let generation = 0,
      disposed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const clearRetry = () => {
      if (retry !== undefined) {
        clearTimeout(retry);
        retry = undefined;
      }
    };
    const recheck = (conceal = true) => {
      clearRetry();
      const current = ++generation;
      const isCurrent = () => !disposed && current === generation;
      if (conceal) setVerified(null);
      if (AppState.currentState === 'background') return;
      const started = Date.now();
      // Native AppState can initially be null or inactive. Keep all protected data hidden.
      const check = async () => {
        if (!isCurrent()) return;
        if (AppState.currentState === 'background') return;
        const remaining = sessionDeadline - (Date.now() - started);
        if (remaining <= 0) {
          onInvalid();
          return;
        }
        if (AppState.currentState !== 'active') {
          retry = setTimeout(() => void check(), Math.min(250, remaining));
          return;
        }
        try {
          await withSessionDeadline(
            () => stageSession(origin!, roleKey.split(',') as Role[]).verify(accountId!),
            remaining,
          );
          if (isCurrent()) {
            const actions = new Map<string, () => void>([
              ['active', () => {
                setVerified(identity);
                // Revalidate an open session without unmounting the current screen on success.
                retry = setTimeout(() => recheck(false), 60000);
              }],
              ['background', () => {}],
            ]);
            (actions.get(String(AppState.currentState)) ?? (() => void check()))();
          }
        } catch {
          if (isCurrent()) {
            setVerified(null);
            onInvalid();
          }
        }
      };
      void check();
    };
    const sub = AppState.addEventListener('change', () => recheck());
    recheck();
    return () => {
      disposed = true;
      generation++;
      clearRetry();
      sub.remove();
    };
  }, [origin, accountId, roleKey, identity, onInvalid]);
  return !!identity && verified === identity && AppState.currentState === 'active';
}

// Read the server cookie-backed session on entry, without blocking the form indefinitely.
export function useRestoreSession(
  origin: string | undefined,
  roles: readonly Role[] | undefined,
  onRestored: (account: SessionAccount | null) => void,
  onFailure: () => void,
) {
  const key = roles?.join(',') ?? '';
  const scope = origin && key ? JSON.stringify([origin, key]) : null;
  const [checked, setChecked] = useState<string | null>(null);
  useEffect(() => {
    if (!origin || !scope) return;
    let current = true;
    setChecked(null);
    withSessionDeadline(() => stageSession(origin, key.split(',') as Role[]).restore())
      .then((account) => {
        if (current) onRestored(account);
      })
      .catch(() => {
        if (current) {
          onRestored(null);
          onFailure();
        }
      })
      .finally(() => {
        if (current) setChecked(scope);
      });
    return () => {
      current = false;
    };
  }, [origin, key, scope, onRestored, onFailure]);
  return scope !== null && checked !== scope;
}
