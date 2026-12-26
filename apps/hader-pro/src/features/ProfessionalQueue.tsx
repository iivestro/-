import {txt,num} from '@hader/mobile-shared/care';
import {PatientAction as Action,PatientPanel as Card,PatientStatus,ProfileRow} from '@hader/mobile-shared/design';
import type {useProDashboard} from '../hooks/useProDashboard';

type SectionProps=Pick<ReturnType<typeof useProDashboard>, 'mode' | 'rows' | 'busy' | 'action' | 'api'> & {readOnly:boolean};

export function ProfessionalQueue({mode,rows,busy,action,api,readOnly}:SectionProps){
 return <>{mode==='queue'&&rows.map(r=><Card key={txt(r.id)}><ProfileRow title={txt(r.patient_name)} subtitle={'رقم الدور: '+txt(r.number)} icon="queue"/><PatientStatus status={txt(r.status)}/>{!readOnly&&r.status==='waiting'&&<Action label="نداء المراجع" disabled={busy} onPress={()=>action(()=>api.queueStatus(num(r.id),'called'),'queue')}/>}{!readOnly&&r.status==='called'&&<Action label="إكمال الدور" disabled={busy} onPress={()=>action(()=>api.queueStatus(num(r.id),'completed'),'queue')}/>}</Card>)}</>;
}
