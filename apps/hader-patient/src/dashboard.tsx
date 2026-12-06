import {StageNotifications,removeStagePush} from '@hader/mobile-shared/notifications';
import {pushProjectId} from '@hader/mobile-shared/backend-build';
import {careApi} from '@hader/mobile-shared/care';
import {PatientCare,modeLabels,type CareMode} from './care';
import type {PatientDemo} from './demo';
import {colors,MedicalIcon,ServiceCard,SectionHeading,PatientAction,PatientPanel,PatientLine,PatientStatus,ProfileRow,EmptyState,type Glyph} from './design';
import {LinearGradient} from 'expo-linear-gradient';
import {useRef,useState,type ComponentRef} from 'react';
import * as Location from 'expo-location';
import {View,Text,Pressable,ScrollView,StyleSheet,TextInput,Image,Modal,ActivityIndicator,Alert,Keyboard,Platform} from 'react-native';
import {patientApi,canCancel,type NearbyDoctor,type Doctor,type Center,type Booking,type Notice,type Queue} from '@hader/mobile-shared/patient';
type DirectoryTab='nearby'|'doctors'|'centers'|'bookings'|'notices'|'queue';
type Tab='home'|'more'|DirectoryTab|CareMode;
type Data={kind:'nearby';items:NearbyDoctor[]}|{kind:'doctors';items:Doctor[]}|{kind:'centers';items:Center[]}|{kind:'bookings';items:Booking[]}|{kind:'notices';items:Notice[]}|{kind:'queue';items:Queue[]};
const labels:Record<Tab,string>={home:'الرئيسية',more:'المزيد',nearby:'أقرب طبيب إليّ',doctors:'الأطباء',centers:'المراكز الطبية',bookings:'حجوزاتي',notices:'الإشعارات',queue:'الدور الإلكتروني',...modeLabels};
const services: {id:Tab;description:string;icon:Glyph;urgent?:boolean}[]=[
 {id:'doctors',description:'ابحث عن طبيب واحجز موعدك',icon:'doctors'},
 {id:'centers',description:'استعرض المراكز والأطباء',icon:'centers'},
 {id:'lab',description:'اطلب الفحوصات وتابع النتائج',icon:'lab'},
 {id:'nursing',description:'رعاية تمريضية في منزلك',icon:'home'},
 {id:'chat',description:'',icon:'chat',urgent:true},
 {id:'history',description:'معلوماتك الصحية وتقاريرك الطبية',icon:'history'},
 {id:'offers',description:'عروض الأطباء والمراكز الطبية',icon:'offers'},
];
const nav: {id:Tab;label:string;icon:Glyph}[]=[{id:'home',label:'الرئيسية',icon:'main'},{id:'bookings',label:'حجوزاتي',icon:'bookings'},{id:'queue',label:'الدور',icon:'queue'},{id:'notices',label:'التنبيهات',icon:'notices'},{id:'more',label:'المزيد',icon:'more'}];
function isCare(t:Tab):t is CareMode{return Object.hasOwn(modeLabels,t)}
function baghdadDay(offset:number){return new Date(Date.now()+3*3600000+offset*86400000).toISOString().slice(0,10)}
type DashboardProps={account:{id:string;full_name:string};onLogout:()=>Promise<void>}&({origin:string;demo?:never}|{origin?:never;demo:PatientDemo});
export function PatientDashboard({origin,account,onLogout,demo}:DashboardProps){
 const api=demo?demo.patient:patientApi(origin!,account.id);
 const clinical=origin?careApi(origin,account.id,['patient']):null;const medical=demo?demo.care:clinical!;const lock=useRef(false);
 const [cancelReasons,setCancelReasons]=useState<Record<string,string>>({});
 const scroll=useRef<ComponentRef<typeof ScrollView>>(null);
 const [tab,setTab]=useState<Tab>('home'),[data,setData]=useState<Data|null>(null),[query,setQuery]=useState(''),[more,setMore]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[center,setCenter]=useState<string|undefined>(),[doctor,setDoctor]=useState<Doctor|null>(null);
 async function run(action:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setMessage('');try{await action()}catch{setData(null);setDoctor(null);setMessage('تعذر إكمال الطلب. حدّث القائمة قبل إعادة أي حجز.')}finally{lock.current=false;setBusy(false)}}
 async function load(next:Tab,search='',centerId?:string){setTab(next);setData(null);setDoctor(null);setMore(false);setCenter(centerId);scroll.current?.scrollTo({y:0,animated:false});
 if(next==='home'||next==='more'||isCare(next))return;
 if(next==='nearby')return;
 if(next==='doctors'){const p=await api.doctors(search,centerId);setData({kind:next,items:p.items});setMore(p.more)}
 else if(next==='centers'){const p=await api.centers(search);setData({kind:next,items:p.items});setMore(p.more)}
 else if(next==='bookings'){const p=await api.bookings();setData({kind:next,items:p.items});setMore(p.more)}
 else if(next==='notices'){const p=await api.notices();setData({kind:next,items:p.items});setMore(p.more)}
 else if(next==='queue'){const p=await api.queue();setData({kind:next,items:p.items});setMore(p.more)}}
 function go(next:Tab){Keyboard.dismiss();setCancelReasons({});setQuery('');void run(()=>load(next))}
 function findNearby(){void run(async()=>{
  await load('nearby');
  if(demo){setData({kind:'nearby',items:await api.nearby(0,0)});return}
  const permission=await Location.requestForegroundPermissionsAsync();
  if(!permission.granted){setMessage('لم يُمنح إذن الموقع. يمكنك البحث عن الأطباء بالاسم.');return}
  if(!await Location.hasServicesEnabledAsync()){setMessage('فعّل خدمات الموقع في إعدادات الهاتف.');return}
  const {coords}=await Location.getCurrentPositionAsync({accuracy:Location.Accuracy.Balanced});
  setData({kind:'nearby',items:await api.nearby(coords.latitude,coords.longitude)});
 })}
 function cancelBooking(b:Booking){
  const reason=cancelReasons[b.id]?.trim();if(!reason)return;Keyboard.dismiss();
  Alert.alert('تأكيد إلغاء الحجز','هل تريد إلغاء موعد '+(b.provider||'الطبيب')+' بتاريخ '+b.day+'؟',[{text:'الاحتفاظ بالحجز',style:'cancel'},{text:'إلغاء الحجز',style:'destructive',onPress:()=>void run(async()=>{await api.cancel(b,reason);setCancelReasons({});await load('bookings');setMessage(demo?'أُلغي الحجز الوهمي.':'تم إلغاء الحجز بنجاح.')})}]);
 }
 function logout(){void run(async()=>{try{if(!demo&&origin)await removeStagePush(careApi(origin,account.id,['patient']))}finally{await onLogout()}})}
 const directory=tab==='doctors'||tab==='centers';
 return <View style={s.root}>
 <View style={s.top}><View style={s.topBrand}><Image source={require('../assets/hader-logo.webp')} style={s.logo}/><View><Text style={s.brand}>حاضر</Text><Text style={s.topCaption}>الرعاية الصحية الرقمية</Text></View></View><Pressable accessibilityRole="button" accessibilityLabel="الإشعارات" disabled={busy} onPress={()=>go('notices')} style={s.topIcon}><MedicalIcon name="notices" size={23}/></Pressable></View>
 {demo&&<View style={s.demo}><Text style={s.demoText}>نسخة معاينة محلية • بيانات وهمية فقط</Text></View>}
 <ScrollView ref={scroll} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS==='ios'?'interactive':'on-drag'} automaticallyAdjustKeyboardInsets={Platform.OS==='ios'} showsVerticalScrollIndicator={false}>
 {tab==='home'&&<><LinearGradient colors={['#0c7e87','#075160','#073b4c']} start={{x:1,y:0}} end={{x:0,y:1}} style={s.hero}><View style={s.heroRing}/><View style={s.heroIcon}><MedicalIcon name="pulse" size={34} color="#c7f6e8"/></View><Text style={s.heroKicker}>أهلاً بك</Text><Text style={s.heroTitle}>{account.full_name}</Text><Text style={s.heroText}>صحتك أولويتنا، اختر الخدمة التي تحتاجها.</Text></LinearGradient>
 <View style={s.shortcuts}><View style={s.shortcut}><PatientAction label="حجوزاتي" icon="bookings" secondary disabled={busy} onPress={()=>go("bookings")}/></View><View style={s.shortcut}><PatientAction label="الدور الإلكتروني" icon="queue" secondary disabled={busy} onPress={()=>go("queue")}/></View></View>
 <SectionHeading title="تواصل طبي"/><ServiceCard title="تحدث مع طبيب طوارئ" description="" icon="chat" urgent disabled={busy} onPress={()=>go("chat")}/>
 <SectionHeading title="الخدمات الطبية" subtitle="احجز موعدك أو اطلب رعاية منزلية"/><ServiceCard title="أقرب طبيب إليّ" description="اعرض الأطباء حسب المسافة من موقعك" icon="pin" disabled={busy} onPress={()=>go("nearby")}/>{services.slice(0,4).map(t=><ServiceCard key={t.id} title={labels[t.id]} description={t.description} icon={t.icon} disabled={busy} onPress={()=>go(t.id)}/>)}
 <SectionHeading title="رعايتك المستمرة"/>{services.slice(5).map(t=><ServiceCard key={t.id} title={t.id==='chat'?'تحدث مع طبيب طوارئ':labels[t.id]} description={t.description} icon={t.icon} urgent={t.urgent} disabled={busy} onPress={()=>go(t.id)}/>)}</>}
 {tab!=='home'&&<View style={s.sectionTop}><View style={{flex:1}}><SectionHeading title={labels[tab]} subtitle={directory?'اختر من القائمة أو ابحث بالاسم':undefined}/></View><Pressable accessibilityRole="button" accessibilityLabel="العودة إلى الرئيسية" onPress={()=>go('home')} disabled={busy} style={s.topIcon}><MedicalIcon name="arrow" size={22}/></Pressable></View>}
 {tab==='more'&&<><ServiceCard title="السجل الطبي" description="تقاريرك ومعلوماتك الصحية" icon="history" onPress={()=>go('history')}/><ServiceCard title="العروض" description="عروض الأطباء والمراكز" icon="offers" onPress={()=>go('offers')}/><ServiceCard title="الدعم والخصوصية" description="تواصل معنا وراجع طلباتك" icon="support" onPress={()=>go('support')}/><PatientAction label="تسجيل الخروج" secondary icon="exit" disabled={busy} onPress={logout}/></>}
 {isCare(tab)&&<PatientCare key={tab} section={tab} api={medical} clinical={clinical} demo={!!demo}/>}
 {tab==='doctors'&&!center&&<PatientAction label="أقرب طبيب إليّ" icon="pin" secondary disabled={busy} onPress={()=>go('nearby')}/>}
 {tab==='nearby'&&<PatientPanel><ProfileRow icon="pin" title="البحث حسب الموقع" subtitle={demo?'مسافات نموذجية — لا يُستخدم موقع الهاتف.':'يُستخدم موقعك بعد موافقتك لحساب المسافة التقريبية، دون تتبع مستمر.'}/><PatientAction label={demo?'عرض أقرب الأطباء (معاينة)':'استخدم موقعي للبحث'} icon="pin" disabled={busy} onPress={findNearby}/><PatientAction label="البحث بالاسم" secondary disabled={busy} onPress={()=>go('doctors')}/><PatientLine>المسافة بخط مستقيم، وليست زمن الوصول. تظهر العيادات المستقلة المسجلة بإحداثيات فقط.</PatientLine></PatientPanel>}
 {data?.kind==='nearby'&&data.items.map(d=><PatientPanel key={d.id}><ProfileRow title={d.name} subtitle={d.distanceKm<1?Math.round(d.distanceKm*1000)+' متر تقريباً':d.distanceKm.toFixed(1)+' كم تقريباً'} icon="pin"/><PatientAction label="حجز موعد" icon="bookings" disabled={busy} onPress={()=>setDoctor(d)}/></PatientPanel>)}
 {directory&&<View style={s.search}><MedicalIcon name="search" size={21}/><TextInput accessibilityLabel="البحث" placeholder="ابحث بالاسم أو التخصص" placeholderTextColor="#78919a" style={s.input} value={query} onChangeText={setQuery} maxLength={150} editable={!busy} returnKeyType="search" onSubmitEditing={()=>void run(()=>load(tab,query,center))}/><Pressable accessibilityRole="button" accessibilityLabel="تنفيذ البحث" disabled={busy} onPress={()=>void run(()=>load(tab,query,center))} style={s.searchButton}><Text style={{color:'white',fontWeight:'700'}}>بحث</Text></Pressable></View>}
 {center&&tab==='doctors'&&<PatientAction label="العودة إلى المراكز الطبية" secondary onPress={()=>go('centers')} disabled={busy}/>}
 {tab!=='home'&&tab!=='more'&&tab!=='nearby'&&!isCare(tab)&&<PatientAction label="تحديث القائمة" secondary icon="refresh" disabled={busy} onPress={()=>void run(()=>load(tab,query,center))}/>}
 {busy&&<ActivityIndicator color={colors.teal}/>}
 {message!==''&&<PatientPanel><PatientLine>{message}</PatientLine></PatientPanel>}
 {data?.kind==='doctors'&&data.items.map(d=><PatientPanel key={d.id}><ProfileRow title={d.name} subtitle={d.specialty||'التخصص غير محدد'}/><PatientAction label="حجز موعد" icon="bookings" disabled={busy} onPress={()=>setDoctor(d)}/></PatientPanel>)}
 {data?.kind==='centers'&&data.items.map(c=><PatientPanel key={c.id}><ProfileRow icon="centers" title={c.name} subtitle={c.address}/><PatientAction label="عرض أطباء المركز" secondary disabled={busy} onPress={()=>{setQuery('');void run(()=>load('doctors','',c.id))}}/></PatientPanel>)}
 {data?.kind==='bookings'&&<><SectionHeading title="مواعيدي الطبية"/>{data.items.map(b=><PatientPanel key={b.id}><ProfileRow icon="bookings" title={b.provider||"موعد طبي"} subtitle={b.day}/><PatientStatus status={b.status}/>{!!b.time&&<PatientLine>{new Date(b.time).toLocaleString('ar-IQ',{timeZone:'Asia/Baghdad'})}</PatientLine>}{b.patientsAhead!==undefined&&<PatientLine>ترتيب موعدك {b.patientsAhead+1} — قبلك {b.patientsAhead} مواعيد.</PatientLine>}{b.cancellationReason&&<PatientLine>سبب الإلغاء: {b.cancellationReason}</PatientLine>}{canCancel(b)&&<><TextInput accessibilityLabel="سبب إلغاء الحجز" placeholder="اكتب سبب الإلغاء" placeholderTextColor="#62828d" value={cancelReasons[b.id]??''} onChangeText={v=>setCancelReasons(previous=>({...previous,[b.id]:v}))} editable={!busy} maxLength={1000} multiline style={{textAlign:'right',color:colors.ink,borderWidth:1,borderColor:colors.border,borderRadius:12,padding:12,minHeight:52}}/><Pressable accessibilityRole="button" disabled={busy||!cancelReasons[b.id]?.trim()} onPress={()=>cancelBooking(b)} style={{backgroundColor:'#fcebec',padding:13,borderRadius:14,minHeight:48,justifyContent:'center',opacity:busy||!cancelReasons[b.id]?.trim()?0.5:1}}><Text style={{color:'#a13b42',fontWeight:'800',textAlign:'center'}}>إلغاء الحجز</Text></Pressable></>}</PatientPanel>)}</>}
 {tab==='notices'&&!demo&&!!origin&&<PatientPanel><StageNotifications origin={origin} accountId={account.id} roles={['patient']} projectId={pushProjectId} disabled={busy}/></PatientPanel>}
 {data?.kind==='notices'&&data.items.map(n=><PatientPanel key={n.id}><ProfileRow icon="notices" title={n.title||'إشعار'} subtitle={n.body}/>{!n.read&&<PatientAction label="تحديد كمقروء" icon="check" secondary disabled={busy} onPress={()=>void run(async()=>{await api.markRead(n.id);await load('notices')})}/>}</PatientPanel>)}
 {data?.kind==='queue'&&data.items.map(q=><PatientPanel key={q.id}><ProfileRow icon="queue" title={q.provider||'الدور الإلكتروني'}/><PatientStatus status={q.status}/><View style={s.queueGrid}><View style={s.queueTile}><Text style={s.queueValue}>{q.number}</Text><PatientLine>رقم دورك</PatientLine></View><View style={s.queueTile}><Text style={s.queueValue}>{q.ahead}</Text><PatientLine>أمامك</PatientLine></View></View></PatientPanel>)}
 {data&&data.items.length===0&&<EmptyState text="لا توجد نتائج في هذه القائمة."/>}{more&&<PatientLine>تُعرض الصفحة الأولى فقط؛ استخدم البحث عند توفره.</PatientLine>}
 </ScrollView>
 <View style={s.nav}>{nav.map(t=><Pressable key={t.id} accessibilityRole="tab" accessibilityState={{selected:tab===t.id}} disabled={busy} onPress={()=>go(t.id)} style={[s.navItem,tab===t.id&&s.navSelected]}><MedicalIcon name={t.icon} size={21} color={tab===t.id?colors.teal:colors.muted}/><Text style={[s.navText,tab===t.id&&s.navTextSelected]}>{t.label}</Text></Pressable>)}</View>
 <Modal visible={doctor!==null} transparent animationType="fade" onRequestClose={()=>{if(!busy)setDoctor(null)}}><View style={s.modalBackdrop}><View style={s.sheet}><View style={s.handle}/><SectionHeading title="اختر موعدك" subtitle="أرسل طلب الحجز للطبيب"/>{doctor&&<><ProfileRow title={doctor.name} subtitle={doctor.specialty}/>{[0,1].map(offset=><ServiceCard key={offset} title={offset===0?'اليوم':'غداً'} description={baghdadDay(offset)} icon="bookings" disabled={busy} onPress={()=>void run(async()=>{await api.book(doctor,baghdadDay(offset));await load('bookings');setMessage(demo?'أُضيف حجز وهمي محلياً.':'تم إرسال طلب الحجز.')})}/>)}</>}<PatientAction label="إلغاء" secondary disabled={busy} onPress={()=>setDoctor(null)}/></View></View></Modal>
 </View>
}
const s=StyleSheet.create({root:{flex:1,backgroundColor:colors.bg},top:{flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',paddingHorizontal:18,paddingVertical:9},topBrand:{flexDirection:'row-reverse',alignItems:'center',gap:10},logo:{width:43,height:43,borderRadius:13,backgroundColor:colors.navy},brand:{fontSize:23,fontWeight:'900',color:colors.ink,textAlign:'right'},topCaption:{fontSize:10,color:colors.muted,textAlign:'right'},topIcon:{width:44,height:44,borderRadius:15,backgroundColor:'white',borderWidth:1,borderColor:colors.border,alignItems:'center',justifyContent:'center'},demo:{marginHorizontal:18,paddingVertical:7,paddingHorizontal:10,borderRadius:10,backgroundColor:'#fff1d6'},demoText:{fontSize:11,fontWeight:'700',textAlign:'center',color:'#805911'},content:{padding:16,paddingBottom:24,gap:12,width:'100%',maxWidth:680,alignSelf:'center'},shortcuts:{flexDirection:'row-reverse',gap:8},shortcut:{flex:1},hero:{borderRadius:24,padding:19,minHeight:136,overflow:'hidden',gap:5,justifyContent:'center'},heroIcon:{position:'absolute',left:19,top:25,width:65,height:65,borderRadius:22,backgroundColor:'#ffffff19',alignItems:'center',justifyContent:'center'},heroRing:{position:'absolute',left:-35,bottom:-90,width:200,height:200,borderRadius:100,borderWidth:21,borderColor:'#ffffff12'},heroKicker:{fontSize:13,color:'#c4eee7',textAlign:'right',paddingLeft:70},heroTitle:{fontSize:24,fontWeight:'900',color:'white',textAlign:'right',paddingLeft:70},heroText:{fontSize:12,lineHeight:21,color:'#d9f3f2',textAlign:'right',paddingLeft:70},sectionTop:{flexDirection:'row-reverse',alignItems:'center',gap:10},search:{flexDirection:'row-reverse',alignItems:'center',gap:9,padding:7,paddingHorizontal:12,backgroundColor:'white',borderWidth:1,borderColor:colors.border,borderRadius:17},input:{flex:1,minHeight:46,textAlign:'right',color:colors.ink},searchButton:{minHeight:44,paddingHorizontal:14,borderRadius:12,backgroundColor:colors.teal,justifyContent:'center'},queueGrid:{flexDirection:'row-reverse',gap:10},queueTile:{flex:1,backgroundColor:'#e8f5f3',borderRadius:18,alignItems:'center',padding:15,gap:4},queueValue:{fontSize:32,fontWeight:'900',color:colors.teal},nav:{flexDirection:'row-reverse',padding:5,backgroundColor:colors.white,borderTopWidth:1,borderColor:colors.border,gap:3},navItem:{flex:1,minHeight:57,alignItems:'center',justifyContent:'center',borderRadius:17,paddingHorizontal:2,paddingVertical:7,gap:4},navSelected:{backgroundColor:colors.pale},navText:{fontSize:11,fontWeight:'600',color:colors.muted,textAlign:'center'},navTextSelected:{color:colors.teal,fontWeight:'800'},modalBackdrop:{flex:1,justifyContent:'flex-end',backgroundColor:'#082d4488'},sheet:{backgroundColor:colors.bg,padding:20,paddingBottom:36,borderTopLeftRadius:30,borderTopRightRadius:30,gap:12},handle:{height:4,width:40,borderRadius:2,backgroundColor:'#b8ced1',alignSelf:'center'}});
