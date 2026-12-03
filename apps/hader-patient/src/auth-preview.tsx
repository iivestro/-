import {useState} from 'react';
import {View, Text, TextInput, Pressable, StyleSheet, ScrollView} from 'react-native';
const provinces=['بغداد','نينوى','البصرة','النجف','كربلاء','بابل','القادسية','المثنى','ذي قار','ميسان','واسط','ديالى','صلاح الدين','كركوك','الأنبار','أربيل','السليمانية','دهوك','حلبجة'] as const;
type Mode='signup'|'login';
export function PatientAuthPreview(){
 const [mode,setMode]=useState<Mode>('signup');
 const [province,setProvince]=useState('');
 const [expanded,setExpanded]=useState(false);
 return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.body}>
 <View style={s.hero}><Text style={s.heroTitle}>حاضر | HADER</Text><Text style={s.heroText}>رعايتك الطبية تبدأ من هنا</Text><Text style={s.heroText}>اكتشف الأطباء والمراكز الطبية واحجز موعدك بسهولة.</Text></View>
 <View style={s.card}><Text style={s.heading}>بوابة المراجع</Text>
 <View style={s.tabs}>{(['signup','login'] as const).map(tab=><Pressable key={tab} accessibilityRole="tab" accessibilityState={{selected:mode===tab}} style={[s.tab,mode===tab&&s.selected]} onPress={()=>{setMode(tab);setExpanded(false);setProvince('')}}><Text style={mode===tab?s.white:s.label}>{tab==='signup'?'إنشاء حساب':'تسجيل الدخول'}</Text></Pressable>)}</View>
 <Text style={s.heading}>{mode==='signup'?'إنشاء حساب مراجع جديد':'تسجيل الدخول'}</Text>
 <Text style={s.notice}>معاينة للتصميم فقط. إدخال البيانات وإرسالها غير مفعّلين حتى اكتمال التحقق الأمني.</Text>
 <Field label="الاسم الكامل" placeholder={mode==='signup'?'الاسم الكامل':'الاسم الذي سجلت به'}/>
 {mode==='signup'&&<><Field label="رقم الهاتف" placeholder="07xxxxxxxxx"/><Field label="العمر" placeholder="العمر"/><Text style={s.label}>المحافظة</Text><Pressable accessibilityRole="button" accessibilityState={{expanded}} style={s.input} onPress={()=>setExpanded(v=>!v)}><Text style={s.label}>{province||'اختر المحافظة'}</Text></Pressable>{expanded&&<View style={s.provinces}>{provinces.map(p=><Pressable key={p} accessibilityRole="button" style={s.province} onPress={()=>{setProvince(p);setExpanded(false)}}><Text style={s.label}>{p}</Text></Pressable>)}</View>}</>}
 <Field label="كلمة المرور" placeholder={mode==='signup'?'8 أحرف على الأقل':'كلمة المرور'} secret/>
 {mode==='signup'&&<Text style={s.notice}>أدخل رقم هاتف عراقي للتواصل. تسجيل الدخول يبقى بالاسم وكلمة المرور.</Text>}
 <Pressable disabled accessibilityRole="button" accessibilityState={{disabled:true}} style={s.disabled}><Text style={s.white}>{mode==='signup'?'إنشاء الحساب':'تسجيل الدخول'}</Text></Pressable>
 </View></ScrollView>
}
function Field({label,placeholder,secret=false}:{label:string;placeholder:string;secret?:boolean}){return <View style={{gap:6}}><Text style={s.label}>{label}</Text><TextInput accessibilityLabel={label} editable={false} placeholder={placeholder} placeholderTextColor="#62828d" secureTextEntry={secret} style={s.input}/></View>}
const s=StyleSheet.create({body:{padding:14,gap:14},hero:{backgroundColor:'#075f7b',borderRadius:24,padding:22,gap:8},heroTitle:{color:'white',fontSize:26,fontWeight:'900',textAlign:'right'},heroText:{color:'white',textAlign:'right',lineHeight:24},card:{padding:18,borderRadius:20,borderWidth:1,borderColor:'#c1e5ec',backgroundColor:'white',gap:14},heading:{color:'#103c50',fontWeight:'800',fontSize:20,textAlign:'right'},tabs:{flexDirection:'row-reverse',gap:8},tab:{flex:1,minHeight:48,borderRadius:12,backgroundColor:'#e6f9fc',alignItems:'center',justifyContent:'center'},selected:{backgroundColor:'#075f7b'},white:{color:'white',fontWeight:'700',textAlign:'center'},label:{color:'#103c50',fontWeight:'600',textAlign:'right'},notice:{color:'#426575',textAlign:'right',lineHeight:21},input:{minHeight:48,borderWidth:1,borderColor:'#a9d3de',borderRadius:12,padding:12,backgroundColor:'white',color:'#103c50',textAlign:'right'},provinces:{gap:4},province:{padding:12,backgroundColor:'#e6f9fc',borderRadius:8},disabled:{backgroundColor:'#648b99',padding:16,borderRadius:12,opacity:.8}});
