import {DeviceLockSetting} from '@hader/mobile-shared/device-lock';
import {StageNotifications} from '@hader/mobile-shared/notifications';
import {pushProjectId} from '@hader/mobile-shared/backend-build';
import {MedicalViewer} from '@hader/mobile-shared/medical-viewer';
import {ScrollView,View,Text,Pressable,ActivityIndicator} from 'react-native';
import {txt,num} from '@hader/mobile-shared/care';
import {PatientAction as Action,PatientPanel as Card,PatientLine as Line,PatientField as Field,PatientStatus,ProfileRow,SectionHeading,ServiceCard,MedicalIcon,EmptyState,colors,type Glyph} from '@hader/mobile-shared/design';
import {LinearGradient} from 'expo-linear-gradient';
import {ClinicHours} from './clinic-hours';
import {names,icons,descriptions,type Props} from './features/dashboard-config';
import {useProDashboard} from './hooks/useProDashboard';
import {dashboardStyles as s} from './styles/dashboard.styles';

export function ProDashboard({origin,account,roles,portal,onLogout,demo}:Props){
 const {clinical,api,attach,menu,setMenu,showHours,setShowHours,attachments,setAttachments,mode,setMode,rows,setRows,more,busy,message,setMessage,a,setA,b,setB,quote,setQuote,tabs,run,load,go,home,logout,action,kind,quotePrice,validQuote,primary}=useProDashboard({origin,account,roles,portal,onLogout,demo});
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
