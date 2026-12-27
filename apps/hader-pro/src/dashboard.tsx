import {ProfessionalProfile} from './features/ProfessionalProfile';
import {HospitalRequests} from './features/HospitalRequests';
import {DoctorTalk} from '@hader/mobile-shared/doctor-talk';
import {AccountDeletion} from '@hader/mobile-shared/privacy-controls';
import {LegalLinks} from '@hader/mobile-shared/legal-links';
import {ProfessionalAttachments} from './features/ProfessionalAttachments';
import {ProfessionalSupport} from './features/ProfessionalSupport';
import {ProfessionalNotices} from './features/ProfessionalNotices';
import {ProfessionalHomeRequests} from './features/ProfessionalHomeRequests';
import {RepresentativeVisits} from './features/RepresentativeVisits';
import {RepresentativeSlots} from './features/RepresentativeSlots';
import {ProfessionalQueue} from './features/ProfessionalQueue';
import {ProfessionalBookings} from './features/ProfessionalBookings';
import {DeviceLockSetting} from '@hader/mobile-shared/device-lock';
import {StageNotifications} from '@hader/mobile-shared/notifications';
import {pushProjectId} from '@hader/mobile-shared/backend-build';
import {ScrollView,View,Text,Pressable,ActivityIndicator,Image} from 'react-native';
import {PatientAction as Action,PatientPanel as Card,PatientLine as Line,SectionHeading,ServiceCard,MedicalIcon,EmptyState,ProfileRow,colors,type Glyph} from '@hader/mobile-shared/design';
import {ClinicHours} from './clinic-hours';
import {names,icons,descriptions,type Props} from './features/dashboard-config';
import {useProDashboard} from './hooks/useProDashboard';
import {ProfessionalHome} from './components/ProfessionalHome';
import {dashboardStyles as s} from './styles/dashboard.styles';

