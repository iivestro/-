import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { AppState, Pressable, TextInput, Modal, Text } from 'react-native';
import { DoctorChatEntry } from '../../apps/mobile-shared/src/doctor-chat';
import { createDoctorChat } from '../../apps/mobile-shared/src/api/doctor-chat';
import { PatientAction, PatientLine, ServiceCard } from '../../apps/mobile-shared/src/design';
import { MedicalViewer } from '../../apps/mobile-shared/src/medical-viewer';
import { pickAndUpload } from '../../apps/mobile-shared/src/files';
import { account, accountId, origin, otherId, scenario } from './api-fixtures';

jest.mock('../../apps/mobile-shared/src/files', () => ({ pickAndUpload: jest.fn() }));
jest.mock('../../apps/mobile-shared/src/medical-viewer', () => ({ MedicalViewer: () => null }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const base = '/v2/doctor-chat';
const threadPath = base + '/' + otherId;
const chatPolicy = { version: 1, digest: 'a'.repeat(64), body: 'إقرار تجريبي\n\nشرط تجريبي' };
const acceptance = { accepted: true, version: chatPolicy.version, digest: chatPolicy.digest };
const active = { id: otherId, started: true };
const pending = { ...active, started: false };
const text = { id: '4', mime: '', mine: false, body: 'رسالة اختبار' };
const image = { id: '3', mime: 'image/png', mine: true, body: '' };
const page = { messages: [image, text], previous: '3' };
const closedPage = { messages: [text], previous: null };

function session(role: string) {
  return { path: '/v2/session', response: account(role) };
}

function status(role: string, thread: typeof active | null, available = true, accepted = true) {
  return [
    session(role),
    { path: base, response: { available, accepted, thread, policy: chatPolicy } },
    session(role),
  ];
}

function messages(role: string, payload: unknown, query = '') {
  return [
    session(role),
    { path: threadPath + '/messages' + query, response: payload },
    session(role),
  ];
}

function post(role: string, path: string, body?: unknown, statusCode = 204) {
  return [session(role), { path, method: 'POST', status: statusCode, body, response: null }];
}

let renderer: ReactTestRenderer | undefined;
let appState: (value: string) => void;
let unsubscribe: ReturnType<typeof jest.fn>;

beforeEach(() => {
  jest.useFakeTimers();
  AppState.currentState = 'active';
  unsubscribe = jest.fn();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_name, listener) => {
    appState = listener;
    return { remove: unsubscribe };
  });
});

afterEach(async () => {
  if (renderer) await act(async () => renderer?.unmount());
  renderer = undefined;
  jest.useRealTimers();
  jest.restoreAllMocks();
  jest.mocked(pickAndUpload).mockReset();
});

async function render(role: 'patient' | 'doctor', available: boolean, accepted = true) {
  await scenario(status(role, null, available, accepted), () =>
    act(async () => {
      renderer = create(
        <DoctorChatEntry
          origin={origin}
          accountId={accountId}
          role={role}
          professional={role === 'doctor'}
        />,
      );
    }),
  );
}

async function open(role: string, thread: typeof active | null, available = true, accepted = true) {
  await scenario(
    [
      ...status(role, thread, available, accepted),
      ...(thread?.started ? messages(role, page) : []),
    ],
    () =>
      act(async () => {
        renderer!.root.findByType(ServiceCard).props.onPress();
      }),
  );
}

function action(label: string) {
  const button = renderer!.root
    .findAllByType(PatientAction)
    .find((node) => node.props.label === label);
  expect(button).toBeDefined();
  return button!;
}

function click(label: string) {
  const button = action(label);
  expect(button.props.disabled).toBeFalsy();
  return act(async () => button.props.onPress());
}

function checkbox() {
  return renderer!.root
    .findAllByType(Pressable)
    .find((node) => node.props.accessibilityRole === 'checkbox')!;
}

function visible(value: string) {
  return renderer!.root.findAllByType(PatientLine).some((node) => node.props.children === value);
}

test('patient must check each displayed policy and can decline without sending consent', async () => {
  await render('patient', true);
  await open('patient', null, false);
  expect(action('مراجعة الإقرار وبدء المحادثة').props.disabled).toBe(true);
  await scenario(status('patient', null), () =>
    act(async () => jest.advanceTimersByTimeAsync(2500)),
  );
  await click('مراجعة الإقرار وبدء المحادثة');
  expect(visible('إقرار تجريبي')).toBe(true);
  expect(checkbox().props.accessibilityState.checked).toBe(false);
  expect(action('أوافق وأبدأ المحادثة').props.disabled).toBe(true);
  await act(async () => checkbox().props.onPress());
  await scenario([], () => click('عدم الموافقة والعودة'));
  await click('مراجعة الإقرار وبدء المحادثة');
  expect(checkbox().props.accessibilityState.checked).toBe(false);
  await act(async () => checkbox().props.onPress());
  await scenario(
    [...post('patient', base + '/start', acceptance, 201), ...status('patient', pending)],
    () => click('أوافق وأبدأ المحادثة'),
  );
  expect(visible('الطلب بانتظار قبول الطبيب.')).toBe(true);
  await click('العودة');
  expect(renderer!.root.findAllByType(Modal)).toHaveLength(0);
});

