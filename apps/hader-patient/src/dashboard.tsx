import {StageNotifications,removeStagePush} from '@hader/mobile-shared/notifications';
import {careApi} from '@hader/mobile-shared/care';
import {PatientCare} from './care';
import {useRef,useState} from 'react';
import {View,Text,Pressable,ScrollView,StyleSheet,TextInput,Image} from 'react-native';
import {patientApi,type Doctor,type Center,type Booking,type Notice,type Queue} from '@hader/mobile-shared/patient';
type Tab='home'|'doctors'|'centers'|'bookings'|'notices'|'queue';
type Data={kind:'doctors';items:Doctor[]}|{kind:'centers';items:Center[]}|{kind:'bookings';items:Booking[]}|{kind:'notices';items:Notice[]}|{kind:'queue';items:Queue[]};
const labels:Record<Tab,string>={home:'الرئيسية',doctors:'الأطباء',centers:'المراكز الطبية',bookings:'حجوزاتي',notices:'الإشعارات',queue:'الدور الإلكتروني'};
const status:Record<string,string>={pending:'بانتظار الموافقة',confirmed:'مؤكد',rejected:'مرفوض',cancelled:'ملغى',completed:'مكتمل',waiting:'في الانتظار',called:'حان دورك'};
function baghdadDay(offset:number){return new Date(Date.now()+3*3600000+offset*86400000).toISOString().slice(0,10)}
export function PatientDashboard({origin,account,onLogout}:{origin:string;account:{id:string;full_name:string};onLogout:()=>Promise<void>}){
 const api=patientApi(origin,account.id);const lock=useRef(false);
 const [tab,setTab]=useState<Tab>('home'),[data,setData]=useState<Data|null>(null),[query,setQuery]=useState(''),[more,setMore]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[center,setCenter]=useState<string|undefined>(),[doctor,setDoctor]=useState<Doctor|null>(null);
 async function run(action:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setMessage('');try{await action()}catch{setData(null);setDoctor(null);setMessage('تعذر إكمال الطلب أو التحقق من الجلسة. حدّث القائمة قبل إعادة أي حجز.')}finally{lock.current=false;setBusy(false)}}
 async function load(next:Tab,search='',centerId?:string){setTab(next);setData(null);setDoctor(null);setMore(false);setCenter(centerId);if(next==='home')return;
 if(next==='doctors'){const p=await api.doctors(search,centerId);setData({kind:next,items:p.items});setMore(p.more)}
 else if(next==='centers'){const p=await api.centers(search);setData({kind:next,items:p.items});setMore(p.more)}
 else if(next==='bookings'){const p=await api.bookings();setData({kind:next,items:p.items});setMore(p.more)}
 else if(next==='notices'){const p=await api.notices();setData({kind:next,items:p.items});setMore(p.more)}
 else {const p=await api.queue();setData({kind:next,items:p.items});setMore(p.more)}}
 function go(next:Tab){setQuery('');void run(()=>load(next))}
 return <View style={s.root}><ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled"><View style={s.hero}><Text style={s.heroTitle}>أهلاً بك، {account.full_name}</Text><Text style={s.heroText}>رعايتك الصحية الشاملة أقرب إليك، دائماً.</Text><Text style={s.heroText}>نسخة اختبار — بيانات وهمية فقط</Text><Image accessibilityLabel="طبيبان مع علم العراق" source={require('../assets/hader-care.webp')} resizeMode="cover" style={{width:'100%',aspectRatio:2,borderRadius:14}}/></View>
 <Text style={s.title}>{labels[tab]}</Text>
 {tab==='home'&&<>{(['doctors','centers','bookings','queue','notices'] as const).map(t=><Button key={t} label={labels[t]} disabled={busy} onPress={()=>go(t)}/>)}<PatientCare origin={origin} accountId={account.id}/></>}
 {(tab==='doctors'||tab==='centers')&&<><TextInput accessibilityLabel="البحث" placeholder="ابحث بالاسم..." style={s.input} value={query} onChangeText={setQuery} maxLength={150} editable={!busy}/><Button label="بحث" disabled={busy} onPress={()=>void run(()=>load(tab,query,center))}/></>}
 {tab!=='home'&&<Button label="تحديث القائمة" disabled={busy} onPress={()=>void run(()=>load(tab,query,center))}/>}
 {data?.kind==='doctors'&&data.items.map(d=><View key={d.id} style={s.card}><Text style={s.title}>{d.name}</Text><Text style={s.muted}>{d.specialty}</Text><Button label="اختيار موعد" disabled={busy} onPress={()=>setDoctor(d)}/></View>)}
 {doctor&&<View style={s.card}><Text style={s.title}>طلب موعد مع {doctor.name}</Text>{[0,1].map(offset=><Button key={offset} label={(offset===0?'اليوم: ':'غداً: ')+baghdadDay(offset)} disabled={busy} onPress={()=>void run(async()=>{await api.book(doctor,baghdadDay(offset));await load('bookings');setMessage('تم إرسال طلب الحجز إلى الخادم التجريبي.')})}/>)}</View>}
 {data?.kind==='centers'&&data.items.map(c=><View key={c.id} style={s.card}><Text style={s.title}>{c.name}</Text><Text style={s.muted}>{c.address}</Text><Button label="أطباء المركز" disabled={busy} onPress={()=>{setQuery('');void run(()=>load('doctors','',c.id))}}/></View>)}
 {data?.kind==='bookings'&&data.items.map(b=><View key={b.id} style={s.card}><Text style={s.title}>{status[b.status]??b.status}</Text><Text style={s.muted}>{b.day}{b.time?' — '+new Date(b.time).toLocaleString('ar-IQ',{timeZone:'Asia/Baghdad'}):''}</Text></View>)}
 {tab==='notices'&&<StageNotifications origin={origin} accountId={account.id} roles={['patient']} projectId={process.env.EXPO_PUBLIC_HADER_PATIENT_EAS_PROJECT_ID} disabled={busy}/>}
 {data?.kind==='notices'&&data.items.map(n=><View key={n.id} style={s.card}><Text style={s.title}>{n.title||'إشعار'}</Text><Text style={s.muted}>{n.body}</Text>{!n.read&&<Button label="تحديد كمقروء" disabled={busy} onPress={()=>void run(async()=>{await api.markRead(n.id);await load('notices')})}/>}</View>)}
 {data?.kind==='queue'&&data.items.map(q=><View key={q.id} style={s.card}><Text style={s.title}>{q.provider}</Text><Text style={s.muted}>رقمك: {q.number} — أمامك {q.ahead} — {status[q.status]??q.status}</Text></View>)}
 {data&&data.items.length===0&&<Text style={s.muted}>لا توجد نتائج.</Text>}{more&&<Text style={s.muted}>تُعرض الصفحة الأولى فقط؛ استخدم البحث عند توفره.</Text>}
 <Text accessibilityLiveRegion="polite" style={s.muted}>{busy?'جاري الاتصال...':message}</Text><Button label="تسجيل الخروج" disabled={busy} onPress={()=>void run(async()=>{try{await removeStagePush(careApi(origin,account.id,['patient']))}finally{await onLogout()}})}/></ScrollView><View style={s.nav}>{(['home','bookings','queue','notices'] as const).map(t=><Pressable key={t} accessibilityRole="button" accessibilityState={{selected:tab===t}} disabled={busy} onPress={()=>go(t)} style={[s.navItem,tab===t&&{backgroundColor:'#008c9f'}]}><Text style={s.navText}>{labels[t]}</Text></Pressable>)}</View></View>
}
function Button({label,disabled,onPress}:{label:string;disabled:boolean;onPress:()=>void}){return <Pressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[s.button,disabled&&{opacity:.5}]}><Text style={s.buttonText}>{label}</Text></Pressable>}
const s=StyleSheet.create({root:{flex:1},content:{padding:14,gap:12},hero:{padding:20,borderRadius:24,backgroundColor:'#075f7b',gap:8},heroTitle:{fontSize:24,color:'white',fontWeight:'900',textAlign:'right'},heroText:{color:'white',textAlign:'right'},title:{fontSize:18,fontWeight:'800',color:'#103c50',textAlign:'right'},muted:{color:'#426575',textAlign:'right',lineHeight:24},card:{backgroundColor:'white',borderColor:'#c1e5ec',borderWidth:1,borderRadius:20,padding:16,gap:8},button:{backgroundColor:'#075f7b',padding:14,borderRadius:12,minHeight:48,justifyContent:'center'},buttonText:{color:'white',fontWeight:'700',textAlign:'center'},input:{backgroundColor:'white',borderColor:'#a9d3de',borderWidth:1,borderRadius:12,padding:12,textAlign:'right',minHeight:48},nav:{flexDirection:'row-reverse',padding:6,backgroundColor:'#04374e',borderRadius:20,margin:10,gap:4},navItem:{flex:1,minHeight:52,alignItems:'center',justifyContent:'center',borderRadius:14,padding:4},navText:{fontSize:12,color:'white',textAlign:'center'}});
