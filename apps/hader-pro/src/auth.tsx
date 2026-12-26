import {LegalLinks} from '@hader/mobile-shared/legal-links';
import {styles as s} from './styles/auth.styles';
import {backendOrigin} from "@hader/mobile-shared/backend-build";
import {ProDashboard} from './dashboard';
import {ProOnboarding} from './onboarding';
import {LinearGradient} from 'expo-linear-gradient';
import {colors,MedicalIcon,PatientAction,PatientPanel,PatientLine,SectionHeading} from '@hader/mobile-shared/design';
import {useCallback,useMemo,useRef,useState,type ComponentRef} from 'react';
import {useRestoreSession,useSessionGuard,SessionBoundary} from '@hader/mobile-shared/session-guard';
import {View,Text,TextInput,ScrollView,ActivityIndicator, Keyboard,Platform} from 'react-native';
import {stageSession,type Role} from '@hader/mobile-shared/session';
import {roleMap} from './portal-roles';
export function ProAuth({portal}:{portal:string}){
 const origin=backendOrigin;
 const passwordRef=useRef<ComponentRef<typeof TextInput>>(null);
 const roles=Object.hasOwn(roleMap,portal)?roleMap[portal as keyof typeof roleMap]:undefined;
 const [identifier,setIdentifier]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[account,setAccount]=useState<{id:string;full_name:string;role:string}|null>(null),[message,setMessage]=useState('');
 const invalidate=useCallback(()=>{setAccount(null);setPassword('');setMessage('انتهت الجلسة أو تعذر التحقق منها. سجل الدخول مجدداً.')},[]);
 const accountRole=account?.role;
 // Keep the API client identity stable across auth rerenders; never widen its role.
 const activeRoles=useMemo(()=>accountRole&&roles?.some(r=>r===accountRole)?[accountRole as Role]:undefined,[accountRole,roles]);
 const verified=useSessionGuard(origin,account?.id,activeRoles,invalidate);
 const restoring=useRestoreSession(origin,roles,setAccount,invalidate);
 const submitting=useRef(false);
 async function submit(){Keyboard.dismiss();if(submitting.current||!origin||!roles||busy||restoring)return;submitting.current=true;setBusy(true);setMessage('');try{const api=stageSession(origin,roles);if(account){await api.signOut();setAccount(null)}else{const a=await api.login(identifier.trim().toLowerCase(),password);setAccount(a);setMessage('تم تسجيل الدخول.')}}catch{setMessage('تعذر تسجيل الدخول أو التحقق من الصلاحية.')}finally{submitting.current=false;setBusy(false);setPassword('')}}
 if(restoring||account&&origin&&roles&&!activeRoles)return <View style={{flex:1,padding:24,alignItems:"center",justifyContent:"center",gap:14}}><ActivityIndicator accessibilityLabel="جارٍ التحقق من الجلسة" size="large" color={colors.teal}/><Text style={{color:colors.ink,textAlign:"center"}}>جاري التحقق من الجلسة...</Text><Text style={{color:colors.muted,textAlign:"center"}}>إذا تعذر الاتصال، ستظهر صفحة الدخول مجدداً.</Text></View>;
 if(account&&origin&&activeRoles)return <SessionBoundary key={account.id+':'+account.role} verified={verified}><ProDashboard origin={origin} roles={activeRoles} account={account} portal={portal} onLogout={async()=>{await stageSession(origin,activeRoles).signOut();setAccount(null);setIdentifier('');setPassword('');setMessage('')}}/></SessionBoundary>;
 return <ScrollView keyboardDismissMode={Platform.OS==='ios'?'interactive':'on-drag'} automaticallyAdjustKeyboardInsets={Platform.OS==='ios'} keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}><LinearGradient colors={[colors.pale,colors.bg]} style={s.hero}><View style={{alignSelf:'flex-end',backgroundColor:colors.white,padding:12,borderRadius:16}}><MedicalIcon name="doctors" color={colors.teal} size={28}/></View><Text style={s.title}>أهلاً بك في حاضر برو</Text><Text style={s.heroText}>مساحة عمل خاصة بمقدمي الرعاية الصحية.</Text></LinearGradient>
 <PatientPanel><SectionHeading title="تسجيل الدخول"/>{!origin&&<PatientLine>الخادم غير مهيأ.</PatientLine>}<TextInput accessibilityLabel="البريد الإلكتروني أو اسم المستخدم" placeholder="البريد الإلكتروني أو اسم المستخدم" placeholderTextColor="#718b93" value={identifier} onChangeText={setIdentifier} editable={!!origin&&!busy&&!account} autoCapitalize="none" autoCorrect={false} returnKeyType="next" submitBehavior="submit" onSubmitEditing={()=>passwordRef.current?.focus()} style={s.input}/><TextInput ref={passwordRef} accessibilityLabel="كلمة المرور" placeholder="كلمة المرور" placeholderTextColor="#718b93" value={password} onChangeText={setPassword} editable={!!origin&&!busy&&!account} secureTextEntry returnKeyType="done" onSubmitEditing={()=>void submit()} style={s.input}/>{!!message&&<PatientLine>{message}</PatientLine>}<PatientAction label={busy?'جاري التحقق...':'تسجيل الدخول'} disabled={!origin||!roles||busy} onPress={()=>void submit()}/></PatientPanel>
 {origin&&roles&&portal==='representative'&&<ProOnboarding origin={origin} disabled={busy||restoring}/>}
 {origin&&<LegalLinks origin={origin}/>}
 </ScrollView>
}