test('doctor consents, changes availability, accepts requested conversation and refers to hospital', async () => {
  await render('doctor', false, false);
  await open('doctor', null, false, false);
  await click('مراجعة الإقرار المهني');
  expect(action('أوافق على الإقرار المهني').props.disabled).toBe(true);
  await act(async () => checkbox().props.onPress());
  await scenario(
    [
      ...post('doctor', base + '/professional-consent', acceptance),
      ...status('doctor', null, false),
    ],
    () => click('أوافق على الإقرار المهني'),
  );
  await scenario(
    [...post('doctor', base + '/availability', { available: true }), ...status('doctor', pending)],
    () => click('أصبح متاحاً لمدة ٥ دقائق'),
  );
  await scenario(
    [
      ...post('doctor', threadPath + '/accept', {}, 200),
      ...status('doctor', active),
      ...messages('doctor', page),
    ],
    () => click('قبول طلب المحادثة'),
  );
  await scenario(
    [
      ...post('doctor', threadPath + '/messages', { refer: true }, 201),
      ...status('doctor', active),
      ...messages('doctor', closedPage),
    ],
    () => click('توجيه المراجع إلى قسم الطوارئ'),
  );
  expect(visible(text.body)).toBe(true);
  await scenario([...post('doctor', threadPath + '/end', {}), ...status('doctor', null)], () =>
    click('إنهاء المحادثة'),
  );
  expect(visible(text.body)).toBe(false);
});

test('patient loads older messages, sends text, shows an upload error and clears closed content', async () => {
  await render('patient', true);
  await open('patient', active);
  expect(renderer!.root.findAllByType(MedicalViewer)).toHaveLength(1);
  const earlier = { ...text, id: '2', body: 'رسالة سابقة' };
  await scenario(messages('patient', { messages: [earlier], previous: null }, '?before=3'), () =>
    click('عرض الرسائل السابقة'),
  );
  expect(visible(earlier.body)).toBe(true);
  expect(action('إرسال الرسالة').props.disabled).toBe(true);
  await act(async () => renderer!.root.findByType(TextInput).props.onChangeText(' رد '));
  await scenario(
    [
      ...post('patient', threadPath + '/messages', { body: 'رد' }, 201),
      ...status('patient', active),
      ...messages('patient', page),
    ],
    () => click('إرسال الرسالة'),
  );
  expect(renderer!.root.findByType(TextInput).props.value).toBe('');
  jest.mocked(pickAndUpload).mockRejectedValueOnce(new Error('fixture'));
  await scenario([...status('patient', active), ...messages('patient', page)], () =>
    click('إرسال صورة طبية'),
  );
  expect(visible('تعذر إكمال الطلب. تحقق من الاتصال أو حالة توفر الطبيب.')).toBe(true);
  await scenario(status('patient', null), () =>
    act(async () => jest.advanceTimersByTimeAsync(2500)),
  );
  expect(renderer!.root.findAllByType(MedicalViewer)).toHaveLength(0);
  expect(visible(earlier.body)).toBe(false);
});

test('background hides conversation and reopening refreshes service status', async () => {
  await render('patient', true);
  await open('patient', active);
  await act(async () => appState('background'));
  expect(renderer!.root.findAllByType(Modal)).toHaveLength(0);
  await scenario([session('patient'), { path: base, response: {}, status: 404 }], () =>
    act(async () => appState('active')),
  );
  expect(renderer!.root.findAllByType(Text)).toHaveLength(0);
});

test('chat client checks image route, status schema, and safe pagination cursor', async () => {
  const api = createDoctorChat(origin, accountId, ['patient']);
  await expect(api.messages(otherId, '../bad')).rejects.toThrow('Invalid message cursor');
  expect(() => api.image('../bad', { ...image, mime: 'image/png' })).toThrow(
    'Invalid conversation ID',
  );
  await scenario(
    [session('patient'), { path: base, response: { available: true, policy: {} } }],
    () => expect(api.status()).rejects.toThrow('Invalid service status'),
  );
  await scenario(
    [
      session('patient'),
      {
        path: threadPath + '/messages',
        response: { messages: [{ ...text, mime: 'text/html' }], previous: null },
      },
    ],
    () => expect(api.messages(otherId)).rejects.toThrow('Invalid message'),
  );
});
