import {useState} from 'react';
import {Pressable,Text,View} from 'react-native';
import {colors,PatientLine} from '@hader/mobile-shared/design';

const pad=(n:number)=>String(n).padStart(2,'0');
export const validClock=(value:string)=>/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
export function baghdadDate(offset=0){return new Date(Date.now()+3*3600000+offset*86400000).toISOString().slice(0,10)}
export function TimeChoice({label,value,onChange,disabled=false}:{label:string;value:string;onChange:(value:string)=>void;disabled?:boolean}){
 const [open,setOpen]=useState(false);
 const [part,setPart]=useState<'hour'|'minute'>('hour');
 const time=validClock(value.slice(0,5))?value.slice(0,5):'';
 const choose=(n:number)=>{
  if(part==='hour'){onChange(pad(n)+':'+(time.slice(3)||'00'));setPart('minute');}
  else{onChange((time.slice(0,2)||'00')+':'+pad(n));setOpen(false)}
 };
 return <View style={{gap:6}}>
  <PatientLine>{label}</PatientLine>
  <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{expanded:open,disabled}} disabled={disabled} onPress={()=>{setOpen(v=>!v);setPart('hour')}} style={{borderWidth:1,borderColor:colors.border,borderRadius:12,padding:12,minHeight:48,justifyContent:'center'}}>
   <Text style={{color:colors.ink,textAlign:'right'}}>{time||'اختر الساعة والدقيقة'}</Text>
  </Pressable>
  {open&&<View style={{gap:8}}><PatientLine>{part==='hour'?'اختر الساعة (24 ساعة)':'اختر الدقيقة'}</PatientLine>
   <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>
    {Array.from({length:part==='hour'?24:60},(_,n)=><Pressable key={n} accessibilityRole="button" accessibilityLabel={part==='hour'?'ساعة '+pad(n):'دقيقة '+pad(n)} disabled={disabled} onPress={()=>choose(n)} style={{borderWidth:1,borderColor:colors.border,borderRadius:8,minWidth:48,minHeight:44,alignItems:'center',justifyContent:'center'}}><Text style={{color:colors.ink}}>{pad(n)}</Text></Pressable>)}
   </View>
  </View>}
 </View>
}
