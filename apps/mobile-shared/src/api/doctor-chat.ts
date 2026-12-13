import { readPrivateDocument } from './private-document';
import { decodeSession, verifiedAccount, type Role } from './session-model';
import { createTransport } from './transport';

const base = '/v2/doctor-chat';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const digestPattern = /^[a-f0-9]{64}$/;
const sequence = /^[1-9][0-9]{0,18}$/;

type ImageMime = '' | 'image/jpeg' | 'image/png' | 'image/webp';
export type ChatPolicy = { version: number; digest: string; body: string };
export type ChatMessage = { id: string; mine: boolean; mime: ImageMime; body: string };
type Thread = { id: string; started: boolean };
type Status = { available: boolean; accepted: boolean; policy: ChatPolicy; thread: Thread | null };

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid chat response');
  return value as Record<string, unknown>;
}

function decodeThread(value: unknown): Thread {
  const row = object(value);
  if (typeof row.id !== 'string' || !uuid.test(row.id) || typeof row.started !== 'boolean') {
    throw new Error('Invalid conversation');
  }
  return { id: row.id, started: row.started };
}

function decodeStatus(value: unknown): Status {
  const row = object(value);
  const policy = object(row.policy);
  if (
    typeof row.available !== 'boolean' ||
    typeof policy.body !== 'string' ||
    !policy.body ||
    policy.body.length > 12000 ||
    typeof policy.version !== 'number' ||
    !Number.isSafeInteger(policy.version) ||
    policy.version < 1 ||
    typeof policy.digest !== 'string' ||
    !digestPattern.test(policy.digest)
  ) {
    throw new Error('Invalid service status');
  }
  return {
    available: row.available,
    accepted: row.accepted === true,
    policy: { version: policy.version, digest: policy.digest, body: policy.body },
    thread: row.thread === null ? null : decodeThread(row.thread),
  };
}

function decodeMessage(value: unknown): ChatMessage {
  const row = object(value);
  const { id, mine, mime, body } = row;
  if (
    typeof id !== 'string' ||
    !sequence.test(id) ||
    typeof mine !== 'boolean' ||
    typeof body !== 'string' ||
    body.length > 4000 ||
    (mime !== '' && mime !== 'image/jpeg' && mime !== 'image/png' && mime !== 'image/webp')
  ) {
    throw new Error('Invalid message');
  }
  return { id, mine, mime, body };
}

function decodeMessages(value: unknown) {
  const row = object(value);
  const { previous, messages } = row;
  if (
    !Array.isArray(messages) ||
    messages.length > 40 ||
    (previous !== null && (typeof previous !== 'string' || !sequence.test(previous)))
  ) {
    throw new Error('Invalid conversation page');
  }
  return { previous, messages: messages.map(decodeMessage) };
}

function threadPath(id: string) {
  if (!uuid.test(id)) throw new Error('Invalid conversation ID');
  return base + '/' + id;
}

export function createDoctorChat(origin: string, accountId: string, roles: readonly Role[]) {
  const request = createTransport(origin);
  async function session() {
    const current = await request('/v2/session', decodeSession);
    if (verifiedAccount(current, roles)?.id !== accountId) throw new Error('Session changed');
    return current.csrfToken;
  }
  async function post(path: string, body: unknown) {
    await request(path, () => undefined, { method: 'POST', csrf: await session(), body });
  }
  return {
    async status() {
      await session();
      const response = await request(base, decodeStatus);
      await session();
      return response;
    },
    consent(policy: ChatPolicy, professional: boolean) {
      return post(base + (professional ? '/professional-consent' : '/start'), {
        accepted: true,
        version: policy.version,
        digest: policy.digest,
      });
    },
    availability: (available: boolean) => post(base + '/availability', { available }),
    accept: (id: string) => post(threadPath(id) + '/accept', {}),
    end: (id: string) => post(threadPath(id) + '/end', {}),
    async messages(id: string, before?: string) {
      if (before !== undefined && !sequence.test(before)) throw new Error('Invalid message cursor');
      await session();
      const response = await request(
        threadPath(id) + '/messages' + (before ? '?before=' + before : ''),
        decodeMessages,
      );
      await session();
      return response;
    },
    send: (id: string, body: string) => post(threadPath(id) + '/messages', { body }),
    upload: (id: string, body: FormData) => post(threadPath(id) + '/messages', body),
    refer: (id: string) => post(threadPath(id) + '/messages', { refer: true }),
    assertSession: async () => {
      await session();
    },
    image(id: string, message: ChatMessage) {
      if (!message.mime || !sequence.test(message.id)) throw new Error('Invalid image');
      return readPrivateDocument(
        new URL(threadPath(id) + '/images/' + message.id, origin),
        message.mime,
        session,
      );
    },
  };
}
