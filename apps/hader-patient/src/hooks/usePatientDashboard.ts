import {removeStagePush} from '@hader/mobile-shared/notifications';
import {careApi} from '@hader/mobile-shared/care';
import {useMemo,useRef,useState,type ComponentRef} from 'react';
import * as Location from 'expo-location';
import {ScrollView,Alert,Keyboard} from 'react-native';
import {patientApi,type Doctor,type Booking} from '@hader/mobile-shared/patient';
import {parallelReads} from './parallel-read';
import {isCare,type Tab,type Data,type DashboardProps} from '../features/dashboard-config';

export function usePatientDashboard({origin,account,onLogout,demo}:DashboardProps){
 const api=useMemo(()=>demo?demo.patient:patientApi(origin!,account.id),[demo,origin,account.id]);
 const clinical=useMemo(()=>origin?careApi(origin,account.id,['patient']):null,[origin,account.id]);const medical=demo?demo.care:clinical!;const lock=useRef(false),readVersion=useRef(0),readingRef=useRef(false);
 const [reading,setReading]=useState(false);
 const [cancelReasons,setCancelReasons]=useState<Record<string,string>>({});
 const scroll=useRef<ComponentRef<typeof ScrollView>>(null);
 const [tab,setTab]=useState<Tab>('home'),[data,setData]=useState<Data|null>(null),[query,setQuery]=useState(''),[more,setMore]=useState(false),[writing,setBusy]=useState(false),[message,setMessage]=useState(''),[center,setCenter]=useState<string|undefined>(),[doctor,setDoctor]=useState<Doctor|null>(null);
 async function run(action:()=>Promise<void>){if(lock.current||readingRef.current)return;lock.current=true;setBusy(true);setMessage('');try{await action()}catch{setData(null);setDoctor(null);setMessage('تعذر إكمال الطلب. حدّث القائمة قبل إعادة أي حجز.')}finally{lock.current=false;setBusy(false)}}
 async function load(next:Tab,search='',centerId?:string){const version=++readVersion.current;setTab(next);setData(null);setDoctor(null);setMore(false);setCenter(centerId);scroll.current?.scrollTo({y:0,animated:false});
 if(next==='home'||next==='more'||next==='talk'||next==='ambulance'||isCare(next))return;
 if(next==='nearby')return;
 if(next==='doctors'){const p=await api.doctors(search,centerId);if(version!==readVersion.current)return;setData({kind:next,items:p.items});setMore(p.more)}
 else if(next==='centers'){const p=await api.centers(search);if(version!==readVersion.current)return;setData({kind:next,items:p.items});setMore(p.more)}
 else if(next==='bookings'){const p=await api.bookings();if(version!==readVersion.current)return;setData({kind:next,items:p.items});setMore(p.more)}
 else if(next==='notices'){const p=await api.notices();if(version!==readVersion.current)return;setData({kind:next,items:p.items});setMore(p.more)}
 else if(next==='queue'){const p=await api.queue();if(version!==readVersion.current)return;setData({kind:next,items:p.items});setMore(p.more)}}
 function go(next:Tab){
  if(lock.current)return;
  if(readingRef.current&&next===tab)return;
  Keyboard.dismiss();setCancelReasons({});setQuery('');setMessage('');
  readingRef.current=true;setReading(true);
  const pending=load(next),version=readVersion.current;
  void pending.catch(()=>{if(version===readVersion.current){setData(null);setMessage('تعذر إكمال الطلب. حدّث القائمة قبل إعادة أي حجز.')}}).finally(()=>{
   if(version===readVersion.current){readingRef.current=false;setReading(false)}
  });
 }
 function findNearby(){void run(async()=>{
  await load('nearby');
  if(demo){const [items,centers]=await parallelReads(()=>api.nearby(0,0),()=>api.nearbyCenters(0,0));setData({kind:'nearby',items,centers});return}
  const permission=await Location.requestForegroundPermissionsAsync();
  if(!permission.granted){setMessage('لم يُمنح إذن الموقع. يمكنك البحث عن الأطباء بالاسم.');return}
  if(!await Location.hasServicesEnabledAsync()){setMessage('فعّل خدمات الموقع في إعدادات الهاتف.');return}
  const {coords}=await Location.getCurrentPositionAsync({accuracy:Location.Accuracy.Balanced});
  // Both POST endpoints are read-only location searches; POST keeps coordinates out of URLs.
  // Each retains its own before/after session checks; never use this for booking mutations.
  const [items,centers]=await parallelReads(()=>api.nearby(coords.latitude,coords.longitude),()=>api.nearbyCenters(coords.latitude,coords.longitude));
  setData({kind:'nearby',items,centers});
 })}
 function cancelBooking(b:Booking){
  const reason=cancelReasons[b.id]?.trim();if(!reason)return;Keyboard.dismiss();
  Alert.alert('تأكيد إلغاء الحجز','هل تريد إلغاء موعد '+(b.provider||'الطبيب')+' بتاريخ '+b.day+'؟',[{text:'الاحتفاظ بالحجز',style:'cancel'},{text:'إلغاء الحجز',style:'destructive',onPress:()=>void run(async()=>{await api.cancel(b,reason);setCancelReasons({});await load('bookings');setMessage(demo?'أُلغي الحجز الوهمي.':'تم إلغاء الحجز بنجاح.')})}]);
 }
 function logout(){void run(async()=>{
  try{if(!demo&&origin)await removeStagePush(careApi(origin,account.id,['patient']))}catch{/* Server-side session deletion revokes session-owned devices. */}
  try{await onLogout()}catch{setData(null);setDoctor(null);setMessage('تعذر تأكيد تسجيل الخروج من الخادم. تحقق من الاتصال ثم أعد المحاولة.')}
 })}
 const directory=tab==='doctors'||tab==='centers';
 const busy=writing||reading;
 return {writing,api,clinical,medical,cancelReasons,setCancelReasons,scroll,tab,data,query,setQuery,more,busy,message,setMessage,center,doctor,setDoctor,run,load,go,findNearby,cancelBooking,logout,directory};
}
