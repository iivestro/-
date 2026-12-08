import { Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { portals } from '../src/portals';
import { colors, MedicalIcon, ServiceCard, SectionHeading } from '@hader/mobile-shared/design';
import brandSource from '../assets/hader-logo.webp';
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { width: '100%', maxWidth: 640, alignSelf: 'center', padding: 18, gap: 13 },
  header: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 64,
  },
  brand: { flexDirection: 'row-reverse', alignItems: 'center', gap: 10 },
  logo: { width: 52, height: 52, borderRadius: 16, backgroundColor: colors.navy },
  title: { fontSize: 25, fontWeight: '900', color: colors.ink, textAlign: 'right' },
  caption: { fontSize: 11, color: colors.muted, flexShrink: 1 },
  hero: {
    borderRadius: 26,
    padding: 20,
    minHeight: 168,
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
    borderColor: '#ffffff15',
  },
  mark: { alignSelf: 'flex-end', padding: 10, borderRadius: 16, backgroundColor: '#ffffff1d' },
  heroTitle: { fontSize: 25, fontWeight: '900', color: 'white', textAlign: 'right' },
  heroText: { fontSize: 13, lineHeight: 24, color: '#dff7f2', textAlign: 'right' },
  footer: { fontSize: 11, textAlign: 'center', color: colors.muted, padding: 15 },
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
    colors={['#0b737e', '#075063', '#073b4c']}
    start={{ x: 1, y: 0 }}
    end={{ x: 0, y: 1 }}
    style={styles.hero}
  >
    <View style={styles.ring} />
    <View style={styles.mark}>
      <MedicalIcon name="pulse" size={30} color="#bceee0" />
    </View>
    <Text style={styles.heroTitle}>إدارة طبية متكاملة</Text>
    <Text style={styles.heroText}>نظّم مواعيدك وخدماتك، وتابع عملك اليومي من مكان واحد.</Text>
  </LinearGradient>
);

const HomeContent = () => {
  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
      <HomeHeader />
      <HomeHero />
      <SectionHeading title="بوابات العمل" subtitle="اختر اختصاصك للدخول" />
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

const Home = () => (
  <SafeAreaView style={styles.root}>
    <HomeContent />
  </SafeAreaView>
);

export default Home;
