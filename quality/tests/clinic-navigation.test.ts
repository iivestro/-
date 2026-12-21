import {expect,test} from '@jest/globals';
import {clinicNavigationLinks} from '../../apps/hader-patient/src/components/ClinicNavigation';
import {decodeDoctor,decodeCenter} from '../../apps/mobile-shared/src/api/patient-model';

test('routes only to fixed HTTPS map hosts and encodes the public clinic location',()=>{
 const links=clinicNavigationLinks({latitude:32,longitude:44});
 expect(links).toEqual({google:'https://www.google.com/maps/dir/?api=1&destination=32%2C44&dir_action=navigate',waze:'https://waze.com/ul?ll=32%2C44&navigate=yes&utm_source=hader'});
 for(const point of [{},{latitude:NaN,longitude:44},{latitude:91,longitude:44},{latitude:32,longitude:181}]){
  expect(clinicNavigationLinks(point)).toBeNull();
 }
});
test('catalog accepts registered coordinates but does not invent missing locations',()=>{
 const id='abcdef12-3456-4abc-8def-123456789abc';
 expect(decodeDoctor({doctor_id:id,doctor__full_name:'طبيب',center_id:null,latitude:32,longitude:44})).toMatchObject({latitude:32,longitude:44});
 expect(clinicNavigationLinks(decodeCenter({account_id:id,name:'مركز',latitude:null,longitude:null}))).toBeNull();
});
