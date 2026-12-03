import {useEffect,useState} from 'react';
import {AppState} from 'react-native';
import {stageSession,type Role,type SessionAccount} from './api/session';
export function useSessionGuard(origin:string|undefined,accountId:string|undefined,roles:readonly Role[]|undefined,onInvalid:()=>void){
 const [verified,setVerified]=useState<string|null>(null);
 // Capture the stable identity for each effect. Never show protected UI during foreground recheck.
 const roleKey=roles?.join(',')??'';
 const identity=origin&&accountId&&roleKey?JSON.stringify([origin,accountId,roleKey]):null;
 useEffect(()=>{
  if(!origin||!accountId||!roleKey){setVerified(null);return}
  let generation=0,disposed=false;
  const recheck=async()=>{
   const current=++generation;setVerified(null);
   if(AppState.currentState!=='active')return;
   try{await stageSession(origin,roleKey.split(',') as Role[]).verify(accountId);
    if(!disposed&&current===generation&&AppState.currentState==='active')setVerified(identity);
   }catch{if(!disposed&&current===generation){setVerified(null);onInvalid()}}
  };
  void recheck();
  const sub=AppState.addEventListener('change',()=>void recheck());
  return()=>{disposed=true;generation++;sub.remove()};
 // onInvalid is a stable state setter wrapper provided by the caller.
 },[origin,accountId,roleKey,identity,onInvalid]);
 return !!identity&&verified===identity&&AppState.currentState==='active';
}


// Read the server's cookie-backed session on entry, including after reopening either app.
export function useRestoreSession(
 origin:string|undefined,
 roles:readonly Role[]|undefined,
 onRestored:(account:SessionAccount|null)=>void,
){
 const key=roles?.join(',')??'';
 const scope=origin&&key?JSON.stringify([origin,key]):null;
 const [checked,setChecked]=useState<string|null>(null);
 useEffect(()=>{
  if(!origin||!scope)return;
  let current=true;
  Promise.resolve().then(()=>stageSession(origin,key.split(',') as Role[]).restore())
   .then(account=>{if(current)onRestored(account)})
   .catch(()=>{if(current)onRestored(null)})
   .finally(()=>{if(current)setChecked(scope)});
  return()=>{current=false};
 },[origin,key,scope,onRestored]);
 return scope!==null&&checked!==scope;
}
