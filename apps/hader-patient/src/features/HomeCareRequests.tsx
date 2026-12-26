import {MedicalViewer} from '@hader/mobile-shared/medical-viewer';
import {View,Alert,Keyboard} from 'react-native';
import {useEffect,useState} from 'react';
import * as Location from 'expo-location';
import {txt,num,homeLocationPayload,type HomeLocation} from '@hader/mobile-shared/care';
import {PatientAction as Action,PatientPanel as Card,PatientLine as Line,PatientField as Field,PatientStatus,ProfileRow,EmptyState,SectionHeading} from '@hader/mobile-shared/design';
import type {usePatientCare} from '../hooks/usePatientCare';

type SectionProps=Pick<ReturnType<typeof usePatientCare>, 'mode' | 'api' | 'clinical' | 'demo' | 'rows' | 'other' | 'busy' | 'a' | 'setA' | 'b' | 'setB' | 'provider' | 'setProvider' | 'run' | 'load' | 'attach' | 'setMessage' | 'cancelReasons' | 'setCancelReasons' | 'files' | 'setFiles'>;

export function HomeCareRequests({mode,api,clinical,demo,rows,other,busy,a,setA,b,setB,provider,setProvider,run,load,attach,setMessage,cancelReasons,setCancelReasons,files,setFiles}:SectionProps){
 const [phone,setPhone]=useState('');
 const [selected,setSelected]=useState<string[]>([]);
 const catalog=rows.find(r=>r.account_id===provider)?.services;
 const services=Array.isArray(catalog)?catalog.filter((v):v is string=>typeof v==='string'):[];
 const [captured,setCaptured]=useState<{provider:string;point:HomeLocation}|null>(null);
 const point=captured&&captured.provider===provider?captured.point:undefined;
 useEffect(()=>{setCaptured(null);setPhone('');setSelected([])},[provider,mode]);
 function locate(){void run(async()=>{
  setCaptured(null);
  try{
   if(demo)return;
   const permission=await Location.requestForegroundPermissionsAsync();
   if(!permission.granted){setMessage('لم يُمنح إذن الموقع. يمكنك كتابة عنوان الزيارة.');return}
   if(!await Location.hasServicesEnabledAsync()){setMessage('فعّل خدمات الموقع أو اكتب عنوان الزيارة.');return}
   const {coords}=await Location.getCurrentPositionAsync({accuracy:Location.Accuracy.High});
   const point={latitude:coords.latitude,longitude:coords.longitude};homeLocationPayload(point);
   setCaptured({provider,point});setMessage('تم تحديد الموقع. سيُرسل مع الطلب عند تأكيد الإرسال.');
  }catch{setMessage('تعذر تحديد موقعك. أعد المحاولة أو اكتب عنوان الزيارة.')}
 })}
 return <>{(mode==='nursing'||mode==='lab')&&<><SectionHeading title="مقدمو الخدمة" subtitle="اختر مقدم الخدمة المناسب"/>{rows.map(r=><Card key={txt(r.account_id)}><ProfileRow icon={mode==='lab'?'lab':'home'} title={txt(r.account__full_name)} subtitle={(({lab:'مختبر',nurse_male:'ممرض',nurse_female:'ممرضة'} as Record<string,string>)[txt(r.kind)])??txt(r.kind)}/><Action label={provider===txt(r.account_id)?'تم الاختيار':'اختيار مقدم الخدمة'} secondary={provider!==txt(r.account_id)} disabled={busy} onPress={()=>{setCaptured(null);setProvider(txt(r.account_id));setA('');setB('');setPhone('');setSelected([])}}/></Card>)}{!busy&&rows.length===0&&<EmptyState text="لا يوجد مقدم خدمة متاح في القائمة الحالية."/>}{provider!==''&&<Card><SectionHeading title="تفاصيل الطلب"/><Line>{txt(rows.find(r=>r.account_id===provider)?.account__full_name)}</Line><SectionHeading title="اختيار الخدمات المطلوبة"/>
{services.length===0&&<EmptyState text="لم تحدد الإدارة خدمات لهذا المزود بعد."/>}
{services.map(service=><Action key={service}
 label={(selected.includes(service)?'✓ ':'')+service}
 secondary={!selected.includes(service)}
 disabled={busy||(!selected.includes(service)&&selected.length>=50)}
 onPress={()=>setSelected(previous=>previous.includes(service)?previous.filter(item=>item!==service):[...previous,service])}/>)}
<Field label="رقم هاتف التواصل" value={phone} onChange={setPhone} maxLength={11} disabled={busy}/>
<Field label="ملاحظات إضافية (اختياري)" value={a} onChange={setA} maxLength={4000} multiline disabled={busy}/><Field label="عنوان الزيارة" value={b} onChange={setB} maxLength={500} disabled={busy}/>{!demo&&<><Line>عنوان الزيارة مطلوب، ويمكنك إضافة موقعك الحالي اختيارياً. لن يُشارك الموقع إلا عند إرسال الطلب لمقدم الخدمة.</Line><Action label="تحديد موقعي الحالي GPS" icon="pin" secondary disabled={busy} onPress={locate}/>{point&&<><Line>تم تحديد الموقع بنجاح.</Line><Action label="إزالة الموقع المحدد" secondary disabled={busy} onPress={()=>setCaptured(null)}/></>}</>}<Action label="إرسال الطلب" disabled={busy||!b.trim()||!/^07[0-9]{9}$/.test(phone.trim())||!selected.length||selected.some(item=>!services.includes(item))} onPress={()=>void run(async()=>{await api.requestHome(provider,a,b,point,phone,selected);setCaptured(null);setPhone('');setSelected([]);setA('');setB('');await load(mode);setMessage(demo?'أضيف طلب وهمي':'تم إرسال الطلب')})}/></Card>}<SectionHeading title="طلباتي المنزلية"/>{other.map(r=><Card key={txt(r.id)}><ProfileRow title={txt(r.provider_name)} icon={mode==='lab'?'lab':'home'}/><PatientStatus status={txt(r.status)}/>{Array.isArray(r.selected_services)&&<Line>{r.selected_services.filter((v):v is string=>typeof v==='string').join('، ')}</Line>}
<Line>{txt(r.arrival)} {r.status==='results_ready'?txt(r.result):''}</Line>{!!r.cancellation_reason&&<Line>سبب الإلغاء: {txt(r.cancellation_reason)}</Line>}{r.provider_kind==='lab'&&<><Action label="عرض قائمة الملفات" disabled={busy} onPress={()=>void run(async()=>{const visit=num(r.id);setFiles({visit,rows:await api.homeFiles(visit)})})}/>{['pending','quoted','confirmed','accepted'].includes(txt(r.status))&&<Action label={demo?"إضافة مرفق نموذجي":"إرفاق وصفة أو طلب تحليل"} disabled={busy} onPress={()=>void run(async()=>{if(await attach('document','file',{},f=>api.uploadHome(num(r.id),f)))setMessage('تم رفع الملف')})}/>}</>}

{r.status==='quoted'&&<><Line>هذا طلب سابق محفوظ قبل تحديث الخدمات المنزلية.</Line><Action label="تأكيد الطلب السابق" disabled={busy} onPress={()=>void run(async()=>{await api.homeDecision(num(r.id),'confirmed');await load(mode)})}/></>}
{['pending','quoted','confirmed','accepted'].includes(txt(r.status))&&<><Field label="سبب إلغاء الطلب" value={cancelReasons[txt(r.id)]??''} onChange={value=>setCancelReasons(previous=>({...previous,[txt(r.id)]:value}))} maxLength={1000} multiline disabled={busy}/><Action label="إلغاء الحجز" secondary disabled={busy||!cancelReasons[txt(r.id)]?.trim()} onPress={()=>{Keyboard.dismiss();Alert.alert('إلغاء الحجز','هل تريد إلغاء هذا الطلب؟',[{text:'رجوع',style:'cancel'},{text:'إلغاء الحجز',style:'destructive',onPress:()=>void run(async()=>{await api.homeDecision(num(r.id),'cancelled',cancelReasons[txt(r.id)]?.trim());await load(mode);setMessage('تم إلغاء الحجز')})}])}}/></>}</Card>)}{files&&files.rows.length>0&&<Card><SectionHeading title="مرفقات الطلب المحدد"/>
 {files.rows.map(f=><View key={files.visit+':'+txt(f.id)}>
  <ProfileRow title={txt(f.name)} subtitle={txt(f.kind)==='result'?'نتيجة':'مرفق'} icon="history"/>
  {clinical&&!!f.mime&&<MedicalViewer mime={txt(f.mime)} load={()=>clinical.homeFile(files.visit,txt(f.id),txt(f.mime))}
    disabled={busy} assertSession={clinical.assertSession}/>}
 </View>)}</Card>}</>}</>;
}
