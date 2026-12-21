import {View,Text} from 'react-native';
import {LinearGradient} from 'expo-linear-gradient';
import {MedicalIcon,ServiceCard,SectionHeading,PatientAction} from '@hader/mobile-shared/design';
import {labels,services,type Tab} from '../features/dashboard-config';
import {dashboardStyles as s} from '../styles/dashboard.styles';

export function PatientHome({account,busy,go}:{account:{full_name:string};busy:boolean;go:(tab:Tab)=>void}){
 return <><LinearGradient colors={['#0b87a3','#0b5478','#102e46']} start={{x:1,y:0}} end={{x:0,y:1}} style={s.hero}><View style={s.heroRing}/><View style={s.heroIcon}><MedicalIcon name="pulse" size={34} color="#c7f6e8"/></View><Text style={s.heroKicker}>أهلاً بك</Text><Text style={s.heroTitle}>{account.full_name}</Text><Text style={s.heroText}>صحتك أولويتنا، اختر الخدمة التي تحتاجها.</Text></LinearGradient>
 <View style={s.shortcuts}><View style={s.shortcut}><PatientAction label="حجوزاتي" icon="bookings" secondary disabled={busy} onPress={()=>go("bookings")}/></View><View style={s.shortcut}><PatientAction label="الدور الإلكتروني" icon="queue" secondary disabled={busy} onPress={()=>go("queue")}/></View></View>
 <SectionHeading title="ابحث عن الرعاية"/><ServiceCard title="أقرب طبيب إليّ" description="اعرض الأطباء حسب المسافة من موقعك" icon="pin" disabled={busy} onPress={()=>go("nearby")}/><View style={{flexDirection:'row-reverse',flexWrap:'wrap',gap:10}}>{services.slice(0,4).map(t=><View key={t.id} style={{flexBasis:'46%',flexGrow:1,minWidth:132}}><ServiceCard title={labels[t.id]} description={t.description} icon={t.icon} disabled={busy} onPress={()=>go(t.id)} tile/></View>)}</View>
 <SectionHeading title="رعايتك المستمرة"/>{services.slice(4).map(t=><ServiceCard key={t.id} title={labels[t.id]} description={t.description} icon={t.icon} urgent={t.urgent} disabled={busy} onPress={()=>go(t.id)}/>)}</>;
}
