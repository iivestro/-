import {useState} from 'react';
import {View} from 'react-native';
import {PatientAction,PatientLine} from './design';
import {resolveBackendOrigin} from './api/backend-origin';
import {createTransport} from './api/transport';

const documents = [
  ['privacy','سياسة الخصوصية'],
  ['terms','شروط الاستخدام'],
  ['support','معلومات التواصل والدعم'],
] as const;

function decodeDocument(value:unknown):string {
  if(!value||typeof value!=='object'||!('body' in value)||typeof value.body!=='string'||!value.body.trim()) {
    throw new Error('Invalid legal document');
  }
  return value.body;
}

export function LegalLinks({origin}:{origin:string}) {
  const [error,setError] = useState(false);
  const [busy,setBusy] = useState(false);
  const [document,setDocument] = useState<string|null>(null);
  const trusted = resolveBackendOrigin(origin);
  if (!trusted) return null;
  async function open(path: typeof documents[number][0]) {
    if(busy)return;
    setError(false);
    setDocument(null);
    setBusy(true);
    try {
      setDocument(await createTransport(trusted!)('/v2/legal/document/'+path,decodeDocument));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return <View style={{gap:8}}>
    {documents.map(([path,label]) =>
      <PatientAction key={path} label={label} secondary disabled={busy} onPress={()=>void open(path)}/>)}
    {busy&&<PatientLine>جاري تحميل الوثيقة...</PatientLine>}
    {document!==null&&<><PatientLine>{document}</PatientLine><PatientAction label="إغلاق الوثيقة" secondary onPress={()=>setDocument(null)}/></>}
    {error&&<PatientLine>تعذر فتح الوثيقة. تحقق من الاتصال وحاول مجدداً.</PatientLine>}
  </View>;
}
