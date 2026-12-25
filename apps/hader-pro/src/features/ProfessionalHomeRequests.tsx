import {useState} from 'react';
import {Linking} from 'react-native';
import {appointmentTime} from './appointment-time';
import {openVisitMap} from './visit-maps';
import {txt,num,readHomeLocation} from '@hader/mobile-shared/care';
import {PatientAction as Action,PatientPanel as Card,PatientLine as Line,PatientField as Field,PatientStatus,ProfileRow} from '@hader/mobile-shared/design';
import type {useProDashboard} from '../hooks/useProDashboard';

type SectionProps=Pick<ReturnType<typeof useProDashboard>, 'mode' | 'a' | 'setA' | 'b' | 'setB' | 'rows' | 'busy' | 'clinical' | 'run' | 'setAttachments' | 'action' | 'api' | 'attach' | 'setMessage'> & {demo:boolean};

export function ProfessionalHomeRequests({mode,rows,busy,clinical,run,setAttachments,action,api,attach,setMessage,demo}:SectionProps){
 const [appointments,setAppointments]=useState<Record<string,string>>({});
 const [results,setResults]=useState<Record<string,string>>({});

 function validArrival(value:string){
   try{
     const time=appointmentTime(value);
     const match=/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}):00\+03:00$/.exec(time);
     if(!match)return false;
     const timestamp=Date.parse(time);
     if(!Number.isFinite(timestamp)||timestamp<=Date.now())return false;
     return new Date(timestamp+10800000).toISOString().slice(0,16)===match[1]+'T'+match[2];
   }catch{return false}
 }

 return <>{mode==='home'&&<>{rows.map(r=>{const point=readHomeLocation(r);
 const key=txt(r.id);
 const arrival=appointments[key]??'';
 const result=results[key]??'';
 const phone=txt(r.contact_phone).trim();
 return <Card key={txt(r.id)}><ProfileRow title={txt(r.patient_name)} icon="home"/><PatientStatus status={txt(r.status)}/>{Array.isArray(r.selected_services)&&<Line>{r.selected_services.filter((v):v is string=>typeof v==='string').join('، ')}</Line>}
<Line>{txt(r.description)}</Line>
{!!r.arrival&&<Line>{txt(r.arrival)}</Line>}<Line>{txt(r.address)} — {phone}</Line>
 {clinical&&!demo&&/^07[0-9]{9}$/.test(phone)&&['pending','accepted','confirmed','en_route','arrived'].includes(txt(r.status))&&
 <Action label="الاتصال بالمراجع" secondary disabled={busy} onPress={()=>void run(async()=>{
   try{
     await clinical.assertSession();
     if (!/^07[0-9]{9}$/.test(phone)) {
       throw new Error('رقم الهاتف غير صالح.');
     }
     await Linking.openURL('tel:'+phone);
   }catch{setMessage('تعذر الاتصال بالمراجع.')}
 })}/>}
 {point&&clinical&&!demo&&['pending','quoted','confirmed','accepted','en_route','arrived'].includes(txt(r.status))&&<><Line>فتح الخريطة يشارك إحداثيات الزيارة مع تطبيق الخرائط.</Line><Action label="فتح موقع المراجع في خرائط Google" icon="pin" secondary disabled={busy} onPress={()=>void run(async()=>{try{await clinical.assertSession();await openVisitMap(point)}catch{setMessage('تعذر فتح الموقع. تحقق من الجلسة أو استخدم عنوان الزيارة.')}})}/><Action label="فتح موقع المراجع في Waze" icon="pin" secondary disabled={busy} onPress={()=>void run(async()=>{try{await clinical.assertSession();await openVisitMap(point,'waze')}catch{setMessage('تعذر فتح الموقع. تحقق من الجلسة أو استخدم عنوان الزيارة.')}})}/></>}

 {clinical&&r.provider_kind==='lab'&&
  <Action label="مرفقات الطلب" disabled={busy} secondary onPress={()=>void run(async()=>{
    const visit=num(r.id);
    setAttachments({key:'visit:'+visit,rows:await clinical.homeFiles(visit),
      load:row=>clinical.homeFile(visit,txt(row.id),txt(row.mime))});
  })}/>}{r.status==='pending'&&<>
 <Field label="موعد الزيارة بتوقيت بغداد (YYYY-MM-DD HH:mm)" value={arrival}
 onChange={value=>setAppointments(previous=>({...previous,[key]:value}))} disabled={busy}/>
 <Action label="قبول الطلب" disabled={busy||!validArrival(arrival)} onPress={()=>action(()=>api.progress(num(r.id),{status:'accepted',arrival:appointmentTime(arrival)}),'home')}/><Action label="رفض الطلب" disabled={busy} onPress={()=>action(()=>api.progress(num(r.id),{status:'rejected'}),'home')}/></>}{['accepted','confirmed'].includes(txt(r.status))&&<Action label="في الطريق" disabled={busy} onPress={()=>action(()=>api.progress(num(r.id),{status:'en_route'}),'home')}/>}{r.status==='en_route'&&<Action label="بدء الخدمة" disabled={busy} onPress={()=>action(()=>api.progress(num(r.id),{status:'arrived'}),'home')}/>}{r.status==='arrived'&&<Action label="إكمال الخدمة" disabled={busy} onPress={()=>action(()=>api.progress(num(r.id),{status:'completed'}),'home')}/>}{r.status==='completed'&&r.provider_kind==='lab'&&<>
 <Field label="النتيجة النصية للمختبر" value={result}
 onChange={value=>setResults(previous=>({...previous,[key]:value}))}
 multiline maxLength={8000} disabled={busy}/>
 <Action label={demo?"إضافة نتيجة نموذجية":"رفع ملف النتيجة"} disabled={busy} onPress={()=>void run(async()=>{if(await attach('document','file',{},f=>api.uploadHome(num(r.id),f)))setMessage('تم رفع الملف، انشر النتيجة عند اكتمالها')})}/><Action label="نشر النتيجة" disabled={busy} onPress={()=>action(()=>api.progress(num(r.id),{status:'results_ready',...(result.trim()?{result:result.trim()}:{})}),'home')}/></>}</Card>})}</>}</>;
}
