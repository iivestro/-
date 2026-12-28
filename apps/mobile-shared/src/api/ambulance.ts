import {createTransport} from './transport';
import {decodeSession, verifiedAccount, type Role} from './session-model';
import {record, uuid} from './care-model';

export type Hospital = {id:string; name:string};
export type Rescue = {id:string; name:string; latitude:number; longitude:number; status:'pending'|'acknowledged'; created:string};
function str(v:unknown){if(typeof v!=='string')throw new Error('Invalid response');return v}
function array<T>(v:unknown,decode:(x:unknown)=>T){if(!Array.isArray(v)||v.length>100)throw new Error('Invalid list');return v.map(decode)}
function coordinate(value:unknown,max:number){if((typeof value!=='number'&&typeof value!=='string')||value==='')throw new Error('Invalid location');const v=Number(value);if(!Number.isFinite(v)||Math.abs(v)>max)throw new Error('Invalid location');return v}
export function validAmbulancePhone(phone:string){return phone.trim()===phone&&/^\+?[0-9]{1,15}$/.test(phone)}
export function ambulanceApi(origin:string,accountId:string,role:'patient'|'hospital'){
 const req=createTransport(origin),roles:readonly Role[]=[role],base='/v2/ambulance/';
 async function check(){const session=await req('/v2/session',decodeSession);if(verifiedAccount(session,roles)?.id!==accountId)throw new Error('Session changed');return session.csrfToken}
 async function get<T>(path:string,decode:(v:unknown)=>T){await check();const result=await req(base+path,decode);await check();return result}
 async function post<T>(path:string,body:unknown,decode:(v:unknown)=>T){const csrf=await check();const value=await req(base+path,decode,{method:'POST',csrf,body});await check();return value}
 return {
  check,
  hospitals:()=>get('hospitals',v=>array(v,x=>{const r=record(x);return {id:uuid(r.account_id),name:str(r.account__full_name)}})),
  send:(hospital:string,name:string,latitude:number,longitude:number)=>post('requests',{hospital:uuid(hospital),name:name.trim(),latitude:coordinate(latitude,90).toFixed(6),longitude:coordinate(longitude,180).toFixed(6),consent:true},v=>{const r=record(v),phone=str(r.phone);if(!validAmbulancePhone(phone))throw new Error('Invalid phone');return {id:uuid(r.id),phone}}),
  requests:()=>get('requests',v=>array<Rescue>(v,x=>{const r=record(x);if(r.status!=='pending'&&r.status!=='acknowledged')throw new Error('Invalid status');return {id:uuid(r.id),name:str(r.name),latitude:coordinate(r.latitude,90),longitude:coordinate(r.longitude,180),status:r.status,created:str(r.created_at)}})),
  decision:(id:string,action:'acknowledged'|'completed')=>post('requests/'+uuid(id)+'/decision',{action},()=>null),
 }
}
