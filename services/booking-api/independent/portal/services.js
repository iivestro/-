"use strict";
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
  if(current())panel.replaceChildren(next);
 }
 refresh.onclick=()=>run(refresh,async()=>{});
 try{await render();}catch{if(current())message.textContent="تعذر تحميل بعض الخدمات.";}
}
