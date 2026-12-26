import type {ReactNode} from 'react';
import {View,Text,Pressable,StyleSheet} from 'react-native';
import {MedicalIcon,ServiceCard,SectionHeading,PatientAction,colors} from '@hader/mobile-shared/design';
import {labels,services,type Tab} from '../features/dashboard-config';
import {dashboardStyles as s} from '../styles/dashboard.styles';

export function PatientHome({account,busy,go,talk}:{account:{full_name:string};busy:boolean;go:(tab:Tab)=>void;talk?:ReactNode}){
 const tiles=(items:typeof services)=><View style={h.grid}>{items.map(t=><View key={t.id} style={h.tile}><ServiceCard title={labels[t.id]} description={t.description} icon={t.icon} disabled={busy} onPress={()=>go(t.id)} tile/></View>)}</View>;
 return <>
 <View style={h.greeting}><Text style={h.greetingLabel}>أهلاً بك</Text><Text style={h.greetingName}>{account.full_name}</Text><Text style={h.nearbyText}>اللي تحتاجه، حاضر يمّك.</Text></View>
 <View style={s.shortcuts}><View style={s.shortcut}><PatientAction label="حجوزاتي" icon="bookings" secondary disabled={busy} onPress={()=>go("bookings")}/></View><View style={s.shortcut}><PatientAction label="الدور الإلكتروني" icon="queue" secondary disabled={busy} onPress={()=>go("queue")}/></View></View>
 <SectionHeading title="الخدمات الطبية"/>
 {tiles(services.slice(0,4))}
 <Pressable accessibilityRole="button" accessibilityLabel="أقرب طبيب إليّ" disabled={busy} onPress={()=>go('nearby')} style={({pressed})=>[h.nearby,(busy||pressed)&&{opacity:.65}]}><View style={h.locator}><MedicalIcon name="pin" size={32} color={colors.teal}/></View><View style={{flex:1,gap:5}}><Text style={h.nearbyTitle}>أقرب طبيب إليّ</Text><Text style={h.nearbyText}>اعثر على الأطباء حسب المسافة وافتح الاتجاهات</Text></View></Pressable>
 {talk}
 <SectionHeading title="ملفك وخدماتك"/>{tiles(services.slice(4))}
 </>;
}
const h=StyleSheet.create({greeting:{gap:8,padding:24,backgroundColor:colors.pale,borderRadius:28,borderWidth:1,borderColor:colors.border},greetingLabel:{fontSize:15,color:colors.muted,textAlign:"right"},greetingName:{fontSize:28,fontWeight:"800",color:colors.ink,textAlign:"right"},grid:{flexDirection:'row-reverse',flexWrap:'wrap',gap:12},tile:{flexBasis:'46%',flexGrow:1,minWidth:132},nearby:{flexDirection:'row-reverse',alignItems:'center',gap:12,backgroundColor:colors.pale,borderColor:colors.border,borderWidth:1,padding:18,borderRadius:26},locator:{width:62,height:62,alignItems:'center',justifyContent:'center',backgroundColor:'white',borderRadius:20},nearbyTitle:{fontSize:18,fontWeight:'900',textAlign:'right',color:colors.ink},nearbyText:{fontSize:13,lineHeight:20,color:colors.muted,textAlign:'right'}});
