import {Pressable,StyleSheet,Text,View,TextInput} from 'react-native';
import type {ReactNode} from 'react';
import {LinearGradient} from 'expo-linear-gradient';
import Svg,{Path} from 'react-native-svg';
export const colors={ink:'#153A45',muted:'#45646C',navy:'#123F4C',teal:'#116B70',bg:'#EDF4F6',border:'#D5E5E8',pale:'#E4F3F1',white:'#ffffff',accent:'#43BDB8',brand:'#37868C'} as const;
export const layout={radius:24,space:16,touch:54,logo:{width:52,height:52,borderRadius:16,backgroundColor:colors.white}} as const;
export const glyphs={
 ambulance:'M2 8h12v10H2zM14 11h4l4 4v3h-8M5 18a2 2 0 1 0 4 0M16 18a2 2 0 1 0 4 0M8 10v6M5 13h6M8 8V4h4v4',
 nurse:'M8 5h8l2 4H6zM9 3h6M12 5v4M10 7h4M8 11a4 4 0 1 0 8 0M4 22v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2',
 representative:'M3 8h18v13H3zM8 8V4h8v4M3 13h18M10 13v3h4v-3',
 repClock:'M3 6h18v15H3zM7 3v6M17 3v6M3 11h18M12 13v4l2 1',
 account:'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2',
 phone:'M4 3h4l2 5-3 2a13 13 0 0 0 7 7l2-3 5 2v4c0 1-1 2-2 2C9 21 3 15 2 5c0-1 1-2 2-2',
 lock:'M5 10h14v11H5zM8 10V6a4 4 0 0 1 8 0v4M12 14v3',
 send:'M3 3l18 9-18 9 4-9zM7 12h14',
 close:'M6 6l12 12M18 6L6 18',
 doctors:'M4 3v6a6 6 0 0 0 12 0V3M3 3h3M14 3h3M10 15v1a5 5 0 0 0 10 0v-1M20 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5',
 centers:'M3 21h18M5 21V5h14v16M9 21v-4h6v4M12 7v6M9 10h6',
 home:'M3 10l9-7 9 7M5 9v12h14V9M12 11v7M8.5 14.5h7',
 bookings:'M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2M7 2v4M17 2v4M3 10h18M8 15l3 3 5-5',
 queue:'M5 5h14M5 12h10M5 19h6M18 15v6M15 18h6',
 notices:'M18 8a6 6 0 0 0-12 0c0 8-3 8-3 10h18c0-2-3-2-3-10M10 21h4',
 history:'M6 3h8l4 4v14H6zM14 3v5h4M9 12h6M9 16h6',
 chat:'M20 11a8 8 0 0 1-8 8H8l-5 3 1-6a8 8 0 1 1 16-5M12 7v8M8 11h8',
 offers:'M3 3h8l10 10-8 8L3 11zM7 7h.01',
 support:'M4 13v-2a8 8 0 0 1 16 0v2M4 12h3v6H4zM17 12h3v6h-3zM20 18v2h-7',
 main:'M3 11l9-8 9 8M5 10v11h5v-7h4v7h5V10',
 arrow:'M15 6l-6 6 6 6',
 pulse:'M2 12h5l3-7 4 14 3-7h5',
 lab:'M9 3h6M10 3v7L4 20a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1l-6-10V3M7 15h10',
 search:'M10.5 3a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15M16 16l5 5',
 refresh:'M20 8a8 8 0 1 0 1 7M20 3v5h-5',
 exit:'M10 3H4v18h6M9 12h12M17 8l4 4-4 4',
 more:'M5 12h.01M12 12h.01M19 12h.01',
 check:'M5 12l4 4L19 6',
 clock:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M12 6v6l4 2',
 pin:'M12 21s7-6 7-12a7 7 0 1 0-14 0c0 6 7 12 7 12M12 9h.01',
} as const;
export type Glyph=keyof typeof glyphs;
export function MedicalIcon({name,path,size=26,color=colors.teal}:{name?:Glyph;path?:string;size?:number;color?:string}){
 return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none"><Path d={path??glyphs[name??'pulse']} stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"/></Svg>
}
export function ServiceCard({title,description,icon,path,onPress,disabled=false,urgent=false,tile=false}:{title:string;description:string;icon?:Glyph;path?:string;onPress:()=>void;disabled?:boolean;urgent?:boolean;tile?:boolean}){
 const iconTone:readonly [string,string]=icon==='lab'?['#F0E8FA','#6B4692']:icon==='nurse'||icon==='home'?['#E6F2EE','#246B56']:icon==='bookings'||icon==='repClock'?['#E6F0FB','#245C94']:icon==='representative'||icon==='offers'?['#FFF1DE','#855A21']:icon==='chat'?['#E5EDF9','#3D598B']:[colors.pale,colors.teal];
 const tint=urgent?'#9c3039':iconTone[1];
 return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityHint={description||undefined} accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={({pressed})=>[s.card,tile&&s.tile,urgent&&s.urgentCard,pressed&&s.pressed,disabled&&{opacity:.55}]}><LinearGradient colors={urgent?['#fff3f2','#f9dedd']:[colors.white,iconTone[0]]} style={[s.icon,tile&&s.tileIcon]}><MedicalIcon name={icon} path={path} color={tint}/></LinearGradient><View style={[s.copy,tile&&s.tileCopy]}><Text style={[s.title,tile&&s.tileTitle,urgent&&{color:'#9c3039'}]}>{title}</Text>{description&&!tile?<Text style={s.description}>{description}</Text>:null}</View></Pressable>
}
export function SectionHeading({title,subtitle,icon}:{title:string;subtitle?:string;icon?:Glyph}){return <View style={s.headingWrap}>{icon?<MedicalIcon name={icon} size={22}/>:<View style={s.accent}/>}<View style={{flex:1}}><Text accessibilityRole="header" style={s.heading}>{title}</Text>{subtitle&&<Text style={s.subheading}>{subtitle}</Text>}</View></View>}
const s=StyleSheet.create({card:{minHeight:86,flexDirection:'row-reverse',alignItems:'center',gap:layout.space,padding:layout.space,backgroundColor:colors.white,borderRadius:layout.radius,borderWidth:1,borderColor:colors.border,shadowColor:colors.ink,shadowOffset:{width:0,height:2},shadowOpacity:.04,shadowRadius:6,elevation:1},tile:{minHeight:116,flexDirection:'column',alignItems:'center',justifyContent:'center',gap:8,padding:10,borderRadius:19},tileIcon:{alignSelf:'center',width:44,height:44,borderRadius:14},tileCopy:{flex:0},tileTitle:{fontSize:14,textAlign:'center',lineHeight:20},urgentCard:{borderColor:'#eac8c8',backgroundColor:'#fffafa'},pressed:{opacity:.82,transform:[{scale:.985}]},icon:{width:48,height:48,borderRadius:16,alignItems:'center',justifyContent:'center'},copy:{flex:1,gap:4},title:{fontSize:18,fontWeight:'800',color:colors.ink,textAlign:'right'},description:{fontSize:14,color:colors.muted,textAlign:'right',lineHeight:21},headingWrap:{flexDirection:'row-reverse',alignItems:'center',gap:9,marginTop:14,marginBottom:7},accent:{width:4,height:28,borderRadius:3,backgroundColor:colors.accent},heading:{fontSize:20,fontWeight:'800',textAlign:'right',color:colors.ink},subheading:{fontSize:14,textAlign:'right',color:colors.muted,marginTop:3,lineHeight:19}});

