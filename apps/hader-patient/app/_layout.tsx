import {useEffect} from 'react';
import {cleanupMedicalCache} from '@hader/mobile-shared/medical-viewer';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
export default function Layout(){useEffect(()=>{void cleanupMedicalCache().catch(()=>{})},[]);return <><StatusBar style="dark"/><Stack screenOptions={{headerShown:false}}/></>}
