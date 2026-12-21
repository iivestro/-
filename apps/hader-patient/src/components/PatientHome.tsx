import type {ReactNode} from 'react';
import {View,Text,Pressable,StyleSheet} from 'react-native';
import {LinearGradient} from 'expo-linear-gradient';
import {MedicalIcon,ServiceCard,SectionHeading,PatientAction,colors} from '@hader/mobile-shared/design';
import {labels,services,type Tab} from '../features/dashboard-config';
import {dashboardStyles as s} from '../styles/dashboard.styles';

export function PatientHome({account,busy,go,talk}:{account:{full_name:string};busy:boolean;go:(tab:Tab)=>void;talk?:ReactNode}){
 const tiles=(items:typeof services)=><View style={h.grid}>{items.map(t=><View key={t.id} style={h.tile}><ServiceCard title={labels[t.id]} description={t.description} icon={t.icon} disabled={busy} onPress={()=>go(t.id)} tile/></View>)}</View>;
 return <>
 <LinearGradient colors={['#0c9cb0','#116382','#103551']} start={{x:1,y:0}} end={{x:0,y:1}} style={[s.hero,h.hero]}><View style={s.heroRing}/><View style={s.heroIcon}><MedicalIcon name="pulse" size={34} color="#d4faf1"/></View><Text style={s.heroKicker}>أهلاً بك</Text><Text style={s.heroTitle}>{account.full_name}</Text><Text style={s.heroText}>احجز موعدك أو اطلب الرعاية التي تحتاجها.</Text></LinearGradient>
 <View style={s.shortcuts}><View style={s.shortcut}><PatientAction label="حجوزاتي" icon="bookings" secondary disabled={busy} onPress={()=>go("bookings")}/></View><View style={s.shortcut}><PatientAction label="الدور الإلكتروني" icon="queue" secondary disabled={busy} onPress={()=>go("queue")}/></View></View>
 <SectionHeading title="الأطباء والمراكز"/>
 <Pressable accessibilityRole="button" accessibilityLabel="أقرب طبيب إليّ" disabled={busy} onPress={()=>go('nearby')} style={({pressed})=>[h.nearby,(busy||pressed)&&{opacity:.65}]}><View style={h.locator}><MedicalIcon name="pin" size={32} color={colors.teal}/></View><View style={{flex:1,gap:5}}><Text style={h.nearbyTitle}>أقرب طبيب إليّ</Text><Text style={h.nearbyText}>اعثر على الأطباء حسب المسافة وافتح الاتجاهات</Text></View><MedicalIcon name="arrow" size={19}/></Pressable>
 {tiles(services.slice(0,2))}
 {talk}
 <SectionHeading title="الرعاية المنزلية"/>{tiles(services.slice(2,4))}
 <SectionHeading title="ملفك وخدماتك"/>{tiles(services.slice(4))}
 </>;
}
const h=StyleSheet.create({hero:{minHeight:168},grid:{flexDirection:'row-reverse',flexWrap:'wrap',gap:10},tile:{flexBasis:'46%',flexGrow:1,minWidth:132},nearby:{flexDirection:'row-reverse',alignItems:'center',gap:12,backgroundColor:'#dff4f7',borderColor:'#a5d3de',borderWidth:1,padding:16,borderRadius:24},locator:{width:62,height:62,alignItems:'center',justifyContent:'center',backgroundColor:'white',borderRadius:20},nearbyTitle:{fontSize:18,fontWeight:'900',textAlign:'right',color:colors.ink},nearbyText:{fontSize:13,lineHeight:20,color:colors.muted,textAlign:'right'}});