export function PatientPanel({children}:{children:ReactNode}){return <View style={u.panel}>{children}</View>}
export function PatientLine({children}:{children:ReactNode}){return <Text style={u.line}>{children}</Text>}
function actionGlyph(label:string):Glyph|undefined{
 if(/^(حجز موعد|طلب زيارة|إضافة فترة|تأكيد الموعد)/.test(label))return 'bookings';
 if(/^(تحديث|إعادة تحميل)/.test(label))return 'refresh';
 if(/^(قبول|تأكيد|حفظ|إكمال|نشر)/.test(label))return 'check';
 if(/^(رفض|إلغاء|إنهاء)/.test(label))return 'close';
 if(/^(إرسال)/.test(label))return 'send';
 if(/^(الاتصال)/.test(label))return 'phone';
 if(/^(العودة)/.test(label))return 'arrow';
 if(/^(البحث)/.test(label))return 'search';
 return undefined;
}
export function PatientAction({label,onPress,disabled=false,secondary=false,icon}:{label:string;onPress:()=>void;disabled?:boolean;secondary?:boolean;icon?:Glyph}){const glyph=icon??actionGlyph(label);return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={({pressed})=>[u.action,secondary&&u.secondary,(pressed||disabled)&&{opacity:.6}]}>{glyph&&<MedicalIcon name={glyph} size={19} color={secondary?colors.teal:'white'}/>}<Text style={[u.actionText,secondary&&{color:colors.teal}]}>{label}</Text></Pressable>}
export function PatientField({label,value,onChange,multiline=false,maxLength=500,disabled=false}:{label:string;value:string;onChange:(v:string)=>void;multiline?:boolean;maxLength?:number;disabled?:boolean}){return <View style={{gap:7}}><Text style={u.label}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={onChange} editable={!disabled} multiline={multiline} maxLength={maxLength} style={[u.input,multiline&&{minHeight:92,textAlignVertical:'top'}]}/></View>}
const states:Record<string,string>={pending:'بانتظار الموافقة',confirmed:'مؤكد',approved:'مقبول',accepted:'مقبول',rejected:'مرفوض',cancelled:'ملغى',completed:'مكتمل',waiting:'في الانتظار',called:'حان دورك',quoted:'بانتظار موافقتك',en_route:'في الطريق',arrived:'تم الوصول',results_ready:'النتائج جاهزة'};
export function PatientStatus({status}:{status:string}){const good=['confirmed','approved','accepted','completed','results_ready','called'].includes(status),bad=['rejected','cancelled'].includes(status);return <View style={[u.status,{backgroundColor:good?'#e1f4e9':bad?'#fae8e8':'#fff1d8'}]}><Text style={{fontSize:12,fontWeight:'700',color:good?'#22664b':bad?'#9c3a3a':'#805911'}}>{states[status]??'حالة غير معروفة'}</Text></View>}
export function ProfileRow({title,subtitle,icon='doctors'}:{title:string;subtitle?:string;icon?:Glyph}){return <View style={u.profile}><View style={u.profileIcon}><MedicalIcon name={icon} size={27}/></View><View style={{flex:1,gap:4}}><Text style={u.profileTitle}>{title}</Text>{!!subtitle&&<Text style={u.line}>{subtitle}</Text>}</View></View>}
export function EmptyState({text}:{text:string}){return <PatientPanel><View style={{alignItems:'center',padding:12,gap:12}}><View style={u.profileIcon}><MedicalIcon name="history"/></View><Text style={{color:colors.muted,textAlign:'center',lineHeight:22}}>{text}</Text></View></PatientPanel>}
const u=StyleSheet.create({panel:{padding:20,gap:16,borderRadius:26,borderWidth:1,borderColor:colors.border,backgroundColor:'white'},line:{fontSize:14,color:colors.muted,textAlign:'right',lineHeight:23},label:{fontSize:14,fontWeight:'700',color:colors.ink,textAlign:'right'},input:{minHeight:56,borderWidth:1,borderColor:"#567881",backgroundColor:colors.bg,borderRadius:14,padding:13,textAlign:'right',color:colors.ink},action:{minHeight:layout.touch,backgroundColor:colors.teal,padding:14,borderRadius:16,alignItems:'center',justifyContent:'center',flexDirection:'row-reverse',gap:8},secondary:{backgroundColor:colors.pale,borderWidth:1,borderColor:colors.border},actionText:{color:'white',fontWeight:'700',fontSize:15,textAlign:'center',flexShrink:1},status:{alignSelf:'flex-end',paddingVertical:7,paddingHorizontal:12,borderRadius:20},profile:{flexDirection:'row-reverse',alignItems:'center',gap:12},profileIcon:{width:60,height:60,borderRadius:18,backgroundColor:colors.pale,alignItems:'center',justifyContent:'center'},profileTitle:{fontSize:17,fontWeight:'800',color:colors.ink,textAlign:'right'}});
