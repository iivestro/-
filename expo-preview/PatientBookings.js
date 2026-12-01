import React, { useEffect, useRef, useState } from 'react';
import NativeBookingRequest from './NativeBookingRequest';
import { Alert, ActivityIndicator, Button, FlatList, StyleSheet, Text, TextInput, View } from 'react-native';
import patientApi from './patient-api.cjs';

const api = patientApi.createPatientApi(process.env.EXPO_PUBLIC_HADER_ENV, process.env.EXPO_PUBLIC_HADER_PUBLIC_KEY);
export const nativePatientEnabled = Boolean(api);
const labels = { doctor:'حجز طبيب', center:'حجز مركز طبي', home:'طلب خدمة منزلية' };
const statuses = { pending:'قيد الانتظار', approved:'مقبول', confirmed:'مؤكد', rejected:'مرفوض', cancelled:'ملغي', completed:'مكتمل', quoted:'عرض متاح', en_route:'في الطريق', arrived:'وصل مقدم الخدمة', results_ready:'النتائج جاهزة' };
function dateLabel(row) {
  if (row.appointmentAt) {
    const date = new Date(row.appointmentAt);
    if (Number.isFinite(date.getTime())) return date.toLocaleString('ar-IQ',{timeZone:'Asia/Baghdad'});
  }
  return row.date ? row.date + (row.arrivalTime ? ' — ' + row.arrivalTime.slice(0,5) : '') : 'بانتظار تحديد الموعد';
}
export default function PatientBookings({ onBack }) {
  const [name,setName]=useState('');
  const [password,setPassword]=useState('');
  const [signedIn,setSignedIn]=useState(false);
  const [requestOpen,setRequestOpen]=useState(false);
  const [rows,setRows]=useState([]);
  const [page,setPage]=useState(0);
  const [hasMore,setHasMore]=useState(false);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const session=useRef(null), alive=useRef(true), locked=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;const old=session.current;session.current=null;if(old)void api.logout(old).catch(()=>{});};},[]);
  async function load(activeSession, nextPage) {
    const result=await api.bookings(activeSession,nextPage);
    if(!alive.current||session.current!==activeSession)return;
    setRows(previous=>nextPage ? [...previous,...result.rows.filter(row=>!previous.some(old=>old.id===row.id))] : result.rows);
    setPage(nextPage);setHasMore(result.hasMore);setMessage('');
  }
  async function signIn() {
    if(locked.current)return;
    locked.current=true;setBusy(true);setMessage('');
    try{
      const active=await api.login(name,password);
      if(!alive.current){void api.logout(active).catch(()=>{});return;}
      session.current=active;setSignedIn(true);setPassword('');
      await load(active,0);
    }catch{
      if(alive.current)setMessage('تعذر تسجيل الدخول أو تحميل الحجوزات. تحقق من الحساب وحاول مجدداً.');
    }finally{locked.current=false;if(alive.current)setBusy(false);}
  }
  async function refresh(nextPage=0){
    if(locked.current||!session.current)return;
    locked.current=true;setBusy(true);
    try{await load(session.current,nextPage);}
    catch(error){if(alive.current){if(error.message==='unauthorized'){session.current=null;setRows([]);setSignedIn(false);}setMessage('تعذر تحديث الحجوزات. أعد تسجيل الدخول عند انتهاء الجلسة.');}}
    finally{locked.current=false;if(alive.current)setBusy(false);}
  }
  async function signOut(){
    if(locked.current)return;
    const old=session.current;session.current=null;setRows([]);setSignedIn(false);setPassword('');setName('');setMessage('');
    if(old)await api.logout(old).catch(()=>{});
  }
  async function cancel(row){
    if(locked.current||!session.current)return;
    Alert.alert('إلغاء الحجز','هل تريد إلغاء الطلب؟',[{text:'رجوع',style:'cancel'},{text:'إلغاء الطلب',style:'destructive',onPress:async()=>{
      if(locked.current||!session.current)return;
      locked.current=true;setBusy(true);
      try{await api.cancelBooking(session.current,row);await load(session.current,0);}
      catch{if(alive.current)setMessage('تعذر تأكيد الإلغاء. حدّث الحجوزات قبل المحاولة.');}
      finally{locked.current=false;if(alive.current)setBusy(false);}
    }}]);
  }
  if(requestOpen&&signedIn&&session.current)return <NativeBookingRequest api={api} session={session.current} onBack={()=>setRequestOpen(false)} onBooked={()=>{setRequestOpen(false);void refresh(0);}}/>;
  return <View style={s.screen}>
    <Button title="العودة إلى البوابات" onPress={onBack}/>
    <Text style={s.title}>حاضر | حجوزاتي</Text>
    <Text style={s.note}>{api.environment==='staging'?'نسخة التدريب — حسابات تجريبية فقط':'واجهة المراجع الأصلية — الحجوزات'}</Text>
    {!signedIn?<View style={s.card}>
      <Text style={s.text}>الاسم الكامل</Text>
      <TextInput style={s.input} value={name} onChangeText={setName} editable={!busy} autoCorrect={false} />
      <Text style={s.text}>كلمة المرور</Text>
      <TextInput style={s.input} value={password} onChangeText={setPassword} secureTextEntry editable={!busy} autoCapitalize="none" />
      <Button title="تسجيل الدخول" disabled={busy||!name.trim()||!password} onPress={signIn}/>
    </View>:<>
      <Button title="طلب موعد جديد" disabled={busy} onPress={()=>setRequestOpen(true)}/>
      <Button title="تسجيل الخروج" disabled={busy} onPress={signOut}/>
      <FlatList data={rows} keyExtractor={row=>row.id} refreshing={busy} onRefresh={()=>refresh(0)}
        ListEmptyComponent={!busy?<Text style={s.note}>لا توجد حجوزات للعرض.</Text>:null}
        ListFooterComponent={hasMore?<Button title="عرض المزيد" disabled={busy} onPress={()=>refresh(page+1)}/>:null}
        renderItem={({item})=><View style={s.card}><Text style={s.text}>{labels[item.kind]}</Text><Text style={s.text}>{statuses[item.status]||'قيد المعالجة'}</Text><Text style={s.note}>{dateLabel(item)}</Text>{item.kind!=="home"&&["pending","approved","confirmed"].includes(item.status)&&<Button title="إلغاء الطلب" disabled={busy} onPress={()=>cancel(item)}/>}</View>}/>
    </>}
    {busy&&<ActivityIndicator/>}
    {!!message&&<Text accessibilityLiveRegion="polite" style={s.error}>{message}</Text>}
  </View>;
}
const s=StyleSheet.create({
  screen:{flex:1,backgroundColor:'#f4fafb',padding:16,gap:12},
  title:{fontSize:24,fontWeight:'700',color:'#06475d',textAlign:'right'},
  card:{padding:16,marginVertical:5,borderRadius:14,backgroundColor:'#fff',gap:8},
  text:{fontSize:16,color:'#17324a',textAlign:'right'},
  note:{fontSize:13,color:'#45606c',textAlign:'right'},
  input:{borderWidth:1,borderColor:'#9ebbc7',borderRadius:10,padding:12,textAlign:'right',color:'#17324a'},
  error:{color:'#9e2932',textAlign:'right'}
});
