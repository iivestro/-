import {RegistrationConsent} from '@hader/mobile-shared/privacy-controls';
import {LegalLinks} from '@hader/mobile-shared/legal-links';
import {styles as s} from './styles/auth-preview.styles';
import {backendOrigin} from "@hader/mobile-shared/backend-build";
import {useCallback,useRef,useState,type ComponentRef,type Ref} from 'react';
import {useRestoreSession,useSessionGuard,SessionBoundary} from '@hader/mobile-shared/session-guard';
import {PatientDashboard} from './dashboard';
import {LinearGradient} from 'expo-linear-gradient';
import {colors,MedicalIcon} from './design';
import {stageSession} from '@hader/mobile-shared/session';
import {View, Text, TextInput, Pressable, ScrollView, ActivityIndicator, Keyboard, InputAccessoryView, Platform} from 'react-native';
const provinces=['بغداد','نينوى','البصرة','النجف','كربلاء','بابل','القادسية','المثنى','ذي قار','ميسان','واسط','ديالى','صلاح الدين','كركوك','الأنبار','أربيل','السليمانية','دهوك','حلبجة'] as const;
type Mode='signup'|'login';
const normalizeDigits=(value:string)=>value.replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)-(d.charCodeAt(0)<1776?1632:1776)));
export function PatientAuthPreview({initialMode='signup'}:{initialMode?:Mode}){
 const origin=backendOrigin;
 const phoneRef=useRef<ComponentRef<typeof TextInput>>(null),ageRef=useRef<ComponentRef<typeof TextInput>>(null),passwordRef=useRef<ComponentRef<typeof TextInput>>(null);
 const [mode,setMode]=useState<Mode>(initialMode);
 const [province,setProvince]=useState('');
 const [policyVersion,setPolicyVersion]=useState<string|null>(null);
 const [expanded,setExpanded]=useState(false);
 const [name,setName]=useState(''),[phone,setPhone]=useState(''),[age,setAge]=useState(''),[password,setPassword]=useState(''),[confirmation,setConfirmation]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[account,setAccount]=useState<{id:string;full_name:string}|null>(null);
 const invalidate=useCallback(()=>{setAccount(null);setPassword('');setMessage('انتهت الجلسة أو تعذر التحقق منها. سجل الدخول مجدداً.')},[]);
 const verified=useSessionGuard(origin,account?.id,['patient'],invalidate);
 const restoring=useRestoreSession(origin,["patient"],setAccount,invalidate);
 const submitting=useRef(false);
 async function submit(){Keyboard.dismiss();if(submitting.current||!origin||busy||restoring)return;submitting.current=true;setBusy(true);setMessage('');try{const api=stageSession(origin,['patient']);if(account){await api.signOut();setAccount(null);return}if(!password||(mode==='signup'?!name.trim():!phone.trim())){setMessage('تعذر إكمال الطلب. أكمل الحقول المطلوبة.');return}if(mode==='signup'){if(!policyVersion){setMessage('تعذر إكمال الطلب. تأكد من قراءة سياسة الخصوصية وشروط الاستخدام.');return}if(!/^07[0-9]{9}$/.test(phone.trim())||!province||!/^\d{1,3}$/.test(age)||Number(age)<1||Number(age)>120){setMessage('تعذر إكمال الطلب. تحقق من رقم الهاتف والعمر والمحافظة.');return}if(password!==confirmation){setMessage('تعذر إكمال الطلب. الرمزان غير متطابقين.');return}await api.register({full_name:name.trim(),phone:phone.trim(),age:Number(age),governorate:province,password,accept_policies:true,policy_version:policyVersion});setMode('login');setMessage('تم إنشاء حسابك. سجّل الدخول.')}else{const a=await api.login(phone,password);setAccount(a);setMessage('تم تسجيل الدخول.')}}catch(error){const status=error instanceof Error&&'status' in error?error.status:undefined;setMessage(status===400?'تعذر إكمال الطلب. راجع بيانات التسجيل والعمر والرمز. إذا كان لديك حساب فسجّل الدخول.':status===429?'محاولات كثيرة، حاول لاحقاً.':status===403?'تعذر التحقق من الجلسة. أعد فتح التطبيق وحاول مجدداً.':'تعذر إكمال الطلب. تحقق من البيانات واتصال الخادم.')}finally{submitting.current=false;setPassword('');setConfirmation('');setBusy(false)}}

 if(restoring)return <View style={{flex:1,padding:24,alignItems:"center",justifyContent:"center",gap:14}}><ActivityIndicator accessibilityLabel="جارٍ التحقق من الجلسة" size="large" color={colors.teal}/><Text style={{color:colors.ink,textAlign:"center"}}>جاري التحقق من الجلسة...</Text><Text style={{color:colors.muted,textAlign:"center"}}>إذا تعذر الاتصال، ستظهر صفحة الدخول مجدداً.</Text></View>;
 if(account&&origin)return <SessionBoundary key={account.id} verified={verified}><PatientDashboard origin={origin} account={account} onLogout={async()=>{await stageSession(origin,['patient']).signOut();setAccount(null);setName('');setPhone('');setAge('');setProvince('');setMessage('');setMode('login')}}/></SessionBoundary>;
 return <ScrollView keyboardDismissMode={Platform.OS==='ios'?'interactive':'on-drag'} automaticallyAdjustKeyboardInsets={Platform.OS==='ios'} keyboardShouldPersistTaps="handled" contentContainerStyle={s.body}>
 <LinearGradient colors={[colors.pale,colors.bg]} style={s.hero}><View style={{alignSelf:'flex-end',backgroundColor:colors.white,borderRadius:17,padding:12}}><MedicalIcon name="doctors" color={colors.teal} size={30}/></View><Text style={s.heroTitle}>أهلاً بك في حاضر</Text><Text style={s.heroText}>رعايتك الطبية تبدأ من هنا</Text><Text style={s.heroText}>اكتشف الأطباء والمراكز الطبية واحجز موعدك بسهولة.</Text></LinearGradient>
 <View style={s.card}>
 <Text style={s.heading}>{mode==='signup'?'إنشاء حساب مراجع جديد':'تسجيل الدخول'}</Text>
 {!origin&&<Text style={s.notice}>الخادم غير مهيأ.</Text>}
 {mode==='signup'&&origin&&<View style={{borderWidth:1,borderColor:colors.teal,borderRadius:12,padding:12,gap:8}}><RegistrationConsent origin={origin} onAccept={setPolicyVersion} disabled={busy}/><Text style={s.notice}>تأكد من قراءة سياسة الخصوصية وشروط الاستخدام.</Text></View>}
 {mode==='signup'&&<Field enabled={!!origin&&!busy&&!account} value={name} onChange={setName} label="الاسم الكامل" placeholder="الاسم الكامل" onNext={()=>phoneRef.current?.focus()}/>}
 <Field enabled={!!origin&&!busy&&!account} value={phone} onChange={v=>setPhone(normalizeDigits(v).replace(/[^0-9]/g,'').slice(0,11))} label="رقم الهاتف" placeholder="07xxxxxxxxx" phoneKeyboard inputRef={phoneRef} onNext={()=>mode==='signup'?ageRef.current?.focus():passwordRef.current?.focus()}/>
 {mode==='signup'&&<><Field enabled={!!origin&&!busy&&!account} value={age} onChange={v=>setAge(normalizeDigits(v).replace(/[^0-9]/g,'').slice(0,3))} label="العمر" placeholder="العمر" numeric inputRef={ageRef}/><Text style={s.label}>المحافظة</Text><Pressable accessibilityRole="button" accessibilityState={{expanded}} style={s.input} onPress={()=>{Keyboard.dismiss();setExpanded(v=>!v)}}><Text style={s.label}>{province||'اختر المحافظة'}</Text></Pressable>{expanded&&<View style={s.provinces}>{provinces.map(p=><Pressable key={p} accessibilityRole="button" style={s.province} onPress={()=>{setProvince(p);setExpanded(false)}}><Text style={s.label}>{p}</Text></Pressable>)}</View>}</>}
 <Field enabled={!!origin&&!busy&&!account} value={password} onChange={setPassword} label="كلمة المرور" placeholder="كلمة المرور" secret inputRef={passwordRef} onDone={mode==='login'?()=>void submit():undefined}/>
 {mode==='signup'&&<Field enabled={!!origin&&!busy&&!account} value={confirmation} onChange={setConfirmation} label="تأكيد الرمز" placeholder="أعد إدخال الرمز" secret onDone={()=>void submit()}/>}
 <Text accessibilityLiveRegion="polite" style={s.notice}>{message}</Text><Pressable disabled={!origin||busy} onPress={()=>void submit()} accessibilityRole="button" accessibilityState={{disabled:!origin||busy}} style={[s.disabled,origin&&!busy&&s.selected]}><Text style={s.white}>{busy?'جاري التحقق...':account?'تسجيل الخروج':mode==='signup'?'إنشاء الحساب':'تسجيل الدخول'}</Text></Pressable>
 </View>{origin&&<LegalLinks origin={origin}/>}{Platform.OS==='ios'&&<InputAccessoryView nativeID="patient-numeric-done"><View style={{backgroundColor:'#f3f8f8',padding:10,flexDirection:'row-reverse'}}><Pressable accessibilityRole="button" onPress={()=>Keyboard.dismiss()}><Text style={s.label}>تم</Text></Pressable></View></InputAccessoryView>}</ScrollView>
}
function Field({label,placeholder,secret=false,phoneKeyboard=false,numeric=false,enabled,value,onChange,inputRef,onNext,onDone}:{label:string;placeholder:string;secret?:boolean;phoneKeyboard?:boolean;numeric?:boolean;enabled:boolean;value:string;onChange:(v:string)=>void;inputRef?:Ref<ComponentRef<typeof TextInput>>;onNext?:()=>void;onDone?:()=>void}){return <View style={{gap:6}}><Text style={s.label}>{label}</Text><TextInput ref={inputRef} accessibilityLabel={label} editable={enabled} value={value} onChangeText={onChange} autoCapitalize="none" autoCorrect={false} keyboardType={phoneKeyboard?'phone-pad':numeric?'number-pad':'default'} inputAccessoryViewID={Platform.OS==='ios'&&(phoneKeyboard||numeric)?'patient-numeric-done':undefined} returnKeyType={onNext?'next':'done'} submitBehavior={onNext?'submit':'blurAndSubmit'} onSubmitEditing={onNext??onDone??Keyboard.dismiss} placeholder={placeholder} placeholderTextColor="#62828d" secureTextEntry={secret} style={s.input}/></View>}
