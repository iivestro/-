import {createTransport} from './transport';
import {validateLocation} from './patient-model';
import {readPrivateDocument} from './private-document';
import { decodeCarePage, decodeClinicSchedule, decodeManagedClinics, decodeCenterOverview, managedPath, num, record, txt, uuid, type ClinicSchedule, type Row } from './care-model';
export { num, record, txt, uuid } from './care-model';
export type { Row, ClinicSchedule, ClinicShift } from './care-model';
export type HomeLocation={latitude:number;longitude:number};
// The backend accepts up to six decimal places. Never send a partial or invalid point.
export function homeLocationPayload(location:HomeLocation){
 validateLocation(location.latitude,location.longitude);
 return {latitude:location.latitude.toFixed(6),longitude:location.longitude.toFixed(6)};
}
export function readHomeLocation(row:Row):HomeLocation|null{
 const parse=(v:unknown)=>typeof v==='number'?v:typeof v==='string'&&v.trim()!==''?Number(v):NaN;
 const latitude=parse(row.latitude),longitude=parse(row.longitude);
 try{validateLocation(latitude,longitude);return {latitude,longitude}}catch{return null}
}
type HomeProgress =
  | {status: 'quoted'; arrival: string; quoted_price: number}
  | {status: 'accepted'|'rejected'|'completed'|'en_route'|'arrived'|'results_ready'; arrival?: string; result?: string};
type Method='GET'|'POST'|'PUT'|'PATCH'|'DELETE';
export function careApi(origin:string,accountId:string,roles:readonly string[]){
 const request=createTransport(origin);uuid(accountId);
 const base=new URL(origin);
 async function check(){const s=await request('/v2/session',record);if(!roles.includes(txt(s.role))||record(s.account).id!==accountId||typeof s.csrfToken!=='string'||!s.csrfToken)throw new Error('Session changed');return s.csrfToken}
 async function call(path:string,method:Method='GET',body?:unknown){const csrf=await check();const result=await request(path,v=>v,{method,body,csrf});await check();return result}
 async function list(path:string){return decodeCarePage(await call(path))}
 const document=(path:string,mime:string)=>readPrivateDocument(new URL(path,base),mime,check);
 const chart=(patient:string)=>'/v2/clinical/patients/'+uuid(patient)+'/records';
 const clinicPath=(id:string)=>'/v2/clinics/'+uuid(id)+'/schedule';
 return {
 professionalProfile:async()=>record(await call('/v2/clinics/profile')),
 centerOverview:async(cursor?:string)=>decodeCenterOverview(await call('/v2/clinics/center-overview'+(cursor?'?cursor='+encodeURIComponent(cursor):'')),base),
 clinicSummary:async()=>decodeCarePage(await call(managedPath+'?summary=1')),
 managedClinics:async(cursor?:string)=>decodeManagedClinics(await call(managedPath+(cursor?'?cursor='+encodeURIComponent(cursor):'')),base),
 clinicSchedule:async(id:string):Promise<ClinicSchedule>=>decodeClinicSchedule(await call(clinicPath(id))),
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
 providers:()=>list('/v2/home/providers'),
 requests:()=>list('/v2/home/requests'),
 requestHome:(provider:string,description:string,address:string,location?:HomeLocation,contactPhone?:string,selectedServices?:string[])=>{
  if(!address.trim())throw new Error('Visit address required');
  if(!contactPhone||!/^07[0-9]{9}$/.test(contactPhone.trim()))throw new Error('Invalid contact phone');
  if(!selectedServices?.length||selectedServices.length>50)throw new Error('Select home services');
  return call('/v2/home/requests','POST',{
    provider:uuid(provider),
    description:description.trim(),
    address:address.trim(),
    contact_phone:contactPhone.trim(),
    selected_services:selectedServices,
    ...(location?homeLocationPayload(location):{})
  });
 },
 homeDecision:(id:number,status:'confirmed'|'cancelled',reason?:string)=>call('/v2/home/requests/'+num(id)+'/decision','POST',{status,...(reason!==undefined?{cancellation_reason:reason.trim()}:{})}),
 progress:(id:number,body:HomeProgress)=>call('/v2/home/requests/'+num(id),'PATCH',body),
 offers:(audience:'doctor'|'center')=>list('/v2/offers?audience='+audience),
 complaints:()=>list('/v2/complaints'),
 complaint:(data:FormData|{kind:'complaint'|'problem';body:string})=>call('/v2/complaints','POST',data),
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
