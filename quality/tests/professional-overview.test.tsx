import {afterEach,expect,jest,test} from '@jest/globals';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {CenterOverview} from '../../apps/hader-pro/src/features/CenterOverview';
import {ProfessionalProfile} from '../../apps/hader-pro/src/features/ProfessionalProfile';
import {PatientAction} from '../../apps/mobile-shared/src/design';
import type {careApi} from '../../apps/mobile-shared/src/api/care';

Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
let renderer:ReactTestRenderer|undefined;
afterEach(async()=>{if(renderer)await act(async()=>renderer?.unmount());renderer=undefined});
async function render(element:React.ReactElement){await act(async()=>{renderer=create(element)})}
function has(text:string){return JSON.stringify(renderer?.toJSON()).includes(text)}
async function tap(label:string){
 const found=renderer?.root.findAllByType(PatientAction).find(n=>n.props.label===label);
 expect(found).toBeDefined();expect(found?.props.disabled).toBeFalsy();
 await act(async()=>found?.props.onPress());
}
const doctor={id:'11111111-1111-4111-8111-111111111111',name:'Fixture doctor',specialty:'Internal',bookings:5,today:2,pending:1,confirmed:3,
 schedule:{daily_limit:20,shifts:[{weekday:1,starts:'10:00:00',ends:'12:00:00',daily_limit:null,is_available:true}]}};
const first={profile:{name:'Fixture center',city:'Najaf'},totals:{doctors:2,bookings:7,today:3,pending:2,confirmed:4},doctors:[doctor],nextCursor:'page2'};
type CenterOverviewFn=ReturnType<typeof careApi>['centerOverview'];
test('center dashboard displays totals, each doctor schedule, pagination and refresh without edits',async()=>{
 const centerOverview=jest.fn<CenterOverviewFn>().mockResolvedValueOnce(first).mockResolvedValueOnce({...first,doctors:[{...doctor,id:'22222222-2222-4222-8222-222222222222',name:'Other fixture doctor'}],nextCursor:null}).mockResolvedValueOnce({...first,doctors:[],nextCursor:null});
 await render(<CenterOverview api={{centerOverview}}/>);
 expect(has('Fixture center')).toBe(true);expect(has('Fixture doctor')).toBe(true);expect(has('إجمالي الحجوزات')).toBe(true);
 await tap('عرض الدوام الأسبوعي');expect(has('10:00 – 12:00')).toBe(true);expect(has('السبت')).toBe(true);expect(has('مغلق')).toBe(true);
 await tap('إخفاء الدوام');expect(has('10:00 – 12:00')).toBe(false);
 expect(has('حفظ الدوام')).toBe(false);
 await tap('تحميل المزيد من الأطباء');expect(centerOverview).toHaveBeenLastCalledWith('page2');expect(has('Other fixture doctor')).toBe(true);
 await tap('تحديث لوحة المركز');expect(has('لا يوجد أطباء نشطون')).toBe(true);
});
test('center failure is explicit and can be retried',async()=>{
 const centerOverview=jest.fn<CenterOverviewFn>().mockRejectedValueOnce(new Error('fixture')).mockResolvedValueOnce(first);
 await render(<CenterOverview api={{centerOverview}}/>);expect(has('تعذر تحميل بيانات المركز')).toBe(true);
 await tap('تحديث لوحة المركز');expect(has('Fixture center')).toBe(true);
});
test('doctor profile shows own details without editable controls and can retry',async()=>{
 const professionalProfile=jest.fn<ReturnType<typeof careApi>['professionalProfile']>().mockRejectedValueOnce(new Error('fixture')).mockResolvedValueOnce({name:'Fixture doctor',qualification:'MD fixture',email:'doctor@example.invalid',bio:'Biography'});
 await render(<ProfessionalProfile api={{professionalProfile}}/>);
 await tap('معلوماتي المهنية');expect(has('تعذر تحميل المعلومات')).toBe(true);
 await tap('معلوماتي المهنية');expect(has('MD fixture')).toBe(true);expect(has('doctor@example.invalid')).toBe(true);expect(has('للعرض فقط')).toBe(true);
 await tap('إغلاق المعلومات');expect(has('MD fixture')).toBe(false);
});
