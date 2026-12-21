import {useEffect} from 'react';
import {View,BackHandler} from 'react-native';
import {ServiceCard,SectionHeading,PatientAction,ProfileRow} from '@hader/mobile-shared/design';
import {baghdadDay} from './dashboard-config';
import {dashboardStyles as s} from '../styles/dashboard.styles';
import type {usePatientDashboard} from '../hooks/usePatientDashboard';

type SectionProps=Pick<ReturnType<typeof usePatientDashboard>, 'doctor' | 'busy' | 'setDoctor' | 'run' | 'api' | 'load' | 'setMessage'> & {demo:boolean};

export function PatientBookingDialog({doctor,busy,setDoctor,run,api,load,setMessage,demo}:SectionProps){
 useEffect(()=>{if(!doctor)return;const sub=BackHandler.addEventListener('hardwareBackPress',()=>{if(!busy)setDoctor(null);return true});return ()=>sub.remove()},[doctor,busy,setDoctor]);
 if(!doctor)return null;
 return <View accessibilityViewIsModal style={s.modalBackdrop}><View style={s.sheet}><View style={s.handle}/><SectionHeading title="اختر موعدك" subtitle="أرسل طلب الحجز للطبيب"/>{doctor&&<><ProfileRow title={doctor.name} subtitle={doctor.specialty}/>{[0,1].map(offset=><ServiceCard key={offset} title={offset===0?'اليوم':'غداً'} description={baghdadDay(offset)} icon="bookings" disabled={busy} onPress={()=>void run(async()=>{try{await api.book(doctor,baghdadDay(offset))}catch(error){const status=error instanceof Error&&'status' in error?error.status:undefined;setDoctor(null);setMessage(status===409?'الحجز غير متاح في هذا اليوم: قد تكون العيادة مغلقة أو ممتلئة أو لديك حجز سابق. اختر يوماً آخر أو راجع مواعيدك.':status===404?'الطبيب أو المركز غير متاح للحجز حالياً. حدّث القائمة.':'تعذر إرسال طلب الحجز. راجع مواعيدك قبل إعادة المحاولة.');return}await load('bookings');setMessage(demo?'أُضيف حجز وهمي محلياً.':'تم إرسال طلب الحجز.')})}/>)}</>}<PatientAction label="إلغاء" secondary disabled={busy} onPress={()=>setDoctor(null)}/></View></View>;
}
