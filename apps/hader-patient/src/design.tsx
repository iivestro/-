import {Pressable,StyleSheet,Text,View} from 'react-native';
import {LinearGradient} from 'expo-linear-gradient';
import Svg,{Path} from 'react-native-svg';
export const colors={ink:'#103b49',muted:'#52707b',navy:'#073b4c',teal:'#087e87',bg:'#f2f8f9',border:'#dcebed',pale:'#e2f5f3',white:'#ffffff'} as const;
export const glyphs={
 doctors:'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2M12 16v5M9.5 18.5h5',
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
} as const;
export type Glyph=keyof typeof glyphs;
export function MedicalIcon({name,path,size=26,color=colors.teal}:{name?:Glyph;path?:string;size?:number;color?:string}){
 return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none"><Path d={path??glyphs[name??'pulse']} stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round"/></Svg>
}
export function ServiceCard({title,description,icon,path,onPress,disabled=false,urgent=false}:{title:string;description:string;icon?:Glyph;path?:string;onPress:()=>void;disabled?:boolean;urgent?:boolean}){
 const tint=urgent?'#a75832':colors.teal;
 return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityHint={description} accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={({pressed})=>[s.card,pressed&&s.pressed,disabled&&{opacity:.55}]}><LinearGradient colors={urgent?['#fff3e9','#fbe6d7']:['#e8f9f6','#d3efed']} style={s.icon}><MedicalIcon name={icon} path={path} color={tint}/></LinearGradient><View style={s.copy}><Text style={[s.title,urgent&&{color:'#8d4d2e'}]}>{title}</Text><Text style={s.description}>{description}</Text></View><View style={s.arrow}><MedicalIcon name="arrow" size={18} color={tint}/></View></Pressable>
}
export function SectionHeading({title,subtitle}:{title:string;subtitle?:string}){return <View style={s.headingWrap}><View style={s.accent}/><View style={{flex:1}}><Text style={s.heading}>{title}</Text>{subtitle&&<Text style={s.subheading}>{subtitle}</Text>}</View></View>}
const s=StyleSheet.create({card:{minHeight:94,flexDirection:'row-reverse',alignItems:'center',gap:14,padding:14,backgroundColor:colors.white,borderRadius:22,borderWidth:1,borderColor:colors.border,shadowColor:'#123e4a',shadowOpacity:.06,shadowOffset:{width:0,height:5},shadowRadius:12,elevation:2},pressed:{opacity:.82,transform:[{scale:.985}]},icon:{width:56,height:56,borderRadius:18,alignItems:'center',justifyContent:'center'},copy:{flex:1,gap:4},title:{fontSize:17,fontWeight:'800',color:colors.ink,textAlign:'right'},description:{fontSize:12,color:colors.muted,textAlign:'right',lineHeight:20},arrow:{width:30,height:30,borderRadius:15,backgroundColor:'#f2f8f8',alignItems:'center',justifyContent:'center'},headingWrap:{flexDirection:'row-reverse',alignItems:'center',gap:9,marginTop:10,marginBottom:5},accent:{width:4,height:28,borderRadius:3,backgroundColor:'#13a49b'},heading:{fontSize:21,fontWeight:'900',textAlign:'right',color:colors.ink},subheading:{fontSize:12,textAlign:'right',color:colors.muted,marginTop:3,lineHeight:19}});
