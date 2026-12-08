import { ProfessionalAttachments } from './features/ProfessionalAttachments';
import { ProfessionalSupport } from './features/ProfessionalSupport';
import { ProfessionalNotices } from './features/ProfessionalNotices';
import { ProfessionalHomeRequests } from './features/ProfessionalHomeRequests';
import { RepresentativeVisits } from './features/RepresentativeVisits';
import { RepresentativeSlots } from './features/RepresentativeSlots';
import { ProfessionalQueue } from './features/ProfessionalQueue';
import { ProfessionalBookings } from './features/ProfessionalBookings';
import { DeviceLockSetting } from '@hader/mobile-shared/device-lock';
import { StageNotifications } from '@hader/mobile-shared/notifications';
import { pushProjectId } from '@hader/mobile-shared/backend-build';
import { ScrollView, View, Text, Pressable, ActivityIndicator } from 'react-native';
import {
  PatientAction as Action,
  PatientPanel as Card,
  PatientLine as Line,
  SectionHeading,
  ServiceCard,
  MedicalIcon,
  EmptyState,
  colors,
  type Glyph,
} from '@hader/mobile-shared/design';
import { ClinicHours } from './clinic-hours';
import { names, icons, descriptions, type Props } from './features/dashboard-config';
import { useProDashboard } from './hooks/useProDashboard';
import { ProfessionalHome } from './components/ProfessionalHome';
import { dashboardStyles as s } from './styles/dashboard.styles';

export function ProDashboard(props: Props) {
  const { origin, account, roles, portal, demo } = props;
  const {
    clinical,
    api,
    attach,
    menu,
    setMenu,
    showHours,
    setShowHours,
    attachments,
    setAttachments,
    mode,
    setMode,
    rows,
    setRows,
    more,
    busy,
    message,
    setMessage,
    a,
    setA,
    b,
    setB,
    quote,
    setQuote,
    tabs,
    run,
    load,
    go,
    home,
    logout,
    action,
    kind,
    quotePrice,
    validQuote,
    primary,
  } = useProDashboard(props);
  return (
    <View style={s.root}>
      {demo && (
        <View style={s.demo}>
          <Text style={s.demoText}>معاينة محلية · بيانات وهمية فقط</Text>
        </View>
      )}
      <ScrollView
        key={showHours ? 'clinic-hours' : menu ? 'menu' : (mode ?? 'home')}
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {showHours && clinical && <ClinicHours api={clinical} />}
        {!showHours && !mode && !menu && (
          <ProfessionalHome account={account} busy={busy} go={go} tabs={tabs} />
        )}
        {!showHours && menu && (
          <>
            <SectionHeading title="المزيد" />
            {clinical && (portal === 'doctor' || portal === 'center') && (
              <ServiceCard
                title="الدوام وسعة الحجوزات"
                description="تعديل الفترات الأسبوعية"
                icon="clock"
                disabled={busy}
                onPress={() => {
                  setAttachments(null);
                  setMenu(false);
                  setShowHours(true);
                }}
              />
            )}
            {tabs.map((t) => (
              <ServiceCard
                key={t}
                title={names[t]}
                description={descriptions[t]}
                icon={icons[t]}
                disabled={busy}
                onPress={() => go(t)}
              />
            ))}
            {!demo && <DeviceLockSetting />}
            <Action label="تسجيل الخروج" secondary icon="exit" disabled={busy} onPress={logout} />
          </>
        )}
        {!showHours && mode && !menu && (
          <>
            <SectionHeading title={names[mode]} subtitle={descriptions[mode]} />
            <Action
              label="تحديث القائمة"
              secondary
              icon="refresh"
              disabled={busy}
              onPress={() => go(mode)}
            />
            {!busy && rows.length === 0 && mode !== 'support' && (
              <EmptyState text="لا توجد عناصر في القائمة الحالية." />
            )}

            <ProfessionalBookings
              mode={mode}
              a={a}
              setA={setA}
              b={b}
              setB={setB}
              rows={rows}
              busy={busy}
              clinical={clinical}
              run={run}
              setAttachments={setAttachments}
              action={action}
              api={api}
              kind={kind}
              account={account}
            />

            <ProfessionalQueue mode={mode} rows={rows} busy={busy} action={action} api={api} />
            <RepresentativeSlots
              mode={mode}
              a={a}
              setA={setA}
              b={b}
              setB={setB}
              rows={rows}
              busy={busy}
              action={action}
              api={api}
              portal={portal}
            />
            <RepresentativeVisits
              mode={mode}
              a={a}
              setA={setA}
              rows={rows}
              busy={busy}
              action={action}
              api={api}
              portal={portal}
            />

            <ProfessionalHomeRequests
              mode={mode}
              a={a}
              setA={setA}
              b={b}
              setB={setB}
              quote={quote}
              setQuote={setQuote}
              rows={rows}
              busy={busy}
              clinical={clinical}
              run={run}
              setAttachments={setAttachments}
              action={action}
              api={api}
              quotePrice={quotePrice}
              validQuote={validQuote}
              attach={attach}
              setMessage={setMessage}
              demo={!!demo}
            />

            {mode === 'notices' && !demo && !!origin && (
              <StageNotifications
                origin={origin}
                accountId={account.id}
                roles={roles}
                projectId={pushProjectId}
                disabled={busy}
              />
            )}
            <ProfessionalNotices mode={mode} rows={rows} busy={busy} action={action} api={api} />
            <ProfessionalSupport
              mode={mode}
              a={a}
              setA={setA}
              b={b}
              setB={setB}
              rows={rows}
              busy={busy}
              action={action}
              api={api}
            />
            <ProfessionalAttachments
              clinical={clinical}
              attachments={attachments}
              busy={busy}
              setAttachments={setAttachments}
            />

            {more && <Line>تُعرض الصفحة الأولى فقط.</Line>}
          </>
        )}
        {busy && <ActivityIndicator color={colors.teal} />}
        {!!message && (
          <Card>
            <Line>{message}</Line>
          </Card>
        )}
      </ScrollView>
      <View style={s.nav}>
        <Nav
          title="الرئيسية"
          icon="main"
          active={!showHours && !mode && !menu}
          onPress={home}
          disabled={busy}
        />
        {primary.map((t) => (
          <Nav
            key={t}
            title={
              t === 'slots'
                ? 'الاستقبال'
                : t === 'visits'
                  ? 'الزيارات'
                  : t === 'home'
                    ? 'الطلبات'
                    : t === 'bookings'
                      ? 'الحجوزات'
                      : 'الدور'
            }
            icon={icons[t]}
            active={!showHours && mode === t && !menu}
            onPress={() => go(t)}
            disabled={busy}
          />
        ))}
        <Nav
          title="التنبيهات"
          icon="notices"
          active={!showHours && mode === 'notices' && !menu}
          onPress={() => go('notices')}
          disabled={busy}
        />
        <Nav
          title="المزيد"
          icon="more"
          active={menu}
          onPress={() => {
            setShowHours(false);
            setMode(null);
            setMenu(true);
            setRows([]);
            setMessage('');
          }}
          disabled={busy}
        />
      </View>
    </View>
  );
}
function Nav({
  title,
  icon,
  active,
  onPress,
  disabled,
}: {
  title: string;
  icon: Glyph;
  active: boolean;
  onPress: () => void;
  disabled: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: active, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[s.item, active && { backgroundColor: colors.pale }]}
    >
      <MedicalIcon name={icon} color={active ? colors.teal : colors.muted} size={22} />
      <Text style={[s.navText, active && s.navTextSelected]}>{title}</Text>
    </Pressable>
  );
}
