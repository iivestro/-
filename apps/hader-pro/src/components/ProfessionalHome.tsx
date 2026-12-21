import {useEffect,useState} from 'react';
import {View,Text,StyleSheet} from 'react-native';
import {LinearGradient} from 'expo-linear-gradient';
import {MedicalIcon,ServiceCard,SectionHeading,PatientAction as Action,PatientPanel,PatientLine,colors} from '@hader/mobile-shared/design';
import {txt,type Row,type careApi} from '@hader/mobile-shared/care';
import {names,icons,descriptions,type Mode} from '../features/dashboard-config';
import {dashboardStyles as s} from '../styles/dashboard.styles';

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
 ].map(([label,value])=><View key={label} style={{flexBasis:'46%',flexGrow:1,backgroundColor:label==='طلبات معلقة'?'#fff3df':label==='الكشفية (د.ع)'?'#e4f4ef':colors.pale,borderRadius:16,padding:14,gap:5,minHeight:94}}><Text style={{fontSize:22,fontWeight:'900',color:label==='طلبات معلقة'?'#805911':colors.teal,textAlign:'right'}}>{value||'—'}</Text><Text style={{fontSize:12,color:colors.muted,textAlign:'right'}}>{label}</Text></View>)}
 </View></PatientPanel>)}
 {more&&<PatientLine>تُعرض أول 50 عيادة مرتبطة بالحساب.</PatientLine>}</>;
}

export function ProfessionalHome({account,busy,go,tabs,clinical,openHours}:{account:{full_name:string;role?:string};busy:boolean;go:(mode:Mode)=>void;tabs:Mode[];clinical?:Pick<ReturnType<typeof careApi>,'clinicSummary'>|null;openHours?:()=>void}){
 const tiles=(modes:Mode[])=><View style={h.grid}>{modes.filter(t=>tabs.includes(t)).map(t=><View key={t} style={h.tile}><ServiceCard title={names[t]} description={descriptions[t]} icon={icons[t]} disabled={busy} onPress={()=>go(t)} tile/></View>)}</View>;
 const clinic=tabs.some(t=>t==='bookings'||t==='queue')||!!openHours;
 const representatives=tabs.some(t=>t==='slots'||t==='visits');
 return <><LinearGradient colors={['#07849f','#175778','#102b47']} start={{x:1,y:0}} end={{x:0,y:1}} style={[s.hero,h.hero]}><View style={h.ring}/><View style={s.heroIcon}><MedicalIcon name="pulse" color="#d5f7ff" size={36}/></View><Text style={s.heroKicker}>حاضر برو • لوحة العمل</Text><Text style={s.heroTitle}>{account.full_name}</Text><Text style={s.heroText}>المواعيد والمهام اليومية في مكان واحد.</Text></LinearGradient>
 {clinical&&['doctor','center_doctor','medical_center'].includes(account.role??'')&&<ClinicSummary api={clinical}/>}
 {clinic&&<><SectionHeading title="العيادة والمراجعون"/>{tiles(['bookings','queue'])}{openHours&&<ServiceCard title="الدوام وسعة الحجوزات" description="اضبط ساعات العمل والفترات المتاحة للحجز" icon="clock" disabled={busy} onPress={openHours}/>}</>}
 {representatives&&<><SectionHeading title="تنظيم زيارات المندوبين"/>{tiles(['slots','visits'])}</>}
 {tabs.includes('home')&&<><SectionHeading title="الخدمات المنزلية"/><ServiceCard title={names.home} description={descriptions.home} icon={icons.home} disabled={busy} onPress={()=>go('home')}/></>}
 <SectionHeading title="المتابعة"/><View style={s.shortcuts}><View style={s.shortcut}><Action label="الإشعارات" icon="notices" secondary disabled={busy} onPress={()=>go('notices')}/></View><View style={s.shortcut}><Action label="الدعم" icon="support" secondary disabled={busy} onPress={()=>go('support')}/></View></View></>;
}
const h=StyleSheet.create({hero:{minHeight:166,overflow:'hidden'},ring:{position:'absolute',left:-42,bottom:-100,width:206,height:206,borderRadius:103,borderWidth:22,borderColor:'#ffffff10'},grid:{flexDirection:'row-reverse',flexWrap:'wrap',gap:10},tile:{flexBasis:'46%',flexGrow:1,minWidth:132}});
