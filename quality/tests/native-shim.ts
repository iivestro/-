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
export const StyleSheet = { create: <T>(value: T): T => value, absoluteFill: {} };
export default primitive('Svg');

export const Modal = primitive('Modal');
export const ScrollView = primitive('ScrollView');
export const Keyboard = { dismiss: () => undefined };
export const Linking={openURL:async (_url:string):Promise<void>=>undefined};
export const Alert = { alert: (..._args: unknown[]) => undefined };

export const Switch = primitive('Switch');
export const InputAccessoryView = primitive('InputAccessoryView');
export const Platform = { OS: 'ios' };
export const AppState = {
  currentState: 'active',
  addEventListener: (_event: string, _listener: (state: string) => void) => ({ remove: () => undefined }),
};

export const Image = primitive('Image');
export const ActivityIndicator = primitive('ActivityIndicator');
export const SafeAreaView = primitive('SafeAreaView');
export const Defs = primitive('Defs');
export const Stop = primitive('Stop');
export const useWindowDimensions = () => ({ width: 390, height: 844 });
export const AccessibilityInfo = {
  isReduceMotionEnabled: async () => false,
  isScreenReaderEnabled: async () => false,
};
class AnimationValue {
  constructor(private value: number) {}
  setValue(value: number) { this.value = value; }
}
const animation = () => ({ start: (_done?: (value: { finished: boolean }) => void) => undefined, stop: () => undefined });
export const Animated = { Value: AnimationValue, View: primitive('AnimatedView'), timing: animation, parallel: animation, sequence: animation, delay: animation };
export const Easing = { inOut: (value: unknown) => value, quad: (value: number) => value };

export const BackHandler = {addEventListener: (_event: string, _handler: () => boolean) => ({remove: () => undefined})};
export const nativeVisitMaps = {dialAmbulance: async (_phone: string): Promise<void> => undefined,dialPatient: async (_phone: string): Promise<void> => undefined,openClinic: async (_latitude:number, _longitude:number):Promise<void> => undefined,openVisit: async (_latitude:number, _longitude:number):Promise<void> => undefined,openVisitWaze: async (_latitude:number, _longitude:number):Promise<void> => undefined};
export function requireNativeModule<T>(name:string):T {
  if(name!=='HaderVisitMaps') throw new Error('Unexpected native module: '+name);
  return nativeVisitMaps as unknown as T;
}
