import {useEffect,useState} from 'react';
import {backendOrigin} from '@hader/mobile-shared/backend-build';
import {useRestoreSession} from '@hader/mobile-shared/session-guard';
import type {SessionAccount} from '@hader/mobile-shared/session';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { layout, MedicalIcon } from '../src/design';
import brandSource from '../assets/hader-logo.webp';
import heroArtwork from '../assets/hader-care.webp';

const palette = {
  bg: '#F3F8F8',
  ink: '#103C48',
  teal: '#006B72',
  hero: '#064A57',
  muted: '#365b65',
  mint: '#E0F3F0',
  white: '#FFFFFF',
} as const;
type AuthMode = 'signup' | 'login';

const actions = [
  {
    mode: 'signup',
    title: 'إنشاء حساب',
    description: 'ابدأ رحلتك الصحية مع حاضر',
    path: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M19 8v6 M16 11h6',
  },
  {
    mode: 'login',
    title: 'تسجيل الدخول',
    description: 'تابع حجوزاتك وخدماتك الطبية',
    path: 'M6 11h12v10H6z M8 11V7a4 4 0 0 1 8 0v4',
  },
] as const;
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.bg },
  content: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 18,
    gap: 16,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 62,
  },
  brand: { flexDirection: 'row-reverse', alignItems: 'center', gap: 10 },
  logo: layout.logo,
  brandName: { fontSize: 27, fontWeight: '800', color: palette.ink, textAlign: 'right' },
  caption: { fontSize: 12, color: palette.muted, flexShrink: 1, textAlign: 'left' },
  hero: { backgroundColor: palette.hero, borderRadius: 24, overflow: 'hidden', paddingBottom: 12 },
  heroCopy: { paddingHorizontal: 20, paddingTop: 13, paddingBottom: 12, gap: 3 },
  accent: {
    width: 22,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#50D5C2',
    alignSelf: 'flex-end',
    marginBottom: 3,
  },
  heroTitle: { fontSize: 24, fontWeight: '800', color: palette.white, textAlign: 'right' },
  heroText: { fontSize: 13, color: '#BCEAE5', lineHeight: 21, textAlign: 'right', marginTop: 5 },
  heroImageFrame: {
    alignItems: 'center',
    overflow: 'hidden',
    borderRadius: 17,
    backgroundColor: palette.hero,
  },
  intro: { gap: 4, marginTop: 6 },
  heading: { fontSize: 24, fontWeight: '800', color: palette.ink, textAlign: 'right' },
  subheading: { fontSize: 13, color: palette.muted, textAlign: 'right', lineHeight: 22 },
  actions: { gap: 12 },
  action: {
    minHeight: 88,
    padding: 11,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: palette.teal,
    borderRadius: 20,
    backgroundColor: palette.teal,
  },
  pressed: { opacity: 0.85, transform: [{ scale: 0.99 }] },
  icon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: '#147a7d',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionCopy: { flex: 1, gap: 5 },
  actionTitle: { color: palette.white, fontWeight: '800', fontSize: 19, textAlign: 'right' },
  actionDescription: { color: '#D7F5F0', fontSize: 14, lineHeight: 22, textAlign: 'right' },
  info: {
    marginTop: 6,
    backgroundColor: palette.mint,
    borderRadius: 18,
    padding: 16,
    gap: 12,
    flexDirection: 'row-reverse',
    alignItems: 'center',
  },
  infoTitle: { fontSize: 15, fontWeight: '800', color: palette.ink, textAlign: 'right' },
  infoText: { fontSize: 14, lineHeight: 22, color: palette.muted, textAlign: 'right' },
  bottom: { flexGrow: 1, justifyContent: 'flex-end', gap: 18, paddingTop: 6 },
  privacy: { fontSize: 12, fontWeight: '600', color: palette.teal, textAlign: 'center' },
  footer: { fontSize: 13, color: palette.muted, textAlign: 'center' },
});

