import {useState} from 'react';
import {PatientAction,PatientLine,PatientPanel,ProfileRow,SectionHeading} from '@hader/mobile-shared/design';
import {txt,type Row,type careApi} from '@hader/mobile-shared/care';

export function ProfileDetails({profile,center=false}:{profile:Row;center?:boolean}){
 const values=[['المحافظة',profile.governorate],['المدينة',profile.city],['البريد الإلكتروني',profile.email],['العنوان',profile.address],...(!center?[
 ['التخصص',profile.specialty],['المؤهلات',profile.qualification],['سنوات الخبرة',profile.experience_years],
 ['الكشفية (د.ع)',profile.consultation_fee],['العيادة أو المركز',profile.practice],['النبذة المهنية',profile.bio]]:[])];
 return <PatientPanel><ProfileRow title={txt(profile.name)} icon={center?'centers':'doctors'}/>
 {values.map(([label,value])=>txt(value)?<PatientLine key={String(label)}>{String(label)}: {txt(value)}</PatientLine>:null)}
 <PatientLine>هذه المعلومات للعرض فقط. لتعديل البيانات تواصل مع الإدارة.</PatientLine></PatientPanel>;
}

export function ProfessionalProfile({api,center=false}:{api:Pick<ReturnType<typeof careApi>,'professionalProfile'>;center?:boolean}){
 const [profile,setProfile]=useState<Row|null>(null),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
 async function load(){setBusy(true);setFailed(false);setProfile(null);try{setProfile(await api.professionalProfile())}catch{setFailed(true)}finally{setBusy(false)}}
 return <><PatientAction label={center?'معلومات المركز':'معلوماتي المهنية'} icon={center?'centers':'doctors'} secondary disabled={busy} onPress={()=>void load()}/>
 {busy&&<PatientLine>جاري تحميل المعلومات...</PatientLine>}
 {failed&&<PatientLine>تعذر تحميل المعلومات. أعد المحاولة بعد التحقق من الاتصال.</PatientLine>}
 {profile&&<><SectionHeading title={center?'ملف المركز':'الملف المهني'}/><ProfileDetails profile={profile} center={center}/><PatientAction secondary label="إغلاق المعلومات" onPress={()=>setProfile(null)}/></>}</>;
}
