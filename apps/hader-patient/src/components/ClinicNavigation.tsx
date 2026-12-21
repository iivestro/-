import {Alert,Linking,View} from 'react-native';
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

export function ClinicNavigation({point,disabled=false}:{point:ClinicPoint;disabled?:boolean}){
 const links=clinicNavigationLinks(point);
 if(!links)return null;
 async function open(url:string){try{await Linking.openURL(url)}catch{Alert.alert('تعذر فتح الملاحة','تأكد من توفر التطبيق أو متصفح الإنترنت.')}} 
 return <View style={{gap:8}}><PatientLine>الاتجاهات إلى العيادة</PatientLine><View style={{flexDirection:'row-reverse',flexWrap:'wrap',gap:8}}>
 <View style={{flexGrow:1,flexBasis:130}}><PatientAction label="خرائط Google" icon="pin" secondary disabled={disabled} onPress={()=>void open(links.google)}/></View>
 <View style={{flexGrow:1,flexBasis:130}}><PatientAction label="Waze" icon="pin" secondary disabled={disabled} onPress={()=>void open(links.waze)}/></View></View></View>;
}
