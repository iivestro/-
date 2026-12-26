import {useState} from 'react';
import {TimeChoice,validClock} from './TimeChoice';
import {txt,num} from '@hader/mobile-shared/care';
import {PatientAction as Action,PatientPanel as Card,PatientLine as Line,PatientField as Field} from '@hader/mobile-shared/design';
import type {useProDashboard} from '../hooks/useProDashboard';

type SectionProps=Pick<ReturnType<typeof useProDashboard>, 'mode' | 'a' | 'setA' | 'b' | 'setB' | 'rows' | 'busy' | 'action' | 'api'> & {portal:string};

export function RepresentativeSlots({mode,a,setA,b,setB,rows,busy,action,api,portal}:SectionProps){
 const [capacity,setCapacity]=useState('1');
 const validCapacity=/^(?:[1-9]|[12][0-9]|30)$/.test(capacity);
 return <>{mode==='slots'&&<>{portal==='doctor'&&<><Line>فترات اليوم بتوقيت بغداد • مستقلة عن حجوزات المراجعين</Line><TimeChoice label="بداية الاستقبال" value={a} onChange={setA} disabled={busy}/><TimeChoice label="نهاية الاستقبال" value={b} onChange={setB} disabled={busy}/><Field label="عدد الزيارات المتاحة" value={capacity} onChange={setCapacity} maxLength={2} disabled={busy}/><Action label="إضافة فترة" icon="repClock" disabled={busy||!validClock(a)||!validClock(b)||a>=b||!validCapacity} onPress={()=>action(()=>api.createSlot(a,b,Number(capacity)),'slots')}/></>}{rows.map(r=><Card key={txt(r.id)}><Line>{txt(r.doctor_name)} — {txt(r.starts)} - {txt(r.ends)}</Line>{portal==='representative'&&<Action label="طلب زيارة" disabled={busy} onPress={()=>action(()=>api.visit(num(r.id)),'slots')}/>}</Card>)}</>}</>;
}
