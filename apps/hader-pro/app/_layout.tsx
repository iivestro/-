import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { WelcomeGate } from '@hader/mobile-shared/welcome';
import { DeviceLockGate } from '@hader/mobile-shared/device-lock';
export default function Layout() {
  return (
    <WelcomeGate professional brandSource={require('../assets/hader-logo.webp')}>
      <DeviceLockGate>
        <StatusBar style="dark" />
        <Stack screenOptions={{ headerShown: false }} />
      </DeviceLockGate>
    </WelcomeGate>
  );
}
