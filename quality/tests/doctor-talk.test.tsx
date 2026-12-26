import { afterEach, expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { DoctorTalk } from '../../apps/mobile-shared/src/doctor-talk';
import { DoctorTalkConsent } from '../../apps/mobile-shared/src/doctor-talk-consent';
import {
  doctorTalkApi,
  type Message,
  type TalkStatus,
} from '../../apps/mobile-shared/src/api/doctor-talk';
import { PatientAction, ServiceCard } from '../../apps/mobile-shared/src/design';
import { AppState, Alert, Pressable, TextInput } from './native-shim';
import { account, accountId, origin, otherId, scenario } from './api-fixtures';

jest.mock('../../apps/mobile-shared/src/files', () => ({
  pickAndUpload: async (
    _kind: string,
    _field: string,
    _extra: unknown,
    upload: (data: FormData) => Promise<void>,
  ) => {
    await upload(new FormData());
    return true;
  },
}));
jest.mock('../../apps/mobile-shared/src/api/private-document', () => ({
  readPrivateDocument: async (_url: URL, mime: string, assertSession: () => Promise<void>) => {
    await assertSession();
    return { mime, base64: 'fixture' };
  },
}));
jest.mock('../../apps/mobile-shared/src/medical-viewer', () => ({
  MedicalViewer: ({
    load,
    assertSession,
  }: {
    load: () => Promise<unknown>;
    assertSession: () => Promise<void>;
  }) => require('react').createElement('FixtureViewer', { load, assertSession }),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const path = '/v2/talk-to-doctor';
const room = { id: otherId, started: true };
const terms = {
  title: 'إقرار',
  text: 'نص اصطناعي\n\nللاختبار',
  version: '1',
  proof: 'fixture-proof',
};
const baseStatus = { enabled: true, available: true, room: null, terms };
const picture: Message = {
  id: '2',
  sender: 'doctor',
  mime: 'image/png',
  at: '2026-12-01',
  text: '',
};
const message: Message = {
  id: '3',
  sender: 'patient',
  mime: '',
  at: '2026-12-01',
  text: 'رسالة اصطناعية',
};
const mounted: ReactTestRenderer[] = [];

async function render(element: React.ReactElement) {
  let result!: ReactTestRenderer;
  await act(async () => {
    result = create(element);
    mounted.push(result);
  });
  return result;
}

function button(renderer: ReactTestRenderer, label: string) {
  return renderer.root.findAllByType(PatientAction).find((node) => node.props.label === label);
}

async function press(renderer: ReactTestRenderer, label: string) {
  const node = button(renderer, label);
  expect(node).toBeDefined();
  expect(node?.props.disabled).toBeFalsy();
  await act(async () => {
    node?.props.onPress();
  });
}

async function show(doctor = false) {
  const renderer = await render(
    <DoctorTalk origin={origin} accountId={accountId} doctor={doctor} />,
  );
  await act(async () => {
    renderer.root.findByType(ServiceCard).props.onPress();
  });
  return renderer;
}

function fixture(role: 'patient' | 'talk_doctor', initial: TalkStatus) {
  let status = initial;
  let failStatus = false;
  let failWrite = false;
  const writes: Array<{ route: string; body: unknown }> = [];
  const requests: string[] = [];
  const response = (data: unknown, code = 200) =>
    new Response(JSON.stringify(data), {
      status: code,
      headers: { 'Content-Type': 'application/json' },
    });
  const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, options) => {
    const url = new URL(String(input));
    requests.push(url.pathname + url.search);
    expect(url.origin).toBe(origin);
    if (url.pathname === '/v2/session') return response(account(role));
    if (options?.method === 'POST') {
      const body: unknown =
        typeof options.body === 'string' ? JSON.parse(options.body) : options.body;
      expect(new Headers(options.headers).get('X-CSRFToken')).toBe('fixture');
      writes.push({ route: url.pathname, body });
      if (failWrite) return response({}, 409);
      if (url.pathname === path + '/rooms')
        status = { ...status, room: { ...room, started: false }, terms: null };
      if (url.pathname.endsWith('/availability')) {
        status = { ...status, available: (body as { available: boolean }).available, terms: null };
      }
      if ((body as { action?: string }).action === 'accept') status = { ...status, room };
      if ((body as { action?: string }).action === 'close') status = { ...status, room: null };
      return response({});
    }
    if (url.pathname === path) return failStatus ? response({}, 503) : response(status);
    if (url.pathname.endsWith('/messages'))
      return response(
        url.search
          ? { items: [message], before: null }
          : { items: [picture, message], before: '2' },
      );
    throw new Error('Unexpected fixture route');
  });
  return {
    writes,
    requests,
    fetch,
    change: (next: TalkStatus) => {
      status = next;
    },
    networkError: (fail: boolean) => {
      failStatus = fail;
    },
    writeError: (fail: boolean) => {
      failWrite = fail;
    },
  };
}

afterEach(async () => {
  await act(async () => {
    for (const renderer of mounted.splice(0)) renderer.unmount();
  });
  AppState.currentState = 'active';
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('refusing the terms sends no request and each later consent starts unchecked', async () => {
  const api = fixture('patient', baseStatus);
  const renderer = await show();
  await act(async()=> {
    renderer.root.findAllByType(TextInput).find(node=>node.props.accessibilityLabel==='اسم المراجع المسجل في الحساب')?.props.onChangeText('Fixture Patient');
    renderer.root.findAllByType(TextInput).find(node=>node.props.accessibilityLabel==='العمر المسجل في الحساب')?.props.onChangeText('30');
  });
  await press(renderer, 'بدء محادثة');
  const checkbox = () =>
    renderer.root
      .findAllByType(Pressable)
      .find((node) => node.props.accessibilityRole === 'checkbox');
  expect(checkbox()?.props.accessibilityState.checked).toBe(false);
  expect(button(renderer, 'أوافق وأبدأ المحادثة')?.props.disabled).toBe(true);
  await act(async () => {
    checkbox()?.props.onPress();
  });
  await press(renderer, 'عدم الموافقة والعودة');
  expect(api.writes).toEqual([]);
  await press(renderer, 'بدء محادثة');
  expect(checkbox()?.props.accessibilityState.checked).toBe(false);
  await act(async () => {
    checkbox()?.props.onPress();
  });
  await press(renderer, 'أوافق وأبدأ المحادثة');
  expect(api.writes).toEqual([
    { route: path + '/rooms', body: { agreed: true, proof: terms.proof, name: "Fixture Patient", age: 30 } },
  ]);
  expect(button(renderer, 'إنهاء المحادثة')).toBeDefined();
  expect(button(renderer, 'إرسال الرسالة')).toBeUndefined();
});

test('absence, failure and recovery block the patient start action', async () => {
  const api = fixture('patient', { ...baseStatus, available: false, terms: null });
  const renderer = await show();
  expect(button(renderer, 'بدء محادثة')?.props.disabled).toBe(true);
  expect(api.writes).toHaveLength(0);
  await press(renderer, 'العودة');
  api.networkError(true);
  await act(async () => {
    renderer.root.findByType(ServiceCard).props.onPress();
  });
  expect(button(renderer, 'بدء محادثة')).toBeUndefined();
  api.networkError(false);
  api.change({ enabled: false, available: false, room: null, terms: null });
  await press(renderer, 'تحديث الحالة');
  expect(button(renderer, 'تحديث الحالة')).toBeUndefined();
  expect(button(renderer, 'بدء محادثة')).toBeUndefined();
});

test('provider accepts terms and a request, sends and closes with confirmation', async () => {
  const api = fixture('talk_doctor', { ...baseStatus, available: false });
  const renderer = await show(true);
  await press(renderer, 'إعلان التوفر لمدة ٣٠ دقيقة');
  const consent = renderer.root.findByType(DoctorTalkConsent);
  expect(consent.props.doctor).toBe(true);
  await act(async () => {
    renderer.root
      .findAllByType(Pressable)
      .find((n) => n.props.accessibilityRole === 'checkbox')
      ?.props.onPress();
  });
  await press(renderer, 'أوافق وأعلن التوفر');
  expect(api.writes.at(-1)?.body).toEqual({ available: true, agreed: true, proof: terms.proof });

  api.change({ ...baseStatus, available: true, terms: null, room: { ...room, started: false } });
  await press(renderer, 'تغيير الحالة إلى غير متاح');
  expect(api.writes.at(-1)?.body).toEqual({ available: false });
  await press(renderer, 'قبول طلب المحادثة');
  expect(api.writes.at(-1)?.body).toEqual({ action: 'accept' });
  expect(button(renderer, 'إرسال الرسالة')?.props.disabled).toBe(true);
  await act(async () => {
    renderer.root.findByType(TextInput).props.onChangeText(' نص تجريبي ');
  });
  await press(renderer, 'إرسال الرسالة');
  expect(api.writes.at(-1)?.body).toEqual({ text: 'نص تجريبي' });
  expect(renderer.root.findByType(TextInput).props.value).toBe('');
  await press(renderer, 'إرسال صورة طبية');
  expect(api.writes.at(-1)?.body).toBeInstanceOf(FormData);
  await press(renderer, 'توجيه المراجع إلى المستشفى');
  expect(api.writes.at(-1)?.body).toEqual({ action: 'refer' });

  const alert = jest.spyOn(Alert, 'alert');
  await press(renderer, 'إنهاء المحادثة');
  expect(alert).toHaveBeenCalledTimes(1);
  const actions = alert.mock.calls[0]?.[2] as Array<{ onPress?: () => void }>;
  await act(async () => {
    actions[1]?.onPress?.();
  });
  expect(api.writes.at(-1)?.body).toEqual({ action: 'close' });
  expect(button(renderer, 'إرسال الرسالة')).toBeUndefined();
});

test('room pagination, private image viewing, and remote closure', async () => {
  jest.useFakeTimers();
  const api = fixture('patient', { ...baseStatus, terms: null, room });
  const renderer = await show();
  await press(renderer, 'عرض الصورة الطبية');
  const image = renderer.root.findAll((n) => String(n.type) === 'FixtureViewer')[0];
  expect(image).toBeDefined();
  await act(async () => {
    await image?.props.assertSession();
    expect(await image?.props.load()).toEqual({ mime: 'image/png', base64: 'fixture' });
  });
  const confirmImageSession = image?.props.assertSession as () => Promise<void>;
  await press(renderer, 'إخفاء الصورة');
  await press(renderer, 'عرض رسائل أقدم');
  expect(api.requests).toContain(path + '/rooms/' + otherId + '/messages?before=2');
  expect(button(renderer, 'عرض الصورة الطبية')).toBeUndefined();
  await press(renderer, 'عرض آخر الرسائل');
  await press(renderer, 'عرض الصورة الطبية');

  api.change({ ...baseStatus, terms: null, room: null });
  await expect(confirmImageSession()).rejects.toThrow('Room unavailable');
  await act(async () => {
    await jest.advanceTimersByTimeAsync(4000);
  });
  expect(button(renderer, 'إرسال الرسالة')).toBeUndefined();
  expect(renderer.root.findAll((n) => String(n.type) === 'FixtureViewer')).toHaveLength(0);
});

test('failed writes update availability and backgrounding conceals the active room', async () => {
  const event = jest.spyOn(AppState, 'addEventListener');
  const api = fixture('patient', { ...baseStatus, terms: null, room });
  const renderer = await show();
  api.writeError(true);
  await act(async () => {
    renderer.root.findByType(TextInput).props.onChangeText('اختبار');
  });
  await press(renderer, 'إرسال الرسالة');
  expect(button(renderer, 'تحديث الحالة')).toBeDefined();
  const callback = event.mock.calls[0]?.[1];
  AppState.currentState = 'background';
  await act(async () => {
    callback?.('background');
  });
  expect(button(renderer, 'إرسال الرسالة')).toBeUndefined();
  AppState.currentState = 'active';
  await act(async () => {
    callback?.('active');
  });
  expect(button(renderer, 'إرسال الرسالة')).toBeDefined();
});

test('malformed status, role, message and cursor never reach conversation UI', async () => {
  const api = doctorTalkApi(origin, accountId, false);
  await scenario([{ path, response: { ...baseStatus, enabled: 'true' } }], async () => {
    await expect(api.status()).rejects.toThrow('Invalid response');
  });
  await scenario(
    [
      { path, response: baseStatus },
      { path: '/v2/session', response: account('medical_center') },
    ],
    async () => {
      await expect(api.status()).rejects.toThrow('Session changed');
    },
  );
  for (const invalid of [
    { ...picture, sender: 'admin' },
    { ...picture, mime: 'text/html' },
  ]) {
    await scenario(
      [
        {
          path: path + '/rooms/' + otherId + '/messages',
          response: { items: [invalid], before: null },
        },
      ],
      async () => {
        await expect(api.messages(otherId, undefined)).rejects.toThrow('Invalid');
      },
    );
  }
  expect(() => api.messages(otherId, '1?after=2')).toThrow('Invalid message id');
});
