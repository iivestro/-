import {txt} from '@hader/mobile-shared/care';
import {PatientAction as Action,PatientPanel as Card,PatientLine as Line,PatientField as Field,SectionHeading} from '@hader/mobile-shared/design';
import type {usePatientCare} from '../hooks/usePatientCare';

type SectionProps=Pick<ReturnType<typeof usePatientCare>, 'mode' | 'api' | 'demo' | 'rows' | 'busy' | 'a' | 'setA' | 'b' | 'setB' | 'run' | 'load' | 'setMessage' | 'attach'>;

export function PatientSupport({mode,api,demo,rows,busy,a,setA,b,setB,run,load,setMessage,attach}:SectionProps){
 const kind=a==='problem'?'problem':'complaint';
 async function submit(withImage:boolean){
  const body=b.trim();
  if(!body)return;
  if(withImage){if(!await attach('image','image',{kind,body},api.complaint))return}
  else await api.complaint({kind,body});
  await load('support');setMessage('تم إرسال البلاغ');
 }
 return <>{mode==='support'&&<><Card><SectionHeading title="الشكاوى والمشاكل"/>{demo&&<Line>معاينة محلية فقط.</Line>}
 <Action label="شكوى" secondary={kind!=='complaint'} disabled={busy} onPress={()=>setA('complaint')}/>
 <Action label="مشكلة" secondary={kind!=='problem'} disabled={busy} onPress={()=>setA('problem')}/>
 <Field label="نص البلاغ" value={b} onChange={setB} multiline maxLength={2000} disabled={busy}/>
 <Action label="إرسال البلاغ" disabled={busy||!b.trim()} onPress={()=>void run(()=>submit(false))}/>
 <Action label="إرفاق صورة وإرسال البلاغ" secondary disabled={busy||!b.trim()} onPress={()=>void run(()=>submit(true))}/>
 </Card><SectionHeading title="بلاغاتي"/>{rows.map(r=><Card key={txt(r.id)}><Line>{r.kind==='problem'?'مشكلة':'شكوى'}</Line><Line>{txt(r.body)}</Line><Line>{txt(r.created_at)}</Line></Card>)}</>}</>;
}
