import {ProDashboard} from './dashboard';
import {useCallback,useState} from 'react';
import {useSessionGuard} from '@hader/mobile-shared/session-guard';
import {View,Text,TextInput,Pressable,StyleSheet} from 'react-native';
import {stageSession} from '@hader/mobile-shared/session';
const roleMap={'doctor':['doctor','center_doctor'],'center':['medical_center'],'representative':['representative'],'home-provider':['home_service_provider'],'emergency':['emergency_doctor']} as const;
export function ProAuth({portal}:{portal:string}){
 const roles=Object.hasOwn(roleMap,portal)?roleMap[portal as keyof typeof roleMap]:undefined;
 const origin=__DEV__?process.env.EXPO_PUBLIC_HADER_STAGE_ORIGIN:undefined;
 const [identifier,setIdentifier]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[account,setAccount]=useState<{id:string;full_name:string;role:string}|null>(null),[message,setMessage]=useState('');
 const invalidate=useCallback(()=>{setAccount(null);setPassword('');setMessage('انتهت الجلسة أو تعذر التحقق منها. سجل الدخول مجدداً.')},[]);
 const verified=useSessionGuard(origin,account?.id,roles,invalidate);
 async function submit(){if(!origin||!roles||busy)return;setBusy(true);setMessage('');try{const api=stageSession(origin,roles);if(account){await api.signOut();setAccount(null)}else{const a=await api.login(identifier,password);setAccount(a);setMessage('تم التحقق من الجلسة التجريبية.')}}catch{setMessage('تعذر تسجيل الدخول أو التحقق من الصلاحية.')}finally{setBusy(false);setPassword('')}}
 if(account&&origin&&roles&&!verified)return <View style={{flex:1,padding:24}}><Text>جاري التحقق من الجلسة...</Text></View>;
 if(account&&origin&&roles&&verified)return <ProDashboard origin={origin} roles={roles} account={account} portal={portal} onLogout={async()=>{await stageSession(origin,roles).signOut();setAccount(null);setIdentifier('');setPassword('');setMessage('')}}/>;
 return <View style={s.card}><Text style={s.title}>تسجيل الدخول</Text><Text style={s.text}>{origin?'بيئة اختبار فقط — بيانات وهمية.':'الخادم التجريبي غير مهيأ.'}</Text><TextInput accessibilityLabel="البريد الإلكتروني أو اسم المستخدم" placeholder="البريد الإلكتروني أو اسم المستخدم" value={identifier} onChangeText={setIdentifier} editable={!!origin&&!busy&&!account} autoCapitalize="none" autoCorrect={false} style={s.input}/><TextInput accessibilityLabel="كلمة المرور" placeholder="كلمة المرور" value={password} onChangeText={setPassword} editable={!!origin&&!busy&&!account} secureTextEntry style={s.input}/><Text accessibilityLiveRegion="polite" style={s.text}>{message}</Text><Pressable accessibilityRole="button" disabled={!origin||!roles||busy} onPress={()=>void submit()} style={[s.button,(!origin||busy)&&{opacity:.5}]}><Text style={s.white}>{busy?'جاري التحقق...':account?'تسجيل الخروج':'تسجيل الدخول'}</Text></Pressable></View>
}
const s=StyleSheet.create({card:{margin:16,padding:20,borderRadius:20,backgroundColor:'white',gap:14},title:{fontSize:20,fontWeight:'800',textAlign:'right',color:'#103c50'},text:{textAlign:'right',color:'#426575'},input:{minHeight:48,padding:12,borderWidth:1,borderColor:'#a9d3de',borderRadius:12,textAlign:'right'},button:{padding:15,backgroundColor:'#075f7b',borderRadius:12},white:{color:'white',textAlign:'center',fontWeight:'700'}});
