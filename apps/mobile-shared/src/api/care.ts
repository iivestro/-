import {createTransport} from './transport';
import {readPrivateDocument} from './private-document';
export type Row=Record<string,unknown>;
export function record(v:unknown):Row{if(!v||typeof v!=='object'||Array.isArray(v))throw new Error('Invalid data');return v as Row}
export function txt(v:unknown):string{return typeof v==='string'?v:typeof v==='number'?String(v):''}
export function num(v:unknown):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<1)throw new Error('Invalid id');return v}
export function uuid(v:unknown):string{const s=txt(v);if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s))throw new Error('Invalid id');return s}
export type ClinicShift = {
  weekday: number;
  starts: string;
  ends: string;
  daily_limit: number | null;
  is_available: boolean;
};
export type ClinicSchedule = {daily_limit: number; shifts: ClinicShift[]};
type HomeProgress =
  | {status: 'quoted'; arrival: string; quoted_price: number}
  | {status: 'accepted'|'rejected'|'completed'|'en_route'|'arrived'|'results_ready'; arrival?: string; result?: string};
type Method='GET'|'POST'|'PUT'|'PATCH'|'DELETE';
export function careApi(origin:string,accountId:string,roles:readonly string[]){
 const request=createTransport(origin);uuid(accountId);
 const base=new URL(origin);
 async function check(){const s=await request('/v2/session',record);if(!roles.includes(txt(s.role))||record(s.account).id!==accountId||typeof s.csrfToken!=='string'||!s.csrfToken)throw new Error('Session changed');return s.csrfToken}
 async function call(path:string,method:Method='GET',body?:unknown){const csrf=await check();const result=await request(path,v=>v,{method,body,csrf});await check();return result}
 async function list(path:string){const p=record(await call(path));if(!Array.isArray(p.results))throw new Error('Invalid page');return {items:p.results.map(record),more:!!p.next}}
 async function image(id:number,message:number){
  await check();
  const url=new URL('/v2/emergency/chats/'+num(id)+'/images/'+num(message),base);
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),15000);
  try {
   const response=await fetch(url.toString(),{credentials:'include',redirect:'error',cache:'no-store',signal:controller.signal,headers:{Accept:'image/jpeg,image/png,image/webp'}});
   const mime=(response.headers.get('content-type')??'').split(';')[0]??'';
   const length=Number(response.headers.get('content-length'));
   if(!response.ok||response.redirected||(response.url&&response.url!==url.toString())||!['image/jpeg','image/png','image/webp'].includes(mime)||length>5*1024*1024)throw new Error('Invalid image');
   const blob=await response.blob();if(!blob.size||blob.size>5*1024*1024)throw new Error('Invalid size');
   const data=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(new Error('Unable to read image'));reader.onload=()=>typeof reader.result==='string'&&reader.result.startsWith('data:'+mime+';base64,')?resolve(reader.result):reject(new Error('Invalid image format'));reader.readAsDataURL(blob)});
   await check();return data;
  } finally {clearTimeout(timer)}
 }
 const document=(path:string,mime:string)=>readPrivateDocument(new URL(path,base),mime,check);
 const chart=(patient:string)=>'/v2/clinical/patients/'+uuid(patient)+'/records';
 const managedPath='/v2/clinics/managed';
 const clinicPath=(id:string)=>'/v2/clinics/'+uuid(id)+'/schedule';
 const chat=(id:number)=>'/v2/emergency/chats/'+num(id)+'/messages';
 return {
 managedClinics:async(cursor?:string)=>{
  const page=record(await call(managedPath+(cursor?'?cursor='+encodeURIComponent(cursor):'')));
  if(!Array.isArray(page.results))throw new Error('Invalid clinic list');
  const next=typeof page.next==='string'?new URL(page.next,base):null;
  if(next&&(next.origin!==base.origin||next.pathname!==managedPath))throw new Error('Invalid clinic page');
  return {items:page.results.map(item=>{const clinic=record(item);return {id:uuid(clinic.doctor_id),name:txt(clinic.doctor__full_name)}}),
    nextCursor:next?.searchParams.get('cursor')??null};
 },
 clinicSchedule:async(id:string):Promise<ClinicSchedule>=>{
  const schedule=record(await call(clinicPath(id)));
  const limit=num(schedule.daily_limit);
  if(limit>1000||!Array.isArray(schedule.shifts)||schedule.shifts.length>70)throw new Error('Invalid schedule');
  return {daily_limit:limit,shifts:schedule.shifts.map(item=>{
   const shift=record(item);
   const {weekday,starts,ends,is_available,daily_limit}=shift;
   if(typeof weekday!=='number'||!Number.isInteger(weekday)||weekday<0||weekday>6||
    typeof starts!=='string'||typeof ends!=='string'||typeof is_available!=='boolean')throw new Error('Invalid shift');
   return {weekday,starts,ends,is_available,daily_limit:daily_limit===null?null:num(daily_limit)};
  })};
 },
 saveClinicSchedule:(id:string,schedule:ClinicSchedule)=>call(clinicPath(id),'PUT',schedule),
 assertSession:async()=>{await check()},
 recordFile:(id:string,mime:string)=>document('/v2/medical/records/'+uuid(id),mime),
 clinicalFiles:(patient:string)=>list(chart(patient)),
 clinicalFile:(patient:string,id:string,mime:string)=>document(chart(patient)+'/'+uuid(id),mime),
 homeFile:(id:number,file:string,mime:string)=>document('/v2/home/requests/'+num(id)+'/files/'+uuid(file),mime),
 history:async()=>record(await call('/v2/medical/history')).data,
 saveHistory:(chronic_conditions:string,current_complaints:string)=>call('/v2/medical/history','PUT',{chronic_conditions,current_complaints}),
 records:()=>list('/v2/medical/records'),
 uploadRecord:(data:FormData)=>call('/v2/medical/records','POST',data),
 homeFiles:async(id:number)=>{const v=await call('/v2/home/requests/'+num(id)+'/files');if(!Array.isArray(v))throw new Error('Invalid files');return v.map(record)},
 uploadHome:(id:number,data:FormData)=>call('/v2/home/requests/'+num(id)+'/files','POST',data),
 image,
 uploadImage:(id:number,data:FormData)=>call('/v2/emergency/chats/'+num(id)+'/images','POST',data),
 providers:()=>list('/v2/home/providers'),
 requests:()=>list('/v2/home/requests'),
 requestHome:(provider:string,description:string,address:string)=>call('/v2/home/requests','POST',{provider:uuid(provider),description,address}),
 homeDecision:(id:number,status:'confirmed'|'cancelled',reason?:string)=>call('/v2/home/requests/'+num(id)+'/decision','POST',{status,...(reason!==undefined?{cancellation_reason:reason.trim()}:{})}),
 progress:(id:number,body:HomeProgress)=>call('/v2/home/requests/'+num(id),'PATCH',body),
 chats:()=>list('/v2/emergency/chats'),
 createChat:()=>call('/v2/emergency/chats','POST'),
 messages:(id:number)=>list(chat(id)),
 send:(id:number,body:string)=>call(chat(id),'POST',{body}),
 claim:(id:number)=>call(chat(id),'PUT'),
 close:(id:number)=>call(chat(id),'DELETE'),
 offers:(audience:'doctor'|'center')=>list('/v2/offers?audience='+audience),
 tickets:()=>list('/v2/support'),
 ticket:(subject:string,body:string)=>call('/v2/support','POST',{subject,body}),
 bookings:()=>list('/v2/bookings'),
 decision:(id:string,kind:'doctor'|'center',action:'confirm'|'reschedule'|'reject'|'complete',detail?:string)=>call('/v2/bookings/decision','POST',{appointment_id:uuid(id),kind,action,...(action==='confirm'||action==='reschedule'?{appointment_at:detail}:action==='reject'?{rejection_reason:detail}:{})}),
 slots:()=>list('/v2/representatives/slots'),
 createSlot:(starts:string,ends:string,capacity:number)=>call('/v2/representatives/slots','POST',{starts,ends,capacity}),
 visits:()=>list('/v2/representatives/visits'),
 visit:(slot:number)=>call('/v2/representatives/visits','POST',{slot:num(slot)}),
 visitDecision:(id:number,status:'approved'|'rejected',entry_time?:string)=>call('/v2/representatives/visits/'+num(id),'PATCH',{status,...(status==='approved'?{entry_time}:{})}),
 queue:()=>list('/v2/queue'),
 checkin:(id:string)=>call('/v2/queue/checkin/'+uuid(id),'POST'),
 queueStatus:(id:number,status:'called'|'completed'|'cancelled')=>call('/v2/queue/'+num(id),'PATCH',{status}),
 registerDevice:(expo:string)=>call('/v2/notifications/devices','PUT',{expo}),
 unregisterDevice:(expo:string)=>call('/v2/notifications/devices','DELETE',{expo}),
 notices:()=>list('/v2/notifications'),
 markRead:(id:number)=>call('/v2/notifications/'+num(id)+'/read','PUT'),
 };
}
