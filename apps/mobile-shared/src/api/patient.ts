import {createTransport} from './transport';
type Row=Record<string,unknown>;
function row(v:unknown):Row{if(!v||typeof v!=='object'||Array.isArray(v))throw new Error('Invalid response');return v as Row}
function string(v:unknown):string{if(typeof v!=='string')throw new Error('Invalid field');return v}
function uuid(v:unknown):string{const id=string(v);if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw new Error('Invalid ID');return id}
function optional(v:unknown):string{return typeof v==='string'?v:''}
export type Doctor={id:string;name:string;specialty:string;centerId:string|null};
export type Center={id:string;name:string;address:string};
export type Booking={id:string;day:string;status:string;time:string;kind:'doctor'|'center';provider:string;patientsAhead?:number;cancellationReason?:string};
export type NearbyDoctor=Doctor&{distanceKm:number};
export function canCancel(b:Booking){return b.status==='pending'||b.status==='confirmed'}
export type Notice={id:number;title:string;body:string;read:boolean};
export type Queue={id:number;provider:string;number:number;ahead:number;status:string};
function integer(v:unknown):number{if(typeof v!=='number'||!Number.isSafeInteger(v)||v<0)throw new Error('Invalid number');return v}
export function patientApi(origin:string,accountId:string){
 const request=createTransport(origin);uuid(accountId);
 async function session(){const s=await request('/v2/session',row);if(s.role!=='patient'||row(s.account).id!==accountId)throw new Error('Session changed');return string(s.csrfToken)}
 async function scoped<T>(path:string,decode:(v:unknown)=>T,method:'GET'|'POST'|'PUT'='GET',body?:unknown){const csrf=await session();const result=await request(path,decode,{method,csrf,body});await session();return result}
 async function page<T>(path:string,decode:(x:Row)=>T){return scoped(path,v=>{const p=row(v);if(!Array.isArray(p.results))throw new Error('Invalid page');return {items:p.results.map(x=>decode(row(x))),more:typeof p.next==='string'&&p.next.length>0}})}
 return {
 doctors:(query='',centerId?:string)=>page('/v2/catalog/doctors?q='+encodeURIComponent(query)+(centerId?'&center='+encodeURIComponent(uuid(centerId)):''),d=>({id:uuid(d.doctor_id),name:string(d.doctor__full_name),specialty:optional(d.specialty__name_ar)||optional(d.specialty_name),centerId:d.center_id===null?null:uuid(d.center_id)})),
 centers:(query='')=>page('/v2/catalog/centers?q='+encodeURIComponent(query),d=>({id:uuid(d.account_id),name:string(d.name),address:optional(d.address)})),
 bookings:()=>page<Booking>('/v2/bookings',d=>({id:uuid(d.id),day:string(d.requested_date),status:string(d.status),time:optional(d.appointment_at),kind:d.kind==='doctor'||d.kind==='center'?d.kind:(()=>{throw new Error('Unknown booking kind')})(),provider:optional(d.provider_name),cancellationReason:optional(d.cancellation_reason),...(d.patients_ahead==null?{}:{patientsAhead:integer(d.patients_ahead)})})),
 notices:()=>page('/v2/notifications',d=>({id:integer(d.id),title:optional(d.title),body:string(d.body),read:d.is_read===true})),
 queue:()=>page('/v2/queue',d=>({id:integer(d.id),provider:optional(d.provider_name),number:integer(d.number),ahead:integer(d.ahead),status:string(d.status)})),
 book:(doctor:Doctor,day:string)=>scoped('/v2/bookings',v=>uuid(row(v).id),'POST',{kind:doctor.centerId?'center':'doctor',doctor_id:uuid(doctor.id),...(doctor.centerId?{center_id:uuid(doctor.centerId)}:{}),requested_date:day}),
 nearby:(latitude:number,longitude:number)=>{
  if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180)throw new Error('Invalid location');
  return scoped('/v2/providers/nearby?kind=doctors',v=>{if(!Array.isArray(v))throw new Error('Invalid nearby result');return v.map(row).filter(x=>x.account__role==='doctor').map(x=>{if(typeof x.distance_km!=='number'||!Number.isFinite(x.distance_km)||x.distance_km<0)throw new Error('Invalid distance');return {id:uuid(x.account_id),name:string(x.account__full_name),specialty:'',centerId:null,distanceKm:x.distance_km} as NearbyDoctor}).sort((a,b)=>a.distanceKm-b.distanceKm)},'POST',{latitude,longitude})
 },
 cancel:(booking:Booking,reason?:string)=>{if(!canCancel(booking))throw new Error('Booking cannot be cancelled');return scoped('/v2/bookings/decision',v=>{const x=row(v);if(uuid(x.id)!==booking.id||x.status!=='cancelled')throw new Error('Cancellation not confirmed');return null},'POST',{kind:booking.kind,appointment_id:uuid(booking.id),action:'cancel',...(reason!==undefined?{cancellation_reason:reason.trim()}:{})})},
 markRead:(id:number)=>scoped('/v2/notifications/'+integer(id)+'/read',()=>null,'PUT'),
 };
}
