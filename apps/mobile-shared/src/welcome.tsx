import {useCallback,useEffect,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import {AccessibilityInfo,Animated,Easing,Pressable,StyleSheet,Text,View,useWindowDimensions} from 'react-native';
import {LinearGradient} from 'expo-linear-gradient';
import {SafeAreaView} from 'react-native-safe-area-context';
import Svg,{Defs,LinearGradient as SvgGradient,Path,Stop} from 'react-native-svg';
import {welcomeCopy,welcomeMode,welcomeTiming as t} from './welcome-plan';

function Emblem({size}:{size:number}){
  return <Svg width={size} height={size} viewBox="0 0 300 300">
    <Defs><SvgGradient id="emblem" x1="0%" y1="100%" x2="100%" y2="0%"><Stop offset="0" stopColor="#075B65"/><Stop offset="1" stopColor="#19B8AF"/></SvgGradient></Defs>
    <Path fill="url(#emblem)" d="M25.5 88.5C31.5 46.5 56.25 31.5 97.5 41.25C134.25 50.25 153 59.25 186 57L173.25 81C99 87 52.5 128.25 52.5 183C52.5 237.75 99 264.75 149.25 258.75C205.5 252 244.5 207.75 245.25 148.5L264 129C274.5 206.25 226.5 268.5 159.75 279C83.25 291.75 24.75 246.75 24.75 186.75C24.75 128.25 65.25 87 115.5 69C78 57 45.75 51 35.25 89.25L25.5 88.5Z"/>
    <Path fill="#36BFB5" d="M151.5 48C171.5 42 188.5 32.75 202.5 20.25C221.5 34.75 244.25 44.25 270.75 48.75V74.25L251.25 87V64.5C233.25 60 217 53 202.5 43.5C187.5 48 170.5 49.5 151.5 48Z"/>
    <Path fill="#159B99" d="M113.25 123.75C83.25 114.75 68.25 142.5 75.75 167.25C86.25 199.5 124.5 228.75 147.75 245.25C183.75 213 207.75 179.25 233.25 148.5C255 120 275.25 98.25 297.75 83.25C255.75 89.25 225 110.25 193.5 146.25C174.75 167.25 159.75 187.5 144.75 192.75C134.25 192.75 124.5 173.25 107.25 180L94.5 188.25C111.75 209.25 129.75 219.75 145.5 220.5C171.75 216.75 201 183 233.25 145.5C204.75 192.75 173.25 224.25 147.75 245.25V223.5C123 201 90.75 172.5 91.5 152.25C92.25 132 114.75 126 128.25 140.25L147.75 159.75C157.5 141.75 169.5 132 184.5 141.75L195.75 127.5C177.75 111 159 119.25 147.75 131.25C136.5 117.75 123.75 117.75 113.25 123.75Z"/>
  </Svg>;
}

function Waves(){
  return <Svg width="100%" height="100%" viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice" style={StyleSheet.absoluteFillObject}>
    <Defs><SvgGradient id="wave" x1="0%" y1="0%" x2="100%" y2="100%"><Stop offset="0" stopColor="#B8EAE5"/><Stop offset="1" stopColor="#119A9D"/></SvgGradient></Defs>
    <Path d="M0 0H264C173 22 155 96 0 155Z" fill="#B7E8E5" opacity={0.52}/>
    <Path d="M0 0H172C115 39 86 100 0 116Z" fill="url(#wave)" opacity={0.48}/>
    <Path d="M0 761C110 698 158 793 281 714C331 682 360 667 390 667V844H0Z" fill="#A5E3E0" opacity={0.58}/>
    <Path d="M0 823C121 742 183 816 287 754C330 729 359 709 390 707V844H0Z" fill="url(#wave)" opacity={0.83}/>
    <Path d="M278 86l20-12 20 12v24l-20 12-20-12zM318 110l20-12 20 12v24l-20 12-20-12zM30 675l20-12 20 12v24l-20 12-20-12z" fill="none" stroke="#49BDBA" strokeWidth={1.2} opacity={0.26}/>
    <Path d="M298 91v14m-7-7h14M250 790h30l5-7 7 14 9-23 8 16h31" stroke="#FFFFFF" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" opacity={0.7}/>
  </Svg>;
}

function WelcomeScreen({professional,onDone}:{professional:boolean;onDone:()=>void}){
  const {width,height}=useWindowDimensions();
  const size=Math.min(220,width*0.49,height*0.31);
  const logo=useRef(new Animated.Value(1)).current;
  const scale=useRef(new Animated.Value(1)).current;
  const copy=useRef(new Animated.Value(1)).current;
  const fade=useRef(new Animated.Value(1)).current;
  useEffect(()=>{
    let active=true;
    let sequence:Animated.CompositeAnimation|undefined;
    let staticTimer:ReturnType<typeof setTimeout>|undefined;
    const done=()=>{if(active)onDone()};
    const deadline=setTimeout(done,t.deadline);
    const motion=(value:Animated.Value,toValue:number,duration:number)=>Animated.timing(value,{toValue,duration,useNativeDriver:true,easing:Easing.inOut(Easing.quad),isInteraction:false});
    void Promise.all([AccessibilityInfo.isReduceMotionEnabled(),AccessibilityInfo.isScreenReaderEnabled()]).then(([reduced,reader])=>{
      if(!active)return;
      const mode=welcomeMode(reduced,reader);
      if(mode==='skip'){done();return}
      if(mode==='static'){staticTimer=setTimeout(done,t.staticHold);return}
      logo.setValue(0.2);scale.setValue(0.9);copy.setValue(0);
      sequence=Animated.sequence([
        Animated.parallel([motion(logo,1,t.reveal),motion(scale,1,t.reveal),motion(copy,1,t.reveal)]),
        motion(scale,1.045,t.pulse),
        motion(scale,1,t.settle),
        Animated.delay(t.hold),
        motion(fade,0,t.exit),
      ]);
      sequence.start(({finished})=>{if(finished)done()});
    }).catch(()=>{if(active)staticTimer=setTimeout(done,t.staticHold)});
    return ()=>{active=false;clearTimeout(deadline);if(staticTimer!==undefined)clearTimeout(staticTimer);sequence?.stop()};
  },[copy,fade,logo,onDone,scale]);
  const words=welcomeCopy(professional);
  return <Animated.View accessibilityViewIsModal style={[s.overlay,{opacity:fade}]}>
    <LinearGradient colors={['#DDF5F3','#FFFFFF','#E6F7F4']} locations={[0,0.48,1]} style={StyleSheet.absoluteFillObject}/>
    <View pointerEvents="none" accessible={false} style={StyleSheet.absoluteFillObject}><Waves/></View>
    <SafeAreaView style={s.safe}>
      <View style={s.center}>
        <Animated.View style={{opacity:logo,transform:[{scale}],alignItems:'center'}}>
          <Emblem size={size}/>
          <Text accessibilityRole="header" style={s.brand}>{words.title}</Text>
        </Animated.View>
        <Animated.View style={[s.copy,{opacity:copy}]}>
          <Text style={s.welcome}>{words.welcome}</Text>
          <Svg width={Math.min(width*0.58,220)} height={36} viewBox="0 0 220 36">
            <Path d="M2 18H78M142 18H218" stroke="#A4DAD6" strokeWidth={1.3}/>
            <Path d="M84 18H96l5-8 6 14 9-21 8 27 6-12h7" fill="none" stroke="#0A9D98" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round"/>
          </Svg>
          <Text style={s.subtitle}>{words.subtitle}</Text>
        </Animated.View>
      </View>
      <Pressable onPress={onDone} accessibilityRole="button" accessibilityLabel="تخطي شاشة الترحيب" hitSlop={10} style={s.skip}><Text style={s.skipText}>تخطي</Text></Pressable>
    </SafeAreaView>
  </Animated.View>;
}

// One overlay per root mount, not per route or return from the background.
// Keep the navigator mounted underneath so the intro does not delay routing or session restoration.
export function WelcomeGate({children,professional=false}:{children:ReactNode;professional?:boolean}){
  const [visible,setVisible]=useState(true);
  const dismiss=useCallback(()=>setVisible(false),[]);
  return <View style={s.root}>
    <View style={s.root} pointerEvents={visible?'none':'auto'} accessibilityElementsHidden={visible} importantForAccessibility={visible?'no-hide-descendants':'auto'}>{children}</View>
    {visible&&<WelcomeScreen professional={professional} onDone={dismiss}/>}
  </View>;
}
const s=StyleSheet.create({
  root:{flex:1},
  overlay:{...StyleSheet.absoluteFillObject,zIndex:100,backgroundColor:'#FFFFFF',overflow:'hidden'},
  safe:{flex:1,paddingHorizontal:24,paddingVertical:12},
  center:{flex:1,alignItems:'center',justifyContent:'center',gap:28},
  brand:{fontSize:42,fontWeight:'900',color:'#075B65',textAlign:'center',writingDirection:'rtl'},
  copy:{alignItems:'center',gap:5,width:'100%'},
  welcome:{fontSize:24,fontWeight:'800',color:'#075B65',textAlign:'center',writingDirection:'rtl'},
  subtitle:{fontSize:16,color:'#346A70',textAlign:'center',writingDirection:'rtl'},
  skip:{alignSelf:'center',paddingHorizontal:24,paddingVertical:12,minHeight:44,justifyContent:'center',backgroundColor:'#FFFFFFE6',borderRadius:24},
  skipText:{color:'#075B65',fontWeight:'600',fontSize:14},
});
