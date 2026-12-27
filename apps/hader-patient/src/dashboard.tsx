import {Ambulance} from './features/Ambulance';
import {lazy,Suspense} from 'react';
import {ClinicNavigation} from './components/ClinicNavigation';
import {DoctorTalk} from '@hader/mobile-shared/doctor-talk';
import {AccountDeletion} from '@hader/mobile-shared/privacy-controls';
import {LegalLinks} from '@hader/mobile-shared/legal-links';
import {PatientBookingDialog} from './features/PatientBookingDialog';
import {PatientQueue} from './features/PatientQueue';
import {PatientNotices} from './features/PatientNotices';
import {PatientBookings} from './features/PatientBookings';
import {PatientDirectoryResults} from './features/PatientDirectoryResults';
import {DeviceLockSetting} from '@hader/mobile-shared/device-lock';
import {StageNotifications} from '@hader/mobile-shared/notifications';
import {pushProjectId} from '@hader/mobile-shared/backend-build';
import {PatientCare} from './care';
import {colors,MedicalIcon,ServiceCard,SectionHeading,PatientAction,PatientPanel,PatientLine,ProfileRow,EmptyState} from './design';
import {View,Text,Pressable,ScrollView,TextInput,Image,ActivityIndicator,Platform,RefreshControl} from 'react-native';
import {labels,nav,isCare,type DashboardProps} from './features/dashboard-config';
import {usePatientDashboard} from './hooks/usePatientDashboard';
import {PatientHome} from './components/PatientHome';
import {dashboardStyles as s} from './styles/dashboard.styles';

const ClinicMap=lazy(()=>import('./components/ClinicMap'));
const distanceLabel=(km:number)=>km<1?Math.round(km*1000)+' متر تقريباً':km.toFixed(1)+' كم تقريباً';

