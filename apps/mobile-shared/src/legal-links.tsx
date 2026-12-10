import {useState} from 'react';
import {Linking,View} from 'react-native';
import {PatientAction,PatientLine} from './design';
import {resolveBackendOrigin} from './api/backend-origin';

const documents = [
  ['privacy','سياسة الخصوصية'],
  ['terms','شروط الاستخدام'],
  ['support','معلومات التواصل والدعم'],
] as const;

export function LegalLinks({origin}:{origin:string}) {
  const [error,setError] = useState(false);
  const trusted = resolveBackendOrigin(origin);
  if (!trusted) return null;
  async function open(path: typeof documents[number][0]) {
    setError(false);
    try {
      await Linking.openURL(trusted + '/legal/' + path);
    } catch {
      setError(true);
    }
  }
  return <View style={{gap:8}}>
    {documents.map(([path,label]) =>
      <PatientAction key={path} label={label} secondary onPress={()=>void open(path)}/>)}
    {error&&<PatientLine>تعذر فتح الوثيقة. تحقق من الاتصال وحاول مجدداً.</PatientLine>}
  </View>;
}
