import {LinearGradient} from 'expo-linear-gradient';
import {useEffect,useState} from 'react';
import {View,Text,StyleSheet} from 'react-native';
import {ServiceCard,SectionHeading,PatientAction as Action,PatientPanel,PatientLine,colors} from '@hader/mobile-shared/design';
import {txt,type Row,type careApi} from '@hader/mobile-shared/care';
import {CenterOverview} from '../features/CenterOverview';
import {names,icons,descriptions,type Mode} from '../features/dashboard-config';

function ClinicSummary({api}:{api:Pick<ReturnType<typeof careApi>,'clinicSummary'>}){
 const [rows,setRows]=useState<Row[]|null>(null),[failed,setFailed]=useState(false),[more,setMore]=useState(false),[attempt,setAttempt]=useState(0);
 useEffect(()=>{let active=true;setFailed(false);setRows(null);void api.clinicSummary().then(result=>{if(active){setRows(result.items);setMore(result.more)}}).catch(()=>{if(active)setFailed(true)});return ()=>{active=false}},[api,attempt]);
 return <><SectionHeading title="ملخص العمل اليوم"/>
 {failed?<PatientPanel><PatientLine>تعذر تحميل مؤشرات العيادة.</PatientLine><Action label="إعادة تحميل المؤشرات" secondary onPress={()=>setAttempt(v=>v+1)}/></PatientPanel>:rows===null?<PatientLine>جاري تحميل المؤشرات...</PatientLine>:rows.length===0?<PatientLine>لا توجد عيادات مرتبطة بهذا الحساب.</PatientLine>:rows.map(r=><PatientPanel key={txt(r.doctor_id)}><Text style={{fontWeight:'800',fontSize:17,color:colors.ink,textAlign:'right'}}>{txt(r.doctor__full_name)}</Text><View style={{flexDirection:'row-reverse',flexWrap:'wrap',gap:8}}>
 {[
  ['مراجعو اليوم',txt(r.today_patients)],
  ['طلبات معلقة',txt(r.pending_count)],
  ['مواعيد مكتملة اليوم',txt(r.completed_today)],
  ['الكشفية (د.ع)',txt(r.consultation_fee)||'غير محددة'],
 ].map(([label,value])=><View key={label} style={{flexBasis:'46%',flexGrow:1,backgroundColor:label==='طلبات معلقة'?'#fff3df':label==='الكشفية (د.ع)'?'#e4f4ef':colors.pale,borderRadius:20,padding:16,gap:8,minHeight:110}}><Text style={{fontSize:26,fontWeight:'900',color:label==='طلبات معلقة'?'#805911':colors.teal,textAlign:'right'}}>{value||'—'}</Text><Text style={{fontSize:12,color:colors.muted,textAlign:'right'}}>{label}</Text></View>)}
 </View></PatientPanel>)}
 {more&&<PatientLine>تُعرض أول 50 عيادة مرتبطة بالحساب.</PatientLine>}</>;
}

export function ProfessionalHome({account,busy,go,tabs,clinical,openHours}:{account:{full_name:string;role?:string};busy:boolean;go:(mode:Mode)=>void;tabs:Mode[];clinical?:Pick<ReturnType<typeof careApi>,'clinicSummary'|'centerOverview'>|null;openHours?:()=>void}){
 const tiles=(modes:Mode[])=><View style={h.grid}>{modes.filter(t=>tabs.includes(t)).map(t=><View key={t} style={h.tile}><ServiceCard title={names[t]} description={descriptions[t]} icon={icons[t]} disabled={busy} onPress={()=>go(t)} tile/></View>)}</View>;
 const clinic=tabs.some(t=>t==='bookings'||t==='queue')||!!openHours;
 const representatives=tabs.some(t=>t==='slots'||t==='visits');
 return <><LinearGradient colors={[colors.navy,colors.teal]} style={h.greeting}><Text style={h.greetingLabel}>حاضر برو • لوحة العمل</Text><Text style={h.greetingName}>{account.full_name}</Text><Text style={h.greetingLabel}>رعايتك، بإدارة أكثر احترافية.</Text></LinearGradient>
 {clinical&&account.role==='medical_center'&&<CenterOverview api={clinical}/>}
 {clinical&&['doctor','center_doctor'].includes(account.role??'')&&<ClinicSummary api={clinical}/>}
 {clinic&&<><SectionHeading title="العيادة والمراجعون" icon="doctors"/>{tiles(['bookings','queue'])}{openHours&&<ServiceCard title="الدوام وسعة الحجوزات" description={account.role==="medical_center"?"عرض ساعات العمل":"اضبط ساعات العمل والفترات المتاحة للحجز"} icon="clock" disabled={busy} onPress={openHours}/>}</>}
 {representatives&&<><SectionHeading title="المندوبين" icon="representative"/>{tiles(['slots','visits'])}</>}
 {tabs.includes('home')&&<><SectionHeading title="الخدمات المنزلية" icon="home"/><ServiceCard title={names.home} description={descriptions.home} icon={icons.home} disabled={busy} onPress={()=>go('home')}/></>}
 <SectionHeading title="الدعم" icon="support"/><ServiceCard title="الدعم" description="التواصل مع الدعم" icon="support" disabled={busy} onPress={()=>go('support')}/></>;
}
const h=StyleSheet.create({greeting:{gap:8,padding:24,backgroundColor:colors.pale,borderRadius:26,borderWidth:1,borderColor:colors.border},greetingLabel:{fontSize:15,color:'#D7F2EF',textAlign:"right"},greetingName:{fontSize:28,fontWeight:"800",color:colors.white,textAlign:"right"},grid:{direction:'ltr',flexDirection:'row-reverse',flexWrap:'wrap',gap:12},tile:{flexBasis:'46%',flexGrow:1,minWidth:132}});
