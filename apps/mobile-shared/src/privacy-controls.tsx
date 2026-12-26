import {useEffect,useRef,useState} from 'react';
import {Pressable,TextInput,View,Text} from 'react-native';
import {PatientAction,PatientLine,PatientPanel,colors} from './design';
import {createTransport} from './api/transport';
import {stageSession,type Role} from './api/session';

type Policies={privacy:string;terms:string;version:string;minimumAge?:number};

function decodePolicies(value:unknown):Policies {
  if (!value || typeof value !== 'object') throw new Error('Invalid policies');
  const data=value as Record<string,unknown>;
  if (typeof data.privacy!=='string'||typeof data.terms!=='string'||typeof data.version!=='string'||!(/^[a-f0-9]{64}$/).test(data.version)) throw new Error('Invalid policies');
  const minimumAge=data.minimumAge;
  if(minimumAge!==undefined&&(typeof minimumAge!=='number'||!Number.isInteger(minimumAge)||minimumAge<1||minimumAge>125))throw new Error('Invalid minimum age');
  return {minimumAge,privacy:data.privacy,terms:data.terms,version:data.version};
}

export function RegistrationConsent({origin,onAccept,disabled=false}:{origin:string;onAccept:(version:string|null)=>void;disabled?:boolean}) {
  const [policies,setPolicies]=useState<Policies|null>(null);
  const [accepted,setAccepted]=useState(false),[expanded,setExpanded]=useState(false),[failed,setFailed]=useState(false);
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    let active=true;
    onAccept(null);setAccepted(false);setPolicies(null);setFailed(false);
    void createTransport(origin)('/v2/legal/registration',decodePolicies).then(result=>{
      if(active)setPolicies(result);
    }).catch(()=>{if(active)setFailed(true)});
    return ()=>{active=false};
  },[origin,attempt,onAccept]);
  if(!policies)return <View style={{gap:6}}><PatientLine>{failed?'تعذر تحميل الوثائق المعتمدة؛ لا يمكن التسجيل قبل الاطلاع عليها.':'جاري تحميل الوثائق القانونية...'}</PatientLine>{failed&&<PatientAction label="إعادة المحاولة" secondary disabled={disabled} onPress={()=>setAttempt(v=>v+1)}/>}</View>;
  return <View style={{gap:8}}>
    <PatientAction label={expanded?'إخفاء الوثائق':'قراءة سياسة الخصوصية وشروط الاستخدام'} secondary disabled={disabled} onPress={()=>setExpanded(v=>!v)}/>
    {expanded&&<><PatientLine>سياسة الخصوصية</PatientLine><PatientLine>{policies.privacy}</PatientLine><PatientLine>شروط الاستخدام</PatientLine><PatientLine>{policies.terms}</PatientLine></>}
    {policies.minimumAge!==undefined&&<PatientLine>{'التسجيل الذاتي متاح من عمر '+policies.minimumAge+' سنة. بموافقتك تؤكد بلوغ هذا العمر. إذا كنت أصغر فلا ترسل بياناتك.'}</PatientLine>}
    <Pressable accessibilityRole="checkbox" accessibilityLabel="الموافقة على سياسة الخصوصية وشروط الاستخدام" accessibilityState={{checked:accepted,disabled}} disabled={disabled} onPress={()=>{if(disabled)return;setAccepted(!accepted);onAccept(accepted?null:policies.version)}} style={{minHeight:48,justifyContent:'center'}}>
      <Text style={{color:colors.ink,textAlign:'right'}}>{accepted?'☑':'☐'} قرأت سياسة الخصوصية وشروط الاستخدام وأوافق عليهما</Text>
    </Pressable>
  </View>;
}

export function AccountDeletion({origin,accountId,roles,disabled=false}:{origin:string;accountId:string;roles:readonly string[];disabled?:boolean}) {
  const [open,setOpen]=useState(false),[password,setPassword]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const pending=useRef(false);
  const [receipt,setReceipt]=useState('');
  async function submit(){
    if(disabled||busy||pending.current||!password)return;
    pending.current=true;
    setBusy(true);setMessage('');
    try{
      const knownRoles:readonly Role[]=['patient','talk_doctor','doctor','center_doctor','medical_center','representative','home_service_provider','hospital'];
      const permitted=knownRoles.filter(role=>roles.includes(role));
      if(!permitted.length)throw new Error('Invalid role');
      setReceipt(await stageSession(origin,permitted).requestDeletion(accountId,password));
      setOpen(false);setMessage('تم تسجيل طلب الحذف الموثّق وإشعار الإدارة. لم يُحذف الحساب بعد. احتفظ برمز المتابعة سراً واستخدم صفحة الحذف حتى بعد خروجك.');
    }catch{setMessage('تعذر تسجيل الطلب. تحقق من كلمة المرور والاتصال.')}
    finally{pending.current=false;setPassword('');setBusy(false)}
  }
  return <PatientPanel>
    <PatientAction label="طلب حذف الحساب والبيانات" secondary disabled={disabled||busy} onPress={()=>{setOpen(true);setMessage('')}}/>
    {open&&<><PatientLine>هذا طلب حذف وليس إيقافاً مؤقتاً. تتطلب السجلات الطبية مراعاة سياسة الاحتفاظ والالتزامات القانونية. لن يُعد الحساب محذوفاً قبل إتمام المعالجة.</PatientLine>
    <TextInput accessibilityLabel="كلمة المرور لتأكيد الحذف" placeholder="كلمة المرور" secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={128} value={password} editable={!busy} onChangeText={setPassword} style={{minHeight:48,padding:12,borderWidth:1,borderColor:colors.border,color:colors.ink,textAlign:'right'}}/>
    <PatientAction label="تأكيد إرسال طلب الحذف" disabled={disabled||busy||!password} onPress={()=>void submit()}/>
    <PatientAction label="إلغاء" secondary disabled={busy} onPress={()=>{setOpen(false);setPassword('')}}/></>}
    {!!message&&<View accessibilityLiveRegion="polite"><PatientLine>{message}</PatientLine></View>}
    {!!receipt&&<><Text selectable style={{color:colors.ink,textAlign:'center'}}>{receipt}</Text><Text selectable style={{color:colors.teal,textAlign:'center'}}>{origin+'/legal/delete'}</Text></>}
  </PatientPanel>;
}
