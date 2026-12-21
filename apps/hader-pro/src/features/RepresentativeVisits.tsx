import {useState} from 'react';
import {TimeChoice,validClock} from './TimeChoice';
import {txt,num} from '@hader/mobile-shared/care';
import {PatientAction as Action,PatientPanel as Card,PatientLine as Line,PatientStatus,ProfileRow} from '@hader/mobile-shared/design';
import type {useProDashboard} from '../hooks/useProDashboard';

type SectionProps=Pick<ReturnType<typeof useProDashboard>, 'mode' | 'a' | 'setA' | 'rows' | 'busy' | 'action' | 'api'> & {portal:string};

export function RepresentativeVisits({mode,a,rows,busy,action,api,portal}:SectionProps){
 const [chosen,setChosen]=useState<Record<string,string>>({});
 return <>{mode==='visits'&&<>{rows.map(r=><Card key={txt(r.id)}><ProfileRow title={txt(r.representative_name)||txt(r.doctor_name)||'زيارة مندوب'} subtitle={txt(r.day)+' '+txt(r.entry_time)}/><PatientStatus status={txt(r.status)}/>
 {portal==='doctor'&&!!r.employer_name&&<Line>{txt(r.employer_name)} — {txt(r.governorate)}</Line>}
 {portal==='doctor'&&r.status==='pending'&&<><TimeChoice label="وقت دخول المندوب" value={chosen[txt(r.id)]??a} onChange={v=>setChosen(prev=>({...prev,[txt(r.id)]:v}))} disabled={busy}/><Action label="قبول الزيارة" disabled={busy||!validClock(chosen[txt(r.id)]??a)} onPress={()=>action(()=>api.visitDecision(num(r.id),'approved',chosen[txt(r.id)]??a),'visits')}/><Action label="رفض الزيارة" disabled={busy} onPress={()=>action(()=>api.visitDecision(num(r.id),'rejected'),'visits')}/></>}</Card>)}</>}</>;
}
