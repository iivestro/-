import {useEffect,useState} from 'react';
import {View,ScrollView,BackHandler} from 'react-native';
import {ServiceCard,SectionHeading,PatientAction,ProfileRow,PatientLine} from '@hader/mobile-shared/design';
import type {BookingDay} from '@hader/mobile-shared/patient';
import {baghdadDay} from './dashboard-config';
import {ClinicNavigation} from '../components/ClinicNavigation';
import {dashboardStyles as s} from '../styles/dashboard.styles';
import type {usePatientDashboard} from '../hooks/usePatientDashboard';

type SectionProps=Pick<ReturnType<typeof usePatientDashboard>, 'doctor' | 'busy' | 'setDoctor' | 'run' | 'api' | 'load' | 'setMessage'> & {demo:boolean};

export function PatientBookingDialog({doctor,busy,setDoctor,run,api,load,setMessage,demo}:SectionProps){
 const [availability,setAvailability]=useState<{id:string;days:BookingDay[]}|null>(null);
 const [failed,setFailed]=useState(false),[attempt,setAttempt]=useState(0);
 useEffect(()=>{let active=true;setAvailability(null);setFailed(false);if(doctor)void api.bookingDays(doctor).then(days=>{if(active)setAvailability({id:doctor.id,days})}).catch(()=>{if(active)setFailed(true)});return ()=>{active=false}},[doctor,api,attempt]);
 useEffect(()=>{if(!doctor)return;const sub=BackHandler.addEventListener('hardwareBackPress',()=>{if(!busy)setDoctor(null);return true});return ()=>sub.remove()},[doctor,busy,setDoctor]);
 if(!doctor)return null;
 return <View accessibilityViewIsModal style={s.modalBackdrop}><View style={[s.sheet,{maxHeight:"95%"}]}><View style={s.handle}/><ScrollView contentContainerStyle={{gap:12}} keyboardShouldPersistTaps="handled"><SectionHeading title="معلومات الطبيب" subtitle="اطّلع على تفاصيل الطبيب قبل اختيار موعد الحجز"/>{doctor&&<><ProfileRow title={doctor.name} subtitle={doctor.specialty}/>{([
 ['المؤهلات',doctor.qualification],['الخبرة',doctor.experience?doctor.experience+' سنة':''],
 ['الكشفية',doctor.fee?doctor.fee+' د.ع':''],['العيادة أو المركز',doctor.centerName||doctor.practice],
 ['العنوان',doctor.address],['نبذة عن الطبيب',doctor.bio]
 ]).map(([label,value])=>value?<PatientLine key={label}>{label}: {value}</PatientLine>:null)}
 {!demo&&<ClinicNavigation point={doctor} disabled={busy}/>}<SectionHeading title="اختر موعدك" subtitle="الطلب ينتظر تأكيد الطبيب"/>{failed&&<><PatientLine>تعذر التحقق من دوام العيادة. حدّث المواعيد وحاول مجدداً.</PatientLine><PatientAction label="إعادة المحاولة" secondary disabled={busy} onPress={()=>setAttempt(v=>v+1)}/></>}{!failed&&availability?.id!==doctor.id&&<PatientLine>جاري التحقق من المواعيد المتاحة...</PatientLine>}{availability?.id===doctor.id&&[0,1,2].map(offset=>{const state=availability.days.find(d=>d.day===baghdadDay(offset))?.status;if(!state)return offset===2?<PatientLine key={offset}>الحجز لليوم الثالث غير متاح من الخادم الحالي.</PatientLine>:null;const description=state==='available'?baghdadDay(offset):baghdadDay(offset)+' — '+(state==='existing'?'لديك حجز سابق':state==='full'?'الحجوزات مكتملة':'العيادة مغلقة');return <ServiceCard key={offset} title={offset===0?'اليوم':offset===1?'غداً':'بعد غد'} description={description} icon="bookings" disabled={busy||state!=='available'} onPress={()=>void run(async()=>{try{await api.book(doctor,baghdadDay(offset))}catch(error){const status=error instanceof Error&&'status' in error?error.status:undefined;setDoctor(null);setMessage(status===409?'الحجز غير متاح في هذا اليوم: قد تكون العيادة مغلقة أو ممتلئة أو لديك حجز سابق. اختر يوماً آخر أو راجع مواعيدك.':status===404?'الطبيب أو المركز غير متاح للحجز حالياً. حدّث القائمة.':'تعذر إرسال طلب الحجز. راجع مواعيدك قبل إعادة المحاولة.');return}await load('bookings');setMessage(demo?'أُضيف حجز وهمي محلياً.':'تم إرسال طلب الحجز.')})}/>})}</>}<PatientAction label="إلغاء" secondary disabled={busy} onPress={()=>setDoctor(null)}/></ScrollView></View></View>;
}
