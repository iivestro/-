"use strict";
async function renderIndependentRepresentatives(next,role,call,helpers){
 const {statusLabels,node,action,form,input,row,when,selection}=helpers;
  if(role==="doctor"||role==="representative"){
   next.append(node("h4","زيارات المندوبين"));
   if(role==="doctor"){
    form(next,"إضافة ساعات استقبال اليوم",f=>({start:input(f,"البداية","time"),end:input(f,"النهاية","time"),capacity:input(f,"السعة","number")}),v=>call("rep_slot",{starts:v.start.value,ends:v.end.value,capacity:Number(v.capacity.value)}));
   }else{
    const directory=await call("rep_directory",{page:0});
    for(const slot of directory.rows){
     const box=row(next,slot.doctor+" — "+slot.starts+" إلى "+slot.ends);
     action(box,"حجز زيارة",()=>call("rep_book",{slot_id:slot.id,notes:""}));
    }
   }
   const visits=await call("rep_list",{page:0});
   for(const visit of visits.rows){
    const box=row(next,(role==="doctor"?visit.representative:visit.doctor)+" — "+visit.date+" — "+(statusLabels[visit.status]||visit.status));
    if(visit.arrival)box.append(node("p",visit.arrival));
    if(role==="doctor"&&visit.status==="pending"){
     form(box,"تحديد موعد الزيارة",f=>input(f,"الساعة والتاريخ بتوقيت بغداد","datetime-local"),v=>call("rep_decide",{id:visit.id,status:"approved",arrival:when(v)}));
     action(box,"رفض الزيارة",()=>call("rep_decide",{id:visit.id,status:"rejected",arrival:null}));
    }
    if(role==="doctor"&&visit.status==="approved"&&new Date(visit.arrival)<=new Date())action(box,"إكمال الزيارة",()=>call("rep_decide",{id:visit.id,status:"completed",arrival:null}));
   }
  }
}
