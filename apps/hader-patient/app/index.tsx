import {Image,Pressable,ScrollView,StyleSheet,Text,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {router} from 'expo-router';
import {MedicalIcon} from '../src/design';

const palette={bg:'#F3F8F8',ink:'#103C48',teal:'#006B72',hero:'#064A57',muted:'#547079',mint:'#E0F3F0',white:'#FFFFFF'} as const;
type AuthMode='signup'|'login';
const actions=[
 {mode:'signup',title:'إنشاء حساب',description:'ابدأ رحلتك الصحية مع حاضر',path:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M19 8v6 M16 11h6'},
 {mode:'login',title:'تسجيل الدخول',description:'تابع حجوزاتك وخدماتك الطبية',path:'M6 11h12v10H6z M8 11V7a4 4 0 0 1 8 0v4'},
] as const;
function openAuth(mode:AuthMode){router.push({pathname:'/portal/[id]',params:{id:'patient',mode}})}
function AuthCard({action}:{action:typeof actions[number]}){
 const primary=action.mode==='login';
 return <Pressable accessibilityRole="button" accessibilityLabel={action.title} accessibilityHint={action.description} onPress={()=>openAuth(action.mode)} style={({pressed})=>[s.action,primary&&s.primary,pressed&&s.pressed]}>
  <View style={[s.icon,primary&&s.primaryIcon]}><MedicalIcon path={action.path} color={primary?palette.white:palette.teal}/></View>
  <View style={s.actionCopy}><Text style={[s.actionTitle,primary&&s.white]}>{action.title}</Text><Text style={[s.actionDescription,primary&&s.primaryDescription]}>{action.description}</Text></View>
  <MedicalIcon name="arrow" size={21} color={primary?palette.white:palette.teal}/>
 </Pressable>
}
export default function Home(){
 return <SafeAreaView style={s.root}><ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.content}>
  <View style={s.header}><View style={s.brand}><Image source={require('../assets/hader-logo.webp')} style={s.logo} resizeMode="contain"/><View><Text style={s.brandName}>حاضر</Text><Text style={s.brandEn}>H A D E R</Text></View></View><Text style={s.caption}>رعاية صحية رقمية</Text></View>
  <View style={s.hero}><View style={s.heroCopy}><View style={s.accent}/><Text style={s.heroTitle}>رعايتك الصحية،</Text><Text style={s.heroTitle}>أقرب إليك.</Text><Text style={s.heroText}>احجز موعدك وتابع رعايتك بسهولة.</Text></View><Image accessibilityLabel="فريق الرعاية الطبية" source={require('../assets/hader-care.webp')} style={s.heroImage} resizeMode="cover"/></View>
  <View style={s.intro}><Text style={s.heading}>أهلاً بك في حاضر</Text><Text style={s.subheading}>اختر طريقة الوصول إلى حسابك</Text></View>
  <View style={s.actions}>{actions.map(action=><AuthCard key={action.mode} action={action}/>)}</View>
  <View style={s.info}><MedicalIcon name="pulse" color={palette.teal} size={26}/><View style={s.actionCopy}><Text style={s.infoTitle}>صحتك أولويتنا</Text><Text style={s.infoText}>خدمات الرعاية الصحية في مكان واحد.</Text></View></View>
  <View style={s.bottom}><Text style={s.privacy}>خصوصيتك مهمة لنا</Text><Text style={s.footer}>حاضر | HADER · 2026</Text></View>
 </ScrollView></SafeAreaView>
}
const s=StyleSheet.create({
 root:{flex:1,backgroundColor:palette.bg},
 content:{flexGrow:1,paddingHorizontal:20,paddingTop:12,paddingBottom:18,gap:16,width:'100%',maxWidth:640,alignSelf:'center'},
 header:{flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',gap:12,minHeight:62},
 brand:{flexDirection:'row-reverse',alignItems:'center',gap:10},logo:{width:54,height:54,borderRadius:15,backgroundColor:palette.hero},brandName:{fontSize:27,fontWeight:'800',color:palette.ink,textAlign:'right'},brandEn:{fontSize:10,fontWeight:'700',color:palette.teal,textAlign:'right'},caption:{fontSize:12,color:palette.muted,flexShrink:1,textAlign:'left'},
 hero:{backgroundColor:palette.hero,borderRadius:24,overflow:'hidden',paddingBottom:12},heroCopy:{paddingHorizontal:20,paddingTop:13,paddingBottom:12,gap:3},accent:{width:22,height:4,borderRadius:2,backgroundColor:'#50D5C2',alignSelf:'flex-end',marginBottom:3},heroTitle:{fontSize:24,fontWeight:'800',color:palette.white,textAlign:'right'},heroText:{fontSize:13,color:'#BCEAE5',lineHeight:21,textAlign:'right',marginTop:5},heroImage:{width:'100%',height:112,borderRadius:17,backgroundColor:palette.mint},
 intro:{gap:4,marginTop:6},heading:{fontSize:24,fontWeight:'800',color:palette.ink,textAlign:'right'},subheading:{fontSize:13,color:palette.muted,textAlign:'right',lineHeight:22},
 actions:{gap:12},action:{minHeight:88,padding:11,flexDirection:'row-reverse',alignItems:'center',gap:12,borderWidth:1,borderColor:'#D5E6E5',borderRadius:20,backgroundColor:palette.white},primary:{backgroundColor:palette.teal,borderColor:palette.teal},pressed:{opacity:.85,transform:[{scale:.99}]},icon:{width:58,height:58,borderRadius:16,backgroundColor:palette.mint,alignItems:'center',justifyContent:'center'},primaryIcon:{backgroundColor:'#20888B'},actionCopy:{flex:1,gap:5},actionTitle:{color:palette.ink,fontWeight:'800',fontSize:19,textAlign:'right'},white:{color:palette.white},actionDescription:{color:palette.muted,fontSize:12,lineHeight:20,textAlign:'right'},primaryDescription:{color:'#D7F5F0'},
 info:{marginTop:6,backgroundColor:palette.mint,borderRadius:18,padding:16,gap:12,flexDirection:'row-reverse',alignItems:'center'},infoTitle:{fontSize:15,fontWeight:'800',color:palette.ink,textAlign:'right'},infoText:{fontSize:12,lineHeight:20,color:palette.muted,textAlign:'right'},
 bottom:{flexGrow:1,justifyContent:'flex-end',gap:18,paddingTop:6},privacy:{fontSize:12,fontWeight:'600',color:palette.teal,textAlign:'center'},footer:{fontSize:11,color:palette.muted,textAlign:'center'}
});
