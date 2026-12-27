import {ApiError} from '@hader/mobile-shared/session';
import {removeStagePush} from '@hader/mobile-shared/notifications';
import {careApi,type Row} from '@hader/mobile-shared/care';
import {pickAndUpload} from '@hader/mobile-shared/files';
import {useMemo,useRef,useState} from 'react';
import type {Mode,Props} from '../features/dashboard-config';

export function useProDashboard({origin,account,roles,portal,onLogout,demo}:Props){
 const clinical=useMemo(()=>origin?careApi(origin,account.id,roles):null,[origin,account.id,roles]);const api=demo??clinical!;const lock=useRef(false),readVersion=useRef(0),readingRef=useRef(false);
 const [reading,setReading]=useState(false);
 async function attach(kind:'document'|'image',field:'file'|'image',extra:Record<string,string>,upload:(data:FormData)=>Promise<unknown>){if(demo){await upload(new FormData());return true}return pickAndUpload(kind,field,extra,upload)}
 const [menu,setMenu]=useState(false);
 const [showHours,setShowHours]=useState(false);
 const [attachments,setAttachments]=useState<{key:string;rows:Row[];load:(row:Row)=>ReturnType<ReturnType<typeof careApi>['recordFile']>}|null>(null);
 const [mode,setMode]=useState<Mode|null>(null),[rows,setRows]=useState<Row[]>([]),[more,setMore]=useState(false),[writing,setBusy]=useState(false),[message,setMessage]=useState(''),[a,setA]=useState(''),[b,setB]=useState(''),[quote,setQuote]=useState('');
 const tabs:Mode[]=portal==='doctor'?(account.role==='center_doctor'?['bookings','queue','notices','support']:['bookings','queue','slots','visits','notices','support']):portal==='center'?['bookings','queue','notices','support']:portal==='representative'?['slots','visits','notices','support']:portal==='home-provider'?['home','notices','support']:['notices','support'];
 async function run(fn:()=>Promise<void>){if(lock.current||readingRef.current)return;lock.current=true;setBusy(true);setMessage('');try{await fn()}catch{setRows([]);setAttachments(null);setMessage('تعذر إكمال العملية. تحقق من الصلاحية وحدّث البيانات قبل تكرار الطلب.')}finally{lock.current=false;setBusy(false)}}
 async function load(m:Mode){const version=++readVersion.current;setMode(m);setPendingOnly(false);setAttachments(null);setRows([]);setMore(false);setA('');setB('');setQuote('');const p=await (m==='home'?api.requests():m==='support'?api.tickets():api[m]());if(version!==readVersion.current)return;setRows(p.items);setMore(p.more)}
 function go(m:Mode){
  if(lock.current||(readingRef.current&&m===mode))return;
  setShowHours(false);setMenu(false);setMessage('');readingRef.current=true;setReading(true);
  const pending=load(m),version=readVersion.current;
  void pending.catch(()=>{if(version===readVersion.current){setRows([]);setMessage('تعذر إكمال العملية. تحقق من الصلاحية وحدّث البيانات قبل تكرار الطلب.')}}).finally(()=>{
   if(version===readVersion.current){readingRef.current=false;setReading(false)}
  });
 }
 function leaveRead(){++readVersion.current;readingRef.current=false;setReading(false)}
 function openMenu(){if(lock.current)return;leaveRead();setShowHours(false);setMode(null);setMenu(true);setRows([]);setMore(false);setAttachments(null);setMessage('')}

 function home(){if(lock.current)return;leaveRead();setShowHours(false);setMode(null);setAttachments(null);setMenu(false);setRows([]);setMore(false);setA('');setB('');setQuote('');setMessage('')}
 function logout(){void run(async()=>{
  try{if(!demo&&origin)await removeStagePush(careApi(origin,account.id,roles))}catch{/* Server-side session deletion revokes session-owned devices. */}
  try{await onLogout()}catch{setRows([]);setAttachments(null);setMessage('تعذر تأكيد تسجيل الخروج من الخادم. تحقق من الاتصال ثم أعد المحاولة.')}
 })}
 function action(fn:()=>Promise<unknown>,m:Mode){void run(async()=>{
  try{await fn()}catch(error){
   if(!(error instanceof ApiError)||error.status!==409)throw error;
   await load(mode??m);
   setMessage('تعذر تنفيذ الطلب بسبب حالة السجل الحالية. تم تحديث القائمة.');
   return;
  }
  await load(m);setMessage('تم تنفيذ الطلب');
 })}
 const kind:'center'|'doctor'=portal==='center'||account.role==='center_doctor'?'center':'doctor';
 const quotePrice = /^\d{1,10}$/.test(quote.trim()) ? Number(quote.trim()) : null;
 const validQuote = quotePrice !== null && quotePrice <= 2147483647 && a.trim() !== '';
 const primary=tabs.filter(t=>t!=='notices'&&t!=='support').slice(0,2);
 const [pendingOnly,setPendingOnly]=useState(false);
 const canFilter=(mode==='bookings'||mode==='home'||mode==='visits')&&rows.length>1;
 const visible=canFilter&&pendingOnly?rows.filter(row=>row.status==='pending'):rows;
 function togglePending(){
  setPendingOnly(value=>!value);
  setA('');setB('');setQuote('');setAttachments(null);
 }
 const busy=writing||reading;
 return {writing,openMenu,pendingOnly,canFilter,visible,togglePending,clinical,api,attach,menu,setMenu,showHours,setShowHours,attachments,setAttachments,mode,setMode,rows,setRows,more,busy,message,setMessage,a,setA,b,setB,quote,setQuote,tabs,run,load,go,home,logout,action,kind,quotePrice,validQuote,primary};
}