const openAuth = (mode: AuthMode) => {
  router.push({ pathname: '/portal/[id]', params: { id: 'patient', mode } });
};
const AuthCard = ({ action }: { action: (typeof actions)[number] }) => {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={action.title}
      accessibilityHint={action.description}
      onPress={() => openAuth(action.mode)}
      style={({ pressed }) => [styles.action, pressed && styles.pressed]}
    >
      <View style={styles.icon}>
        <MedicalIcon path={action.path} color={palette.white} />
      </View>
      <View style={styles.actionCopy}>
        <Text style={styles.actionTitle}>{action.title}</Text>
        <Text style={styles.actionDescription}>{action.description}</Text>
      </View>
      <MedicalIcon name="arrow" size={21} color={palette.white} />
    </Pressable>
  );
};
const HomeHeader = () => (
  <View style={styles.header}>
    <View style={styles.brand}>
      <Image source={brandSource} style={styles.logo} resizeMode="contain" />
      <Text style={styles.brandName}>حاضر</Text>
    </View>
    <Text style={styles.caption}>رعاية صحية رقمية</Text>
  </View>
);

const HomeHero = ({ imageWidth, imageHeight }: { imageWidth: number; imageHeight: number }) => (
  <View style={styles.hero}>
    <View style={styles.heroCopy}>
      <View style={styles.accent} />
      <Text accessibilityRole="header" style={styles.heroTitle}>رعايتك الصحية أقرب إليك</Text>
      <Text style={styles.heroText}>احجز موعدك وتابع دورك وتقاريرك.</Text>
    </View>
    <View style={styles.heroImageFrame}>
      <Image
        accessibilityLabel="فريق الرعاية الطبية"
        source={heroArtwork}
        style={{ width: imageWidth, height: imageHeight }}
        resizeMode="contain"
      />
    </View>
  </View>
);

const HomeInfo = () => (
  <View style={styles.info}>
    <MedicalIcon name="pulse" color={palette.teal} size={26} />
    <View style={styles.actionCopy}>
      <Text style={styles.infoTitle}>خصوصية حسابك</Text>
      <Text style={styles.infoText}>لا تشارك كلمة المرور أو تقاريرك مع غير المخوّلين.</Text>
    </View>
  </View>
);

const HomeContent = () => {
  const { width } = useWindowDimensions();
  // Explicit finite bounds avoid intrinsic asset measurements in native ScrollView layout.
  const imageWidth = Math.max(1, Math.min(width, 640) - 40);
  const imageHeight = Math.min(230, Math.max(120, Math.round(imageWidth * 0.58)));
  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
      <HomeHeader />
      <HomeHero imageWidth={imageWidth} imageHeight={imageHeight} />
      <View style={styles.intro}>
        <Text accessibilityRole="header" style={styles.heading}>أهلاً بك في حاضر</Text>
        <Text style={styles.subheading}>لديك حساب؟ اختر تسجيل الدخول.</Text>
      </View>
      <View style={styles.actions}>
        {actions.map((action) => (
          <AuthCard key={action.mode} action={action} />
        ))}
      </View>
      <HomeInfo />
      <View style={styles.bottom}>

        <Text style={styles.footer}>حاضر · 2026</Text>
      </View>
    </ScrollView>
  );
};

const patientRoles = ['patient'] as const;
const restoreUnavailable = () => undefined;

const Home = () => {
  const [account,setAccount] = useState<SessionAccount|null>(null);
  const restoring = useRestoreSession(backendOrigin,patientRoles,setAccount,restoreUnavailable);
  useEffect(()=>{
    if(!restoring&&account)router.replace({pathname:'/portal/[id]',params:{id:'patient',mode:'login'}});
  },[restoring,account]);
  return <SafeAreaView style={styles.root}>
    {restoring||account?<View style={{flex:1,alignItems:'center',justifyContent:'center',gap:12}}>
      <ActivityIndicator accessibilityLabel="جارٍ استعادة الجلسة" size="large" color={palette.teal}/>
      <Text style={{color:palette.ink,textAlign:'center'}}>جاري التحقق من تسجيل الدخول...</Text>
    </View>:<HomeContent/>}
  </SafeAreaView>;
};

export default Home;
