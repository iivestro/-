import {useEffect,useState} from 'react';
import {backendOrigin} from '@hader/mobile-shared/backend-build';
import {useRestoreSession} from '@hader/mobile-shared/session-guard';
import type {SessionAccount} from '@hader/mobile-shared/session';
import {proRoles,proPortalForRole} from '../src/portal-roles';
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { portals } from '../src/portals';
import { layout, colors, ServiceCard, SectionHeading } from '@hader/mobile-shared/design';
import brandSource from '../assets/hader-logo.webp';
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { width: '100%', maxWidth: 640, alignSelf: 'center', padding: 18, gap: 13 },
  header: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 64,
  },
  brand: { flexDirection: 'row-reverse', alignItems: 'center', gap: 10 },
  logo: layout.logo,
  title: { fontSize: 25, fontWeight: '900', color: colors.ink, textAlign: 'right' },
  caption: { fontSize: 13, color: colors.muted, flexShrink: 1 },
  hero: {
    borderRadius: 26,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 20,
    minHeight: 112,
    gap: 7,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
    left: -72,
    top: -90,
    width: 230,
    height: 230,
    borderRadius: 115,
    borderWidth: 24,
    borderColor: colors.border,
  },
  mark: { alignSelf: 'flex-end', padding: 10, borderRadius: 16, backgroundColor: '#ffffff1d' },
  heroTitle: { fontSize: 25, fontWeight: '900', color: colors.ink, textAlign: 'right' },
  heroText: { fontSize: 15, lineHeight: 24, color: colors.muted, textAlign: 'right' },
  footer: { fontSize: 13, textAlign: 'center', color: colors.muted, padding: 15 },
});

const HomeHeader = () => (
  <View style={styles.header}>
    <View style={styles.brand}>
      <Image source={brandSource} style={styles.logo} />
      <Text style={styles.title}>حاضر برو</Text>
    </View>
    <Text style={styles.caption}>بوابة مقدمي الرعاية</Text>
  </View>
);

const HomeHero = () => (
  <LinearGradient
    colors={[colors.pale, colors.bg]}
    start={{ x: 1, y: 0 }}
    end={{ x: 0, y: 1 }}
    style={styles.hero}
  >
    <View style={styles.ring} />

    <Text accessibilityRole="header" style={styles.heroTitle}>مساحة العمل</Text>
    <Text style={styles.heroText}>تابع طلباتك ونظّم مواعيدك اليومية.</Text>
  </LinearGradient>
);

const HomeContent = () => {
  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
      <HomeHeader />
      <HomeHero />
      <SectionHeading title="اختر بوابة العمل" subtitle="سجّل الدخول بحسب نوع حسابك" />
      {portals.map((p) => (
        <ServiceCard
          key={p.id}
          title={p.title}
          description={p.description}
          path={p.path}
          onPress={() => router.push({ pathname: '/portal/[id]', params: { id: p.id } })}
        />
      ))}
      <Text style={styles.footer}>حاضر برو · 2026</Text>
    </ScrollView>
  );
};

const restoreUnavailable = () => undefined;

const Home = () => {
  const [account,setAccount] = useState<SessionAccount|null>(null);
  const restoring = useRestoreSession(backendOrigin,proRoles,setAccount,restoreUnavailable);
  const portal = account ? proPortalForRole(account.role) : undefined;
  useEffect(()=>{
    if(!restoring&&portal)router.replace({pathname:'/portal/[id]',params:{id:portal}});
  },[restoring,portal]);
  return <SafeAreaView style={styles.root}>
    {restoring||portal?<View style={{flex:1,alignItems:'center',justifyContent:'center',gap:12}}>
      <ActivityIndicator accessibilityLabel="جارٍ استعادة الجلسة" size="large" color={colors.teal}/>
      <Text style={{color:colors.ink,textAlign:'center'}}>جاري التحقق من تسجيل الدخول...</Text>
    </View>:<HomeContent/>}
  </SafeAreaView>;
};

export default Home;
