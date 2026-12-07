import {useRef,useState} from 'react';
import {StyleSheet,TextInput,View,Keyboard,Platform,InputAccessoryView,Pressable,Text} from 'react-native';
import {colors,PatientAction,PatientPanel,PatientLine,SectionHeading} from '@hader/mobile-shared/design';
import {stageSession,type Role,type RepresentativeSignup} from '@hader/mobile-shared/session';
type Fields={name:string;phone:string;governorate:string;employer:string;email:string;password:string;confirmation:string};
const empty=():Fields=>({name:'',phone:'',governorate:'',employer:'',email:'',password:'',confirmation:''});
type Props={origin:string;roles:readonly Role[];disabled:boolean};
export function ProOnboarding({origin,roles,disabled}:Props){
 const [expanded,setExpanded]=useState(false),[fields,setFields]=useState<Fields>(empty);
 const [kind,setKind]=useState<RepresentativeSignup['employer_type']>('company');
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const pending=useRef(false),locked=disabled||busy;
 function field(key:keyof Fields,label:string,secret=false){
  return <TextInput key={key} accessibilityLabel={label} placeholder={label} placeholderTextColor="#718b93" value={fields[key]}
   onChangeText={value=>setFields(previous=>({...previous,[key]:key==='phone'?value.replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)-(d.charCodeAt(0)>=1776?1776:1632))).replace(/[^0-9]/g,'').slice(0,11):value}))}
   autoCapitalize="none" autoCorrect={false} secureTextEntry={secret}
   keyboardType={key==='phone'?'phone-pad':key==='email'?'email-address':'default'} returnKeyType="done" onSubmitEditing={Keyboard.dismiss}
   inputAccessoryViewID={Platform.OS==='ios'&&key==='phone'?'pro-numeric-done':undefined}
   maxLength={secret?128:key==='employer'?180:key==='governorate'?80:150} editable={!locked} style={s.input}/>;
 }
 async function submit(){
  Keyboard.dismiss();
  if(locked||pending.current)return;
  const name=fields.name.trim(),phone=fields.phone.trim(),email=fields.email.trim(),governorate=fields.governorate.trim(),employer=fields.employer.trim();
  if(name.split(/\s+/).length<3){setMessage('أدخل الاسم الثلاثي.');return}
  if(!/^07[0-9]{9}$/.test(phone)){setMessage('أدخل رقم هاتف عراقي من 11 رقماً يبدأ بـ 07.');return}
  if(!governorate||employer.length<2||!/^\S+@\S+\.\S+$/.test(email)){setMessage('تحقق من المحافظة واسم الجهة والبريد الإلكتروني.');return}
  if(fields.password.length<8||fields.password!==fields.confirmation){setMessage('أدخل كلمة مرور قوية من 8 أحرف على الأقل وتأكد من تطابقها.');return}
  pending.current=true;setBusy(true);setMessage('');
  try{
   await stageSession(origin,roles).registerRepresentative({full_name:name,phone,governorate,employer_type:kind,employer_name:employer,email,password:fields.password});
   setFields(empty());setExpanded(false);setMessage('تم إرسال طلب الحساب. انتظر موافقة الإدارة ثم سجّل الدخول بالبريد وكلمة المرور.');
  }catch(error){
   if(error instanceof Error&&error.message==='Sign out first')setMessage('توجد جلسة سابقة. سجّل الخروج منها ثم أعد المحاولة.');
   else if(error instanceof Error&&'status' in error&&error.status===400)setMessage('تحقق من البيانات وكلمة المرور أو استخدم بيانات حسابك السابق.');
   else if(error instanceof Error&&'status' in error&&error.status===429)setMessage('محاولات كثيرة. حاول بعد دقيقة.');
   else setMessage('تعذر إرسال الطلب. تحقق من اتصال الخادم وحاول مجدداً.');
  }finally{pending.current=false;setBusy(false)}
 }
 async function clearSession(){if(locked||pending.current)return;pending.current=true;setBusy(true);try{await stageSession(origin,roles).signOut();setMessage('تم إنهاء الجلسة السابقة. يمكنك إرسال الطلب الآن.')}catch{setMessage('تعذر إنهاء الجلسة. تحقق من الاتصال.')}finally{pending.current=false;setBusy(false)}}
 return <PatientPanel><SectionHeading title="إنشاء حساب مندوب"/>
  {!expanded&&<PatientAction label="إنشاء حساب جديد" secondary disabled={locked} onPress={()=>{setExpanded(true);setMessage('')}}/>}
  {expanded&&<View style={s.form}>
   <PatientLine>أرسل بياناتك وانتظر اعتماد الإدارة. البريد الإلكتروني يُستخدم لتسجيل الدخول فقط.</PatientLine>
   {field('name','الاسم الثلاثي')}{field('phone','رقم الهاتف')}{field('governorate','المحافظة')}
   <PatientLine>نوع الجهة: {kind==='company'?'شركة':'مكتب علمي'}</PatientLine>
   <PatientAction label="شركة" secondary disabled={locked} onPress={()=>setKind('company')}/>
   <PatientAction label="مكتب علمي" secondary disabled={locked} onPress={()=>setKind('scientific_office')}/>
   {field('employer','اسم الجهة')}{field('email','البريد الإلكتروني')}{field('password','كلمة المرور',true)}{field('confirmation','تأكيد كلمة المرور',true)}
   <PatientAction label={busy?'جاري إرسال الطلب...':'إنشاء الحساب'} disabled={locked} onPress={()=>void submit()}/>
   <PatientAction label="إنهاء جلسة سابقة" secondary disabled={locked} onPress={()=>void clearSession()}/>
   <PatientAction label="إلغاء" secondary disabled={locked} onPress={()=>{setExpanded(false);setFields(empty());setMessage('')}}/>
  </View>}
  {Platform.OS==='ios'&&<InputAccessoryView nativeID="pro-numeric-done"><View style={{backgroundColor:'#f3f8f8',padding:10,flexDirection:'row-reverse'}}><Pressable onPress={Keyboard.dismiss} accessibilityRole="button"><Text style={{color:colors.ink,fontWeight:'700'}}>تم</Text></Pressable></View></InputAccessoryView>}
  {!!message&&<PatientLine>{message}</PatientLine>}
 </PatientPanel>;
}
const s=StyleSheet.create({form:{gap:10},input:{minHeight:54,padding:14,borderWidth:1,borderColor:colors.border,borderRadius:15,backgroundColor:'#f6fafb',textAlign:'right',color:colors.ink}});
