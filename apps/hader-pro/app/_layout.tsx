import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { WelcomeGate } from '@hader/mobile-shared/welcome';
import { DeviceLockGate } from '@hader/mobile-shared/device-lock';
import brandSource from '../assets/hader-logo.webp';
export default function Layout() {
  return (
    <WelcomeGate professional brandSource={brandSource}>
      <DeviceLockGate>
        <StatusBar style="dark" />
        <Stack screenOptions={{ headerShown: false }} />
      </DeviceLockGate>
    </WelcomeGate>
  );
}
