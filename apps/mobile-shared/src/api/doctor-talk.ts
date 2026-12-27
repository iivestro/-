import {record, uuid} from './care-model';
import {readPrivateDocument} from './private-document';
import {decodeSession, verifiedAccount, type Role} from './session-model';
import {createTransport} from './transport';

export const talkTitle = 'تحدث مع طبيب';
const route = '/v2/talk-to-doctor';
const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];

export type Terms = {title: string; text: string; version: string; proof: string};
export type Room = {id: string; started: boolean; patientName?:string; patientAge?:number|null};
export type TalkStatus = {enabled: boolean; available: boolean; room: Room | null; terms: Terms | null};
export type Message = {id: string; sender: 'patient' | 'doctor'; text: string; mime: string; at: string};
export type Page = {items: Message[]; before: string | null};

function boolean(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new Error('Invalid response');
  return value;
}

function string(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Invalid response');
  return value;
}

function messageId(value: unknown): string {
  const id = string(value);
  if (!/^[1-9][0-9]{0,18}$/.test(id)) throw new Error('Invalid message id');
  return id;
}

function decodeRoom(value: unknown): Room {
  const row = record(value);
  const age=row.patient_age;
  if(age!==undefined&&age!==null&&(typeof age!=='number'||!Number.isInteger(age)||age<0||age>125))throw new Error('Invalid age');
  return {id: uuid(row.id), started: boolean(row.started), ...(row.patient_name!==undefined?{patientName:string(row.patient_name),patientAge:age as number|null}: {})};
}

function decodeStatus(value: unknown): TalkStatus {
  const row = record(value);
  const terms = row.terms === null ? null : record(row.terms);
  return {
    enabled: boolean(row.enabled), available: boolean(row.available),
    room: row.room === null ? null : decodeRoom(row.room),
    terms: terms ? {
      title: string(terms.title), text: string(terms.text), version: string(terms.version), proof: string(terms.proof),
    } : null,
  };
}

function decodeMessage(value: unknown): Message {
  const {id, sender, mime, text, at} = record(value);
  if (sender !== 'patient' && sender !== 'doctor') throw new Error('Invalid sender');
  const type = string(mime);
  if (type && !imageTypes.includes(type)) throw new Error('Invalid image type');
  return {id: messageId(id), sender, mime: type, text: string(text), at: string(at)};
}

function decodePage(value: unknown): Page {
  const {items, before} = record(value);
  if (!Array.isArray(items) || items.length > 50) throw new Error('Invalid message list');
  return {items: items.map(decodeMessage), before: before === null ? null : messageId(before)};
}

export function doctorTalkApi(origin: string, accountId: string, doctor: boolean) {
  const roles: readonly Role[] = doctor ? ['talk_doctor'] : ['patient'];
  const request = createTransport(origin);
  const base = new URL(origin);
  const roomPath = (id: string) => route + '/rooms/' + uuid(id);

  async function check() {
    const session = await request('/v2/session', decodeSession);
    if (verifiedAccount(session, roles)?.id !== accountId) throw new Error('Session changed');
    return session.csrfToken;
  }

  async function get<T>(path: string, decode: (value: unknown) => T) {
    const result = await request(path, decode);
    await check();
    return result;
  }

  async function post(path: string, body: unknown) {
    const csrf = await check();
    await request(path, () => null, {method: 'POST', csrf, body});
    await check();
  }

  return {
    status: () => get(route, decodeStatus),
    start: (terms: Terms,details?:{name:string;age:number}) => post(route + '/rooms', {agreed: true, proof: terms.proof,...details}),
    availability: (available: boolean, terms?: Terms) => post(route + '/availability', {
      available, ...(terms ? {agreed: true, proof: terms.proof} : {}),
    }),
    action: (id: string, action: 'accept' | 'close' | 'refer') => post(roomPath(id), {action}),
    messages: (id: string, before: string | undefined) => get(
      roomPath(id) + '/messages' + (before ? '?before=' + messageId(before) : ''), decodePage,
    ),
    send: (id: string, text: string) => post(roomPath(id) + '/messages', {text}),
    upload: (id: string, data: FormData) => post(roomPath(id) + '/messages', data),
    image: (id: string, message: Message) =>
      readPrivateDocument(new URL(roomPath(id) + '/images/' + messageId(message.id), base), message.mime, check),
  };
}