export function PatientDashboard(props:DashboardProps){
 const {origin,account,demo}=props;
 const {writing,api,clinical,medical,cancelReasons,setCancelReasons,scroll,tab,data,query,setQuery,more,busy,message,setMessage,center,doctor,setDoctor,run,load,go,findNearby,cancelBooking,logout,directory}=usePatientDashboard(props);
 return <View style={s.root}>
 <View style={{flex:1}} pointerEvents={doctor?'none':'auto'} accessibilityElementsHidden={!!doctor} importantForAccessibility={doctor?'no-hide-descendants':'auto'}>
 <View style={s.top}><View style={s.topBrand}><Image source={require('../assets/hader-logo.webp')} style={s.logo}/><View><Text style={s.brand}>حاضر</Text><Text style={s.topCaption}>الرعاية الصحية الرقمية</Text></View></View><Pressable accessibilityRole="button" accessibilityLabel="الإشعارات" disabled={writing} onPress={()=>go('notices')} style={s.topIcon}><MedicalIcon name="notices" size={23}/></Pressable></View>
 {demo&&<View style={s.demo}><Text style={s.demoText}>نسخة معاينة محلية • بيانات وهمية فقط</Text></View>}
 <ScrollView ref={scroll} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" keyboardDismissMode={Platform.OS==='ios'?'interactive':'on-drag'} automaticallyAdjustKeyboardInsets={Platform.OS==='ios'} showsVerticalScrollIndicator={false} refreshControl={tab!=="home"&&tab!=="more"&&tab!=="nearby"&&tab!=="talk"&&tab!=="ambulance"&&!isCare(tab)?<RefreshControl refreshing={busy} onRefresh={()=>void run(()=>load(tab,query.trim(),center))} tintColor={colors.teal}/>:undefined}>
 {tab==='home'&&<PatientHome account={account} busy={busy} go={go}/>}
 {tab==='ambulance'&&!demo&&!!origin&&<Ambulance origin={origin} account={account} onBack={()=>go('home')}/>}
 {tab==='ambulance'&&(demo||!origin)&&<PatientPanel><ProfileRow icon="ambulance" title="الخدمة غير متاحة حالياً"/><PatientLine>لم تُفعّل خدمة إرسال طلب الإسعاف بعد. عند وجود حالة طارئة، اتصل بخدمات الطوارئ المحلية مباشرة ولا تنتظر رد التطبيق.</PatientLine><PatientAction label="العودة إلى الرئيسية" secondary icon="main" onPress={()=>go('home')}/></PatientPanel>}
 {tab==='talk'&&(!demo&&!!origin?<DoctorTalk origin={origin} accountId={account.id} disabled={busy} initialOpen/>:<PatientPanel><PatientLine>المحادثة الطبية غير متاحة في المعاينة المحلية.</PatientLine></PatientPanel>)}
 {tab!=='home'&&tab!=='ambulance'&&<View style={s.sectionTop}><View style={{flex:1}}><SectionHeading title={labels[tab]} subtitle={directory?'اختر من القائمة أو ابحث بالاسم':undefined}/></View><Pressable accessibilityRole="button" accessibilityLabel="العودة إلى الرئيسية" onPress={()=>go('home')} disabled={writing} style={s.topIcon}><MedicalIcon name="main" size={22}/></Pressable></View>}
 {busy&&<View accessibilityLiveRegion="polite" style={s.loading}><ActivityIndicator accessibilityLabel="جارٍ تحميل البيانات" accessibilityState={{busy:true}} color={colors.teal}/><Text style={s.loadingText}>جارٍ تحميل البيانات...</Text></View>}
 {!!center&&tab==='doctors'&&<PatientAction label="العودة إلى المراكز الطبية" secondary onPress={()=>go('centers')} disabled={busy}/>}
 {tab!=='home'&&tab!=='more'&&tab!=='nearby'&&tab!=='talk'&&tab!=='ambulance'&&!isCare(tab)&&<PatientAction label="تحديث القائمة" secondary icon="refresh" disabled={busy} onPress={()=>void run(()=>load(tab,query.trim(),center))}/>}
 {tab==='more'&&<><PatientPanel><ProfileRow title={account.full_name} subtitle="حساب المراجع"/></PatientPanel><SectionHeading title="خدمات الحساب"/><ServiceCard title="السجل الطبي" description="تقاريرك ومعلوماتك الصحية" icon="history" onPress={()=>go('history')}/><ServiceCard title="العروض" description="عروض الأطباء والمراكز" icon="offers" onPress={()=>go('offers')}/><ServiceCard title="الشكاوى والمشاكل" description="أرسل شكوى أو مشكلة للإدارة" icon="support" onPress={()=>go('support')}/>{!demo&&!!origin&&<LegalLinks origin={origin}/>}{!demo&&!!origin&&<AccountDeletion origin={origin} accountId={account.id} roles={['patient']} disabled={busy}/>}{!demo&&<DeviceLockSetting/>}<PatientAction label="تسجيل الخروج" secondary icon="exit" disabled={busy} onPress={logout}/></>}
 {isCare(tab)&&<PatientCare key={tab} section={tab} api={medical} clinical={clinical} demo={!!demo}/>}
 {tab==='doctors'&&!center&&<PatientAction label="أقرب طبيب إليّ" icon="pin" secondary disabled={busy} onPress={()=>go('nearby')}/>}
 {tab==='nearby'&&<PatientPanel><ProfileRow icon="pin" title="البحث حسب الموقع" subtitle={demo?'مسافات نموذجية — لا يُستخدم موقع الهاتف.':'يُستخدم موقعك بعد موافقتك لحساب المسافة التقريبية، دون تتبع مستمر.'}/><PatientAction label={demo?'عرض أقرب الأطباء (معاينة)':'استخدم موقعي للبحث'} icon="pin" disabled={busy} onPress={findNearby}/><PatientAction label="البحث بالاسم" secondary disabled={busy} onPress={()=>go('doctors')}/><PatientLine>المسافة بخط مستقيم، وليست زمن الوصول. تظهر عيادات الأطباء والمراكز المسجلة بموقع معتمد.</PatientLine></PatientPanel>}
 {data?.kind==='nearby'&&!demo&&[...data.items,...data.centers].some(d=>typeof d.latitude==='number'&&typeof d.longitude==='number')&&<Suspense fallback={<ActivityIndicator color={colors.teal}/>}><ClinicMap doctors={data.items} centers={data.centers} busy={busy} onBook={setDoctor} onCenter={c=>void run(()=>load('doctors','',c.id))}/></Suspense>}
 {data?.kind==='nearby'&&data.items.map(d=><PatientPanel key={d.id}><ProfileRow title={d.name} subtitle={(d.specialty||'التخصص غير محدد')+' — '+distanceLabel(d.distanceKm)} icon="pin"/><PatientAction label="حجز موعد" icon="bookings" disabled={busy} onPress={()=>setDoctor(d)}/>{!demo&&<ClinicNavigation point={d} disabled={busy}/>}</PatientPanel>)}
 {data?.kind==='nearby'&&data.centers.map(c=><PatientPanel key={c.id}><ProfileRow icon="centers" title={c.name} subtitle={c.address+' — '+distanceLabel(c.distanceKm)}/><PatientAction label="حجز موعد" icon="bookings" disabled={busy} onPress={()=>void run(()=>load('doctors','',c.id))}/>{!demo&&<ClinicNavigation point={c} disabled={busy}/>}</PatientPanel>)}
 {directory&&<View style={s.search}><MedicalIcon name="search" size={21}/><TextInput accessibilityLabel="البحث" placeholder="ابحث بالاسم أو التخصص" placeholderTextColor="#476370" style={s.input} value={query} onChangeText={setQuery} maxLength={150} editable={!busy} returnKeyType="search" onSubmitEditing={()=>void run(()=>load(tab,query.trim(),center))}/><Pressable accessibilityRole="button" accessibilityLabel="تنفيذ البحث" disabled={busy} onPress={()=>void run(()=>load(tab,query.trim(),center))} style={s.searchButton}><Text style={{color:'white',fontWeight:'700'}}>بحث</Text></Pressable></View>}
 {directory&&!!query&&!busy&&<PatientAction secondary label="مسح البحث وعرض الكل" onPress={()=>{setQuery('');void run(()=>load(tab,'',center))}}/>}

 {message!==''&&<View accessibilityLiveRegion="polite"><PatientPanel><PatientLine>{message}</PatientLine></PatientPanel></View>}
 <PatientDirectoryResults data={data} busy={busy} setDoctor={setDoctor} setQuery={setQuery} run={run} load={load}/>

 <PatientBookings data={data} busy={busy} cancelReasons={cancelReasons} setCancelReasons={setCancelReasons} cancelBooking={cancelBooking}/>
 {tab==='notices'&&!demo&&!!origin&&<PatientPanel><StageNotifications origin={origin} accountId={account.id} roles={['patient']} projectId={pushProjectId} disabled={busy}/></PatientPanel>}
 <PatientNotices data={data} busy={busy} api={api} run={run} load={load}/>
 <PatientQueue data={data}/>
 {data&&data.items.length===0&&(data.kind!=='nearby'||data.centers.length===0)&&<EmptyState text="لا توجد نتائج في هذه القائمة."/>}{more&&<PatientLine>تُعرض الصفحة الأولى فقط؛ استخدم البحث عند توفره.</PatientLine>}
 </ScrollView>
 <View style={s.nav}>{nav.map(t=><Pressable key={t.id} accessibilityRole="tab" accessibilityState={{selected:tab===t.id}} disabled={writing} onPress={()=>go(t.id)} style={[s.navItem,tab===t.id&&s.navSelected]}><MedicalIcon name={t.icon} size={21} color={tab===t.id?colors.teal:colors.muted}/><Text style={[s.navText,tab===t.id&&s.navTextSelected]}>{t.label}</Text></Pressable>)}</View>
 </View>
 <PatientBookingDialog doctor={doctor} busy={busy} setDoctor={setDoctor} run={run} api={api} load={load} setMessage={setMessage} demo={!!demo}/>
 </View>
}
