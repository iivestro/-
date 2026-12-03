import {useCallback,useState} from 'react';
import {useSessionGuard} from '@hader/mobile-shared/session-guard';
import {PatientDashboard} from './dashboard';
import {LinearGradient} from 'expo-linear-gradient';
import {colors,MedicalIcon} from './design';
import {stageSession} from '@hader/mobile-shared/session';
import {View, Text, TextInput, Pressable, StyleSheet, ScrollView} from 'react-native';
const provinces=['بغداد','نينوى','البصرة','النجف','كربلاء','بابل','القادسية','المثنى','ذي قار','ميسان','واسط','ديالى','صلاح الدين','كركوك','الأنبار','أربيل','السليمانية','دهوك','حلبجة'] as const;
type Mode='signup'|'login';
export function PatientAuthPreview(){
 const [mode,setMode]=useState<Mode>('signup');
 const [province,setProvince]=useState('');
 const [expanded,setExpanded]=useState(false);
 const origin=__DEV__?process.env.EXPO_PUBLIC_HADER_STAGE_ORIGIN:undefined;
 const [name,setName]=useState(''),[phone,setPhone]=useState(''),[age,setAge]=useState(''),[password,setPassword]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[account,setAccount]=useState<{id:string;full_name:string}|null>(null);
 const invalidate=useCallback(()=>{setAccount(null);setPassword('');setMessage('انتهت الجلسة أو تعذر التحقق منها. سجل الدخول مجدداً.')},[]);
 const verified=useSessionGuard(origin,account?.id,['patient'],invalidate);
 async function submit(){if(!origin||busy)return;setBusy(true);setMessage('');try{const api=stageSession(origin,['patient']);if(account){await api.signOut();setAccount(null);return}if(!name.trim()||!password)throw new Error('Missing credentials');if(mode==='signup'){if(!/^07[0-9]{9}$/.test(phone)||!province||!/^\d{1,3}$/.test(age)||Number(age)<1||Number(age)>120||password.length<8)throw new Error('Invalid form');await api.register({full_name:name.trim(),phone,age:Number(age),governorate:province,password});setMode('login');setMessage('تم إنشاء حساب تجريبي، سجل الدخول.')}else{const a=await api.login(name,password);setAccount(a);setMessage('تم التحقق من الجلسة التجريبية.')}}catch{setMessage('تعذر إكمال الطلب. تحقق من البيانات واتصال الخادم التجريبي.')}finally{setPassword('');setBusy(false)}}

 if(account&&origin&&!verified)return <View style={{flex:1,padding:24}}><Text>جاري التحقق من الجلسة...</Text></View>;
 if(account&&origin&&verified)return <PatientDashboard origin={origin} account={account} onLogout={async()=>{await stageSession(origin,['patient']).signOut();setAccount(null);setName('');setPhone('');setAge('');setProvince('');setMessage('');setMode('login')}}/>;
 return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.body}>
 <LinearGradient colors={['#0b737e','#073b4c']} style={s.hero}><View style={{alignSelf:'flex-end',backgroundColor:'#ffffff25',borderRadius:17,padding:12}}><MedicalIcon name="doctors" color="#d1f7ec" size={30}/></View><Text style={s.heroTitle}>أهلاً بك في حاضر</Text><Text style={s.heroText}>رعايتك الطبية تبدأ من هنا</Text><Text style={s.heroText}>اكتشف الأطباء والمراكز الطبية واحجز موعدك بسهولة.</Text></LinearGradient>
 <View style={s.card}><Text style={s.heading}>بوابة المراجع</Text>
 <View style={s.tabs}>{(['signup','login'] as const).map(tab=><Pressable key={tab} accessibilityRole="tab" accessibilityState={{selected:mode===tab}} style={[s.tab,mode===tab&&s.selected]} disabled={busy||!!account} onPress={()=>{setMode(tab);setExpanded(false);setProvince('');setPassword('');setMessage('')}}><Text style={mode===tab?s.white:s.label}>{tab==='signup'?'إنشاء حساب':'تسجيل الدخول'}</Text></Pressable>)}</View>
 <Text style={s.heading}>{mode==='signup'?'إنشاء حساب مراجع جديد':'تسجيل الدخول'}</Text>
 <Text style={s.notice}>{origin?'بيئة اختبار فقط — استخدم بيانات وهمية.':'لم يتم إعداد خادم تجريبي؛ لا ترسل بيانات حقيقية.'}</Text>
 <Field enabled={!!origin&&!busy&&!account} value={name} onChange={setName} label="الاسم الكامل" placeholder={mode==='signup'?'الاسم الكامل':'الاسم الذي سجلت به'}/>
 {mode==='signup'&&<><Field enabled={!!origin&&!busy&&!account} value={phone} onChange={setPhone} label="رقم الهاتف" placeholder="07xxxxxxxxx"/><Field enabled={!!origin&&!busy&&!account} value={age} onChange={setAge} label="العمر" placeholder="العمر"/><Text style={s.label}>المحافظة</Text><Pressable accessibilityRole="button" accessibilityState={{expanded}} style={s.input} onPress={()=>setExpanded(v=>!v)}><Text style={s.label}>{province||'اختر المحافظة'}</Text></Pressable>{expanded&&<View style={s.provinces}>{provinces.map(p=><Pressable key={p} accessibilityRole="button" style={s.province} onPress={()=>{setProvince(p);setExpanded(false)}}><Text style={s.label}>{p}</Text></Pressable>)}</View>}</>}
 <Field enabled={!!origin&&!busy&&!account} value={password} onChange={setPassword} label="كلمة المرور" placeholder={mode==='signup'?'8 أحرف على الأقل':'كلمة المرور'} secret/>
 {mode==='signup'&&<Text style={s.notice}>أدخل رقم هاتف عراقي للتواصل. تسجيل الدخول يبقى بالاسم وكلمة المرور.</Text>}
 <Text accessibilityLiveRegion="polite" style={s.notice}>{message}</Text><Pressable disabled={!origin||busy} onPress={()=>void submit()} accessibilityRole="button" accessibilityState={{disabled:!origin||busy}} style={[s.disabled,origin&&!busy&&s.selected]}><Text style={s.white}>{busy?'جاري التحقق...':account?'تسجيل الخروج':mode==='signup'?'إنشاء الحساب':'تسجيل الدخول'}</Text></Pressable>
 </View></ScrollView>
}
function Field({label,placeholder,secret=false,enabled,value,onChange}:{label:string;placeholder:string;secret?:boolean;enabled:boolean;value:string;onChange:(v:string)=>void}){return <View style={{gap:6}}><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label} editable={enabled} value={value} onChangeText={onChange} autoCapitalize="none" autoCorrect={false} placeholder={placeholder} placeholderTextColor="#62828d" secureTextEntry={secret} style={s.input}/></View>}
const s=StyleSheet.create({body:{padding:18,gap:16,width:'100%',maxWidth:640,alignSelf:'center',paddingBottom:30},hero:{backgroundColor:'#075f7b',borderRadius:28,padding:24,gap:8},heroTitle:{color:'white',fontSize:26,fontWeight:'900',textAlign:'right'},heroText:{color:'white',textAlign:'right',lineHeight:24},card:{padding:20,borderRadius:26,borderWidth:1,borderColor:colors.border,backgroundColor:'white',gap:14},heading:{color:'#103c50',fontWeight:'800',fontSize:20,textAlign:'right'},tabs:{flexDirection:'row-reverse',gap:8},tab:{flex:1,minHeight:48,borderRadius:12,backgroundColor:'#edf6f5',alignItems:'center',justifyContent:'center'},selected:{backgroundColor:colors.teal},white:{color:'white',fontWeight:'700',textAlign:'center'},label:{color:'#103c50',fontWeight:'600',textAlign:'right'},notice:{color:'#426575',textAlign:'right',lineHeight:21},input:{minHeight:54,borderWidth:1,borderColor:colors.border,borderRadius:15,padding:14,backgroundColor:'#f7fafb',color:'#103c50',textAlign:'right'},provinces:{gap:4},province:{padding:12,backgroundColor:'#e6f9fc',borderRadius:8},disabled:{backgroundColor:'#648b99',padding:16,borderRadius:12,opacity:.8}});
