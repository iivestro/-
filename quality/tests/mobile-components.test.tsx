import { describe, expect, jest, test } from '@jest/globals';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Pressable } from 'react-native';
import { PatientHome } from '../../apps/hader-patient/src/components/PatientHome';
import { ProfessionalHome } from '../../apps/hader-pro/src/components/ProfessionalHome';
import { PatientField, PatientStatus, ServiceCard } from '../../apps/mobile-shared/src/design';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe('mobile home and shared components (mocked native primitives)', () => {
  test('patient home opens nearby doctors and disables actions while busy', async () => {
    const go = jest.fn();
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = create(<PatientHome account={{ full_name: 'Test patient' }} busy={false} go={go} />); });
    const nearby = () => renderer.root.findAllByType(Pressable).filter(button => button.props.accessibilityLabel === 'أقرب طبيب إليّ');
    expect(nearby()).toHaveLength(1);
    expect(nearby()[0]!.props.accessibilityRole).toBe('button');
    expect(nearby()[0]!.props.disabled).toBe(false);
    await act(async () => { nearby()[0]!.props.onPress(); });
    expect(go).toHaveBeenCalledWith('nearby');
    await act(async () => { renderer.update(<PatientHome account={{ full_name: 'Test patient' }} busy go={go} />); });
    expect(nearby()).toHaveLength(1);
    expect(nearby()[0]!.props.disabled).toBe(true);
    const services = renderer.root.findAllByType(ServiceCard);
    expect(services.length).toBeGreaterThan(0);
    expect(services.every(card => card.props.disabled === true)).toBe(true);
    await act(async () => { renderer.unmount(); });
  });

  test('professional home exposes only the supplied workflow cards', async () => {
    const go = jest.fn();
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = create(<ProfessionalHome account={{ full_name: 'Test professional' }} busy={false} go={go} tabs={['bookings', 'queue', 'notices', 'support']} />); });
    const cards = renderer.root.findAllByType(ServiceCard);
    expect(cards.map(card => card.props.title)).toEqual(['الحجوزات', 'الدور الإلكتروني', 'الدعم']);
    await act(async () => { cards[0]?.props.onPress(); });
    expect(go).toHaveBeenCalledWith('bookings');
    await act(async () => { renderer.unmount(); });
  });

  test('shared status and field render Arabic state and disable editing', async () => {
    const change = jest.fn();
    let renderer!: ReactTestRenderer;
    await act(async () => { renderer = create(<><PatientStatus status="confirmed" /><PatientField label="اختبار" value="fixture" onChange={change} disabled /></>); });
    const text = renderer.root.findAll(node => typeof node.type === 'string' && node.type === 'Text');
    expect(text.some(node => node.props.children === 'مؤكد')).toBe(true);
    const fields = renderer.root.findAll(node => typeof node.type === 'string' && node.type === 'TextInput');
    expect(fields).toHaveLength(1);
    expect(fields[0]?.props.editable).toBe(false);
    await act(async () => { renderer.unmount(); });
  });
});
