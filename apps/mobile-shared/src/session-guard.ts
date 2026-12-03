import {useEffect,useState} from 'react';
import {AppState} from 'react-native';
import {stageSession,type Role} from './api/session';
export function useSessionGuard(origin:string|undefined,accountId:string|undefined,roles:readonly Role[]|undefined,onInvalid:()=>void){
 const [verified,setVerified]=useState<string|null>(null);
 // Capture the stable identity for each effect. Never show protected UI during foreground recheck.
 const roleKey=roles?.join(',')??'';
 useEffect(()=>{
  if(!origin||!accountId||!roleKey){setVerified(null);return}
  let generation=0,disposed=false;
  const recheck=async()=>{
   const current=++generation;setVerified(null);
   if(AppState.currentState!=='active')return;
   try{await stageSession(origin,roleKey.split(',') as Role[]).verify(accountId);
    if(!disposed&&current===generation&&AppState.currentState==='active')setVerified(accountId);
   }catch{if(!disposed&&current===generation){setVerified(null);onInvalid()}}
  };
  void recheck();
  const sub=AppState.addEventListener('change',()=>void recheck());
  return()=>{disposed=true;generation++;sub.remove()};
 // onInvalid is a stable state setter wrapper provided by the caller.
 },[origin,accountId,roleKey,onInvalid]);
 return !!accountId&&verified===accountId&&AppState.currentState==='active';
}
