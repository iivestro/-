import {useEffect,useState} from 'react';
import {View,Text} from 'react-native';
import {PatientAction,PatientLine,PatientPanel,ProfileRow,SectionHeading,colors} from '@hader/mobile-shared/design';
import type {careApi} from '@hader/mobile-shared/care';
import {ProfileDetails} from './ProfessionalProfile';

type Api=Pick<ReturnType<typeof careApi>,'centerOverview'>;
type Overview=Awaited<ReturnType<Api['centerOverview']>>;
const days=['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];

function Counts({items}:{items:[string,number][]}){
 return <View style={{flexDirection:'row-reverse',flexWrap:'wrap',gap:10}}>{items.map(([label,value])=><View key={label} style={{flexBasis:'46%',flexGrow:1,padding:16,borderRadius:18,backgroundColor:colors.pale,gap:6}}><Text style={{fontSize:25,fontWeight:'800',color:colors.teal,textAlign:'right'}}>{value}</Text><PatientLine>{label}</PatientLine></View>)}</View>;
}
export function CenterOverview({api}:{api:Api}){
 const [data,setData]=useState<Overview|null>(null),[failed,setFailed]=useState(false),[busy,setBusy]=useState(false),[expanded,setExpanded]=useState<string|null>(null),[attempt,setAttempt]=useState(0);
 useEffect(()=>{let active=true;setBusy(true);setFailed(false);setData(null);void api.centerOverview().then(v=>{if(active)setData(v)}).catch(()=>{if(active)setFailed(true)}).finally(()=>{if(active)setBusy(false)});return()=>{active=false}},[api,attempt]);
 async function more(){if(!data?.nextCursor||busy)return;setBusy(true);setFailed(false);try{const page=await api.centerOverview(data.nextCursor);setData({...page,doctors:[...data.doctors,...page.doctors.filter(d=>!data.doctors.some(old=>old.id===d.id))]})}catch{setFailed(true)}finally{setBusy(false)}}
 return <><SectionHeading title="لوحة المركز الطبي" subtitle="متابعة أطباء المركز وحجوزاتهم — للعرض فقط"/>
 <PatientAction label="تحديث لوحة المركز" icon="refresh" secondary disabled={busy} onPress={()=>setAttempt(v=>v+1)}/>
 {failed&&<PatientLine>تعذر تحميل بيانات المركز. أعد المحاولة.</PatientLine>}{busy&&!data&&<PatientLine>جاري تحميل بيانات المركز...</PatientLine>}
 {data&&<><ProfileDetails profile={data.profile} center/><Counts items={[
 ['الأطباء النشطون',data.totals.doctors],['إجمالي الحجوزات',data.totals.bookings],['حجوزات اليوم',data.totals.today],['بانتظار التأكيد',data.totals.pending],['الحجوزات المؤكدة',data.totals.confirmed]]}/>
 <SectionHeading title="أطباء المركز"/>
 {data.doctors.length===0&&<PatientLine>لا يوجد أطباء نشطون في المركز.</PatientLine>}
 {data.doctors.map(d=><PatientPanel key={d.id}><ProfileRow title={d.name} subtitle={d.specialty}/><Counts items={[[ 'إجمالي الحجوزات',d.bookings],['حجوزات اليوم',d.today],['معلقة',d.pending],['مؤكدة',d.confirmed]]}/>
 <PatientAction label={expanded===d.id?'إخفاء الدوام':'عرض الدوام الأسبوعي'} icon="clock" secondary onPress={()=>setExpanded(expanded===d.id?null:d.id)}/>
 {expanded===d.id&&<><PatientLine>السعة اليومية: {d.schedule.daily_limit}</PatientLine>{days.map((day,index)=>{const shifts=d.schedule.shifts.filter(s=>s.weekday===index&&s.is_available);return <PatientLine key={day}>{day}: {shifts.length?shifts.map(s=>s.starts.slice(0,5)+' – '+s.ends.slice(0,5)).join('، '):'مغلق'}</PatientLine>})}</>}</PatientPanel>)}
 {data.nextCursor&&<PatientAction label="تحميل المزيد من الأطباء" secondary disabled={busy} onPress={()=>void more()}/>}</>}</>;
}
