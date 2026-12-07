import {DeviceLockSetting} from '@hader/mobile-shared/device-lock';
import {StageNotifications,removeStagePush} from '@hader/mobile-shared/notifications';
import {pushProjectId} from '@hader/mobile-shared/backend-build';
import {MedicalViewer} from '@hader/mobile-shared/medical-viewer';
import {pickAndUpload} from '@hader/mobile-shared/files';
import {useRef,useState} from 'react';
import {ScrollView,View,Text,Pressable,StyleSheet,ActivityIndicator} from 'react-native';
import {careApi,txt,num,type Row} from '@hader/mobile-shared/care';
import {PatientAction as Action,PatientPanel as Card,PatientLine as Line,PatientField as Field,PatientStatus,ProfileRow,SectionHeading,ServiceCard,MedicalIcon,EmptyState,colors,type Glyph} from '@hader/mobile-shared/design';
import {LinearGradient} from 'expo-linear-gradient';
import type {ProApi} from './demo';
import {ClinicHours} from './clinic-hours';
type Mode='bookings'|'queue'|'slots'|'visits'|'home'|'notices'|'support';
const names:Record<Mode,string>={bookings:'الحجوزات',queue:'الدور الإلكتروني',slots:'أوقات استقبال المندوبين',visits:'زيارات المندوبين',home:'طلبات الرعاية المنزلية',notices:'الإشعارات',support:'الدعم'};
type Props={account:{id:string;full_name:string;role?:string};roles:readonly string[];portal:string;onLogout:()=>Promise<void>}&({origin:string;demo?:never}|{origin?:never;demo:ProApi});
const icons:Record<Mode,Glyph>={bookings:'bookings',queue:'queue',slots:'clock',visits:'doctors',home:'home',notices:'notices',support:'support'};
const descriptions:Record<Mode,string>={bookings:'إدارة طلبات المراجعين ومواعيدهم',queue:'تنظيم دخول المراجعين',slots:'فترات استقبال المندوبين',visits:'متابعة طلبات الزيارات',home:'طلبات المختبر والتمريض والنتائج',notices:'مستجدات العمل',support:'التواصل مع الدعم'};
export function ProDashboard({origin,account,roles,portal,onLogout,demo}:Props){
 const clinical=origin?careApi(origin,account.id,roles):null;const api=demo??clinical!;const lock=useRef(false);
 async function attach(kind:'document'|'image',field:'file'|'image',extra:Record<string,string>,upload:(data:FormData)=>Promise<unknown>){if(demo){await upload(new FormData());return true}return pickAndUpload(kind,field,extra,upload)}
 const [menu,setMenu]=useState(false);
 const [showHours,setShowHours]=useState(false);
 const [attachments,setAttachments]=useState<{key:string;rows:Row[];load:(row:Row)=>ReturnType<ReturnType<typeof careApi>['recordFile']>}|null>(null);
 const [mode,setMode]=useState<Mode|null>(null),[rows,setRows]=useState<Row[]>([]),[more,setMore]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[a,setA]=useState(''),[b,setB]=useState(''),[quote,setQuote]=useState('');
 const tabs:Mode[]=portal==='doctor'?(account.role==='center_doctor'?['bookings','queue','notices','support']:['bookings','queue','slots','visits','notices','support']):portal==='center'?['bookings','queue','notices','support']:portal==='representative'?['slots','visits','notices','support']:portal==='home-provider'?['home','notices','support']:['notices','support'];
 async function run(fn:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setMessage('');try{await fn()}catch{setRows([]);setAttachments(null);setMessage('تعذر إكمال العملية. تحقق من الصلاحية وحدّث البيانات قبل تكرار الطلب.')}finally{lock.current=false;setBusy(false)}}
 async function load(m:Mode){setMode(m);setAttachments(null);setRows([]);setA('');setB('');setQuote('');const p=await (m==='home'?api.requests():m==='support'?api.tickets():api[m]());setRows(p.items);setMore(p.more)}
 function go(m:Mode){setShowHours(false);setMenu(false);void run(()=>load(m))}
 function home(){if(lock.current)return;setShowHours(false);setMode(null);setAttachments(null);setMenu(false);setRows([]);setA('');setB('');setQuote('');setMessage('')}
 function logout(){void run(async()=>{try{if(!demo&&origin)await removeStagePush(careApi(origin,account.id,roles))}finally{await onLogout()}})}
 function action(fn:()=>Promise<unknown>,m:Mode){void run(async()=>{await fn();await load(m);setMessage('تم تنفيذ الطلب')})}
 const kind=portal==='center'||account.role==='center_doctor'?'center':'doctor';
 const quotePrice = /^\d{1,10}$/.test(quote.trim()) ? Number(quote.trim()) : null;
 const validQuote = quotePrice !== null && quotePrice <= 2147483647 && a.trim() !== '';
 const primary=tabs.filter(t=>t!=='notices'&&t!=='support').slice(0,2);
 return <View style={s.root}>{demo&&<View style={s.demo}><Text style={s.demoText}>معاينة محلية · بيانات وهمية فقط</Text></View>}<ScrollView key={showHours?'clinic-hours':menu?'menu':mode??'home'} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
 {showHours&&clinical&&<ClinicHours api={clinical}/>}
 {!showHours&&!mode&&!menu&&<><LinearGradient colors={['#0b737e','#073b4c']} style={s.hero}><View style={s.heroIcon}><MedicalIcon name="pulse" color="#c7f6e8" size={30}/></View><Text style={s.heroKicker}>لوحة العمل</Text><Text style={s.heroTitle}>{account.full_name}</Text><Text style={s.heroText}>تابع عملك اليومي من مكان واحد.</Text></LinearGradient><View style={s.shortcuts}><View style={s.shortcut}><Action label="الإشعارات" icon="notices" secondary disabled={busy} onPress={()=>go('notices')}/></View><View style={s.shortcut}><Action label="الدعم" icon="support" secondary disabled={busy} onPress={()=>go('support')}/></View></View><SectionHeading title="إدارة العمل" subtitle="الخدمات المتاحة حسب صلاحيات حسابك"/>{tabs.filter(t=>t!=='notices'&&t!=='support').map(t=><ServiceCard key={t} title={names[t]} description={descriptions[t]} icon={icons[t]} disabled={busy} onPress={()=>go(t)}/>)}</>}
 {!showHours&&menu&&<><SectionHeading title="المزيد"/>
 {clinical&&(portal==='doctor'||portal==='center')&&<ServiceCard title="الدوام وسعة الحجوزات" description="تعديل الفترات الأسبوعية" icon="clock"
   disabled={busy} onPress={()=>{setAttachments(null);setMenu(false);setShowHours(true)}}/>}{tabs.map(t=><ServiceCard key={t} title={names[t]} description={descriptions[t]} icon={icons[t]} disabled={busy} onPress={()=>go(t)}/>)}{!demo&&<DeviceLockSetting/>}<Action label="تسجيل الخروج" secondary icon="exit" disabled={busy} onPress={logout}/></>}
 {!showHours&&mode&&!menu&&<><SectionHeading title={names[mode]} subtitle={descriptions[mode]}/><Action label="تحديث القائمة" secondary icon="refresh" disabled={busy} onPress={()=>go(mode)}/>{!busy&&rows.length===0&&mode!=='support'&&<EmptyState text="لا توجد عناصر في القائمة الحالية."/>}

 {mode==='bookings'&&<><Field label="موعد الحجز بصيغة ISO مع +03:00" value={a} onChange={setA} disabled={busy}/><Field label="سبب الرفض" value={b} onChange={setB} disabled={busy}/>{rows.map(r=><Card key={txt(r.id)}><ProfileRow title={txt(r.patient_name)} subtitle={txt(r.requested_date)} icon="bookings"/><PatientStatus status={txt(r.status)}/>
 {clinical&&['doctor','center_doctor'].includes(account.role??'')&&!!r.patient_id&&
  ['pending','confirmed','completed'].includes(txt(r.status))&&
  <Action label="تقارير المراجع" disabled={busy} secondary onPress={()=>void run(async()=>{
    const patient=txt(r.patient_id);
    setAttachments({key:'chart:'+patient,rows:(await clinical.clinicalFiles(patient)).items,
      load:row=>clinical.clinicalFile(patient,txt(row.id),txt(row.mime_type))});
  })}/>}{r.status==='pending'&&<><Action label="تأكيد الموعد" disabled={busy||!a.trim()} onPress={()=>action(()=>api.decision(txt(r.id),kind,'confirm',a),'bookings')}/><Action label="رفض" disabled={busy||!b.trim()} onPress={()=>action(()=>api.decision(txt(r.id),kind,'reject',b),'bookings')}/></>}{r.status==='confirmed'&&<><Action label="تعديل الموعد" disabled={busy||!a.trim()} onPress={()=>action(()=>api.decision(txt(r.id),kind,'reschedule',a.trim()),'bookings')}/><Action label="إدخال إلى الدور" disabled={busy} onPress={()=>action(()=>api.checkin(txt(r.id)),'bookings')}/><Action label="إكمال الموعد" disabled={busy} onPress={()=>action(()=>api.decision(txt(r.id),kind,'complete'),'bookings')}/></>}</Card>)}</>}
 {mode==='queue'&&rows.map(r=><Card key={txt(r.id)}><ProfileRow title={txt(r.patient_name)} subtitle={'رقم الدور: '+txt(r.number)} icon="queue"/><PatientStatus status={txt(r.status)}/>{r.status==='waiting'&&<Action label="نداء المراجع" disabled={busy} onPress={()=>action(()=>api.queueStatus(num(r.id),'called'),'queue')}/>}{r.status==='called'&&<Action label="إكمال الدور" disabled={busy} onPress={()=>action(()=>api.queueStatus(num(r.id),'completed'),'queue')}/>}</Card>)}
 {mode==='slots'&&<>{portal==='doctor'&&<><Field label="بداية الاستقبال HH:mm" value={a} onChange={setA} disabled={busy}/><Field label="نهاية الاستقبال HH:mm" value={b} onChange={setB} disabled={busy}/><Action label="إضافة فترة (سعة زيارة واحدة)" disabled={busy||!a||!b} onPress={()=>action(()=>api.createSlot(a,b,1),'slots')}/></>}{rows.map(r=><Card key={txt(r.id)}><Line>{txt(r.doctor_name)} — {txt(r.starts)} - {txt(r.ends)}</Line>{portal==='representative'&&<Action label="طلب زيارة" disabled={busy} onPress={()=>action(()=>api.visit(num(r.id)),'slots')}/>}</Card>)}</>}
 {mode==='visits'&&<>{portal==='doctor'&&<Field label="وقت دخول المندوب HH:mm" value={a} onChange={setA} disabled={busy}/>}{rows.map(r=><Card key={txt(r.id)}><ProfileRow title={txt(r.representative_name)||txt(r.doctor_name)||'زيارة مندوب'} subtitle={txt(r.day)+' '+txt(r.entry_time)}/><PatientStatus status={txt(r.status)}/>
 {portal==='doctor'&&!!r.employer_name&&<Line>{txt(r.employer_name)} — {txt(r.governorate)}</Line>}
 {portal==='doctor'&&r.status==='pending'&&<><Action label="قبول الزيارة" disabled={busy||!a} onPress={()=>action(()=>api.visitDecision(num(r.id),'approved',a),'visits')}/><Action label="رفض الزيارة" disabled={busy} onPress={()=>action(()=>api.visitDecision(num(r.id),'rejected'),'visits')}/></>}</Card>)}</>}
 {mode==='home'&&<><Field label="وقت الوصول ISO مع +03:00" value={a} onChange={setA} disabled={busy}/>
 {rows.some(r=>r.status==='pending')&&<Field label="سعر العرض بالدينار" value={quote} onChange={setQuote} maxLength={10} disabled={busy}/>}<Field label="النتيجة النصية للمختبر" value={b} onChange={setB} multiline maxLength={8000} disabled={busy}/>{rows.map(r=><Card key={txt(r.id)}><ProfileRow title={txt(r.patient_name)} icon="home"/><PatientStatus status={txt(r.status)}/><Line>{txt(r.description)}</Line><Line>{txt(r.address)} — {txt(r.contact_phone)}</Line>
 {typeof r.quoted_price==='number'&&<Line>السعر {r.quoted_price} د.ع</Line>}
 {clinical&&r.provider_kind==='lab'&&
  <Action label="مرفقات الطلب" disabled={busy} secondary onPress={()=>void run(async()=>{
    const visit=num(r.id);
    setAttachments({key:'visit:'+visit,rows:await clinical.homeFiles(visit),
      load:row=>clinical.homeFile(visit,txt(row.id),txt(row.mime))});
  })}/>}{r.status==='pending'&&<><Action label="إرسال عرض السعر" disabled={busy||!validQuote} onPress={()=>{
   if (quotePrice!==null && validQuote) action(()=>api.progress(num(r.id),{status:'quoted',arrival:a.trim(),quoted_price:quotePrice}),'home');
 }}/><Action label="قبول الطلب" disabled={busy||!a} onPress={()=>action(()=>api.progress(num(r.id),{status:'accepted',arrival:a}),'home')}/><Action label="رفض الطلب" disabled={busy} onPress={()=>action(()=>api.progress(num(r.id),{status:'rejected'}),'home')}/></>}{r.status==='confirmed'&&<Action label="في الطريق" disabled={busy} onPress={()=>action(()=>api.progress(num(r.id),{status:'en_route'}),'home')}/>}{r.status==='en_route'&&<Action label="تم الوصول" disabled={busy} onPress={()=>action(()=>api.progress(num(r.id),{status:'arrived'}),'home')}/>}{(r.status==='accepted'||r.status==='arrived')&&<Action label="إكمال الخدمة" disabled={busy} onPress={()=>action(()=>api.progress(num(r.id),{status:'completed',...(b?{result:b}:{})}),'home')}/>}{r.status==='completed'&&r.provider_kind==='lab'&&<><Action label={demo?"إضافة نتيجة نموذجية":"رفع ملف النتيجة"} disabled={busy} onPress={()=>void run(async()=>{if(await attach('document','file',{},f=>api.uploadHome(num(r.id),f)))setMessage('تم رفع الملف، انشر النتيجة عند اكتمالها')})}/><Action label="نشر النتيجة" disabled={busy} onPress={()=>action(()=>api.progress(num(r.id),{status:'results_ready',...(b?{result:b}:{})}),'home')}/></>}</Card>)}</>}
 {mode==='notices'&&!demo&&!!origin&&<StageNotifications origin={origin} accountId={account.id} roles={roles} projectId={pushProjectId} disabled={busy}/>}
 {mode==='notices'&&rows.map(r=><Card key={txt(r.id)}><ProfileRow title={txt(r.title)||'إشعار'} subtitle={txt(r.body)} icon="notices"/>{r.is_read!==true&&<Action label="تحديد كمقروء" disabled={busy} onPress={()=>action(()=>api.markRead(num(r.id)),'notices')}/>}</Card>)}
 {mode==='support'&&<><Field label="الموضوع" value={a} onChange={setA} maxLength={120} disabled={busy}/><Field label="الرسالة" value={b} onChange={setB} maxLength={2000} multiline disabled={busy}/><Action label="إرسال طلب الدعم" disabled={busy||!a||!b} onPress={()=>action(()=>api.ticket(a,b),'support')}/>{rows.map(r=><Line key={txt(r.id)}>{txt(r.subject)} — {txt(r.reply)||'بانتظار الرد'}</Line>)}</>}
 {clinical&&attachments&&<Card key={attachments.key}>
  <SectionHeading title="المرفقات الطبية"/>
  {attachments.rows.length===0&&<EmptyState text="لا توجد مرفقات متاحة."/>}
  {attachments.rows.map(row=><View key={txt(row.id)}>
   <ProfileRow title={txt(row.title)||txt(row.name)} subtitle={txt(row.file_name)} icon="history"/>
   {(!!row.mime_type||!!row.mime)&&<MedicalViewer mime={txt(row.mime_type??row.mime)}
     load={()=>attachments.load(row)} disabled={busy} assertSession={clinical.assertSession}/>}
  </View>)}
  <Action label="إغلاق المرفقات" secondary disabled={busy} onPress={()=>setAttachments(null)}/>
 </Card>}
 {more&&<Line>تُعرض الصفحة الأولى فقط.</Line>}</>}
 {busy&&<ActivityIndicator color={colors.teal}/>}
 {!!message&&<Card><Line>{message}</Line></Card>}
 </ScrollView><View style={s.nav}><Nav title="الرئيسية" icon="main" active={!showHours&&!mode&&!menu} onPress={home} disabled={busy}/>{primary.map(t=><Nav key={t} title={t==='slots'?'الاستقبال':t==='visits'?'الزيارات':t==='home'?'الطلبات':t==='bookings'?'الحجوزات':'الدور'} icon={icons[t]} active={!showHours&&mode===t&&!menu} onPress={()=>go(t)} disabled={busy}/>)}<Nav title="التنبيهات" icon="notices" active={!showHours&&mode==='notices'&&!menu} onPress={()=>go('notices')} disabled={busy}/><Nav title="المزيد" icon="more" active={menu} onPress={()=>{setShowHours(false);setMode(null);setMenu(true);setRows([]);setMessage('')}} disabled={busy}/></View></View>
}
function Nav({title,icon,active,onPress,disabled}:{title:string;icon:Glyph;active:boolean;onPress:()=>void;disabled:boolean}){return <Pressable accessibilityRole="tab" accessibilityState={{selected:active,disabled}} disabled={disabled} onPress={onPress} style={[s.item,active&&{backgroundColor:colors.pale}]}><MedicalIcon name={icon} color={active?colors.teal:colors.muted} size={22}/><Text style={[s.navText,active&&s.navTextSelected]}>{title}</Text></Pressable>}
const s=StyleSheet.create({root:{flex:1,backgroundColor:colors.bg},content:{padding:16,paddingBottom:24,gap:12,width:'100%',maxWidth:680,alignSelf:'center'},demo:{backgroundColor:'#fff1d6',padding:8,borderRadius:12,margin:10,marginBottom:0},demoText:{color:'#805911',textAlign:'center',fontSize:12,fontWeight:'700'},shortcuts:{flexDirection:'row-reverse',gap:8},shortcut:{flex:1},hero:{padding:19,minHeight:130,borderRadius:24,gap:6,justifyContent:'center'},heroIcon:{position:'absolute',left:17,top:21,width:58,height:58,borderRadius:19,backgroundColor:'#ffffff20',alignItems:'center',justifyContent:'center'},heroKicker:{fontSize:13,color:'#c4eee7',textAlign:'right',paddingLeft:65},heroTitle:{color:'white',fontWeight:'900',fontSize:23,textAlign:'right',paddingLeft:65},heroText:{fontSize:12,color:'#d9f3f2',textAlign:'right',paddingLeft:65},nav:{flexDirection:'row-reverse',padding:5,backgroundColor:colors.white,borderTopWidth:1,borderColor:colors.border,gap:4},item:{flex:1,minHeight:56,padding:5,borderRadius:17,alignItems:'center',justifyContent:'center',gap:4},navText:{fontSize:11,fontWeight:'600',color:colors.muted,textAlign:'center'},navTextSelected:{color:colors.teal,fontWeight:'800'}});
