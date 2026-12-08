import { afterEach, expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { PatientBookingDialog } from '../../apps/hader-patient/src/features/PatientBookingDialog';
import { PatientSupport } from '../../apps/hader-patient/src/features/PatientSupport';
import { MedicalOffers } from '../../apps/hader-patient/src/features/MedicalOffers';
import { MedicalHistory } from '../../apps/hader-patient/src/features/MedicalHistory';
import { HomeCareRequests } from '../../apps/hader-patient/src/features/HomeCareRequests';
import { ProfessionalBookings } from '../../apps/hader-pro/src/features/ProfessionalBookings';
import { ProfessionalHomeRequests } from '../../apps/hader-pro/src/features/ProfessionalHomeRequests';
import { RepresentativeSlots } from '../../apps/hader-pro/src/features/RepresentativeSlots';
import { RepresentativeVisits } from '../../apps/hader-pro/src/features/RepresentativeVisits';
import { ProfessionalSupport } from '../../apps/hader-pro/src/features/ProfessionalSupport';
import {
  PatientAction,
  ServiceCard,
  EmptyState,
  PatientStatus,
} from '../../apps/mobile-shared/src/design';
import { createPatientDemo, demoForm } from '../../apps/hader-patient/src/demo';
import { createProDemo } from '../../apps/hader-pro/src/demo';
import { accountId } from './api-fixtures';
import { Alert } from 'react-native';

jest.mock('@hader/mobile-shared/medical-viewer', () => ({
  MedicalViewer: () => null,
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const mounted: ReactTestRenderer[] = [];
const run = async (fn: () => Promise<void>) => fn();
const action = async (fn: () => Promise<unknown>) => {
  await fn();
};
async function render(element: React.ReactElement) {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(element);
    mounted.push(renderer);
  });
  return renderer;
}
function button(renderer: ReactTestRenderer, label: string) {
  const item = renderer.root
    .findAllByType(PatientAction)
    .find((node) => node.props.label === label);
  expect(item).toBeDefined();
  return item!;
}
async function press(renderer: ReactTestRenderer, label: string) {
  const item = button(renderer, label);
  expect(item.props.disabled).toBeFalsy();
  await act(async () => {
    item.props.onPress();
  });
}
afterEach(async () => {
  await act(async () => {
    for (const renderer of mounted.splice(0)) renderer.unmount();
  });
  jest.restoreAllMocks();
});

test('patient booking dialog submits chosen day and refreshes bookings', async () => {
  const { patient: api } = createPatientDemo();
  const doctor = (await api.doctors('الأطفال')).items[0]!;
  const setDoctor = jest.fn();
  const load = jest.fn(async () => undefined);
  const setMessage = jest.fn();
  const renderer = await render(
    <PatientBookingDialog
      doctor={doctor}
      busy={false}
      setDoctor={setDoctor}
      run={run}
      api={api}
      load={load}
      setMessage={setMessage}
      demo
    />,
  );
  const tomorrow = renderer.root
    .findAllByType(ServiceCard)
    .find((item) => item.props.title === 'غداً')!;
  const date = tomorrow.props.description;
  await act(async () => {
    tomorrow.props.onPress();
  });
  expect((await api.bookings()).items[0]?.day).toBe(date);
  expect(load).toHaveBeenCalledWith('bookings');
  expect(setMessage).toHaveBeenCalled();
  await press(renderer, 'إلغاء');
  expect(setDoctor).toHaveBeenCalledWith(null);
});

test('patient support drafts account-deletion request without deleting any account', async () => {
  const { care: api } = createPatientDemo();
  const setA = jest.fn();
  const setB = jest.fn();
  const load = jest.fn(async () => undefined);
  const props = {
    mode: 'support' as const,
    api,
    demo: true,
    rows: [],
    busy: false,
    setA,
    setB,
    run,
    load,
    setMessage: jest.fn(),
  };
  const renderer = await render(<PatientSupport {...props} a="" b="" />);
  expect(button(renderer, 'إرسال إلى الدعم').props.disabled).toBe(true);
  await press(renderer, 'طلب حذف الحساب');
  expect(setA).toHaveBeenCalledWith('طلب حذف الحساب');
  expect(setB).toHaveBeenCalled();
  await act(async () => {
    renderer.update(<PatientSupport {...props} a="fixture" b="fixture" />);
  });
  await press(renderer, 'إرسال إلى الدعم');
  expect((await api.tickets()).items[0]?.subject).toBe('fixture');
  expect(load).toHaveBeenCalledWith('support');
});

test('patient history saves text and uploads a synthetic report via the provided adapter', async () => {
  const { care: api } = createPatientDemo();
  const setRows = jest.fn();
  const setTitle = jest.fn();
  const setMessage = jest.fn();
  const attach = async (
    _kind: string,
    _field: string,
    extra: Record<string, string>,
    upload: (form: FormData) => Promise<unknown>,
  ) => {
    await upload(demoForm(extra));
    return true;
  };
  const renderer = await render(
    <MedicalHistory
      mode="history"
      api={api}
      clinical={null}
      demo
      rows={[]}
      setRows={setRows}
      busy={false}
      a="fixture"
      setA={jest.fn()}
      b="fixture"
      setB={jest.fn()}
      title=" synthetic report "
      setTitle={setTitle}
      run={run}
      attach={attach}
      setMessage={setMessage}
    />,
  );
  expect(renderer.root.findAllByType(EmptyState)).toHaveLength(1);
  await press(renderer, 'حفظ معلومات السجل الطبي');
  expect(await api.history()).toEqual({
    chronic_conditions: 'fixture',
    current_complaints: 'fixture',
  });
  await press(renderer, 'إضافة تقرير نموذجي');
  expect((await api.records()).items[0]?.title).toBe('synthetic report');
  expect(setTitle).toHaveBeenCalledWith('');
  expect(setRows).toHaveBeenCalled();
});

test('medical offers distinguish empty and populated lists', async () => {
  const renderer = await render(<MedicalOffers mode="offers" rows={[]} other={[]} busy={false} />);
  expect(renderer.root.findAllByType(EmptyState)).toHaveLength(2);
  await act(async () => {
    renderer.update(
      <MedicalOffers
        mode="offers"
        rows={[{ id: 1, body: 'fixture' }]}
        other={[{ id: 2, body: 'fixture' }]}
        busy={false}
      />,
    );
  });
  expect(renderer.root.findAllByType(EmptyState)).toHaveLength(0);
});

test('home care selection and lab files call only the selected provider and visit', async () => {
  const { care: api } = createPatientDemo();
  const provider = (await api.providers()).items.find((row) => row.kind === 'lab')!;
  const setProvider = jest.fn();
  const setFiles = jest.fn();
  const load = jest.fn(async () => undefined);
  const props = {
    mode: 'lab' as const,
    api,
    clinical: null,
    demo: true,
    rows: [provider],
    other: [],
    busy: false,
    a: 'fixture',
    setA: jest.fn(),
    b: 'fixture',
    setB: jest.fn(),
    setProvider,
    run,
    load,
    attach: async () => false,
    setMessage: jest.fn(),
    cancelReasons: {},
    setCancelReasons: jest.fn(),
    files: null,
    setFiles,
  };
  const renderer = await render(<HomeCareRequests {...props} provider="" />);
  await press(renderer, 'اختيار مقدم الخدمة');
  expect(setProvider).toHaveBeenCalledWith(provider.account_id);
  await act(async () => {
    renderer.update(<HomeCareRequests {...props} provider={String(provider.account_id)} />);
  });
  await press(renderer, 'إرسال الطلب');
  const request = (await api.requests()).items[0]!;
  expect(request.status).toBe('pending');
  expect(load).toHaveBeenCalledWith('lab');
  await act(async () => {
    renderer.update(<HomeCareRequests {...props} provider="" other={[request]} />);
  });
  await press(renderer, 'عرض قائمة الملفات');
  expect(setFiles).toHaveBeenCalledWith({ visit: request.id, rows: [] });
  const setMessage = jest.fn();
  const attach = async (
    _kind: string,
    _field: string,
    extra: Record<string, string>,
    upload: (form: FormData) => Promise<unknown>,
  ) => {
    await upload(demoForm(extra));
    return true;
  };
  await act(async () => {
    renderer.update(
      <HomeCareRequests
        {...props}
        provider=""
        other={[{ ...request, status: 'quoted', quoted_price: 1000 }]}
        cancelReasons={{ [String(request.id)]: 'fixture reason' }}
        attach={attach}
        setMessage={setMessage}
      />,
    );
  });
  await press(renderer, 'إضافة مرفق نموذجي');
  expect(setMessage).toHaveBeenCalledWith('تم رفع الملف');
  await press(renderer, 'قبول العرض — 1000');
  expect((await api.requests()).items[0]?.status).toBe('confirmed');
  const alert = jest.spyOn(Alert, 'alert');
  await press(renderer, 'إلغاء الحجز');
  expect(alert).toHaveBeenCalled();
  await act(async () => {
    alert.mock.calls[0]?.[2]?.[1]?.onPress?.();
  });
  expect((await api.requests()).items[0]?.status).toBe('cancelled');
  expect(setMessage).toHaveBeenCalledWith('تم إلغاء الحجز');
});

test('professional booking actions follow pending and confirmed state', async () => {
  const api = createProDemo('doctor');
  const row = (await api.bookings()).items[0]!;
  const props = {
    mode: 'bookings' as const,
    a: '2027-01-01T09:00:00+03:00',
    setA: jest.fn(),
    b: 'fixture',
    setB: jest.fn(),
    busy: false,
    clinical: null,
    run,
    setAttachments: jest.fn(),
    action,
    api,
    kind: 'doctor' as const,
    account: { id: accountId, full_name: 'Synthetic', role: 'doctor' },
  };
  const renderer = await render(<ProfessionalBookings {...props} rows={[row]} />);
  await press(renderer, 'تأكيد الموعد');
  const confirmed = (await api.bookings()).items[0]!;
  expect(confirmed.status).toBe('confirmed');
  await act(async () => {
    renderer.update(<ProfessionalBookings {...props} rows={[confirmed]} />);
  });
  await press(renderer, 'تعديل الموعد');
  await press(renderer, 'إدخال إلى الدور');
  await press(renderer, 'إكمال الموعد');
  expect((await api.bookings()).items[0]?.status).toBe('completed');
  const rejectedApi = createProDemo('doctor');
  const pending = (await rejectedApi.bookings()).items[0]!;
  await act(async () => {
    renderer.update(<ProfessionalBookings {...props} api={rejectedApi} rows={[pending]} />);
  });
  await press(renderer, 'رفض');
  expect((await rejectedApi.bookings()).items[0]?.status).toBe('rejected');
});

test('professional home service quote, arrival, completion and result actions use matching request', async () => {
  const api = createProDemo('home-provider');
  const row = (await api.requests()).items[0]!;
  const props = {
    mode: 'home' as const,
    a: 'fixture',
    setA: jest.fn(),
    b: 'fixture',
    setB: jest.fn(),
    quote: '1000',
    setQuote: jest.fn(),
    busy: false,
    clinical: null,
    run,
    setAttachments: jest.fn(),
    action,
    api,
    quotePrice: 1000,
    validQuote: true,
    attach: async () => true,
    setMessage: jest.fn(),
    demo: true,
  };
  const renderer = await render(<ProfessionalHomeRequests {...props} rows={[row]} />);
  await press(renderer, 'إرسال عرض السعر');
  expect((await api.requests()).items[0]?.quoted_price).toBe(1000);
  await press(renderer, 'قبول الطلب');
  expect((await api.requests()).items[0]?.status).toBe('accepted');
  await press(renderer, 'رفض الطلب');
  expect((await api.requests()).items[0]?.status).toBe('rejected');
  for (const [status, label, expected] of [
    ['confirmed', 'في الطريق', 'en_route'],
    ['en_route', 'تم الوصول', 'arrived'],
    ['arrived', 'إكمال الخدمة', 'completed'],
    ['completed', 'نشر النتيجة', 'results_ready'],
  ] as const) {
    await act(async () => {
      renderer.update(<ProfessionalHomeRequests {...props} rows={[{ ...row, status }]} />);
    });
    expect(renderer.root.findByType(PatientStatus).props.status).toBe(status);
    if (status === 'completed') {
      await press(renderer, 'إضافة نتيجة نموذجية');
      expect(props.setMessage).toHaveBeenCalledWith('تم رفع الملف، انشر النتيجة عند اكتمالها');
    }
    await press(renderer, label);
    expect((await api.requests()).items[0]?.status).toBe(expected);
  }
});

test('representative visits expose different actions to doctors and representatives', async () => {
  const api = createProDemo('doctor');
  const common = { a: '10:00', setA: jest.fn(), busy: false, action, api };
  const renderer = await render(
    <RepresentativeSlots
      {...common}
      mode="slots"
      portal="doctor"
      b="11:00"
      setB={jest.fn()}
      rows={[]}
    />,
  );
  await press(renderer, 'إضافة فترة (سعة زيارة واحدة)');
  const slot = (await api.slots()).items.at(-1)!;
  await act(async () => {
    renderer.update(
      <RepresentativeSlots
        {...common}
        mode="slots"
        portal="representative"
        b=""
        setB={jest.fn()}
        rows={[slot]}
      />,
    );
  });
  await press(renderer, 'طلب زيارة');
  const visit = (await api.visits()).items[0]!;
  await act(async () => {
    renderer.update(
      <RepresentativeVisits {...common} mode="visits" portal="representative" rows={[visit]} />,
    );
  });
  expect(renderer.root.findAllByType(PatientAction)).toHaveLength(0);
  await act(async () => {
    renderer.update(
      <RepresentativeVisits {...common} mode="visits" portal="doctor" rows={[visit]} />,
    );
  });
  await press(renderer, 'قبول الزيارة');
  expect((await api.visits()).items[0]?.status).toBe('approved');
});

test('professional support submits a ticket only when required fields exist', async () => {
  const api = createProDemo('doctor');
  const props = {
    mode: 'support' as const,
    setA: jest.fn(),
    setB: jest.fn(),
    rows: [],
    busy: false,
    action,
    api,
  };
  const renderer = await render(<ProfessionalSupport {...props} a="" b="" />);
  expect(button(renderer, 'إرسال طلب الدعم').props.disabled).toBe(true);
  await act(async () => {
    renderer.update(<ProfessionalSupport {...props} a="fixture" b="fixture" />);
  });
  await press(renderer, 'إرسال طلب الدعم');
  expect((await api.tickets()).items[0]?.subject).toBe('fixture');
});
