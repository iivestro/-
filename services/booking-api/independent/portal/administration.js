"use strict";
async function renderIndependentAdministration(next,role,call,helpers){
 const {statusLabels,node,action,form,input,row,when,selection}=helpers;
  if(role==="admin"){
   next.append(node("h4","موافقات الحسابات"));
   const accounts=await call("admin_list",{page:0});
   for(const item of accounts.rows){
    const box=row(next,item.name+" — "+item.role+" — "+(statusLabels[item.approval_status]||item.approval_status));
    for(const [status,title] of [["approved","اعتماد"],["rejected","رفض"],["suspended","إيقاف"]]){
     if(status!==item.approval_status)action(box,title,()=>call("admin_approve",{id:item.id,status}));
    }
   }
  }
}