export function ProDashboard(props:Props){
 const {origin,account,roles,portal,demo}=props;
 const {writing,openMenu,clinical,api,attach,menu,setMenu,showHours,setShowHours,attachments,setAttachments,mode,rows,more,busy,message,setMessage,a,setA,b,setB,quote,setQuote,tabs,run,load,go,home,logout,action,kind,quotePrice,validQuote,primary,pendingOnly,canFilter,visible,togglePending}=useProDashboard(props);
 if(account.role==='hospital'&&origin&&!demo)return <HospitalRequests origin={origin} account={account} logout={logout}/>;
 if(account.role==='talk_doctor') return <ScrollView contentContainerStyle={s.content}>
   <SectionHeading title="تحدث مع طبيب" subtitle={account.full_name}/>
   {!!origin&&!demo&&<>
     <DoctorTalk origin={origin} accountId={account.id} doctor disabled={busy} initialOpen/>
     <LegalLinks origin={origin}/>
     <AccountDeletion origin={origin} accountId={account.id} roles={roles} disabled={busy}/>
     <DeviceLockSetting/>
   </>}
   {!!message&&<View accessibilityLiveRegion="polite"><Card><Line>{message}</Line></Card></View>}
   <Action label="تسجيل الخروج" secondary icon="exit" disabled={busy} onPress={logout}/>
 </ScrollView>;
 return <View style={s.root}><View style={s.top}><View style={s.topBrand}><Image source={require('../assets/hader-logo.webp')} style={s.logo}/><Text style={s.brand}>حاضر برو</Text></View><Pressable accessibilityRole="button" accessibilityLabel="الإشعارات" disabled={writing} onPress={()=>go('notices')} style={s.topIcon}><MedicalIcon name="notices" size={23}/></Pressable></View>{demo&&<View style={s.demo}><Text style={s.demoText}>معاينة محلية · بيانات وهمية فقط</Text></View>}<ScrollView key={showHours?'clinic-hours':menu?'menu':mode??'home'} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
 {busy&&<View accessibilityLiveRegion="polite" style={s.loading}><ActivityIndicator accessibilityLabel="جارٍ تحميل البيانات" accessibilityState={{busy:true}} color={colors.teal}/><Text style={s.loadingText}>جارٍ تحميل البيانات...</Text></View>}
 {showHours&&clinical&&<ClinicHours api={clinical} readOnly={account.role==='medical_center'}/>}
 {!showHours&&!mode&&!menu&&<ProfessionalHome account={account} busy={busy} go={go} tabs={tabs} clinical={clinical} openHours={clinical&&(portal==='doctor'||portal==='center')?()=>{setAttachments(null);setMenu(false);setShowHours(true)}:undefined}/>}
 {!showHours&&menu&&<><SectionHeading title="حسابي"/><Card><ProfileRow title={account.full_name} subtitle="حساب مقدم الخدمة"/></Card>{clinical&&['doctor','center_doctor','medical_center'].includes(account.role??'')&&<ProfessionalProfile api={clinical} center={account.role==='medical_center'}/>}<SectionHeading title="إدارة الحساب والخدمات"/>
 {clinical&&(portal==='doctor'||portal==='center')&&<ServiceCard title="الدوام وسعة الحجوزات" description={account.role==="medical_center"?"عرض الدوام":"تعديل الفترات الأسبوعية"} icon="clock"
   disabled={busy} onPress={()=>{setAttachments(null);setMenu(false);setShowHours(true)}}/>}{tabs.filter(t=>t!=='notices').map(t=><ServiceCard key={t} title={names[t]} description={descriptions[t]} icon={icons[t]} disabled={busy} onPress={()=>go(t)}/>)}{!demo&&!!origin&&<LegalLinks origin={origin}/>}{!demo&&!!origin&&<AccountDeletion origin={origin} accountId={account.id} roles={roles} disabled={busy}/>}{!demo&&<DeviceLockSetting/>}<Action label="تسجيل الخروج" secondary icon="exit" disabled={busy} onPress={logout}/></>}
 {!showHours&&mode&&!menu&&<><SectionHeading title={names[mode]} subtitle={descriptions[mode]} icon={icons[mode]}/><Action label="تحديث القائمة" secondary icon="refresh" disabled={busy} onPress={()=>go(mode)}/>{!busy&&rows.length===0&&mode!=='support'&&<EmptyState text="لا توجد عناصر في القائمة الحالية."/>}

 {canFilter&&<Action secondary label={pendingOnly?'عرض كل الحالات':'الطلبات بانتظار الموافقة فقط'} disabled={busy} onPress={togglePending}/>}
 {canFilter&&pendingOnly&&!visible.length&&<EmptyState text="لا توجد طلبات معلقة في الصفحة الحالية."/>}
 <ProfessionalBookings mode={mode} a={a} setA={setA} b={b} setB={setB} rows={visible} busy={busy} clinical={clinical} run={run} setAttachments={setAttachments} action={action} api={api} kind={kind} account={account}/>







 <ProfessionalQueue readOnly={!['doctor','center_doctor'].includes(account.role??'')} mode={mode} rows={rows} busy={busy} action={action} api={api}/>
 <RepresentativeSlots mode={mode} a={a} setA={setA} b={b} setB={setB} rows={rows} busy={busy} action={action} api={api} portal={portal}/>
 <RepresentativeVisits mode={mode} a={a} setA={setA} rows={visible} busy={busy} action={action} api={api} portal={portal}/>


 <ProfessionalHomeRequests mode={mode} a={a} setA={setA} b={b} setB={setB} rows={visible} busy={busy} clinical={clinical} run={run} setAttachments={setAttachments} action={action} api={api} attach={attach} setMessage={setMessage} demo={!!demo}/>










 {mode==='notices'&&!demo&&!!origin&&<StageNotifications origin={origin} accountId={account.id} roles={roles} projectId={pushProjectId} disabled={busy}/>}
 <ProfessionalNotices mode={mode} rows={rows} busy={busy} action={action} api={api}/>
 <ProfessionalSupport mode={mode} a={a} setA={setA} b={b} setB={setB} rows={rows} busy={busy} action={action} api={api}/>
 <ProfessionalAttachments clinical={clinical} attachments={attachments} busy={busy} setAttachments={setAttachments}/>









 {more&&<Line>تُعرض الصفحة الأولى فقط.</Line>}</>}

 {!!message&&<View accessibilityLiveRegion="polite"><Card><Line>{message}</Line></Card></View>}
 </ScrollView><View style={s.nav}><Nav title="الرئيسية" icon="main" active={!showHours&&!mode&&!menu} onPress={home} disabled={writing}/>{primary.map(t=><Nav key={t} title={t==='slots'?'الاستقبال':t==='visits'?'الزيارات':t==='home'?'الطلبات':t==='bookings'?'الحجوزات':'الدور'} icon={icons[t]} active={!showHours&&mode===t&&!menu} onPress={()=>go(t)} disabled={writing}/>)}<Nav title="المزيد" icon="account" active={menu} onPress={openMenu} disabled={writing}/></View></View>
}
function Nav({title,icon,active,onPress,disabled}:{title:string;icon:Glyph;active:boolean;onPress:()=>void;disabled:boolean}){return <Pressable accessibilityRole="tab" accessibilityState={{selected:active,disabled}} disabled={disabled} onPress={onPress} style={[s.item,active&&{backgroundColor:colors.pale}]}><MedicalIcon name={icon} color={active?colors.teal:colors.muted} size={22}/><Text style={[s.navText,active&&s.navTextSelected]}>{title}</Text></Pressable>}
