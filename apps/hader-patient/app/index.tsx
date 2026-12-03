import {Image,ScrollView,StyleSheet,Text,View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {LinearGradient} from 'expo-linear-gradient';
import {router} from 'expo-router';
import {portals} from '../src/portals';
import {colors,MedicalIcon,SectionHeading,ServiceCard} from '../src/design';
export default function Home(){
 return <SafeAreaView style={s.root}><ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.content}>
 <View style={s.header}><View style={s.brand}><Image source={require('../assets/hader-logo.webp')} style={s.logo} resizeMode="contain"/><View><Text style={s.brandName}>حاضر</Text><Text style={s.brandEn}>H A D E R</Text></View></View><View style={s.headerCaption}><View style={s.dot}/><Text style={s.caption}>رعاية صحية رقمية</Text></View></View>
 <LinearGradient colors={['#0b737e','#075063','#073b4c']} start={{x:1,y:0}} end={{x:0,y:1}} style={s.hero}>
 <View style={s.ring}/><View style={s.ringSmall}/><View style={s.heroBadge}><MedicalIcon name="pulse" size={16} color="#dbf9f3"/><Text style={s.badgeText}>معك في كل خطوة</Text></View>
 <Text style={s.heroTitle}>رعايتك الصحية،</Text><Text style={s.heroTitleAccent}>أقرب إليك.</Text>
 <Text style={s.heroText}>احجز موعدك الطبي وتابع رعايتك بكل سهولة من مكان واحد.</Text>
 <Image accessibilityLabel="فريق الرعاية الطبية" source={require('../assets/hader-care.webp')} style={s.heroImage} resizeMode="cover"/>
 </LinearGradient>
 <SectionHeading title="خدمات حاضر" subtitle="اختر الخدمة التي تحتاجها"/>
 <View style={s.services}>{portals.map(p=><ServiceCard key={p.id} title={p.title} description={p.description} path={p.path} urgent={p.id==='emergency-chat'} onPress={()=>router.push({pathname:'/portal/[id]',params:{id:p.id}})}/>)}</View>
 <View style={s.info}><View style={s.infoIcon}><MedicalIcon name="pulse" size={22}/></View><View style={{flex:1,gap:5}}><Text style={s.infoTitle}>صحتك أولويتنا</Text><Text style={s.infoText}>حاضر يجمع خدمات الرعاية الصحية في واجهة واحدة. هذه نسخة تطويرية للمعاينة.</Text></View></View>
 <Text style={s.footer}>حاضر | HADER · 2026</Text>
 </ScrollView></SafeAreaView>
}
const s=StyleSheet.create({root:{flex:1,backgroundColor:colors.bg},content:{paddingHorizontal:18,paddingTop:8,paddingBottom:22,gap:16,width:'100%',maxWidth:640,alignSelf:'center'},header:{flexDirection:'row-reverse',alignItems:'center',justifyContent:'space-between',gap:10,minHeight:64},brand:{flexDirection:'row-reverse',alignItems:'center',gap:10},logo:{width:52,height:52,borderRadius:16,backgroundColor:colors.navy},brandName:{fontSize:27,fontWeight:'900',color:colors.ink,textAlign:'right'},brandEn:{fontSize:10,fontWeight:'700',color:colors.teal,textAlign:'right'},headerCaption:{flexDirection:'row-reverse',alignItems:'center',gap:6,flexShrink:1},dot:{width:7,height:7,borderRadius:4,backgroundColor:'#16a69a'},caption:{fontSize:11,fontWeight:'600',color:colors.muted,textAlign:'right'},hero:{borderRadius:28,padding:22,gap:8,overflow:'hidden'},ring:{position:'absolute',width:240,height:240,borderRadius:120,borderColor:'#ffffff17',borderWidth:28,left:-126,top:-94},ringSmall:{position:'absolute',width:130,height:130,borderRadius:65,borderColor:'#ffffff15',borderWidth:16,right:-48,bottom:-30},heroBadge:{alignSelf:'flex-end',flexDirection:'row-reverse',alignItems:'center',gap:6,paddingVertical:7,paddingHorizontal:12,borderRadius:20,backgroundColor:'#ffffff1c'},badgeText:{fontSize:11,fontWeight:'700',color:'#e1faf4'},heroTitle:{fontSize:29,fontWeight:'900',color:'white',textAlign:'right',marginTop:3},heroTitleAccent:{fontSize:31,fontWeight:'900',color:'#bceee0',textAlign:'right'},heroText:{fontSize:13,color:'#e0f4f3',lineHeight:23,textAlign:'right',marginBottom:6},heroImage:{width:'100%',aspectRatio:2.25,borderRadius:17,backgroundColor:'#e5f7f4'},services:{gap:12},info:{flexDirection:'row-reverse',alignItems:'center',gap:13,backgroundColor:'#e6f3f3',padding:15,borderRadius:21},infoIcon:{backgroundColor:'#ffffff',width:44,height:44,borderRadius:15,alignItems:'center',justifyContent:'center'},infoTitle:{fontWeight:'800',color:colors.ink,textAlign:'right',fontSize:15},infoText:{color:colors.muted,lineHeight:20,textAlign:'right',fontSize:12},footer:{color:colors.muted,textAlign:'center',fontSize:11,paddingTop:8,paddingBottom:12}});
