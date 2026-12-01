import React,{useEffect,useState,useRef} from 'react';
import {Alert,Button,FlatList,Text,TextInput,View,StyleSheet} from 'react-native';

export default function NativeBookingRequest({api,session,onBack,onBooked}){
 const [rows,setRows]=useState([]),[page,setPage]=useState(0),[more,setMore]=useState(false);
 const [target,setTarget]=useState(null),[days,setDays]=useState([]),[selected,setSelected]=useState(null),[notes,setNotes]=useState('');
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const locked=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;void load(0);return()=>{alive.current=false;};},[]);
 async function perform(task){
  if(locked.current)return;
  locked.current=true;setBusy(true);setMessage('');
  try{await task();}catch{if(alive.current)setMessage('تعذر إكمال العملية. تحقق من حجوزاتك قبل إعادة الإرسال.');}
  finally{locked.current=false;if(alive.current)setBusy(false);}
 }
 async function load(next){await perform(async()=>{const result=await api.directory(session,next);if(!alive.current)return;setRows(old=>next?[...old,...result.rows.filter(row=>!old.some(x=>x.key===row.key))]:result.rows);setPage(next);setMore(result.hasMore);});}
 async function choose(row){await perform(async()=>{const result=await api.schedules(session,row);if(!alive.current)return;setTarget(row);setDays(result);setSelected(result[0]?.date||null);setNotes('');});}
 async function submit(){await perform(async()=>{await api.submitBooking(session,target,selected,notes);if(alive.current){Alert.alert('تم إرسال طلب الحجز');onBooked();}});}
 return <View style={s.screen}>
  <Button title={target?'اختيار طبيب آخر':'العودة إلى حجوزاتي'} disabled={busy} onPress={()=>target?setTarget(null):onBack()}/>
  <Text style={s.title}>طلب موعد جديد</Text>
  {!!message&&<Text style={s.error}>{message}</Text>}
  {target?<View style={s.card}>
   <Text style={s.title}>{target.name}</Text>
   {!days.length?<Text style={s.text}>لا يوجد دوام متاح اليوم أو غداً.</Text>:days.map(day=><View key={day.date}><Button title={(selected===day.date?'✓ ':'')+day.label+' — '+day.date} disabled={busy} onPress={()=>setSelected(day.date)}/><Text style={s.text}>{day.slots.map(slot=>slot.start_time.slice(0,5)+' – '+slot.end_time.slice(0,5)).join('، ')}</Text></View>)}
   <TextInput style={s.input} placeholder="ملاحظات (اختياري)" value={notes} onChangeText={setNotes} maxLength={1000} editable={!busy} multiline/>
   <Button title="إرسال طلب الحجز" disabled={busy||!selected} onPress={submit}/>
   <Text style={s.text}>يحدد الطبيب وقت الحضور بعد الموافقة.</Text>
  </View>:<FlatList data={rows} keyExtractor={row=>row.key} refreshing={busy} onRefresh={()=>load(0)}
   ListEmptyComponent={!busy?<Text style={s.text}>لا يوجد أطباء للعرض.</Text>:null}
   ListFooterComponent={more?<Button title="عرض المزيد" disabled={busy} onPress={()=>load(page+1)}/>:null}
   renderItem={({item})=><View style={s.card}><Text style={s.text}>{item.name}</Text><Text style={s.text}>{item.specialty}</Text><Button title="اختيار الطبيب" disabled={busy} onPress={()=>choose(item)}/></View>}/>}
 </View>;
}
const s=StyleSheet.create({screen:{flex:1,padding:16,gap:10,backgroundColor:'#f4fafb'},title:{fontSize:23,fontWeight:'700',textAlign:'right',color:'#06475d'},card:{padding:12,marginVertical:5,borderRadius:12,backgroundColor:'#fff',gap:8},text:{textAlign:'right',color:'#17324a'},input:{borderColor:'#aac5cd',borderWidth:1,borderRadius:8,padding:10,textAlign:'right'},error:{textAlign:'right',color:'#a32b35'}});
