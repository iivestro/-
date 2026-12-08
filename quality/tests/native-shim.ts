// Test-only native primitives. No shim is bundled into either production app.
import React, { type ReactNode } from 'react';

type NativeProps = { children?: ReactNode } & Record<string, unknown>;
const primitive = (name: string) => function NativePrimitive({ children, ...props }: NativeProps) {
  return React.createElement(name, props, children);
};
export const View = primitive('View');
export const Text = primitive('Text');
export const Pressable = primitive('Pressable');
export const TextInput = primitive('TextInput');
export const LinearGradient = primitive('LinearGradient');
export const Path = primitive('Path');
export const StyleSheet = { create: <T>(value: T): T => value };
export default primitive('Svg');

export const Modal = primitive('Modal');
export const ScrollView = primitive('ScrollView');
export const Keyboard = { dismiss: () => undefined };
export const Alert = { alert: (..._args: unknown[]) => undefined };

export const Switch = primitive('Switch');
export const InputAccessoryView = primitive('InputAccessoryView');
export const Platform = { OS: 'ios' };
export const AppState = {
  currentState: 'active',
  addEventListener: (_event: string, _listener: (state: string) => void) => ({ remove: () => undefined }),
};
