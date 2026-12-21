import {Alert,View} from 'react-native';
import {requireNativeModule} from 'expo';
import {PatientAction,PatientLine} from '@hader/mobile-shared/design';

export type ClinicPoint={latitude?:number;longitude?:number};
export function clinicNavigationLinks({latitude,longitude}:ClinicPoint){
 if(typeof latitude!=='number'||typeof longitude!=='number'||!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180)return null;
 const destination=encodeURIComponent(latitude+','+longitude);
 return {
  google:'https://www.google.com/maps/dir/?api=1&destination='+destination+'&dir_action=navigate',
  waze:'https://waze.com/ul?ll='+destination+'&navigate=yes&utm_source=hader',
 };
}

type ClinicMapsNative={
 openClinic(latitude:number,longitude:number):Promise<void>;
 openVisitWaze(latitude:number,longitude:number):Promise<void>;
};
export function ClinicNavigation({point,disabled=false}:{point:ClinicPoint;disabled?:boolean}){
 const {latitude,longitude}=point;
 if(typeof latitude!=='number'||typeof longitude!=='number'||!clinicNavigationLinks(point))return null;
 async function open(provider:'google'|'waze',lat:number,lon:number){
  try{
   const native=requireNativeModule<ClinicMapsNative>('HaderVisitMaps');
   if(provider==='waze')await native.openVisitWaze(lat,lon);
   else await native.openClinic(lat,lon);
  }catch{Alert.alert('تعذر فتح الملاحة','تأكد من توفر التطبيق أو متصفح الإنترنت.')}
 }
 return <View style={{gap:8}}><PatientLine>الاتجاهات إلى العيادة</PatientLine><View style={{flexDirection:'row-reverse',flexWrap:'wrap',gap:8}}>
 <View style={{flexGrow:1,flexBasis:130}}><PatientAction label="خرائط Google" icon="pin" secondary disabled={disabled} onPress={()=>void open('google',latitude,longitude)}/></View>
 <View style={{flexGrow:1,flexBasis:130}}><PatientAction label="Waze" icon="pin" secondary disabled={disabled} onPress={()=>void open('waze',latitude,longitude)}/></View></View></View>;
}
