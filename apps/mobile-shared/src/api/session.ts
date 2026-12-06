import {createTransport} from './transport';
export type Role='patient'|'doctor'|'center_doctor'|'medical_center'|'representative'|'home_service_provider'|'emergency_doctor';
export type RepresentativeSignup={full_name:string;phone:string;governorate:string;employer_type:'company'|'scientific_office';employer_name:string;email:string;password:string};
export type InvitationActivation={account_id:string;token:string;password:string};
export type RepresentativeVerification=InvitationActivation&{email:string};
export type SessionAccount={id:string;full_name:string;role:Role};
type Session={csrfToken:string;role:string|null;account:{id:string;full_name:string}|null};
function object(v:unknown):Record<string,unknown>{if(typeof v!=='object'||v===null||Array.isArray(v))throw new Error('Invalid response');return v as Record<string,unknown>}
function decode(v:unknown):Session{const x=object(v);if(typeof x.csrfToken!=='string'||!x.csrfToken||!(x.role===null||typeof x.role==='string'))throw new Error('Invalid session');if(x.role===null){if(x.account!==null)throw new Error('Invalid account');return {csrfToken:x.csrfToken,role:null,account:null}}const a=object(x.account);if(typeof a.id!=='string'||typeof a.full_name!=='string')throw new Error('Invalid identity');return {csrfToken:x.csrfToken,role:x.role,account:{id:a.id,full_name:a.full_name}}}
export function stageSession(origin:string,roles:readonly Role[]){
 const request=createTransport(origin);
 const read=()=>request('/v2/session',decode);
 async function signOut(){const s=await read();await request('/v2/session',()=>null,{method:'DELETE',csrf:s.csrfToken});if((await read()).account!==null)throw new Error('Logout not verified')}
 async function anonymousWrite(path:string,body:unknown){
   const s=await read();
   if(s.account)throw new Error('Sign out first');
   await request(path,()=>null,{method:'POST',csrf:s.csrfToken,body});
 }
 function verifiedAccount(s:Session):SessionAccount|null {
   const role=roles.find(allowedRole=>allowedRole===s.role);
   return s.account&&role ? {...s.account,role} : null;
 }
 function allowed(s:Session){return verifiedAccount(s)!==null}
 return {
   async activateInvitation(data:InvitationActivation){
     if(!roles.length||roles.includes('patient'))throw new Error('Professional only');
     await anonymousWrite('/v2/activate',data);
   },
   async registerRepresentative(data:RepresentativeSignup){
     if(!roles.includes('representative'))throw new Error('Representative only');
     await anonymousWrite('/v2/representatives/register',data);
   },
   async verifyRepresentative(data:RepresentativeVerification){
     if(!roles.includes('representative'))throw new Error('Representative only');
     await anonymousWrite('/v2/representatives/verify',data);
   },
   async restore(){
   return verifiedAccount(await read());
 },async verify(accountId:string){const s=await read();if(!allowed(s)||s.account?.id!==accountId)throw new Error('Session changed');return {...s.account,role:s.role!}},async login(identifier:string,password:string){const s=await read();if(s.account)await signOut();const fresh=await read();try{const result=await request('/v2/session',decode,{method:'POST',csrf:fresh.csrfToken,body:{identifier:identifier.trim(),password}});const confirmed=await read();if(!allowed(result)||!allowed(confirmed)||confirmed.account?.id!==result.account?.id)throw new Error('Session or role mismatch');return {...confirmed.account!,role:confirmed.role!}}catch(e){await signOut();throw e}},signOut,async register(data:{full_name:string;phone:string;age:number;governorate:string;password:string}){if(!roles.includes('patient'))throw new Error('Patient only');const s=await read();if(s.account)throw new Error('Sign out first');await request('/v2/patients',()=>null,{method:'POST',csrf:s.csrfToken,body:data})}};
}
