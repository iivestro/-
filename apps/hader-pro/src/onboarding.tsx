import {useRef,useState} from 'react';
import {StyleSheet,TextInput,View,Keyboard,Platform,InputAccessoryView,Pressable,Text} from 'react-native';
import {colors,PatientAction,PatientPanel,PatientLine,SectionHeading} from '@hader/mobile-shared/design';
import {stageSession,type Role,type RepresentativeSignup} from '@hader/mobile-shared/session';

type Mode='activate'|'register'|'verify';
type Fields={name:string;phone:string;governorate:string;employer:string;email:string;account:string;token:string;password:string;confirmation:string};
const empty=():Fields=>({name:'',phone:'',governorate:'',employer:'',email:'',account:'',token:'',password:'',confirmation:''});
type Props={origin:string;roles:readonly Role[];representative:boolean;disabled:boolean};
export function ProOnboarding({origin,roles,representative,disabled}:Props){
 const [mode,setMode]=useState<Mode|null>(null),[fields,setFields]=useState<Fields>(empty);
 const [kind,setKind]=useState<RepresentativeSignup['employer_type']>('company');
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const pending=useRef(false);
 const locked=disabled||busy;
 function select(next:Mode|null){
  Keyboard.dismiss();
  if(locked||pending.current)return;
  setFields(empty());setKind('company');setMessage('');setMode(next);
 }
 function field(key:keyof Fields,label:string,secret=false){
  return <TextInput key={key} accessibilityLabel={label} placeholder={label} placeholderTextColor="#718b93" value={fields[key]}
   onChangeText={value=>setFields(previous=>({...previous,[key]:key==='phone'?value.replace(/[^0-9]/g,'').slice(0,11):value}))}
   autoCapitalize="none" autoCorrect={false} secureTextEntry={secret}
   keyboardType={key==='phone'?'phone-pad':key==='email'?'email-address':'default'} returnKeyType="done" onSubmitEditing={Keyboard.dismiss} inputAccessoryViewID={Platform.OS==='ios'&&key==='phone'?'pro-numeric-done':undefined}
   maxLength={key==='account'?36:key==='password'||key==='confirmation'||key==='token'?128:key==='employer'?180:150}
   editable={!locked} style={s.input}/>;
 }
 async function submit(){
  Keyboard.dismiss();
  if(!mode||locked||pending.current)return;
  if(!fields.password||fields.password.length>128||(mode!=='verify'&&fields.password!==fields.confirmation)){
   setMessage('أدخل كلمة المرور وتأكد من تطابقها.');return;
  }
  const account=fields.account.trim(),token=fields.token.trim(),email=fields.email.trim();
  if(mode!=='register'&&(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(account)||!token)){
   setMessage('أدخل معرّف الحساب ورمز التحقق من رسالة البريد.');return;
  }
  if(mode==='register'&&(!fields.name.trim()||!fields.phone.trim()||!fields.governorate.trim()||!fields.employer.trim()||!email)||mode==='verify'&&!email){
   setMessage('أكمل الحقول المطلوبة.');return;
  }
  pending.current=true;setBusy(true);setMessage('');
  try{
   const api=stageSession(origin,roles);
   if(mode==='activate'){
    await api.activateInvitation({account_id:account,token,password:fields.password});
    setMessage('تم تفعيل الحساب. سجّل الدخول باستخدام حسابك المفعّل.');
   }else if(mode==='register'){
    await api.registerRepresentative({full_name:fields.name.trim(),phone:fields.phone.trim(),governorate:fields.governorate.trim(),employer_type:kind,employer_name:fields.employer.trim(),email,password:fields.password});
    setMessage('إذا كانت البيانات صالحة ستصلك رسالة التحقق. افتح تأكيد البريد وأدخل بيانات الرسالة.');
    setMode('verify');
   }else{
    await api.verifyRepresentative({account_id:account,token,email,password:fields.password});
    setMessage('تم تأكيد البريد. انتظر موافقة الإدارة قبل تسجيل الدخول.');
    setMode(null);
   }
   setFields({...empty(),email:mode==='register'?email:''});
   if(mode==='activate')setMode(null);
  }catch{
   setFields(previous=>({...previous,password:'',confirmation:'',token:''}));
   setMessage('تعذر إكمال الطلب. تحقق من البيانات أو حاول لاحقاً.');
  }finally{pending.current=false;setBusy(false)}
 }
 return <PatientPanel><SectionHeading title="إعداد الحساب"/>
  <PatientAction label="تفعيل دعوة الإدارة" secondary disabled={locked} onPress={()=>select('activate')}/>
  {representative&&<><PatientAction label="إنشاء حساب مندوب" secondary disabled={locked} onPress={()=>select('register')}/><PatientAction label="تأكيد البريد الإلكتروني" secondary disabled={locked} onPress={()=>select('verify')}/></>}
  {mode&&<View style={s.form}>
   <SectionHeading title={mode==='activate'?'تفعيل الحساب':mode==='register'?'طلب حساب مندوب':'تأكيد البريد'}/>
   <PatientLine>{mode==='register'?'بعد تسجيل الحساب، تحقق من بريدك وانتظر موافقة الإدارة.':'انسخ معرّف الحساب ورمز التحقق من الرسالة المرسلة إليك.'}</PatientLine>
   {mode==='register'?<>{field('name','الاسم الثلاثي')}{field('phone','رقم الهاتف')}{field('governorate','المحافظة')}
    <PatientLine>نوع الجهة: {kind==='company'?'شركة':'مكتب علمي'}</PatientLine>
    <PatientAction label="شركة" secondary disabled={locked} onPress={()=>setKind('company')}/>
    <PatientAction label="مكتب علمي" secondary disabled={locked} onPress={()=>setKind('scientific_office')}/>
    {field('employer','اسم الجهة')}</>:<>{field('account','معرّف الحساب')}{field('token','رمز التحقق أو الدعوة',true)}</>}
   {mode!=='activate'&&field('email','البريد الإلكتروني')}
   {field('password','كلمة المرور',true)}{mode!=='verify'&&field('confirmation','تأكيد كلمة المرور',true)}
   <PatientAction label={busy?'جاري التحقق...':'إرسال'} disabled={locked} onPress={()=>void submit()}/>
   <PatientAction label="إلغاء" secondary disabled={locked} onPress={()=>select(null)}/>
  </View>}
  {Platform.OS==='ios'&&<InputAccessoryView nativeID="pro-numeric-done"><View style={{backgroundColor:'#f3f8f8',padding:10,flexDirection:'row-reverse'}}><Pressable onPress={Keyboard.dismiss} accessibilityRole="button"><Text style={{color:colors.ink,fontWeight:'700'}}>تم</Text></Pressable></View></InputAccessoryView>}
  {!!message&&<PatientLine>{message}</PatientLine>}
 </PatientPanel>;
}
const s=StyleSheet.create({form:{gap:10},input:{minHeight:54,padding:14,borderWidth:1,borderColor:colors.border,borderRadius:15,backgroundColor:'#f6fafb',textAlign:'right',color:colors.ink}});
