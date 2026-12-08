import { expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { PatientBookings } from '../../apps/hader-patient/src/features/PatientBookings';
import { PatientQueue } from '../../apps/hader-patient/src/features/PatientQueue';
import { PatientNotices } from '../../apps/hader-patient/src/features/PatientNotices';
import { PatientDirectoryResults } from '../../apps/hader-patient/src/features/PatientDirectoryResults';
import { ProfessionalQueue } from '../../apps/hader-pro/src/features/ProfessionalQueue';
import { ProfessionalNotices } from '../../apps/hader-pro/src/features/ProfessionalNotices';
import { PatientAction, PatientStatus } from '../../apps/mobile-shared/src/design';
import { createPatientDemo } from '../../apps/hader-patient/src/demo';
import { createProDemo } from '../../apps/hader-pro/src/demo';
import { accountId } from './api-fixtures';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

test('patient booking cancellation is disabled until a reason exists', async () => {
  const booking = {
    id: accountId,
    day: '2027-01-01',
    kind: 'doctor' as const,
    status: 'confirmed',
    provider: 'fixture',
    time: '',
    patientsAhead: 0,
  };
  const cancelBooking = jest.fn();
  const setCancelReasons = jest.fn();
  const props = {
    data: { kind: 'bookings' as const, items: [booking] },
    busy: false,
    cancelBooking,
    setCancelReasons,
  };
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(<PatientBookings {...props} cancelReasons={{}} />);
  });
  const button = () =>
    renderer.root.findAll(
      (node) => node.type === ('Pressable' as unknown) && node.props.accessibilityRole === 'button',
    )[0]!;
  expect(button().props.disabled).toBe(true);
  const field = renderer.root.findAll((node) => node.type === ('TextInput' as unknown))[0]!;
  await act(async () => {
    field.props.onChangeText('fixture');
  });
  expect(setCancelReasons).toHaveBeenCalled();
  await act(async () => {
    renderer.update(<PatientBookings {...props} cancelReasons={{ [accountId]: 'fixture' }} />);
  });
  expect(button().props.disabled).toBe(false);
  await act(async () => {
    button().props.onPress();
  });
  expect(cancelBooking).toHaveBeenCalledWith(booking);
  await act(async () => {
    renderer.unmount();
  });
});

test('patient directory exposes the correct doctor and center actions', async () => {
  const setDoctor = jest.fn();
  const setQuery = jest.fn();
  const load = jest.fn(async () => undefined);
  const run = async (operation: () => Promise<void>) => operation();
  const api = createPatientDemo().patient;
  const doctor = (await api.doctors()).items[0]!;
  const center = (await api.centers()).items[0]!;
  const props = { busy: false, setDoctor, setQuery, load, run };
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(
      <PatientDirectoryResults {...props} data={{ kind: 'doctors', items: [doctor] }} />,
    );
  });
  await act(async () => {
    renderer.root.findByType(PatientAction).props.onPress();
  });
  expect(setDoctor).toHaveBeenCalledWith(doctor);
  await act(async () => {
    renderer.update(
      <PatientDirectoryResults {...props} data={{ kind: 'centers', items: [center] }} />,
    );
  });
  await act(async () => {
    renderer.root.findByType(PatientAction).props.onPress();
  });
  expect(setQuery).toHaveBeenCalledWith('');
  expect(load).toHaveBeenCalledWith('doctors', '', center.id);
  await act(async () => {
    renderer.unmount();
  });
});

test('patient queue shows status and unread notice action refreshes the list', async () => {
  const api = createPatientDemo().patient;
  const queue = await api.queue();
  const notices = await api.notices();
  const load = jest.fn(async () => undefined);
  const run = async (operation: () => Promise<void>) => operation();
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(
      <>
        <PatientQueue data={{ kind: 'queue', items: queue.items }} />
        <PatientNotices
          data={{ kind: 'notices', items: notices.items }}
          api={api}
          busy={false}
          run={run}
          load={load}
        />
      </>,
    );
  });
  expect(renderer.root.findByType(PatientStatus).props.status).toBe('waiting');
  await act(async () => {
    renderer.root.findAllByType(PatientAction)[0]?.props.onPress();
  });
  expect(load).toHaveBeenCalledWith('notices');
  expect((await api.notices()).items[0]?.read).toBe(true);
  await act(async () => {
    renderer.unmount();
  });
});

test('professional queue only exposes valid state transitions and notice refresh actions', async () => {
  const api = createProDemo('doctor');
  const rows = (await api.queue()).items;
  const notices = (await api.notices()).items;
  const action = jest.fn(async (operation: () => Promise<unknown>) => {
    await operation();
  });
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(
      <ProfessionalQueue mode="queue" rows={rows} busy={false} api={api} action={action} />,
    );
  });
  expect(renderer.root.findByType(PatientAction).props.label).toBe('نداء المراجع');
  await act(async () => {
    renderer.root.findByType(PatientAction).props.onPress();
  });
  const called = (await api.queue()).items;
  await act(async () => {
    renderer.update(
      <ProfessionalQueue mode="queue" rows={called} busy api={api} action={action} />,
    );
  });
  expect(renderer.root.findByType(PatientAction).props.label).toBe('إكمال الدور');
  expect(renderer.root.findByType(PatientAction).props.disabled).toBe(true);
  await act(async () => {
    renderer.update(
      <ProfessionalNotices mode="notices" rows={notices} busy={false} api={api} action={action} />,
    );
  });
  await act(async () => {
    renderer.root.findByType(PatientAction).props.onPress();
  });
  expect((await api.notices()).items[0]?.is_read).toBe(true);
  await act(async () => {
    renderer.unmount();
  });
});
