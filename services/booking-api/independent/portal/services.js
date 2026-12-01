"use strict";
const INDEPENDENT_SERVICE_ROUTES=Object.freeze({
  "rep_slot": "/v1/representatives/slots/create",
  "rep_directory": "/v1/representatives/slots/list",
  "rep_book": "/v1/representatives/visits/create",
  "rep_list": "/v1/representatives/visits/list",
  "rep_decide": "/v1/representatives/visits/decision",
  "home_directory": "/v1/home-services/directory",
  "home_create": "/v1/home-services/requests/create",
  "home_list": "/v1/home-services/requests/list",
  "home_decide": "/v1/home-services/requests/decision",
  "chat_create": "/v1/emergency/chats/create",
  "chat_list": "/v1/emergency/chats/list",
  "chat_claim": "/v1/emergency/chats/claim",
  "chat_send": "/v1/emergency/messages/send",
  "chat_read": "/v1/emergency/messages/list",
  "chat_close": "/v1/emergency/chats/close",
  "admin_list": "/v1/admin/accounts/list",
  "admin_approve": "/v1/admin/accounts/approval"
});
// Local synthetic UI; every operation is authorized again in Django.
async function mountIndependentServices(root,role,call,current) {
 const statusLabels={pending:"قيد الانتظار",quoted:"حدد مقدم الخدمة الموعد",confirmed:"مؤكد",approved:"مقبول",rejected:"مرفوض",en_route:"في الطريق",arrived:"وصل",completed:"مكتمل",cancelled:"ملغي",suspended:"موقوف"};
 const node=(tag,value)=>{const item=document.createElement(tag);if(value!==undefined)item.textContent=value;return item;};
 const message=node("p");message.setAttribute("role","status");
 const panel=node("div");
 const refresh=node("button","تحديث الخدمات");refresh.type="button";
 const title=node("h3","الخدمات الإضافية — اختبار محلي");
 root.replaceChildren(title,message,refresh,panel);
 let busy=false;
 function input(parent,label,kind="text",required=true){
  const wrap=node("label",label+" ");const field=node("input");field.type=kind;field.required=required;
  wrap.append(field);parent.append(wrap);return field;
 }
 function action(parent,title,callback){
  const b=node("button",title);b.type="button";
  b.onclick=()=>run(b,callback);parent.append(b);return b;
 }
 function form(parent,title,build,callback){
  const f=node("form");f.append(node("h4",title));const values=build(f);
  const b=node("button","إرسال");b.type="submit";f.append(b);parent.append(f);
  f.onsubmit=e=>{e.preventDefault();run(b,()=>callback(values));};return f;
 }
 async function run(b,callback){
  if(busy||!current())return;
  busy=true;b.disabled=true;message.textContent="";
  try{await callback();if(current()){message.textContent="تم تنفيذ العملية.";await render();}}
  catch{if(current())message.textContent="تعذر تأكيد العملية. حدّث القائمة قبل إعادة المحاولة.";}
  finally{busy=false;b.disabled=false;}
 }
 function row(parent,value){const box=node("article");box.className="appointment";box.append(node("p",value));parent.append(box);return box;}
 function when(field){return field.value+":00+03:00";}
 function selection(form,items,label){
  const wrap=node("label",label+" ");const select=node("select");select.required=true;
  for(const item of items){const option=node("option",item.name);option.value=item.id;select.append(option);}
  wrap.append(select);form.append(wrap);return select;
 }
 async function render(){
  if(!current())return;
  const next=node("div");
  await renderIndependentRepresentatives(next,role,call,{statusLabels,node,action,form,input,row,when,selection});
  await renderIndependentHome(next,role,call,{statusLabels,node,action,form,input,row,when,selection});
  await renderIndependentEmergency(next,role,call,{statusLabels,node,action,form,input,row,when,selection});
  await renderIndependentAdministration(next,role,call,{statusLabels,node,action,form,input,row,when,selection});
  if(current())panel.replaceChildren(next);
 }
 refresh.onclick=()=>run(refresh,async()=>{});
 try{await render();}catch{if(current())message.textContent="تعذر تحميل بعض الخدمات.";}
}
