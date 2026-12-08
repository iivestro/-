import { PatientBookingDialog } from './features/PatientBookingDialog';
import { PatientQueue } from './features/PatientQueue';
import { PatientNotices } from './features/PatientNotices';
import { PatientBookings } from './features/PatientBookings';
import { PatientDirectoryResults } from './features/PatientDirectoryResults';
import { DeviceLockSetting } from '@hader/mobile-shared/device-lock';
import { StageNotifications } from '@hader/mobile-shared/notifications';
import { pushProjectId } from '@hader/mobile-shared/backend-build';
import { PatientCare } from './care';
import {
  colors,
  MedicalIcon,
  ServiceCard,
  SectionHeading,
  PatientAction,
  PatientPanel,
  PatientLine,
  ProfileRow,
  EmptyState,
} from './design';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  TextInput,
  Image,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { labels, nav, isCare, type DashboardProps } from './features/dashboard-config';
import { usePatientDashboard } from './hooks/usePatientDashboard';
import { PatientHome } from './components/PatientHome';
import { dashboardStyles as s } from './styles/dashboard.styles';

export function PatientDashboard(props: DashboardProps) {
  const { origin, account, demo } = props;
  const {
    api,
    clinical,
    medical,
    cancelReasons,
    setCancelReasons,
    scroll,
    tab,
    data,
    query,
    setQuery,
    more,
    busy,
    message,
    setMessage,
    center,
    doctor,
    setDoctor,
    run,
    load,
    go,
    findNearby,
    cancelBooking,
    logout,
    directory,
  } = usePatientDashboard(props);
  return (
    <View style={s.root}>
      <View style={s.top}>
        <View style={s.topBrand}>
          <Image source={require('../assets/hader-logo.webp')} style={s.logo} />
          <View>
            <Text style={s.brand}>حاضر</Text>
            <Text style={s.topCaption}>الرعاية الصحية الرقمية</Text>
          </View>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="الإشعارات"
          disabled={busy}
          onPress={() => go('notices')}
          style={s.topIcon}
        >
          <MedicalIcon name="notices" size={23} />
        </Pressable>
      </View>
      {demo && (
        <View style={s.demo}>
          <Text style={s.demoText}>نسخة معاينة محلية • بيانات وهمية فقط</Text>
        </View>
      )}
      <ScrollView
        ref={scroll}
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
        showsVerticalScrollIndicator={false}
      >
        {tab === 'home' && <PatientHome account={account} busy={busy} go={go} />}
        {tab !== 'home' && (
          <View style={s.sectionTop}>
            <View style={{ flex: 1 }}>
              <SectionHeading
                title={labels[tab]}
                subtitle={directory ? 'اختر من القائمة أو ابحث بالاسم' : undefined}
              />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="العودة إلى الرئيسية"
              onPress={() => go('home')}
              disabled={busy}
              style={s.topIcon}
            >
              <MedicalIcon name="arrow" size={22} />
            </Pressable>
          </View>
        )}
        {tab === 'more' && (
          <>
            <ServiceCard
              title="السجل الطبي"
              description="تقاريرك ومعلوماتك الصحية"
              icon="history"
              onPress={() => go('history')}
            />
            <ServiceCard
              title="العروض"
              description="عروض الأطباء والمراكز"
              icon="offers"
              onPress={() => go('offers')}
            />
            <ServiceCard
              title="الدعم والخصوصية"
              description="تواصل معنا وراجع طلباتك"
              icon="support"
              onPress={() => go('support')}
            />
            {!demo && <DeviceLockSetting />}
            <PatientAction
              label="تسجيل الخروج"
              secondary
              icon="exit"
              disabled={busy}
              onPress={logout}
            />
          </>
        )}
        {isCare(tab) && (
          <PatientCare key={tab} section={tab} api={medical} clinical={clinical} demo={!!demo} />
        )}
        {tab === 'doctors' && !center && (
          <PatientAction
            label="أقرب طبيب إليّ"
            icon="pin"
            secondary
            disabled={busy}
            onPress={() => go('nearby')}
          />
        )}
        {tab === 'nearby' && (
          <PatientPanel>
            <ProfileRow
              icon="pin"
              title="البحث حسب الموقع"
              subtitle={
                demo
                  ? 'مسافات نموذجية — لا يُستخدم موقع الهاتف.'
                  : 'يُستخدم موقعك بعد موافقتك لحساب المسافة التقريبية، دون تتبع مستمر.'
              }
            />
            <PatientAction
              label={demo ? 'عرض أقرب الأطباء (معاينة)' : 'استخدم موقعي للبحث'}
              icon="pin"
              disabled={busy}
              onPress={findNearby}
            />
            <PatientAction
              label="البحث بالاسم"
              secondary
              disabled={busy}
              onPress={() => go('doctors')}
            />
            <PatientLine>
              المسافة بخط مستقيم، وليست زمن الوصول. تظهر العيادات المستقلة المسجلة بإحداثيات فقط.
            </PatientLine>
          </PatientPanel>
        )}
        {data?.kind === 'nearby' &&
          data.items.map((d) => (
            <PatientPanel key={d.id}>
              <ProfileRow
                title={d.name}
                subtitle={
                  d.distanceKm < 1
                    ? Math.round(d.distanceKm * 1000) + ' متر تقريباً'
                    : d.distanceKm.toFixed(1) + ' كم تقريباً'
                }
                icon="pin"
              />
              <PatientAction
                label="حجز موعد"
                icon="bookings"
                disabled={busy}
                onPress={() => setDoctor(d)}
              />
            </PatientPanel>
          ))}
        {directory && (
          <View style={s.search}>
            <MedicalIcon name="search" size={21} />
            <TextInput
              accessibilityLabel="البحث"
              placeholder="ابحث بالاسم أو التخصص"
              placeholderTextColor="#78919a"
              style={s.input}
              value={query}
              onChangeText={setQuery}
              maxLength={150}
              editable={!busy}
              returnKeyType="search"
              onSubmitEditing={() => void run(() => load(tab, query, center))}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="تنفيذ البحث"
              disabled={busy}
              onPress={() => void run(() => load(tab, query, center))}
              style={s.searchButton}
            >
              <Text style={{ color: 'white', fontWeight: '700' }}>بحث</Text>
            </Pressable>
          </View>
        )}
        {center && tab === 'doctors' && (
          <PatientAction
            label="العودة إلى المراكز الطبية"
            secondary
            onPress={() => go('centers')}
            disabled={busy}
          />
        )}
        {tab !== 'home' && tab !== 'more' && tab !== 'nearby' && !isCare(tab) && (
          <PatientAction
            label="تحديث القائمة"
            secondary
            icon="refresh"
            disabled={busy}
            onPress={() => void run(() => load(tab, query, center))}
          />
        )}
        {busy && <ActivityIndicator color={colors.teal} />}
        {message !== '' && (
          <PatientPanel>
            <PatientLine>{message}</PatientLine>
          </PatientPanel>
        )}
        <PatientDirectoryResults
          data={data}
          busy={busy}
          setDoctor={setDoctor}
          setQuery={setQuery}
          run={run}
          load={load}
        />

        <PatientBookings
          data={data}
          busy={busy}
          cancelReasons={cancelReasons}
          setCancelReasons={setCancelReasons}
          cancelBooking={cancelBooking}
        />
        {tab === 'notices' && !demo && !!origin && (
          <PatientPanel>
            <StageNotifications
              origin={origin}
              accountId={account.id}
              roles={['patient']}
              projectId={pushProjectId}
              disabled={busy}
            />
          </PatientPanel>
        )}
        <PatientNotices data={data} busy={busy} api={api} run={run} load={load} />
        <PatientQueue data={data} />
        {data && data.items.length === 0 && <EmptyState text="لا توجد نتائج في هذه القائمة." />}
        {more && <PatientLine>تُعرض الصفحة الأولى فقط؛ استخدم البحث عند توفره.</PatientLine>}
      </ScrollView>
      <View style={s.nav}>
        {nav.map((t) => (
          <Pressable
            key={t.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t.id }}
            disabled={busy}
            onPress={() => go(t.id)}
            style={[s.navItem, tab === t.id && s.navSelected]}
          >
            <MedicalIcon
              name={t.icon}
              size={21}
              color={tab === t.id ? colors.teal : colors.muted}
            />
            <Text style={[s.navText, tab === t.id && s.navTextSelected]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>
      <PatientBookingDialog
        doctor={doctor}
        busy={busy}
        setDoctor={setDoctor}
        run={run}
        api={api}
        load={load}
        setMessage={setMessage}
        demo={!!demo}
      />
    </View>
  );
}
