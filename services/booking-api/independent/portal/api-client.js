"use strict";
// The independent portal talks to a same-origin HTTP API only.
const HaderAPI=(()=>{
 const prefix="/api/v1/";
 const id=value=>{
  if(typeof value!=="string"||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value))throw Error("invalid_resource");
  return encodeURIComponent(value);
 };
 async function request(signal,method,path,body){
  if(!/^[a-z0-9/-]+(?:\?page=[0-9]+)?$/.test(path)||path.includes(".."))throw Error("invalid_route");
  const init={method,credentials:"same-origin",cache:"no-store",redirect:"error",signal};
  if(method!=="GET"){
   const csrf=await fetch(prefix+"auth/csrf",{...init,method:"GET"});
   if(!csrf.ok)throw Error("csrf");
   init.headers={"X-CSRFToken":(await csrf.json()).csrfToken,"Content-Type":"application/json"};
   if(body!==undefined)init.body=JSON.stringify(body);
  }
  const response=await fetch(prefix+path,init);
  if(!response.ok)throw Error("request_failed");
  return response.json();
 }
 const page=(path,d)=>{
  if(!Number.isInteger(d.page)||d.page<0||d.page>10000)throw Error("invalid_page");
  return path+"?page="+d.page;
 };
 const at=(path,d)=>path+"/"+id(d.id);
 const rest=d=>{const {id,...body}=d;return body;};
 const routes={
  rep_slot:d=>["POST","representative-slots",d],
  rep_directory:d=>["GET",page("representative-slots",d)],
  rep_book:d=>["POST","representative-visits",d],
  rep_list:d=>["GET",page("representative-visits",d)],
  rep_decide:d=>["PATCH",at("representative-visits",d),rest(d)],
  home_directory:d=>["GET",page("home-providers",d)],
  home_create:d=>["POST","home-requests",d],
  home_list:d=>["GET",page("home-requests",d)],
  home_decide:d=>["PATCH",at("home-requests",d),rest(d)],
  chat_create:d=>["POST","emergency-chats",d],
  chat_list:d=>["GET",page("emergency-chats",d)],
  chat_claim:d=>["PATCH",at("emergency-chats",d),{}],
  chat_send:d=>["POST",at("emergency-chats",d)+"/messages",rest(d)],
  chat_read:d=>["GET",page(at("emergency-chats",d)+"/messages",d)],
  chat_close:d=>["DELETE",at("emergency-chats",d)],
  admin_list:d=>["GET",page("admin/accounts",d)],
  admin_approve:d=>["PATCH",at("admin/accounts",d),rest(d)]
 };
 return Object.freeze({request,id,service:async(signal,action,data)=>{
  if(!Object.hasOwn(routes,action))throw Error("invalid_operation");
  return (await request(signal,...routes[action](data))).data;
 }});
})();
