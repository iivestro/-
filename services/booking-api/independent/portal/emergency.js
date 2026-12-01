"use strict";
async function renderIndependentEmergency(next,role,call,helpers){
 const {statusLabels,node,action,form,input,row,when,selection}=helpers;
  if(role==="patient"||role==="emergency_doctor"){
   next.append(node("h4","محادثات الطوارئ النصية"));
   if(role==="patient")action(next,"بدء محادثة",()=>call("chat_create",{}));
   const chats=await call("chat_list",{page:0});
   for(const chat of chats.rows){
    const box=row(next,chat.assigned?"محادثة معيّنة":"بانتظار طبيب");
    if(role==="emergency_doctor"&&!chat.assigned){
     action(box,"استلام المحادثة",()=>call("chat_claim",{id:chat.id}));continue;
    }
    const messages=await call("chat_read",{id:chat.id,page:0});
    for(const item of messages.rows)box.append(node("p",(item.role==="patient"?"المراجع: ":"الطبيب: ")+item.text));
    if(messages.hasMore)box.append(node("p","تظهر أول 50 رسالة في هذه التجربة."));
    form(box,"إرسال رسالة",f=>input(f,"الرسالة"),v=>call("chat_send",{id:chat.id,text:v.value}));
    if(role==="emergency_doctor")action(box,"إنهاء المحادثة التجريبية",()=>call("chat_close",{id:chat.id}));
   }
  }
}
