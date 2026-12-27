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
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { MedicalIcon } from '../src/design';
import {colors} from '@hader/mobile-shared/design';
import brandSource from '../assets/hader-logo.webp';

const palette = colors;
const styles = StyleSheet.create({
  root: {flex:1, backgroundColor:'#F5FCFC'},
  content: {flexGrow:1, width:'100%', maxWidth:540, alignSelf:'center', padding:24, gap:22},
  brand: {flex:1, minHeight:260, alignItems:'center', justifyContent:'center', gap:14, paddingVertical:24},
  logo: {width:146, height:146},
  title: {fontSize:34, fontWeight:'900', color:colors.ink, textAlign:'center'},
  subtitle: {fontSize:16, lineHeight:26, color:colors.muted, textAlign:'center'},
  panel: {backgroundColor:'#FFFFFF', borderRadius:30, padding:22, gap:14, borderWidth:1, borderColor:colors.border},
  heading: {fontSize:23, fontWeight:'800', color:colors.ink, textAlign:'right'},
  primary: {minHeight:60, borderRadius:18, backgroundColor:colors.teal, alignItems:'center', justifyContent:'center', flexDirection:'row-reverse', gap:10},
  secondary: {minHeight:60, borderRadius:18, borderWidth:1, borderColor:colors.teal, alignItems:'center', justifyContent:'center', flexDirection:'row-reverse', gap:10},
  white: {fontSize:17, fontWeight:'800', color:'#FFFFFF'},
  dark: {fontSize:17, fontWeight:'800', color:colors.teal},
  footer: {fontSize:13, color:colors.muted, textAlign:'center', paddingVertical:10},
});

const openAuth = (mode:'login'|'signup') =>
  router.push({pathname:'/portal/[id]', params:{id:'patient',mode}});

const HomeContent = () => (
  <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
    <View style={styles.brand}>
      <Image source={brandSource} style={styles.logo} resizeMode="contain" accessible={false}/>
      <Text accessibilityRole="header" style={styles.title}>حاضر</Text>
      <Text style={styles.subtitle}>اللي تحتاجه، حاضر يمّك</Text>
    </View>
    <View style={styles.panel}>
      <Text style={styles.heading}>أهلاً وسهلاً بك</Text>
      <Text style={[styles.subtitle,{textAlign:'right'}]}>رعايتك الصحية تبدأ من هنا</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="تسجيل الدخول"
        onPress={()=>openAuth('login')} style={styles.primary}>
        <MedicalIcon path="M6 11h12v10H6z M8 11V7a4 4 0 0 1 8 0v4" color="#FFFFFF"/>
        <Text style={styles.white}>تسجيل الدخول</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="إنشاء حساب جديد"
        onPress={()=>openAuth('signup')} style={styles.secondary}>
        <Text style={styles.dark}>إنشاء حساب جديد</Text>
      </Pressable>
    </View>
    <Text style={styles.footer}>حاضر | الرعاية الصحية الرقمية</Text>
  </ScrollView>
);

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
