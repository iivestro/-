import {txt,num} from '@hader/mobile-shared/care';
import {PatientAction as Action,PatientPanel as Card,PatientLine as Line,PatientField as Field,PatientStatus,ProfileRow,SectionHeading,EmptyState} from '@hader/mobile-shared/design';
import type {useProDashboard} from '../hooks/useProDashboard';

type SectionProps=Pick<ReturnType<typeof useProDashboard>, 'mode' | 'a' | 'setA' | 'b' | 'setB' | 'rows' | 'busy' | 'action' | 'api'>;

export function ProfessionalSupport({mode,a,setA,b,setB,rows,busy,action,api}:SectionProps){
 return <>{mode==='support'&&<><Field label="الموضوع" value={a} onChange={setA} maxLength={120} disabled={busy}/><Field label="الرسالة" value={b} onChange={setB} maxLength={2000} multiline disabled={busy}/><Action label="إرسال طلب الدعم" disabled={busy||!a||!b} onPress={()=>action(()=>api.ticket(a,b),'support')}/>{rows.map(r=><Line key={txt(r.id)}>{txt(r.subject)} — {txt(r.reply)||'بانتظار الرد'}</Line>)}</>}</>;
}
