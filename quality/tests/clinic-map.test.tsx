import {afterEach,expect,jest,test} from '@jest/globals';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {Alert} from 'react-native';
import {nativeVisitMaps} from './native-shim';
import {PatientAction} from '../../apps/mobile-shared/src/design';
import ClinicMap from '../../apps/hader-patient/src/components/ClinicMap';
import type {NearbyDoctor,NearbyCenter} from '../../apps/mobile-shared/src/api/patient-model';

const doctor=(id:string,name:string,latitude?:number,longitude?:number):NearbyDoctor=>({id,name,specialty:'باطنية',centerId:null,distanceKm:1,latitude,longitude});
const mounted:ReactTestRenderer[]=[];
afterEach(async()=>{await act(async()=>{for(const renderer of mounted.splice(0))renderer.unmount()});jest.restoreAllMocks()});
async function render(doctors:NearbyDoctor[],onBook=jest.fn()){
 let renderer!:ReactTestRenderer;
 await act(async()=>{renderer=create(<ClinicMap doctors={doctors} busy={false} onBook={onBook}/>)});
 mounted.push(renderer);return renderer;
}
async function press(renderer:ReactTestRenderer,label:string){
 const action=renderer.root.findAllByType(PatientAction).find(node=>node.props.label===label);
 expect(action).toBeDefined();await act(async()=>{action!.props.onPress()});
}
test('selects public map points and offers both destinations',async()=>{
 const first=doctor('a','الأول',32,44),second=doctor('b','الثاني',33,45),third=doctor('c','الثالث',33,45);
 const book=jest.fn();
 const google=jest.spyOn(nativeVisitMaps,'openClinic').mockResolvedValue(undefined);
 const waze=jest.spyOn(nativeVisitMaps,'openVisitWaze').mockResolvedValue(undefined);
 const renderer=await render([first,second,third],book);
 const markers=renderer.root.findAll(node=>node.type==='MapLibreMarker');
 expect(markers).toHaveLength(2);
 await act(async()=>{markers[1]!.props.onPress()});
 await press(renderer,'حجز موعد');expect(book).toHaveBeenCalledWith(second);
 await press(renderer,'خرائط Google');
 expect(google).toHaveBeenCalledWith(33,45);
 await press(renderer,'Waze');
 expect(waze).toHaveBeenCalledWith(33,45);
 const alert=jest.spyOn(Alert,'alert');
 waze.mockRejectedValueOnce(new Error('No navigation handler'));
 await press(renderer,'Waze');
 expect(alert).toHaveBeenCalledWith('تعذر فتح الملاحة','تأكد من توفر التطبيق أو متصفح الإنترنت.');
 await act(async()=>{renderer.root.findAll(node=>node.type==='MapLibreMap')[0]!.props.onDidFailLoadingMap()});
 expect(renderer.root.findAll(node=>node.type==='MapLibreMap')).toHaveLength(0);
});
test('does not render a map for doctors without registered coordinates',async()=>{
 const renderer=await render([doctor('a','طبيب')]);
 expect(renderer.toJSON()).toBeNull();
});

test('a center with its own registered location appears on the map without any doctors',async()=>{
 const center:NearbyCenter={id:'center',name:'مركز النجف',address:'النجف',distanceKm:2,latitude:32,longitude:44};
 const select=jest.fn(),book=jest.fn();let renderer!:ReactTestRenderer;
 await act(async()=>{renderer=create(<ClinicMap doctors={[]} centers={[center]} busy={false} onBook={book} onCenter={select}/>)});
 mounted.push(renderer);
 expect(renderer.root.findAll(node=>node.type==='MapLibreMarker')).toHaveLength(1);
 await press(renderer,'عرض أطباء المركز');
 expect(select).toHaveBeenCalledWith(center);
 expect(book).not.toHaveBeenCalled();
});
