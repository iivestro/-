import {cleanupMedicalCache} from '@hader/mobile-shared/medical-viewer';
import {backendOrigin,productionBuild} from "@hader/mobile-shared/backend-build";
import {useCallback,useState} from 'react';
import {useRestoreSession,useSessionGuard} from '@hader/mobile-shared/session-guard';
import {PatientDashboard} from './dashboard';
import {createPatientDemo,demoAccount,type PatientDemo} from './demo';
import {LinearGradient} from 'expo-linear-gradient';
import {colors,MedicalIcon} from './design';
import {stageSession} from '@hader/mobile-shared/session';
import {View, Text, TextInput, Pressable, StyleSheet, ScrollView} from 'react-native';
const provinces=['بغداد','نينوى','البصرة','النجف','كربلاء','بابل','القادسية','المثنى','ذي قار','ميسان','واسط','ديالى','صلاح الدين','كركوك','الأنبار','أربيل','السليمانية','دهوك','حلبجة'] as const;
type Mode='signup'|'login';
export function PatientAuthPreview(){
 const origin=backendOrigin;
 const [mode,setMode]=useState<Mode>('signup');
 const [demo,setDemo]=useState<PatientDemo|null>(null);
 const [province,setProvince]=useState('');
 const [expanded,setExpanded]=useState(false);
 const [name,setName]=useState(''),[phone,setPhone]=useState(''),[age,setAge]=useState(''),[password,setPassword]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[account,setAccount]=useState<{id:string;full_name:string}|null>(null);
 const invalidate=useCallback(()=>{setAccount(null);void cleanupMedicalCache().catch(()=>{});setPassword('');setMessage('انتهت الجلسة أو تعذر التحقق منها. سجل الدخول مجدداً.')},[]);
 const verified=useSessionGuard(origin,account?.id,['patient'],invalidate);
 const restoring=useRestoreSession(origin,["patient"],setAccount);
 async function submit(){if(!origin||busy||restoring)return;setBusy(true);setMessage('');try{const api=stageSession(origin,['patient']);if(account){await api.signOut();setAccount(null);void cleanupMedicalCache().catch(()=>{});return}if(!password||(mode==='signup'?!name.trim():!phone.trim()))throw new Error('Missing credentials');if(mode==='signup'){if(!/^07[0-9]{9}$/.test(phone.trim())||!province||!/^\d{1,3}$/.test(age)||Number(age)<1||Number(age)>120||password.length<8)throw new Error('Invalid form');await api.register({full_name:name.trim(),phone:phone.trim(),age:Number(age),governorate:province,password});setMode('login');setMessage('تم إنشاء حسابك. سجّل الدخول.')}else{const a=await api.login(phone,password);setAccount(a);setMessage('تم تسجيل الدخول.')}}catch{setMessage('تعذر إكمال الطلب. تحقق من البيانات واتصال الخادم.')}finally{setPassword('');setBusy(false)}}

 if(demo&&__DEV__&&!origin)return <PatientDashboard demo={demo} account={demoAccount} onLogout={async()=>{setDemo(null);setMode('login');setMessage('')}}/>;
 if(restoring||account&&origin&&!verified)return <View style={{flex:1,padding:24}}><Text>جاري التحقق من الجلسة...</Text></View>;
 if(account&&origin&&verified)return <PatientDashboard origin={origin} account={account} onLogout={async()=>{await stageSession(origin,['patient']).signOut();setAccount(null);void cleanupMedicalCache().catch(()=>{});setName('');setPhone('');setAge('');setProvince('');setMessage('');setMode('login')}}/>;
 return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.body}>
 <LinearGradient colors={['#0b737e','#073b4c']} style={s.hero}><View style={{alignSelf:'flex-end',backgroundColor:'#ffffff25',borderRadius:17,padding:12}}><MedicalIcon name="doctors" color="#d1f7ec" size={30}/></View><Text style={s.heroTitle}>أهلاً بك في حاضر</Text><Text style={s.heroText}>رعايتك الطبية تبدأ من هنا</Text><Text style={s.heroText}>اكتشف الأطباء والمراكز الطبية واحجز موعدك بسهولة.</Text></LinearGradient>
 <View style={s.card}><Text style={s.heading}>بوابة المراجع</Text>
 <View style={s.tabs}>{(['signup','login'] as const).map(tab=><Pressable key={tab} accessibilityRole="tab" accessibilityState={{selected:mode===tab}} style={[s.tab,mode===tab&&s.selected]} disabled={busy||!!account} onPress={()=>{setMode(tab);setExpanded(false);setProvince('');setPassword('');setMessage('')}}><Text style={mode===tab?s.white:s.label}>{tab==='signup'?'إنشاء حساب':'تسجيل الدخول'}</Text></Pressable>)}</View>
 <Text style={s.heading}>{mode==='signup'?'إنشاء حساب مراجع جديد':'تسجيل الدخول'}</Text>
 {(!productionBuild||!origin)&&<Text style={s.notice}>{origin?'بيئة اختبار فقط. استخدم بيانات وهمية.':'الخادم غير مهيأ.'}</Text>}{__DEV__&&!origin&&<View style={{backgroundColor:'#e4f3f2',padding:14,borderRadius:16,gap:10}}><Text style={s.label}>معاينة التطبيق دون استضافة</Text><Text style={s.notice}>جميع البيانات محلية ووهمية. لا يتم إنشاء حساب حقيقي أو إرسال حجوزات أو معلومات طبية.</Text>{mode==='signup'&&<Pressable accessibilityRole="button" style={[s.disabled,s.selected]} onPress={()=>{setName('مراجع تجريبي');setPhone('07700000000');setAge('25');setProvince('النجف');setMode('login');setMessage('تمت محاكاة إنشاء حساب وهمي فقط. اضغط دخول تجريبي.')}}><Text style={s.white}>تجربة إنشاء حساب وهمي</Text></Pressable>}<Pressable accessibilityRole="button" style={[s.disabled,s.selected]} onPress={()=>{setPassword('');setDemo(createPatientDemo())}}><Text style={s.white}>دخول تجريبي واستعراض جميع الخدمات</Text></Pressable></View>}
 {mode==='signup'&&<Field enabled={!!origin&&!busy&&!account} value={name} onChange={setName} label="الاسم الكامل" placeholder="الاسم الكامل"/>}
 <Field enabled={!!origin&&!busy&&!account} value={phone} onChange={setPhone} label="رقم الهاتف" placeholder="07xxxxxxxxx" phoneKeyboard/>
 {mode==='signup'&&<><Field enabled={!!origin&&!busy&&!account} value={age} onChange={setAge} label="العمر" placeholder="العمر"/><Text style={s.label}>المحافظة</Text><Pressable accessibilityRole="button" accessibilityState={{expanded}} style={s.input} onPress={()=>setExpanded(v=>!v)}><Text style={s.label}>{province||'اختر المحافظة'}</Text></Pressable>{expanded&&<View style={s.provinces}>{provinces.map(p=><Pressable key={p} accessibilityRole="button" style={s.province} onPress={()=>{setProvince(p);setExpanded(false)}}><Text style={s.label}>{p}</Text></Pressable>)}</View>}</>}
 <Field enabled={!!origin&&!busy&&!account} value={password} onChange={setPassword} label="كلمة المرور" placeholder={mode==='signup'?'8 أحرف على الأقل':'كلمة المرور'} secret/>
 {mode==='signup'&&<Text style={s.notice}>يُستخدم رقم الهاتف وكلمة المرور لتسجيل الدخول إلى حسابك.</Text>}
 <Text accessibilityLiveRegion="polite" style={s.notice}>{message}</Text><Pressable disabled={!origin||busy} onPress={()=>void submit()} accessibilityRole="button" accessibilityState={{disabled:!origin||busy}} style={[s.disabled,origin&&!busy&&s.selected]}><Text style={s.white}>{busy?'جاري التحقق...':account?'تسجيل الخروج':mode==='signup'?'إنشاء الحساب':'تسجيل الدخول'}</Text></Pressable>
 </View></ScrollView>
}
function Field({label,placeholder,secret=false,phoneKeyboard=false,enabled,value,onChange}:{label:string;placeholder:string;secret?:boolean;phoneKeyboard?:boolean;enabled:boolean;value:string;onChange:(v:string)=>void}){return <View style={{gap:6}}><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label} editable={enabled} value={value} onChangeText={onChange} autoCapitalize="none" autoCorrect={false} keyboardType={phoneKeyboard?'phone-pad':'default'} placeholder={placeholder} placeholderTextColor="#62828d" secureTextEntry={secret} style={s.input}/></View>}
const s=StyleSheet.create({body:{padding:18,gap:16,width:'100%',maxWidth:640,alignSelf:'center',paddingBottom:30},hero:{backgroundColor:'#075f7b',borderRadius:28,padding:24,gap:8},heroTitle:{color:'white',fontSize:26,fontWeight:'900',textAlign:'right'},heroText:{color:'white',textAlign:'right',lineHeight:24},card:{padding:20,borderRadius:26,borderWidth:1,borderColor:colors.border,backgroundColor:'white',gap:14},heading:{color:'#103c50',fontWeight:'800',fontSize:20,textAlign:'right'},tabs:{flexDirection:'row-reverse',gap:8},tab:{flex:1,minHeight:48,borderRadius:12,backgroundColor:'#edf6f5',alignItems:'center',justifyContent:'center'},selected:{backgroundColor:colors.teal},white:{color:'white',fontWeight:'700',textAlign:'center'},label:{color:'#103c50',fontWeight:'600',textAlign:'right'},notice:{color:'#426575',textAlign:'right',lineHeight:21},input:{minHeight:54,borderWidth:1,borderColor:colors.border,borderRadius:15,padding:14,backgroundColor:'#f7fafb',color:'#103c50',textAlign:'right'},provinces:{gap:4},province:{padding:12,backgroundColor:'#e6f9fc',borderRadius:8},disabled:{backgroundColor:'#648b99',padding:16,borderRadius:12,opacity:.8}});
