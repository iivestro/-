import {useEffect,useMemo,useRef,useState} from 'react';
import {ScrollView} from 'react-native';
import {ambulanceApi,type Rescue} from '@hader/mobile-shared/ambulance';
import {PatientAction,PatientPanel,PatientLine,ProfileRow,SectionHeading} from '@hader/mobile-shared/design';
import {StageNotifications} from '@hader/mobile-shared/notifications';
import {pushProjectId} from '@hader/mobile-shared/backend-build';
import {openVisitMap} from './visit-maps';
import {AccountDeletion} from '@hader/mobile-shared/privacy-controls';
export function HospitalRequests({origin,account,logout}:{origin:string;account:{id:string;full_name:string};logout:()=>void}){
 const api=useMemo(()=>ambulanceApi(origin,account.id,'hospital'),[origin,account.id]);
 const [rows,setRows]=useState<Rescue[]>([]),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const lock=useRef(false);
 async function run(task:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setMessage('');try{await task()}catch{setRows([]);setMessage('تعذر التحقق من الطلبات. حدّث القائمة.')}finally{setBusy(false);lock.current=false}}
 const refresh=()=>run(async()=>setRows(await api.requests()));
 useEffect(()=>{void refresh();const timer=setInterval(()=>void refresh(),15000);return()=>clearInterval(timer)},[api]);
 return <ScrollView contentContainerStyle={{padding:18,gap:12}}>
 <SectionHeading title="إدارة الإسعاف" subtitle={account.full_name}/>
 <PatientPanel><StageNotifications origin={origin} accountId={account.id} roles={['hospital']} projectId={pushProjectId} disabled={busy}/></PatientPanel>
 <PatientAction label="تحديث طلبات الإسعاف" secondary disabled={busy} onPress={()=>void refresh()}/>
 {!!message&&<PatientLine>{message}</PatientLine>}
 {!rows.length&&!busy&&<PatientLine>لا توجد طلبات إسعاف حالياً.</PatientLine>}
 {rows.map(row=><PatientPanel key={row.id}><ProfileRow title={row.name} icon="ambulance" subtitle={row.status==='pending'?'طلب جديد':'تم تأكيد الاستلام'}/><PatientLine>{row.created}</PatientLine>
 <PatientLine>فتح الملاحة يشارك موقع المراجع مع تطبيق الخرائط.</PatientLine>
 <PatientAction label="خرائط Google" icon="pin" disabled={busy} onPress={()=>void run(async()=>{await api.check();await openVisitMap(row)})}/>
 <PatientAction label="Waze" icon="pin" secondary disabled={busy} onPress={()=>void run(async()=>{await api.check();await openVisitMap(row,'waze')})}/>
 <PatientAction label={row.status==='pending'?'تأكيد استلام الطلب':'إغلاق الطلب'} disabled={busy} onPress={()=>void run(async()=>{await api.decision(row.id,row.status==='pending'?'acknowledged':'completed');setRows(await api.requests())})}/>
 </PatientPanel>)}
 <AccountDeletion origin={origin} accountId={account.id} roles={['hospital']} disabled={busy}/>
 <PatientAction label="تسجيل الخروج" secondary disabled={busy} onPress={logout}/>
 </ScrollView>
}
