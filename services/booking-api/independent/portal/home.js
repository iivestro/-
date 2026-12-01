"use strict";
async function renderIndependentHome(next,role,call,helpers){
 const {statusLabels,node,action,form,input,row,when,selection}=helpers;
  if(role==="patient"||role==="home_service_provider"){
   next.append(node("h4","الرعاية المنزلية"));
   if(role==="patient"){
    const directory=await call("home_directory",{page:0});
    if(directory.rows.length)form(next,"طلب تمريض أو مختبر",f=>({provider:selection(f,directory.rows.map(x=>({id:x.id,name:x.name+" — "+x.kind})),"مقدم الخدمة"),description:input(f,"الطلب"),address:input(f,"العنوان"),phone:input(f,"رقم هاتف عراقي","tel")}),v=>call("home_create",{provider_id:v.provider.value,description:v.description.value,address:v.address.value,phone:v.phone.value,latitude:null,longitude:null}));
   }
   const requests=await call("home_list",{page:0});
   for(const item of requests.rows){
    const box=row(next,(role==="patient"?item.provider:item.patient)+" — "+item.description+" — "+(statusLabels[item.status]||item.status));
    if(item.arrival)box.append(node("p",item.arrival));
    if(role==="home_service_provider"){
     box.append(node("p",item.address+" — "+item.phone));
     if(item.status==="pending")form(box,"تحديد الوصول",f=>input(f,"موعد الوصول بتوقيت بغداد","datetime-local"),v=>call("home_decide",{id:item.id,status:"quoted",arrival:when(v)}));
     const transitions={confirmed:["en_route","في الطريق"],en_route:["arrived","تم الوصول"],arrived:["completed","إكمال الطلب"]};
     if(transitions[item.status])action(box,transitions[item.status][1],()=>call("home_decide",{id:item.id,status:transitions[item.status][0],arrival:null}));
    }else{
     if(item.status==="quoted")action(box,"تأكيد الموعد",()=>call("home_decide",{id:item.id,status:"confirmed",arrival:null}));
     if(["pending","quoted","confirmed"].includes(item.status))action(box,"إلغاء الطلب",()=>call("home_decide",{id:item.id,status:"cancelled",arrival:null}));
    }
   }
  }
}
