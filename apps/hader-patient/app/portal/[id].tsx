import {router,useLocalSearchParams} from 'expo-router';
import {View,Text,Pressable,StyleSheet} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {portals} from '../../src/portals';
import {PatientAuthPreview} from '../../src/auth-preview';
export default function Portal(){
 const {id}=useLocalSearchParams<{id:string}>();
 const portal=portals.find(p=>p.id===id);
 return <SafeAreaView style={s.root}><View style={s.header}><Text style={s.title}>{portal?.title??'بوابة غير موجودة'}</Text><Pressable accessibilityRole="button" onPress={()=>router.replace('/')}><Text style={s.back}>رجوع</Text></Pressable></View>{id==='patient'?<PatientAuthPreview/>:<View style={s.card}><Text style={s.body}>{id==='emergency-chat'?'للحالات الحرجة، اتصل بخدمات الطوارئ المحلية مباشرةً. هذه المحادثة غير مفعّلة في النسخة التطويرية.':'هذه البوابة غير متاحة.'}</Text></View>}</SafeAreaView>
}
const s=StyleSheet.create({root:{flex:1,backgroundColor:'#e8fbff'},header:{backgroundColor:'#04374e',padding:20,flexDirection:'row-reverse',justifyContent:'space-between',alignItems:'center'},title:{color:'white',fontSize:19,fontWeight:'bold',flexShrink:1},back:{color:'white',padding:8},card:{margin:16,padding:20,borderRadius:20,backgroundColor:'white'},body:{textAlign:'right',color:'#103c50',lineHeight:26}});
