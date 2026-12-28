import {useEffect,useMemo,useRef,useState} from 'react';
import {Alert} from 'react-native';
import * as Location from 'expo-location';
import {requireNativeModule} from 'expo';
import {ambulanceApi,validAmbulancePhone,type Hospital} from '@hader/mobile-shared/ambulance';
import {PatientAction,PatientPanel,PatientLine,PatientField,ProfileRow,SectionHeading,ServiceCard} from '@hader/mobile-shared/design';

export function Ambulance({origin,account,onBack}:{origin:string;account:{id:string;full_name:string};onBack:()=>void}){
 const api=useMemo(()=>ambulanceApi(origin,account.id,'patient'),[origin,account.id]);
 const [hospitals,setHospitals]=useState<Hospital[]>([]),[selected,setSelected]=useState(''),[name,setName]=useState(account.full_name),[phone,setPhone]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const lock=useRef(false);
 async function run(task:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setMessage('');try{await task()}catch{setMessage('تعذر إكمال العملية. لا تنتظر التطبيق في حالة الطوارئ.')}finally{lock.current=false;setBusy(false)}}
 useEffect(()=>{void run(async()=>{const items=await api.hospitals();setHospitals(items);if(items.length===1&&items[0])setSelected(items[0].id)})},[api]);
 function send(){Alert.alert('مشاركة موقعك','سيُرسل اسمك وموقعك الحالي إلى جهة الإسعاف المختارة. إرسال الطلب لا يعني أن سيارة الإسعاف تحركت.',[{text:'إلغاء',style:'cancel'},{text:'موافق، إرسال الموقع',onPress:()=>void run(async()=>{
  const permission=await Location.requestForegroundPermissionsAsync();if(permission.status!=='granted')throw new Error('No location permission');
  const point=await Location.getCurrentPositionAsync({accuracy:Location.Accuracy.High});
  const result=await api.send(selected,name,point.coords.latitude,point.coords.longitude);setPhone(result.phone);
 })}])}
 return <PatientPanel><ProfileRow icon="ambulance" title="اطلب إسعاف الآن"/><PatientLine>في الحالات الطارئة اتصل بخدمات الطوارئ مباشرة، ولا تنتظر استجابة التطبيق.</PatientLine>
 {phone?<><SectionHeading title="تم تسجيل طلبك"/><PatientLine>اتصل بجهة الإسعاف لتأكيد الاستجابة. لم يتم تأكيد تحرك سيارة الإسعاف.</PatientLine><ProfileRow title={phone}/><PatientAction label="الاتصال بالإسعاف" disabled={busy} onPress={()=>void run(async()=>{await api.check();if(!validAmbulancePhone(phone))throw new Error('Invalid phone');await requireNativeModule<{dialAmbulance(phone:string):Promise<void>}>('HaderVisitMaps').dialAmbulance(phone)})}/></>:<>
 {!busy&&!hospitals.length&&<PatientLine>لا توجد جهة إسعاف معتمدة ومتاحة في محافظتك حالياً.</PatientLine>}
 {hospitals.map(h=><ServiceCard key={h.id} title={h.name} description={selected===h.id?'تم الاختيار':'اختر جهة الإسعاف'} icon="ambulance" disabled={busy} onPress={()=>setSelected(h.id)}/>)}
 <PatientField label="اسم المراجع" value={name} onChange={setName} maxLength={150} disabled={busy}/>
 <PatientAction label="إرسال موقعي وطلب الإسعاف" icon="pin" disabled={busy||!selected||name.trim().length<2} onPress={send}/>
 </>}
 {!!message&&<PatientLine>{message}</PatientLine>}<PatientAction label="العودة إلى الرئيسية" secondary disabled={busy} onPress={onBack}/></PatientPanel>
}
