import { expect, jest } from '@jest/globals';

export const origin = 'https://stage.invalid';
export const accountId = '11111111-1111-4111-8111-111111111111';
export const otherId = '22222222-2222-4222-8222-222222222222';

export const anonymous = { csrfToken: 'fixture', role: null, account: null };
export const account = (role = 'patient', id = accountId) => ({
  csrfToken: 'fixture',
  role,
  account: { id, full_name: 'Synthetic' },
});

type Step = {
  path: string;
  response: unknown;
  method?: string;
  body?: unknown;
  status?: number;
};

/** Deterministic isolated HTTP contract; unexpected requests fail the test. */
export async function scenario<T>(steps: Step[], run: () => Promise<T>, unordered = false): Promise<T> {
  const fetch = jest.spyOn(globalThis, 'fetch');
  const remaining = [...steps];
  fetch.mockImplementation(async (input, init) => {
    const index = unordered ? remaining.findIndex(step =>
      String(input) === origin + step.path &&
      init?.method === (step.method ?? 'GET')
    ) : 0;
    if (index < 0 || !remaining[index]) throw new Error('Unexpected request');
    const step = remaining.splice(index, 1)[0];
    expect(String(input)).toBe(origin + step.path);
    expect(init?.method).toBe(step.method ?? 'GET');
    expect(init?.credentials).toBe('include');
    expect(init?.redirect).toBe('error');
    if (step.method && step.method !== 'GET') {
      expect(new Headers(init?.headers).get('X-CSRFToken')).toBe('fixture');
    }
    if (step.body !== undefined) expect(JSON.parse(String(init?.body))).toEqual(step.body);
    return new Response(step.status === 204 ? null : JSON.stringify(step.response), {
      status: step.status ?? 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  try {
    const result = await run();
    expect(remaining).toHaveLength(0);
    return result;
  } finally {
    fetch.mockRestore();
  }
}

export const policyFixture = { minimumAge: 21, privacy: 'Synthetic privacy notice', terms: 'Synthetic terms', version: 'a'.repeat(64) };
export const policyStep = { path: '/v2/legal/registration', response: policyFixture };
