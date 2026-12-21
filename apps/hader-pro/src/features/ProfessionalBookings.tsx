import {useState} from 'react';
import {TimeChoice,validClock,baghdadDate} from './TimeChoice';
import {appointmentTime} from './appointment-time';
import {txt} from '@hader/mobile-shared/care';
import {PatientAction as Action,PatientPanel as Card,PatientField as Field,PatientStatus,ProfileRow,PatientLine} from '@hader/mobile-shared/design';
import type {Props} from './dashboard-config';
import type {useProDashboard} from '../hooks/useProDashboard';

type SectionProps=Pick<ReturnType<typeof useProDashboard>, 'mode' | 'a' | 'setA' | 'b' | 'setB' | 'rows' | 'busy' | 'clinical' | 'run' | 'setAttachments' | 'action' | 'api' | 'kind'> & {account:Props['account']};

export function ProfessionalBookings({mode,a,b,rows,busy,clinical,run,setAttachments,action,api,kind,account}:SectionProps){
 const [choices,setChoices]=useState<Record<string,{day:string;time:string;reason:string}>>({});
 return <>{mode==='bookings'&&<>{rows.map(r=>{const id=txt(r.id),today=baghdadDate(),tomorrow=baghdadDate(1);
 const selected=choices[id]??{day:a?a.slice(0,10):[today,tomorrow].includes(txt(r.requested_date))?txt(r.requested_date):today,time:a?a.slice(11,16):'',reason:b};
 const update=(fields:Partial<typeof selected>)=>setChoices(prev=>({...prev,[id]:{...selected,...fields}}));
 const stamp=()=>appointmentTime(selected.day+' '+selected.time);
 const queueStatus=txt(r.queue_status);
 const bookingKind=r.kind==='center'?'center':r.kind==='doctor'?'doctor':kind;
 return <Card key={id}><ProfileRow title={txt(r.patient_name)} subtitle={txt(r.requested_date)} icon="bookings"/><PatientStatus status={txt(r.status)}/>
 {clinical&&['doctor','center_doctor'].includes(account.role??'')&&!!r.patient_id&&
  ['pending','confirmed','completed'].includes(txt(r.status))&&
  <Action label="تقارير المراجع" disabled={busy} secondary onPress={()=>void run(async()=>{
    const patient=txt(r.patient_id);
    setAttachments({key:'chart:'+patient,rows:(await clinical.clinicalFiles(patient)).items,
      load:row=>clinical.clinicalFile(patient,txt(row.id),txt(row.mime_type))});
  })}/>}{['pending','confirmed'].includes(txt(r.status))&&<><PatientLine>موعد الحجز بتوقيت بغداد: {selected.day}</PatientLine><Action label={'اليوم '+today} secondary disabled={busy} onPress={()=>update({day:today,time:''})}/><Action label={'غداً '+tomorrow} secondary disabled={busy} onPress={()=>update({day:tomorrow,time:''})}/><TimeChoice label="ساعة حضور المراجع" value={selected.time} onChange={time=>update({time})} disabled={busy}/></>}{r.status==='pending'&&<><Action label="تأكيد الموعد" disabled={busy||!validClock(selected.time)} onPress={()=>action(()=>api.decision(id,bookingKind,'confirm',stamp()),'bookings')}/><Field label="سبب الرفض" value={selected.reason} onChange={reason=>update({reason})} disabled={busy}/><Action label="رفض" disabled={busy||!selected.reason.trim()} onPress={()=>action(()=>api.decision(id,bookingKind,'reject',selected.reason),'bookings')}/></>}{r.status==='confirmed'&&<><Action label="تعديل الموعد" disabled={busy||!validClock(selected.time)} onPress={()=>action(()=>api.decision(id,bookingKind,'reschedule',stamp()),'bookings')}/>{queueStatus?<><PatientLine>حالة الدور الإلكتروني</PatientLine><PatientStatus status={queueStatus}/></>:<Action label="إدخال إلى الدور" disabled={busy||txt(r.requested_date)!==today} onPress={()=>action(()=>api.checkin(id),'queue')}/>}<Action label="إكمال الموعد" disabled={busy} onPress={()=>action(()=>api.decision(id,bookingKind,'complete'),'bookings')}/></>}</Card>})}</>}</>;
}
