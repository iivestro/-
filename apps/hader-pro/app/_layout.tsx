import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { WelcomeGate } from '@hader/mobile-shared/welcome';
export default function Layout(){return <WelcomeGate professional brandSource={require('../assets/hader-logo.webp')}><StatusBar style="dark"/><Stack screenOptions={{headerShown:false}}/></WelcomeGate>}
