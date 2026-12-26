import {LinearGradient} from 'expo-linear-gradient';
import type {ReactNode} from 'react';
import {View,Text,StyleSheet,useWindowDimensions} from 'react-native';
import {MedicalIcon,ServiceCard,SectionHeading,PatientAction,colors} from '@hader/mobile-shared/design';
import {labels,services,type Tab} from '../features/dashboard-config';
import {dashboardStyles as s} from '../styles/dashboard.styles';

export function PatientHome({account,busy,go,talk}:{account:{full_name:string};busy:boolean;go:(tab:Tab)=>void;talk?:ReactNode}){
 const {width}=useWindowDimensions();
 const tileWidth=width<350?'47%':'31%';
 const tiles=(items:typeof services)=><View style={h.grid}>{items.map(t=><View key={t.id} style={[h.tile,{flexBasis:tileWidth}]}><ServiceCard title={labels[t.id]} description={t.description} icon={t.icon} disabled={busy} onPress={()=>go(t.id)} tile/></View>)}</View>;
 return <>
 <LinearGradient colors={[colors.navy,colors.teal]} style={h.greeting}><View style={h.greetingIcon}><MedicalIcon name="account" size={30}/></View><View style={{flex:1,gap:5}}><Text style={h.greetingLabel}>أهلاً بك</Text><Text style={h.greetingName}>{account.full_name}</Text><Text style={h.greetingLabel}>اللي تحتاجه، حاضر يمّك.</Text></View></LinearGradient>
 <View style={s.shortcuts}><View style={s.shortcut}><PatientAction label="حجوزاتي" icon="bookings" secondary disabled={busy} onPress={()=>go("bookings")}/></View><View style={s.shortcut}><PatientAction label="الدور الإلكتروني" icon="queue" secondary disabled={busy} onPress={()=>go("queue")}/></View></View>
 <ServiceCard title="اطلب إسعاف الآن" description="إرسال الموقع والتواصل مع الإسعاف" icon="ambulance" urgent disabled={busy} onPress={()=>go('ambulance')}/>
 <SectionHeading title="الخدمات الطبية" icon="pulse"/>
 <View style={h.grid}>{services.slice(0,5).map(t=><View key={t.id} style={[h.tile,{flexBasis:tileWidth}]}><ServiceCard title={labels[t.id]} description={t.description} icon={t.icon} disabled={busy} onPress={()=>go(t.id)} tile/></View>)}
 <View style={[h.tile,{flexBasis:tileWidth}]}>{talk??<ServiceCard title="تحدث مع طبيب" description="خدمة المحادثة الطبية" icon="chat" disabled={busy} onPress={()=>go('talk')} tile/>}</View></View>
 <SectionHeading title="ملفك وخدماتك" icon="history"/>{tiles(services.slice(5))}
 </>;
}
const h=StyleSheet.create({greeting:{direction:'ltr',flexDirection:'row-reverse',alignItems:'center',gap:14,padding:18,backgroundColor:colors.pale,borderRadius:24,borderWidth:1,borderColor:colors.border},greetingIcon:{width:54,height:54,borderRadius:18,backgroundColor:colors.white,alignItems:'center',justifyContent:'center'},greetingLabel:{fontSize:13,color:'#D7F2EF',textAlign:'right'},greetingName:{fontSize:24,fontWeight:'800',color:colors.white,textAlign:'right'},grid:{direction:'ltr',flexDirection:'row-reverse',flexWrap:'wrap',gap:9},tile:{flexGrow:1,minWidth:85}});
